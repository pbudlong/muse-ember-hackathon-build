const ranked = [...assets.storage.files].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
const fixture = ranked.find(file => file.file_id === 'synthetic-birthday-8b6d162c803d8e0b');
const reviewPath = '/api/demo/review';
const GUEST_COOKIE = '__Host-makeroom-review';
const WORKSPACE = '/storage-workspace';
const REVIEW_ENTRY = '/start-review';
const PRIVATE_ACTION = /^(?:\/storage-workspace(?:\/(?:intake|assets\/(?:preview|pdf-worker)\.js|[a-f0-9-]{36}))?\/?|\/browser-review\/jobs(?:\/[a-f0-9-]{36}(?:\/(?:complete|analyze|parts\/[1-9][0-9]?))?)?)$/;
const MAC_UPLOAD_ACTION = /^(?:\/storage-workspace\/[a-f0-9-]{36}\/(?:handoff|preview-status)|\/mac-upload(?:\/(?:redeem|[a-f0-9-]{36}(?:\/jobs(?:\/[a-f0-9-]{36}(?:\/(?:complete|analyze|parts\/[1-9][0-9]?))?)?)?))?)$/;
const info = {
  file_id: fixture.file_id, name: fixture.name, bytes: fixture.bytes, sha256: fixture.sha256,
  video_path: fixture.asset_path, review_path: reviewPath,
  review_method: 'POST', review_content_type: 'video/mp4', analysis_mode: 'live_review',
};
const storageOverview = {
  source: assets.storage.source,
  volumes: assets.storage.volumes,
  files: ranked.map(({ file_id, name, bytes, kind, locations, folder, date }) => ({
    file_id, name, bytes, kind, locations, folder, date, review_path: '/api/storage/review/' + file_id,
  })),
};
const storagePage = assets.storageMarkup.replace('<!--STORAGE_SNAPSHOT-->',
  JSON.stringify(storageOverview).replaceAll('<', '\\u003c'));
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

async function privateWorkspace(request, env, pathname, origin) {
  const entry = request.method === 'GET' && (pathname === WORKSPACE || pathname === WORKSPACE + '/' || pathname === '/mac-upload');
  const caller = request.headers.get('Origin');
  if (request.method !== 'GET' && caller && caller !== origin) {
    return json({ error: 'Open the review in MakeRoom.' }, 403);
  }
  let token = (request.headers.get('Cookie') || '').split(';').map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(GUEST_COOKIE + '='))?.slice(GUEST_COOKIE.length + 1);
  const newSession = typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token);
  if (newSession && !entry) return json({ error: 'Open MakeRoom to start a private review.' }, 401);
  if (newSession) token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  const [key, siteToken, privateOrigin] = await Promise.all([
    secret(env.MAKEROOM_PUBLIC_DEMO_TOKEN), secret(env.MAKEROOM_PRIVATE_SITE_TOKEN), secret(env.MAKEROOM_PRIVATE_ORIGIN),
  ]);
  if (!key || !siteToken || !privateOrigin) return json({ error: 'Private reviews are temporarily unavailable.' }, 503);
  const headers = {
    Authorization: 'Bearer ' + key, 'OAI-Sites-Authorization': 'Bearer ' + siteToken, 'X-MakeRoom-Guest': token,
  };
  const type = request.headers.get('Content-Type');
  if (type) headers['Content-Type'] = type;
  let body = request.body;
  let completePart;
  if (request.method === 'PUT') {
    const length = Number(request.headers.get('Content-Length'));
    if (!body || !Number.isSafeInteger(length) || length < 1 || length > 24 * 1024 ** 2) {
      return json({ error: 'The upload part size could not be verified.' }, 422);
    }
    const stream = new FixedLengthStream(length);
    completePart = body.pipeTo(stream.writable).catch(() => false);
    body = stream.readable;
  }
  try {
    const url = new URL('/service/guest-review' + pathname, privateOrigin);
    if (entry && new URL(request.url).searchParams.get('diagnostic') === 'fixtures') {
      url.searchParams.set('diagnostic', 'fixtures');
    }
    if (url.protocol !== 'https:') return json({ error: 'Private reviews are temporarily unavailable.' }, 503);
    const upstream = await fetch(url, { method: request.method, headers, body, redirect: 'manual' });
    if (upstream.ok && (await completePart) === false) return json({ error: 'The upload part did not finish.' }, 422);
    if ((upstream.status >= 300 && upstream.status < 400) || [401, 403].includes(upstream.status)) {
      await upstream.body?.cancel();
      return json({ error: 'The private review service could not be reached.' }, 502);
    }
    const safe = new Headers({ 'Cache-Control': 'private, no-store', 'Vary': 'Cookie' });
    for (const name of ['Content-Type', 'Content-Security-Policy', 'X-Content-Type-Options', 'Referrer-Policy']) {
      const value = upstream.headers.get(name);
      if (value) safe.set(name, value);
    }
    if (newSession && upstream.ok) {
      safe.set('Set-Cookie', GUEST_COOKIE + '=' + token + '; Path=/; Max-Age=7200; Secure; HttpOnly; SameSite=Strict');
    }
    return new Response(upstream.body, { status: upstream.status, headers: safe });
  } catch {
    return json({ error: 'The private review service could not be reached.' }, 502);
  }
}

