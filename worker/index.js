import { observe, compareCameras } from './incarta-observation.js';
import { storageContract, storageRoute } from './storage.js';
import { emberAdmin, emberCredits, recordSpend, reserveSpend } from './ember-budget.js';
import { fileEvidenceContract, reviewStorageFile } from './file-evidence.js';
import { browserReviewRoute, publicDemoReview } from './browser-review.js';
import { nativeStorageRoute, WORKSPACE_PATH } from './native-storage.js';
import { isMacUploadRoute, macUploadRoute } from './mac-upload.js';

const FIXTURE = {
  id: 'V01',
  name: 'Birthday original.mov',
  bytes: 653_608,
  sha256: 'd5d80d68e18fa3e24a343d78db2b43afd885cea1b32910ae00ced936156fb0c8',
  greetingOnset: 8000, // Independent track position in the synthetic fixture generator.
  excerptStart: 7250,
};
const MODEL = 'muse-ember-1.0';
const META_ENDPOINT = 'https://api.meta.ai/v1/responses';
const JOB_LIFETIME = 30 * 60_000;
const LEASE_LENGTH = 90_000;
const ID = '[0-9a-f-]{36}';
const REVIEW_PATH = new RegExp('^/reviews/(' + ID + ')$');
const SOURCE_PATH = new RegExp('^/reviews/(' + ID + ')/(source|recheck-source)$');
const STILL_PATH = new RegExp('^/reviews/(' + ID + ')/source-still\\.jpg$');
const WORKER_PATH = new RegExp('^/media-worker/jobs/(' + ID + ')/(media|recheck|frame|fail)$');
const GUEST_REVIEW_PREFIX = '/service/guest-review';
const PROMPT = `Analyze this one video, including its embedded soundtrack. File ID is V01.
Return a chronological timestamped transcript of the audible words. Use neutral speaker
labels like Voice 1 and Voice 2. Identify a personal greeting from a distinct voice
that would make this recording worth keeping. Quote only those exact audible words as a
contiguous excerpt from the transcript. Report the approximate speech start and end
in integer milliseconds and a nearby frame time on the same timeline. Describe the
actual scene visible at that frame and give a short reason this recording could matter.
A frame can show the scene while the speaker is off camera. Use null for keep if the
recording cannot support the quote and frame. Avoid guessing anyone's identity.`;
const RECHECK_PROMPT = `Analyze only this one short video with its embedded audio, for file ID V01.
This is an excerpt of a longer video. Use only this excerpt's own timeline, starting at zero.
Transcribe the entire audible personal greeting verbatim in one segment, using speaker label
Voice 2 because this excerpt is from later in the original. Estimate the start and end of the
audible speech in integer milliseconds from the start of this excerpt. Use the same exact words
for the keep quote. Suggest a frame from the middle of the greeting and describe what the frame
shows and why this recording could matter. Use null if the evidence is missing.`;
const BENCHMARK_PROMPT = `Analyze this one video with its embedded audio. File ID is BENCHMARK.
Return a chronological verbatim transcript of the audible speech with neutral speaker labels
and start and end timestamps in integer milliseconds measured from the start of this input.
If a passage could matter to the owner, quote a contiguous passage from the transcript, give
its timestamps, suggest a nearby frame and describe the actual scene and why the passage
might be worth keeping. Use null for keep when no evidence justifies it. Avoid guessing identities.`;

const string = { type: 'string' };
const integer = { type: 'integer' };
function object(properties) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const schema = object({
  file_id: string,
  transcript: { type: 'array', items: object({ speaker: string, start_ms: integer, end_ms: integer, text: string }) },
  keep: { anyOf: [object({
    speaker: string, quote: string, speech_start_ms: integer, speech_end_ms: integer,
    frame_ms: integer, visible_detail: string, reason: string,
  }), { type: 'null' }] },
});

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const noCache = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (data, status = 200) => Response.json(data, { status, headers: noCache });
const expiredBefore = () => Date.now() - JOB_LIFETIME;
const requestApi = (url, path) => new URL(path, url.origin).href;
const encode = bytes => {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(text);
};
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');

