import { cameraComparison } from './incarta-cameras.js';
import { plumeInstruction, plumeSchema } from './incarta-plume.js';
import { reserveSpend, recordSpend } from './ember-budget.js';

const instruction = [
  'Observe the supplied geyser imagery. Use only pixels. A recording can start mid-eruption or contain no eruption.',
  'Separate drifting steam from a coherent upward jet of liquid water, splashing or falling droplets. A bright tall cloud alone is insufficient.',
  'An eruption needs a sustained jet or clearly ejected water. Note weak preplay separately. The camera can pan to other geysers.',
  'For a video, give the earliest displayed frame label if visible and its video playback time in milliseconds. For a labeled contact sheet, read the printed sample labels in order.',
  'If liquid is already visible in the first sample, say so. If no clear water is visible, leave first water fields null. Do not infer the vent identity from a feed name.',
  'Give specific visual evidence for steam-only or uncertain samples as well as water. Identify the approximate ranges of each.',
].join(' ');

const nullableString = { type: ['string', 'null'] };
const schema = {
  type: 'object', additionalProperties: false,
  properties: {
    verdict: { type: 'string', enum: ['water_visible', 'steam_only_visible', 'unobservable', 'uncertain'] },
    first_water_label: nullableString, first_water_ms: { type: ['integer', 'null'] },
    water_visible_at_start: { type: ['boolean', 'null'] }, target_identifiable: { type: 'string', enum: ['yes', 'no', 'uncertain'] },
    evidence: { type: 'string' }, steam_or_uncertain_intervals: { type: 'string' },
  },
};
schema.required = Object.keys(schema.properties);

export async function observe(request, env, { boundedBytes, encode, digest, bill, requestMeta, json, Problem }) {
  if (request.headers.get('X-Incarta-Observation') !== '1') throw new Problem(400, 'Missing observation header.');
  const mode = request.headers.get('X-Incarta-Observation-Mode') || 'liquid-v1';
  if (!['liquid-v1', 'plume-v2'].includes(mode)) throw new Problem(400, 'Unknown observation mode.');
  const plume = mode === 'plume-v2';
  const type = request.headers.get('Content-Type');
  if (!['image/jpeg', 'video/mp4'].includes(type)) throw new Problem(415, 'Use a JPEG or MP4.');
  const bytes = await boundedBytes(request, 12 * 1024 * 1024);
  const jpeg = type === 'image/jpeg';
  if (jpeg ? bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 : String.fromCharCode(...bytes.slice(4, 8)) !== 'ftyp') {
    throw new Problem(422, 'Media signature does not match the declared type.');
  }
  const dataURL = 'data:' + type + ';base64,' + encode(bytes);
  const media = jpeg ? { type: 'input_image', image_url: dataURL } : { type: 'input_video', video_url: dataURL };
  const content = [{ type: 'input_text', text: plume ? plumeInstruction : instruction }, media];
  return await infer(env, { bytes, type, mode, content, schema: plume ? plumeSchema : schema },
    { digest, bill, requestMeta, json, Problem });
}

export async function compareCameras(request, env, context) {
  const { boundedBytes, Problem } = context;
  if (request.headers.get('Content-Type') !== 'application/json') throw new Problem(415, 'Use application/json.');
  const live = request.headers.get('X-Incarta-Mode') === 'public-network';
  const bytes = await boundedBytes(request, (live ? 24 : 12) * 1024 * 1024);
  const comparison = cameraComparison(bytes, Problem, live);
  return await infer(env, { bytes, type: 'application/json', mode: 'camera-comparison-v1', ...comparison }, context);
}

async function infer(env, { bytes, type, mode, content, schema }, { digest, bill, requestMeta, json, Problem }) {
  const key = 'incarta:' + crypto.randomUUID();
  if (!await reserveSpend(env, key)) throw new Problem(429, 'Project budget limit reached.');
  const started = Date.now();
  const upstream = await requestMeta('https://api.meta.ai/v1/responses', env.MODEL_API_KEY, {
    method: 'POST', body: JSON.stringify({ model: 'muse-ember-1.0', store: false,
      input: [{ role: 'user', content }],
      reasoning: { effort: 'low' }, max_output_tokens: 1800,
      text: { format: { type: 'json_schema', name: 'incarta_observation', strict: true, schema } },
    }),
  });
  if (!upstream.ok) {
    if (upstream.status < 500) await env.DB.prepare('DELETE FROM ember_spend WHERE review_id=? AND confirmed=0').bind(key).run();
    throw new Problem(502, 'Meta Model API returned HTTP ' + upstream.status + '.');
  }
  const data = await upstream.json();
  const cost = bill(data.usage);
  await recordSpend(env, key, { estimated_cost_microdollars: cost });
  const raw = (data.output || []).flatMap(item => item.content || []).filter(part => part.type === 'output_text').map(part => part.text).join('');
  let observation = null;
  try { observation = JSON.parse(raw); } catch { /* Incomplete outputs still incur token usage. */ }
  return json({ id: key, observation_mode: mode, model: data.model || 'muse-ember-1.0', response_id: data.id, status: data.status,
    observation, input_sha256: await digest(bytes), input_bytes: bytes.length, media_type: type,
    usage: data.usage, estimated_cost_microdollars: cost, latency_ms: Date.now() - started });
}