async function liveEvidence(input, file, env) {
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
        'Content-Type': file.content_type, Authorization: 'Bearer ' + key,
        'OAI-Sites-Authorization': 'Bearer ' + siteToken,
        'X-MakeRoom-Fixture': file.file_id,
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
    if (evidence.input_sha256 !== file.sha256 || evidence.files_api_bytes !== file.bytes || !evidence.response_id) {
      return { error: 'The live result could not be verified against the synthetic upload.', status: 502 };
    }
    return { evidence };
  } catch (error) {
    const timedOut = ['TimeoutError', 'AbortError'].includes(error?.name);
    return { error: timedOut ? 'The live review timed out.' : 'The live review service could not be reached.', status: 502 };
  }
}

const decode = base64 => Uint8Array.from(atob(base64), value => value.charCodeAt(0));

async function reviewFile(input, file, env) {
  const { evidence, error, status } = await liveEvidence(input, file, env);
  if (!evidence) return json({ error }, status);
  const timeline = evidence.timeline;
  const center = timeline ? (timeline.start_ms + timeline.end_ms) / 2 : file.frames[0].time_ms;
  const frame = file.frames.reduce((closest, candidate) =>
    Math.abs(candidate.time_ms - center) < Math.abs(closest.time_ms - center) ? candidate : closest);
  const inSpeechRange = timeline ? frame.time_ms >= timeline.start_ms && frame.time_ms <= timeline.end_ms : null;
  const transferId = crypto.randomUUID();
  console.info('Sample storage review complete', {
    review_id: transferId, model_response_id: evidence.response_id, elapsed_ms: evidence.elapsed_ms,
  });
  const { summary, keep_reason, quote, scope_label } = evidence;
  return json({
    transfer_id: transferId, status: 'ready', upload_verified: true,
    name: file.name, file_id: file.file_id, bytes: input.byteLength, sha256: file.sha256,
    analysis_mode: 'live_review',
    evidence: {
      summary, keep_reason, quote, timeline, scope_label,
      still_path: '/fixtures/' + frame.asset, still_time_ms: frame.time_ms, still_in_speech_range: inSpeechRange,
    },
  });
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
  return reviewFile(input, fixture, env);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { origin } = url;
    const pathname = url.pathname === REVIEW_ENTRY ? WORKSPACE : url.pathname;
    if (PRIVATE_ACTION.test(pathname) || MAC_UPLOAD_ACTION.test(pathname)) return privateWorkspace(request, env, pathname, origin);
    if (request.method === 'POST' && pathname === reviewPath) return review(request, env);
    if (request.method === 'POST' && pathname.startsWith('/api/storage/review/')) {
      const caller = request.headers.get('Origin');
      if (caller && caller !== origin) return json({ error: 'Open the review in MakeRoom.' }, 403);
      const file = ranked.find(candidate => '/api/storage/review/' + candidate.file_id === pathname);
      if (!file) return json({ error: 'This file is unavailable in the sample workspace.' }, 404);
      return reviewFile(decode(assets.media[file.asset_path].base64), file, env);
    }
    if (request.method !== 'GET') return json({ error: 'Method unavailable.' }, 405);
    const noStore = { 'Cache-Control': 'no-store' };
    if (pathname === '/') return reply(assets.homeMarkup, 'text/html; charset=utf-8', noStore);
    if (pathname === '/browser-review') return reply(storagePage, 'text/html; charset=utf-8', noStore);
    if (pathname === '/sample-review') return reply(assets.markup, 'text/html; charset=utf-8', noStore);
    if (pathname === '/storage.js') return reply(assets.storageScript, 'text/javascript; charset=utf-8', noStore);
    if (pathname === '/demo.js' || pathname === '/live-demo.js') {
      return reply(assets.browserScript, 'text/javascript; charset=utf-8', { 'Cache-Control': 'no-store' });
    }
    if (pathname === '/demo.css') return reply(assets.stylesheet, 'text/css; charset=utf-8');
    if (Object.hasOwn(assets.media, pathname)) {
      const { base64, type } = assets.media[pathname];
      return reply(decode(base64), type);
    }
    if (pathname === '/api/demo') return json(info);
    if (pathname === '/api/storage' || pathname === '/storage.json') return json(storageOverview);
    return json({ error: 'Demo route unavailable.' }, 404);
  },
};
