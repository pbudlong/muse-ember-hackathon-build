const { fixture } = assets;
const videoPath = '/fixtures/synthetic-birthday.mp4';
const frames = [
  { path: '/fixtures/birthday-2s.jpg', time: 2000, asset: 'still' },
  { path: '/fixtures/birthday-8s.jpg', time: 8458, asset: 'middleStill' },
  { path: '/fixtures/birthday-10s.jpg', time: 10083, asset: 'laterStill' },
];
const reviewPath = '/api/demo/review';
const info = {
  file_id: fixture.file_id, name: fixture.name, bytes: fixture.bytes, sha256: fixture.sha256,
  video_path: videoPath, review_path: reviewPath,
  review_method: 'POST', review_content_type: 'video/mp4', analysis_mode: 'live_review',
};
const protect = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function reply(content, type, extra = {}, status = 200) {
  return new Response(content, { status, headers: { ...protect, 'Content-Type': type, ...extra } });
}

function json(body, status) {
  return reply(JSON.stringify(body), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' }, status);
}

const secret = async value => typeof value === 'string' ? value.trim() : await value?.get?.();

async function liveEvidence(input, env) {
  const [key, siteToken, origin] = await Promise.all([
    secret(env.MAKEROOM_PUBLIC_DEMO_TOKEN), secret(env.MAKEROOM_PRIVATE_SITE_TOKEN), secret(env.MAKEROOM_PRIVATE_ORIGIN),
  ]);
  if (!key || !siteToken || !origin) return { error: 'Live reviews are temporarily unavailable.', status: 503 };
  try {
    const url = new URL('/service/public-demo/review', origin);
    if (url.protocol !== 'https:') return { error: 'Live reviews are temporarily unavailable.', status: 503 };
    const response = await fetch(url, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(45_000), body: input,
      headers: {
        'Content-Type': 'video/mp4', Authorization: 'Bearer ' + key,
        'OAI-Sites-Authorization': 'Bearer ' + siteToken,
      },
    });
    if (response.status === 429) return { error: 'The demo has reached its live review limit.', status: 429 };
    if (!response.ok) {
      const type = response.headers.get('Content-Type') || '';
      const providerCode = type.includes('text/plain') ? (await response.text()).match(/error code: (\d{4,5})/i)?.[1] : null;
      const detail = response.status + (providerCode ? '/' + providerCode : '');
      return { error: 'The live review service returned HTTP ' + detail + '.', status: 502 };
    }
    const evidence = await response.json();
    if (evidence.input_sha256 !== fixture.sha256 || evidence.files_api_bytes !== fixture.bytes || !evidence.response_id) {
      return { error: 'The live result could not be verified against the synthetic upload.', status: 502 };
    }
    return { evidence };
  } catch (error) {
    const timedOut = ['TimeoutError', 'AbortError'].includes(error?.name);
    return { error: timedOut ? 'The live review timed out.' : 'The live review service could not be reached.', status: 502 };
  }
}

async function review(request, env) {
  const expected = fixture.bytes;
  const type = request.headers.get('Content-Type');
  const length = request.headers.get('Content-Length');
  if (!request.body || (length !== null && Number(length) !== expected)
      || !['video/mp4', 'application/octet-stream'].includes(type)) {
    return json({ error: 'Send the exact synthetic demo MP4 as the request body.' }, 422);
  }
  const reader = request.body.getReader();
  const input = new Uint8Array(expected);
  let position = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (position + value.byteLength > expected) {
        await reader.cancel();
        return json({ error: 'The upload exceeds the synthetic fixture’s size.' }, 413);
      }
      input.set(value, position);
      position += value.byteLength;
    }
  } catch {
    return json({ error: 'The synthetic upload did not finish.' }, 400);
  } finally {
    reader.releaseLock();
  }
  const digest = await crypto.subtle.digest('SHA-256', input);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (position !== expected || hash !== fixture.sha256) {
    return json({ error: 'The upload did not match the synthetic fixture.' }, 422);
  }
  const { evidence, error, status } = await liveEvidence(input, env);
  if (!evidence) return json({ error }, status);
  const timeline = evidence.timeline;
  const center = timeline ? (timeline.start_ms + timeline.end_ms) / 2 : frames[0].time;
  const frame = frames.reduce((closest, candidate) =>
    Math.abs(candidate.time - center) < Math.abs(closest.time - center) ? candidate : closest);
  const inSpeechRange = timeline ? frame.time >= timeline.start_ms && frame.time <= timeline.end_ms : null;
  const transferId = crypto.randomUUID();
  console.info('Public demo review complete', {
    review_id: transferId, model_response_id: evidence.response_id, elapsed_ms: evidence.elapsed_ms,
  });
  const { summary, keep_reason, quote, scope_label } = evidence;
  return json({
    transfer_id: transferId, status: 'ready', upload_verified: true,
    name: fixture.name, file_id: fixture.file_id, bytes: position, sha256: hash,
    analysis_mode: 'live_review',
    evidence: {
      summary, keep_reason, quote, timeline, scope_label,
      still_path: frame.path, still_time_ms: frame.time, still_in_speech_range: inSpeechRange,
    },
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'POST' && pathname === reviewPath) return review(request, env);
    if (request.method !== 'GET') return json({ error: 'Method unavailable.' }, 405);
    if (pathname === '/' || pathname === '/browser-review') return reply(assets.markup, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
    if (pathname === '/demo.js' || pathname === '/live-demo.js') {
      return reply(assets.browserScript, 'text/javascript; charset=utf-8', { 'Cache-Control': 'no-store' });
    }
    if (pathname === '/demo.css') return reply(assets.stylesheet, 'text/css; charset=utf-8');
    if (pathname === videoPath) return reply(Uint8Array.from(atob(assets.video), value => value.charCodeAt(0)), 'video/mp4');
    const frame = frames.find(candidate => candidate.path === pathname);
    if (frame) return reply(Uint8Array.from(atob(assets[frame.asset]), value => value.charCodeAt(0)), 'image/jpeg');
    if (pathname === '/api/demo') return json(info);
    return json({ error: 'Demo route unavailable.' }, 404);
  },
};