function authorize(request, secret) {
  if (!secret) throw new Problem(503, 'This MakeRoom credential has not been configured.');
  const received = new TextEncoder().encode(request.headers.get('Authorization') || '');
  const expected = new TextEncoder().encode('Bearer ' + secret);
  if (received.length !== expected.length) throw new Problem(401, 'A MakeRoom credential is required.');
  let delta = 0;
  for (let index = 0; index < received.length; index++) delta |= received[index] ^ expected[index];
  if (delta) throw new Problem(401, 'A MakeRoom credential is required.');
}

async function boundedBytes(request, limit) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Problem(413, 'The request exceeded its size limit.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function body(request, limit = 4096) {
  const bytes = await boundedBytes(request, limit);
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Problem(400, 'The request body must be a JSON object.');
  }
}

function decode(value, limit) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(limit / 3)) {
    throw new Problem(422, 'Invalid or oversized media.');
  }
  try {
    const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
    if (!bytes.length || bytes.length > limit) throw new Error();
    return bytes;
  } catch {
    throw new Problem(422, 'Invalid or oversized media.');
  }
}

function requireReady(env) {
  if (!env.MODEL_API_KEY) throw new Problem(503, 'The Sites runtime is waiting for MODEL_API_KEY.');
}

async function createReview(request, env, url) {
  requireReady(env);
  const payload = await body(request);
  const requestID = request.headers.get('Idempotency-Key') || payload.request_id || crypto.randomUUID();
  if (typeof requestID !== 'string' || !/^[\w-]{1,100}$/.test(requestID)) throw new Problem(400, 'Invalid request ID.');
  await env.DB.prepare('DELETE FROM reviews WHERE created < ?').bind(expiredBefore()).run();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO reviews (id, request_id, status, created) VALUES (?, ?, 'awaiting_source', ?)",
  ).bind(crypto.randomUUID(), requestID, Date.now()).run();
  const row = await env.DB.prepare('SELECT id, status FROM reviews WHERE request_id=?').bind(requestID).first();
  return json({ review_id: row.id, status: row.status, file: FIXTURE.name,
    upload_url: requestApi(url, `/reviews/${row.id}/source`) }, 202);
}

async function acceptSource(request, env, id, stage) {
  const type = (request.headers.get('Content-Type') || '').split(';', 1)[0].toLowerCase().trim();
  let bytes;
  if (['application/octet-stream', 'video/quicktime'].includes(type)) {
    bytes = await boundedBytes(request, FIXTURE.bytes);
  } else if (type === 'multipart/form-data') {
    const payload = await boundedBytes(request, FIXTURE.bytes + 16_384);
    try {
      const form = await new Response(payload, { headers: { 'Content-Type': request.headers.get('Content-Type') } }).formData();
      const files = form.getAll('file');
      if (files.length !== 1 || typeof files[0].arrayBuffer !== 'function') throw new Error();
      bytes = new Uint8Array(await files[0].arrayBuffer());
    } catch {
      throw new Problem(400, 'Send exactly one workspace file in the file field.');
    }
  } else if (type === 'application/json') {
    bytes = decode((await body(request, 900_000)).source_base64, FIXTURE.bytes);
  } else {
    throw new Problem(415, 'Send the original MOV as binary, multipart file, or source_base64.');
  }
  if (bytes.byteLength !== FIXTURE.bytes || await digest(bytes) !== FIXTURE.sha256) {
    throw new Problem(422, 'Only the byte-identical approved Birthday original.mov is accepted.');
  }
  // Older completed diagnostics can be repaired once using a fresh upload of the same bytes.
  const queue = stage === 'recheck-source'
    ? `UPDATE reviews SET status='queued_recheck', source_b64=?, source_uploaded_at=?,
         draft=json_object('timing',json_extract(result,'$.source_timing'),'transcript',json_extract(result,'$.transcript')),
         trace=json_object('first_pass',json(trace),'timing',json_object(
           'speech_start_ms',json_extract(result,'$.speech_start_ms'),'frame_ms',json_extract(result,'$.frame_ms'))),
         result=NULL, still=NULL
       WHERE id=? AND status='complete' AND created>? AND json_extract(trace,'$.timing') IS NULL
         AND json_extract(result,'$.speech_start_ms') < 7250 RETURNING status`
    : `UPDATE reviews SET status='queued_media', source_b64=?, source_uploaded_at=?
       WHERE id=? AND status='awaiting_source' AND created>? RETURNING status`;
  const row = await env.DB.prepare(queue).bind(encode(bytes), Date.now(), id, expiredBefore()).first();
  const verified = row || await env.DB.prepare(
    'SELECT status FROM reviews WHERE id=? AND source_uploaded_at IS NOT NULL AND created>?',
  ).bind(id, expiredBefore()).first();
  if (!verified) throw new Problem(404, 'The Birthday review is unavailable or expired.');
  return json({ review_id: id, status: verified.status, source: sourceReceipt() }, 202);
}

