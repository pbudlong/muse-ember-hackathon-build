const { fixture } = assets;
const videoPath = '/fixtures/synthetic-birthday.mp4';
const stillPath = '/fixtures/birthday-2s.jpg';
const reviewPath = '/api/demo/review';
const info = {
  file_id: fixture.file_id, name: fixture.name, bytes: fixture.bytes, sha256: fixture.sha256,
  video_path: videoPath, review_path: reviewPath,
  review_method: 'POST', review_content_type: 'video/mp4', analysis_mode: 'saved_ember_result',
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

async function review(request) {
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
  return json({
    transfer_id: crypto.randomUUID(), status: 'ready', upload_verified: true,
    name: fixture.name, file_id: fixture.file_id, bytes: position, sha256: hash,
    analysis_mode: 'saved_ember_result',
    evidence: { ...fixture.evidence, still_path: stillPath, still_time_ms: 2000 },
  });
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method === 'POST' && pathname === reviewPath) return review(request);
    if (request.method !== 'GET') return json({ error: 'Method unavailable.' }, 405);
    if (pathname === '/' || pathname === '/browser-review') return reply(assets.markup, 'text/html; charset=utf-8');
    if (pathname === '/demo.js') return reply(assets.browserScript, 'text/javascript; charset=utf-8');
    if (pathname === '/demo.css') return reply(assets.stylesheet, 'text/css; charset=utf-8');
    if (pathname === videoPath) return reply(Uint8Array.from(atob(assets.video), value => value.charCodeAt(0)), 'video/mp4');
    if (pathname === stillPath) return reply(Uint8Array.from(atob(assets.still), value => value.charCodeAt(0)), 'image/jpeg');
    if (pathname === '/api/demo') return json(info);
    return json({ error: 'Demo route unavailable.' }, 404);
  },
};
