import { browserReviewRoute } from './browser-review.js';
import { getWorkspace, workspaceReviewStatuses } from './native-storage.js';
import { supportsPreview } from './native-preview-queue.js';
import { macUploadPage } from './mac-upload-ui.js';

const UUID = '[a-f0-9-]{36}';
const ownerPath = new RegExp('^/storage-workspace/(' + UUID + ')/(handoff|preview-status)$');
const uploadPath = new RegExp('^/mac-upload/(' + UUID + ')(/jobs(?:/(' + UUID + ')(?:/(complete|analyze|parts/[1-9][0-9]?))?)?)?$');
const TICKET_TTL = 10 * 60_000;
const UPLOAD_TTL = 30 * 60_000;
const hex = data => Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0')).join('');
const hashTicket = async token => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));

export function isMacUploadRoute(path) {
  return path === '/mac-upload' || path.startsWith('/mac-upload/') || ownerPath.test(path);
}

async function createTicket(request, env, workspaceId, guest, { body, Problem, json }) {
  const inventory = await getWorkspace(env, workspaceId, Problem, guest);
  const { source_id: sourceId, approved } = await body(request, 4000);
  const ranked = Object.values(inventory.ranked).concat(Object.values(inventory.preview_ranked ?? {})).flat();
  const file = ranked.some(entry => entry.id === sourceId) && inventory.files.find(entry => entry.id === sourceId);
  if (approved !== true) throw new Problem(422, 'Approve sending this specific file for analysis first.');
  if (!file || !supportsPreview(file)) throw new Problem(422, 'Choose a supported file from this review.');
  if (file.ambiguous && !file.sha256 && !file.locations.some(location => location.path)) {
    throw new Problem(422, 'Identify the folder of the specific copy to review first.');
  }
  const now = Date.now();
  const ticketUntil = now + TICKET_TTL;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const id = crypto.randomUUID();
  await env.DB.prepare('DELETE FROM mac_upload_handoffs WHERE COALESCE(upload_until, ticket_until)<=?').bind(now).run();
  const issued = await env.DB.prepare(`
    INSERT INTO mac_upload_handoffs (id, token_hash, workspace_id, source_id, ticket_until)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(workspace_id, source_id) DO UPDATE SET id=excluded.id,
      token_hash=excluded.token_hash, ticket_until=excluded.ticket_until
    WHERE mac_upload_handoffs.uploader_hash IS NULL
    RETURNING id
  `).bind(id, await hashTicket(token), workspaceId, sourceId, ticketUntil).first();
  if (!issued) throw new Problem(409, 'The Mac upload for this file is already open.');
  return json({ path: '/mac-upload#' + token, expires_at: new Date(ticketUntil).toISOString() }, 201);
}

async function previewStatus(env, workspaceId, guest, { Problem, json }) {
  await getWorkspace(env, workspaceId, Problem, guest);
  const now = Date.now();
  const [reviews, tickets] = await Promise.all([
    workspaceReviewStatuses(env, workspaceId),
    env.DB.prepare('SELECT source_id, uploader_hash, ticket_until, upload_until FROM mac_upload_handoffs WHERE workspace_id=? AND COALESCE(upload_until, ticket_until)>?')
      .bind(workspaceId, now).all(),
  ]);
  const handoffs = tickets.results.map(row => ({
    source_id: row.source_id,
    status: row.uploader_hash ? 'waiting_for_file' : 'waiting_for_mac',
  }));
  return json({ reviews, handoffs });
}