function sourceReceipt() {
  return { file_id: FIXTURE.id, bytes: FIXTURE.bytes, sha256: FIXTURE.sha256, handoff: 'muse_file_upload' };
}

async function readReview(env, url, id) {
  const row = await env.DB.prepare(
    'SELECT status, result, message, trace, source_uploaded_at FROM reviews WHERE id=? AND created>?',
  ).bind(id, expiredBefore()).first();
  if (!row) throw new Problem(404, 'The Birthday review is unavailable or expired.');
  const result = row.result ? JSON.parse(row.result) : null;
  if (result) {
    result.still_url = requestApi(url, `/reviews/${id}/source-still.jpg`);
    result.evidence = {
      status: 'ready',
      preview: { summary: result.quote, keep_reason: result.reason,
        timeline: { start_ms: result.speech_start_ms, end_ms: result.speech_end_ms } },
      expanded: { transcript: result.transcript, visible_detail: result.visible_detail, frame_ms: result.frame_ms,
        source_sha256: result.source_sha256, still_sha256: result.still_sha256 },
    };
  }
  return json({
    review_id: id, status: row.status, result, message: row.message,
    source: row.source_uploaded_at === null ? null : sourceReceipt(),
    trace: row.trace ? JSON.parse(row.trace) : null, retry_after_seconds: 2,
  });
}

async function claim(env) {
  const now = Date.now();
  const lease = crypto.randomUUID();
  await env.DB.prepare('UPDATE reviews SET source_b64=NULL WHERE source_b64 IS NOT NULL AND created<=?')
    .bind(expiredBefore()).run();
  const row = await env.DB.prepare(
    `UPDATE reviews SET lease=?, lease_until=? WHERE id=(
       SELECT id FROM reviews WHERE status IN ('queued_media','queued_recheck','queued_frame') AND source_b64 IS NOT NULL AND created>?
         AND (lease_until IS NULL OR lease_until<?) ORDER BY created LIMIT 1
     ) RETURNING id, status, draft, source_b64`,
  ).bind(lease, now + LEASE_LENGTH, expiredBefore(), now).first();
  return json({ job: row ? {
    review_id: row.id, stage: row.status, lease, file_id: FIXTURE.id,
    source_sha256: FIXTURE.sha256, source_base64: row.source_b64,
    frame_ms: row.draft ? JSON.parse(row.draft).keep?.frame_ms ?? null : null,
    excerpt_start_ms: row.status === 'queued_recheck' ? FIXTURE.excerptStart : null,
  } : null });
}

function bill(usage) {
  const incoming = usage?.input_tokens;
  const outgoing = usage?.output_tokens;
  const cached = usage?.input_tokens_details?.cached_tokens || 0;
  if (![incoming, outgoing, cached].every(number => Number.isInteger(number) && number >= 0) || cached > incoming) return null;
  const tier = incoming > 200_000 ? 3 : 1;
  return Math.ceil(tier * (100 * (incoming - cached) + 4 * cached + 500 * outgoing) / 1_000);
}

async function askEmber(key, video, prompt, outputTokens = 1800) {
  const started = Date.now();
  const response = await requestMeta(META_ENDPOINT, key, {
    method: 'POST',
    body: JSON.stringify({
      model: MODEL,
      input: [{ role: 'user', content: [
        { type: 'input_text', text: prompt },
        { type: 'input_video', video_url: 'data:video/mp4;base64,' + video },
      ] }],
      max_output_tokens: outputTokens, reasoning: { effort: 'low' }, store: false,
      text: { format: { type: 'json_schema', name: 'makeroom_video_evidence', strict: true, schema } },
    }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const code = detail.error?.code;
    const safeCode = typeof code === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(code) ? ` (${code})` : '';
    throw new Problem(502, `Meta Model API returned HTTP ${response.status}${safeCode}.`);
  }
  const data = await response.json();
  const text = (data.output || []).filter(item => item.type === 'message')
    .flatMap(item => item.content || []).filter(part => part.type === 'output_text').map(part => part.text).join('');
  const trace = {
    model: MODEL, response_id: data.id ?? null, latency_ms: Date.now() - started,
    usage: data.usage ?? null, estimated_cost_microdollars: bill(data.usage),
  };
  try {
    return { result: JSON.parse(text), trace };
  } catch {
    return { result: null, trace };
  }
}

async function requestMeta(endpoint, rawKey, options, timeout = 90_000) {
  const key = typeof rawKey === 'string' ? rawKey.trim() : await rawKey?.get?.();
  if (!key) throw new Problem(503, 'The Sites runtime key is empty.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(endpoint, {
      ...options, redirect: 'manual', signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    // Report transport failures without echoing the credential or media.
    const detail = String(error?.message || '').split(key).join('[redacted]')
      .replace(/data:video\/mp4;base64,[A-Za-z0-9+/=]+/g, '[video]').slice(0, 150);
    throw new Problem(502, `Meta API transport failed (${error?.name || 'Error'}): ${detail}`);
  } finally {
    clearTimeout(timer);
  }
}

const words = value => value.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
function verifyModel(result, duration) {
  const keep = result?.keep;
  const transcript = result?.transcript;
  if (result?.file_id !== FIXTURE.id || !Array.isArray(transcript) || !keep) {
    throw new Problem(422, 'Ember did not return evidence bound to V01.');
  }
  const time = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  const invalidSegment = transcript.some(segment =>
    !time(segment.start_ms, duration - 1) || !time(segment.end_ms, duration)
    || segment.start_ms >= segment.end_ms || typeof segment.text !== 'string');
  const { quote, speech_start_ms: start, speech_end_ms: end, frame_ms: frame } = keep;
  if (invalidSegment || !time(start, duration - 1) || !time(end, duration) || start >= end
      || !time(frame, duration - 1) || frame < start - 1500 || frame > end + 1500
      || typeof quote !== 'string' || !words(quote) || !keep.reason?.trim() || !keep.visible_detail?.trim()) {
    throw new Problem(422, 'The claimed quote or proposed frame could not be validated against this timeline.');
  }
  const matching = transcript.some(segment => segment.speaker === keep.speaker
    && segment.start_ms < end && segment.end_ms > start
    && ` ${words(segment.text)} `.includes(` ${words(quote)} `));
  if (!matching) throw new Problem(422, 'The keep quote did not match its timestamped transcript segment.');
  return { keep, transcript };
}

async function benchmarkVideo(request, env) {
  // Only the trusted local pairing may run a benchmark. The video and result are not stored.
  authorize(request, env.MAKEROOM_STORAGE_TOKEN);
  requireReady(env);
  const input = await boundedBytes(request, 16 * 1024 * 1024);
  const type = String.fromCharCode(...input.slice(4, 12));
  const duration = Number(request.headers.get('X-Video-Duration-Ms'));
  if (input.length < 24 || !type.startsWith('ftyp') || type.endsWith('qt  ')
      || !Number.isSafeInteger(duration) || duration <= 0 || duration > 600_000) {
    throw new Problem(422, 'Provide one MP4 and its measured duration (up to 10 minutes).');
  }
  const spendId = `benchmark:${crypto.randomUUID()}`;
  if (!await reserveSpend(env, spendId)) throw new Problem(429, 'The planned Ember budget has been reached.');
  const { result, trace } = await askEmber(env.MODEL_API_KEY, encode(input), BENCHMARK_PROMPT, 6000);
  await recordSpend(env, spendId, trace);
  const valid = result?.file_id === 'BENCHMARK' && Array.isArray(result.transcript) && result.transcript.every(segment =>
    Number.isInteger(segment.start_ms) && Number.isInteger(segment.end_ms) && segment.start_ms >= 0
    && segment.end_ms <= duration + 100 && segment.start_ms < segment.end_ms && typeof segment.text === 'string');
  return json({ status: valid ? 'complete' : 'review', input_bytes: input.length,
    duration_ms: duration, input_sha256: await digest(input), result: valid ? result : null, trace });
}

async function markReview(env, id, message, trace) {
  await env.DB.prepare("UPDATE reviews SET status='review', message=?, trace=?, source_b64=NULL WHERE id=?")
    .bind(message, trace ? JSON.stringify(trace) : null, id).run();
}

function birthdayTimingMatches(keep) {
  const start = keep.speech_start_ms;
  return Math.abs(start - FIXTURE.greetingOnset) <= 750
    && keep.speech_end_ms > FIXTURE.greetingOnset + 2000
    && keep.frame_ms >= Math.max(FIXTURE.greetingOnset, start) && keep.frame_ms <= keep.speech_end_ms;
}

async function queueEvidence(env, id, status, draft, trace) {
  await env.DB.prepare('UPDATE reviews SET status=?, draft=?, trace=? WHERE id=?')
    .bind(status, JSON.stringify(draft), JSON.stringify(trace), id).run();
  return json({ status }, 202);
}

async function acceptMedia(env, id, payload) {
  requireReady(env);
  const raw = decode(payload.media, 4_000_000);
  const timing = payload.timing;
  const duration = timing?.duration_ms;
  if (String.fromCharCode(...raw.slice(4, 8)) !== 'ftyp' || !Number.isInteger(duration)
      || duration < 13_900 || duration > 14_100
      || ![timing.video_start_ms, timing.video_duration_ms, timing.audio_start_ms, timing.audio_duration_ms]
        .every(Number.isInteger)
      || timing.video_duration_ms < 13_900 || timing.audio_duration_ms < 12_000) {
    throw new Problem(422, 'The Birthday MP4 must preserve the source video and audio timing.');
  }
  const claimed = await env.DB.prepare(
    `UPDATE reviews SET status='analyzing', duration_ms=?, lease=NULL, lease_until=NULL
     WHERE id=? AND status='queued_media' AND lease=? AND lease_until>? RETURNING id`,
  ).bind(duration, id, payload.lease, Date.now()).first();
  if (!claimed) throw new Problem(409, 'This job lease has expired or already completed.');
  if (!await reserveSpend(env, id)) {
    await markReview(env, id, 'The planned Ember budget is exhausted.');
    return json({ status: 'review' }, 202);
  }
  let trace;
  try {
    const model = await askEmber(env.MODEL_API_KEY, payload.media, PROMPT);
    trace = model.trace;
    await recordSpend(env, id, trace);
    const validated = { ...verifyModel(model.result, duration), timing };
    const aligned = birthdayTimingMatches(validated.keep);
    const timingCheck = {
      verified: aligned, reference_onset_ms: FIXTURE.greetingOnset,
      speech_start_ms: validated.keep.speech_start_ms, frame_ms: validated.keep.frame_ms,
    };
    if (aligned) return await queueEvidence(env, id, 'queued_frame', validated, { ...trace, timing: timingCheck });
    return await queueEvidence(env, id, 'queued_recheck', validated, { first_pass: trace, timing: timingCheck });
  } catch (error) {
    const message = error instanceof Problem ? error.message : 'MakeRoom could not finish the Ember request.';
    await markReview(env, id, message, trace);
    return json({ status: 'review' }, 202);
  }
}

async function acceptRecheck(env, id, payload) {
  requireReady(env);
  const clip = decode(payload.media, 4_000_000);
  const { source_start_ms: start, source_end_ms: end, timing } = payload;
  const duration = timing?.duration_ms;
  if (String.fromCharCode(...clip.slice(4, 8)) !== 'ftyp' || start !== FIXTURE.excerptStart
      || !Number.isInteger(end) || end < 13_900 || end > 14_100 || !timing
      || ![duration, timing.video_start_ms, timing.video_duration_ms, timing.audio_start_ms, timing.audio_duration_ms]
        .every(Number.isInteger)
      || Math.abs(duration - (end - start)) > 60
      || Math.abs(timing.audio_start_ms) > 60 || Math.abs(timing.video_start_ms) > 60
      || timing.audio_duration_ms < 6000 || timing.audio_duration_ms > duration + 60
      || Math.abs(timing.video_duration_ms - duration) > 60) {
    throw new Problem(422, 'The timed excerpt did not preserve its source range and embedded audio.');
  }
  const claimed = await env.DB.prepare(
    `UPDATE reviews SET status='analyzing', lease=NULL, lease_until=NULL
     WHERE id=? AND status='queued_recheck' AND lease=? AND lease_until>? AND abs(duration_ms-?)<=45
     RETURNING draft, trace`,
  ).bind(id, payload.lease, Date.now(), end).first();
  if (!claimed) throw new Problem(409, 'This job lease has expired or already completed.');
  const previous = JSON.parse(claimed.draft);
  const firstPass = JSON.parse(claimed.trace);
  const spendKey = id + ':timed';
  if (!await reserveSpend(env, spendKey)) {
    await markReview(env, id, 'The planned Ember budget is exhausted.', firstPass);
    return json({ status: 'review' }, 202);
  }
  let trace = firstPass;
  try {
    const model = await askEmber(env.MODEL_API_KEY, payload.media, RECHECK_PROMPT);
    trace = { ...model.trace, first_pass: firstPass.first_pass, timing: {
      verified: false, reference_onset_ms: FIXTURE.greetingOnset, first_pass: firstPass.timing,
      excerpt_start_ms: start, excerpt_end_ms: end,
    } };
    await recordSpend(env, spendKey, model.trace);
    const checked = verifyModel(model.result, duration);
    const keep = { ...checked.keep, speech_start_ms: start + checked.keep.speech_start_ms,
      speech_end_ms: Math.min(end, start + checked.keep.speech_end_ms), frame_ms: start + checked.keep.frame_ms };
    if (!birthdayTimingMatches(keep)) {
      throw new Problem(422, 'The timed Ember recheck did not align its speech and still with the Birthday source.');
    }
    const transcript = [
      ...previous.transcript.filter(segment => segment.end_ms <= start),
      ...checked.transcript.map(segment => ({ ...segment,
        start_ms: start + segment.start_ms, end_ms: Math.min(end, start + segment.end_ms) })),
    ];
    trace.timing.verified = true;
    return await queueEvidence(env, id, 'queued_frame', { keep, transcript, timing: previous.timing }, trace);
  } catch (error) {
    const message = error instanceof Problem ? error.message : 'MakeRoom could not finish the timed Ember recheck.';
    await markReview(env, id, message, trace);
    return json({ status: 'review' }, 202);
  }
}

async function acceptFrame(env, id, payload) {
  const jpeg = decode(payload.jpeg, 400_000);
  const row = await env.DB.prepare(
    "SELECT draft, duration_ms FROM reviews WHERE id=? AND status='queued_frame' AND lease=? AND lease_until>?",
  ).bind(id, payload.lease, Date.now()).first();
  if (!row) throw new Problem(409, 'This job lease has expired or already completed.');
  const draft = JSON.parse(row.draft);
  const actual = payload.frame_ms;
  if (jpeg[0] !== 255 || jpeg[1] !== 216 || !Number.isInteger(actual) || actual < 0
      || actual >= row.duration_ms || Math.abs(actual - draft.keep.frame_ms) > 70) {
    throw new Problem(422, 'The supplied JPEG frame did not match the verified source time.');
  }
  if (actual < FIXTURE.greetingOnset || actual > draft.keep.speech_end_ms) {
    throw new Problem(422, 'The decoded source frame did not fall within the verified greeting.');
  }
  const result = { ...draft.keep, frame_ms: actual, label: 'Keep suggested', file_id: FIXTURE.id,
    file: FIXTURE.name, source_sha256: FIXTURE.sha256, still_sha256: await digest(jpeg),
    transcript: draft.transcript, source_timing: draft.timing };
  const saved = await env.DB.prepare(
    `UPDATE reviews SET status='complete', result=?, still=?, draft=NULL, lease=NULL, lease_until=NULL, source_b64=NULL
     WHERE id=? AND status='queued_frame' AND lease=? AND lease_until>?`,
  ).bind(JSON.stringify(result), jpeg.buffer, id, payload.lease, Date.now()).run();
  if (!saved.meta.changes) throw new Problem(409, 'This job lease has expired or already completed.');
  return json({ status: 'complete' }, 202);
}

function contract(origin) {
  const response = { description: 'Review status or evidence', content: { 'application/json': { schema: { type: 'object' } } } };
  const reviewID = { name: 'review_id', in: 'path', required: true, schema: { type: 'string' } };
  const sourceBody = { required: true, content: {
    'multipart/form-data': { schema: object({ file: { type: 'string', format: 'binary' } }) },
    'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
    'application/json': { schema: object({ source_base64: { type: 'string', format: 'byte' } }) },
  } };
  return {
    openapi: '3.0.3', info: { title: 'MakeRoom', version: '0.3.9' }, servers: [{ url: origin }],
    components: { securitySchemes: {
      SitesAccess: { type: 'apiKey', name: 'OAI-Sites-Authorization', in: 'header',
        description: 'Enter the complete Bearer value in the secure credential form.' },
    } },
    security: [{ SitesAccess: [] }],
    paths: {
      ...storageContract(response),
      ...fileEvidenceContract(response),
      '/reviews': { post: {
        operationId: 'startBirthdayReview', summary: 'Start an Ember review of Birthday original.mov',
        description: 'Reserve one review and return the source upload URL. Use the same ID for the native Muse file handoff and the result.',
        requestBody: { required: false, content: { 'application/json': { schema: {
          type: 'object', properties: { request_id: { type: 'string', description: 'Unique for a new request and reused on retries.' } },
        } } } },
        responses: { 202: response },
      } },
      '/reviews/{review_id}/source': { post: {
        operationId: 'uploadBirthdaySource', parameters: [reviewID],
        summary: 'Upload the original Birthday MOV retrieved by native Muse for Mac',
        description: 'Upload the actual workspace file mechanically through the saved secure connector. The service checks the source byte count and SHA-256 before allowing Ember analysis.',
        requestBody: sourceBody,
        responses: { 202: response },
      } },
      '/reviews/{review_id}/recheck-source': { post: {
        operationId: 'recheckBirthdaySource', parameters: [reviewID],
        summary: 'Recheck an older Birthday result with a timing error',
        description: 'For the older diagnostic only. Upload the same MOV for one bounded Ember retry on the same review ID. New reviews recheck automatically when needed.',
        requestBody: sourceBody,
        responses: { 202: response },
      } },
      '/reviews/{review_id}': { get: {
        operationId: 'getBirthdayReview', parameters: [reviewID],
        summary: 'Read Birthday review progress and evidence',
        description: 'Poll the same ID until complete or review, including during an automatic timing recheck. Show result.evidence.preview alongside the selected file, with result.evidence.expanded available in an inline expandable view or follow-up. Fetch getBirthdaySourceStill through the authenticated connector and display the actual JPEG inline with its source timestamp.',
        responses: { 200: response },
      } },
      '/reviews/{review_id}/source-still.jpg': { get: {
        operationId: 'getBirthdaySourceStill', parameters: [reviewID], summary: 'Retrieve the actual source still as JPEG',
        responses: { 200: { description: 'Source JPEG', content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } } },
      } },
    },
  };
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const get = request.method === 'GET';
      const post = request.method === 'POST';
      if (path.startsWith(GUEST_REVIEW_PREFIX + '/')) {
        const configured = env.MAKEROOM_PUBLIC_DEMO_TOKEN;
        const key = typeof configured === 'string' ? configured.trim() : await configured?.get?.();
        authorize(request, key);
        const token = request.headers.get('X-MakeRoom-Guest');
        if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Problem(401, 'Open the private review from MakeRoom.');
        const guest = await digest(new TextEncoder().encode(token));
        const target = path.slice(GUEST_REVIEW_PREFIX.length);
        if (isMacUploadRoute(target)) {
          return await macUploadRoute(request, env, target, { body, bill, json, noCache, Problem }, guest);
        }
        if (target === WORKSPACE_PATH || target.startsWith(WORKSPACE_PATH + '/')) {
          return await nativeStorageRoute(request, env, target, { body, json, noCache, Problem }, guest);
        }
        if (target === '/browser-review/jobs' || target.startsWith('/browser-review/jobs/')) {
          return await browserReviewRoute(request, env, target, { body, bill, json, noCache, Problem }, guest);
        }
        throw new Problem(404, 'This review action is unavailable.');
      }
      if (path === WORKSPACE_PATH || path.startsWith(WORKSPACE_PATH + '/')) {
        return await nativeStorageRoute(request, env, path, { body, json, noCache, Problem });
      }
      if (path === '/browser-review' || path.startsWith('/browser-review/')) {
        return await browserReviewRoute(request, env, path, { body, bill, json, noCache, Problem });
      }
      if (post && path === '/service/public-demo/review') {
        return await publicDemoReview(request, env, { authorize, boundedBytes, digest, bill, json, Problem });
      }
      // Direct owner-private route; the public proxy exposes no Incarta observation route.
      if (post && path === '/incarta/cameras/compare') {
        requireReady(env);
        return await compareCameras(request, env, { boundedBytes, digest, bill, requestMeta, json, Problem });
      }
      if (post && path === '/incarta/old-faithful/observations') {
        requireReady(env);
        return await observe(request, env, { boundedBytes, encode, digest, bill, requestMeta, json, Problem });
      }
      if (post && path === '/operator/video-benchmark') return await benchmarkVideo(request, env);
      if (get && path === '/') return json({ service: 'MakeRoom', milestone: 'Birthday evidence' });
      // These routes are behind the owner-only Sites gateway.
      if (get && path === '/admin') return emberAdmin(await emberCredits(env), noCache);
      if (get && path === '/admin/usage') return json(await emberCredits(env));
      if (get && path === '/health') {
        authorize(request, env.MAKEROOM_REVIEW_TOKEN);
        return json({ status: env.MODEL_API_KEY ? 'ready' : 'waiting_for_secret', model: MODEL, fixture: FIXTURE.id });
      }
      if (get && path === '/health/meta') {
        authorize(request, env.MAKEROOM_REVIEW_TOKEN);
        const meta = await requestMeta('https://api.meta.ai/v1/models', env.MODEL_API_KEY, { method: 'GET' }, 15_000);
        await meta.body?.cancel();
        return json({ meta_http_status: meta.status, inference: false });
      }
      if (get && path === '/openapi.json') {
        return json(contract(url.origin));
      }
      const fileReview = await reviewStorageFile(request, env, path, { body, boundedBytes, decode, digest, bill, requestMeta, json, authorize, Problem });
      if (fileReview) return fileReview;
      const storage = await storageRoute(request, env, path, { body, json, authorize, Problem });
      if (storage) return storage;
      if (post && path === '/reviews') {
        return await createReview(request, env, url);
      }
      const source = SOURCE_PATH.exec(path);
      if (post && source) return await acceptSource(request, env, source[1], source[2]);
      const review = REVIEW_PATH.exec(path);
      if (get && review) {
        return await readReview(env, url, review[1]);
      }
      const still = STILL_PATH.exec(path);
      if (get && still) {
        const row = await env.DB.prepare("SELECT still FROM reviews WHERE id=? AND status='complete' AND created>?")
          .bind(still[1], expiredBefore()).first();
        if (!row?.still) throw new Problem(404, 'Source still unavailable or expired.');
        return new Response(new Uint8Array(row.still), { headers: { ...noCache, 'Content-Type': 'image/jpeg' } });
      }
      if (post && path === '/media-worker/jobs/claim') {
        authorize(request, env.MAKEROOM_MEDIA_TOKEN);
        return await claim(env);
      }
      const helper = WORKER_PATH.exec(path);
      if (post && helper) {
        authorize(request, env.MAKEROOM_MEDIA_TOKEN);
        const [, id, stage] = helper;
        const payload = await body(request, 6_000_000);
        if (payload.source_sha256 !== FIXTURE.sha256 || typeof payload.lease !== 'string') {
          throw new Problem(422, 'The media worker did not verify the uploaded Birthday source.');
        }
        if (stage === 'media') return await acceptMedia(env, id, payload);
        if (stage === 'recheck') return await acceptRecheck(env, id, payload);
        if (stage === 'frame') return await acceptFrame(env, id, payload);
        await env.DB.prepare(
          "UPDATE reviews SET status='review', message='The media worker could not verify the uploaded source.', lease=NULL, source_b64=NULL WHERE id=? AND lease=? AND lease_until>?",
        ).bind(id, payload.lease, Date.now()).run();
        return json({ status: 'accepted' }, 202);
      }
      throw new Problem(404, 'MakeRoom route unavailable.');
    } catch (error) {
      return json({ error: error instanceof Problem ? error.message : 'MakeRoom service error.' },
        error instanceof Problem ? error.status : 500);
    }
  },
};