async function redeemTicket(request, env, guest, { body, Problem, json }) {
  const { token } = await body(request, 4000);
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new Problem(404, 'This Mac upload link is unavailable.');
  const now = Date.now();
  const row = await env.DB.prepare(`
    UPDATE mac_upload_handoffs SET uploader_hash=COALESCE(uploader_hash, ?), upload_until=COALESCE(upload_until, ?)
    WHERE token_hash=? AND ((uploader_hash IS NULL AND ticket_until>?) OR (uploader_hash=? AND upload_until>?))
      AND EXISTS (SELECT 1 FROM native_storage_workspaces w WHERE w.id=mac_upload_handoffs.workspace_id AND w.guest_hash<>?)
    RETURNING id
  `).bind(guest, now + UPLOAD_TTL, await hashTicket(token), now, guest, now, guest).first();
  if (!row) throw new Problem(404, 'Open this link in the separate Mac browser. It may have expired or been used already.');
  return json({ id: row.id });
}

async function uploadAccess(env, id, guest, Problem) {
  const grant = await env.DB.prepare(`
    SELECT h.workspace_id, h.source_id, w.guest_hash
    FROM mac_upload_handoffs h JOIN native_storage_workspaces w ON w.id=h.workspace_id
    WHERE h.id=? AND h.uploader_hash=? AND h.upload_until>?
  `).bind(id, guest, Date.now()).first();
  if (!grant?.guest_hash) throw new Problem(404, 'This Mac upload session is unavailable.');
  const workspace = await getWorkspace(env, grant.workspace_id, Problem, grant.guest_hash);
  const file = workspace.files.find(entry => entry.id === grant.source_id);
  if (!file) throw new Problem(404, 'This file is unavailable.');
  return { grant, file };
}

async function delegatedReview(request, env, match, guest, context) {
  const { Problem, json, body } = context;
  const [, id, route, reviewId] = match;
  const { grant, file } = await uploadAccess(env, id, guest, Problem);
  if (!route) {
    if (request.method !== 'GET') throw new Problem(405, 'This Mac upload action is unavailable.');
    const { name, size_bytes, content_type, sha256 } = file;
    return json({ file: { id: file.id, name, size_bytes, content_type, sha256, ambiguous: file.ambiguous } });
  }
  if (reviewId) {
    const job = await env.DB.prepare('SELECT id FROM browser_reviews WHERE id=? AND workspace_id=? AND source_id=?')
      .bind(reviewId, grant.workspace_id, grant.source_id).first();
    if (!job) throw new Problem(404, 'This file review is unavailable.');
  }
  const scopedBody = route === '/jobs' ? async req => {
    const data = await body(req);
    if (file.ambiguous && !file.sha256 && !/^[a-f0-9]{64}$/.test(data?.source_sha256 ?? '')) {
      throw new Problem(422, 'Verify the selected copy in the Mac upload page before sending it.');
    }
    return { ...data, workspace_id: grant.workspace_id, source_id: grant.source_id };
  } : body;
  const response = await browserReviewRoute(request, env, '/browser-review' + route, { ...context, body: scopedBody }, grant.guest_hash);
  if (request.method === 'PUT') return response;
  const result = await response.json();
  const { id: jobId, file_id, bytes, status, part_bytes } = result;
  const message = status !== 'ready' ? result.evidence?.message : undefined;
  return json({ id: jobId, file_id, bytes, status, part_bytes, message }, response.status);
}

export async function macUploadRoute(request, env, path, context, guest) {
  const { Problem, noCache } = context;
  if (!guest) throw new Problem(404, 'Open the private Mac upload from MakeRoom.');
  const owner = ownerPath.exec(path);
  if (owner && owner[2] === 'handoff' && request.method === 'POST') return createTicket(request, env, owner[1], guest, context);
  if (owner && owner[2] === 'preview-status' && request.method === 'GET') return previewStatus(env, owner[1], guest, context);
  if (path === '/mac-upload' && request.method === 'GET') {
    return new Response(macUploadPage(), { headers: {
      ...noCache, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; worker-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    } });
  }
  if (path === '/mac-upload/redeem' && request.method === 'POST') return redeemTicket(request, env, guest, context);
  const upload = uploadPath.exec(path);
  if (upload) return delegatedReview(request, env, upload, guest, context);
  throw new Problem(405, 'This Mac upload action is unavailable.');
}
