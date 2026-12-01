import { storagePage } from './native-storage-ui.js';

export const WORKSPACE_PATH = '/storage-workspace';
const LIFETIME = 2 * 60 * 60_000;
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SOURCE_ID = /^[\w.-]{1,128}$/;
const destinations = ['mac', 'icloud'];
const sources = { mac: ['Mac folders'], icloud: ['iCloud Drive', 'Photos', 'Messages', 'Backups'] };
const types = { mp4: 'video/mp4', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

const text = (value, limit) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, limit) : '';
const bytes = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;
const freshAfter = () => Date.now() - LIFETIME;

export const inventoryExample = {
  storage: {
    mac: { apple: { used_bytes: 100000000000, capacity_bytes: 250000000000, observed_at: '<current ISO timestamp>' },
      accounted_bytes: null, coverage: [{ source: 'Mac folders', status: 'partial', note: 'Approved folders only.' }] },
    icloud: { apple: null, accounted_bytes: null,
      coverage: [{ source: 'iCloud Drive', status: 'partial', note: 'Accessible folders only.' }] },
  },
  files: [{ id: 'unique-file-id', name: 'Example.mp4', size_bytes: 1000000, modified_at: '<ISO timestamp or null>',
    locations: [{ volume: 'mac', path: 'Movies', occupied_bytes: null }], sha256: null }],
};

function normalizeStorage(storage) {
  return Object.fromEntries(destinations.map(volume => {
    const input = object(storage?.[volume]) ? storage[volume] : {};
    const reading = input.apple;
    const used = bytes(reading?.used_bytes), max = bytes(reading?.capacity_bytes);
    const observed = timestamp(reading?.observed_at);
    const measured = Boolean(observed && used !== null && max > 0 && used <= max);
    const fresh = measured && Date.parse(observed) >= freshAfter() && Date.parse(observed) <= Date.now() + 60_000;
    const supplied = new Map(Array.isArray(input.coverage) ? input.coverage.filter(object).map(x => [x.source, x]) : []);
    return [volume, {
      apple: fresh ? { used_bytes: used, capacity_bytes: max, observed_at: observed } : null,
      apple_status: fresh ? 'current' : measured ? 'stale' : 'pending',
      apple_observed_at: measured ? observed : null,
      accounted_bytes: bytes(input.accounted_bytes),
      coverage: sources[volume].map(source => {
        const item = supplied.get(source);
        const status = ['measured', 'partial', 'unavailable'].includes(item?.status) ? item.status : 'pending';
        return { source, status, note: text(item?.note, 220) };
      }),
    }];
  }));
}

export function normalizeInventory(input, Problem) {
  if (!object(input.storage) || !Array.isArray(input.files) || input.files.length > 100) {
    throw new Problem(422, 'Provide Mac and iCloud storage information and up to 100 ranked file candidates.');
  }
  const ids = new Set();
  const sizesByName = new Map();
  const files = input.files.map(item => {
    const id = text(item?.id, 129), name = text(item?.name, 220), size = bytes(item?.size_bytes);
    if (!SOURCE_ID.test(id) || ids.has(id) || !name || size === null || !Array.isArray(item.locations)) {
      throw new Problem(422, 'Each file needs a unique ID, a filename, a size, and at least one storage location.');
    }
    ids.add(id);
    const locations = destinations.flatMap(volume => {
      const found = item.locations.find(location => location?.volume === volume);
      return found ? [{ volume, path: text(found.path, 500), occupied_bytes: bytes(found.occupied_bytes) }] : [];
    });
    if (!locations.length) throw new Problem(422, 'Each file must belong to Your Mac or iCloud.');
    const group = JSON.stringify([name, size]);
    sizesByName.set(group, (sizesByName.get(group) || 0) + 1);
    const sha = typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(item.sha256)
      ? item.sha256.toLowerCase() : null;
    return {
      id, name, size_bytes: size, locations, sha256: sha,
      content_type: types[name.split('.').at(-1).toLowerCase()] ?? null,
      created_at: timestamp(item.created_at), modified_at: timestamp(item.modified_at),
    };
  });
  const ranked = Object.fromEntries(destinations.map(volume => [volume, files.flatMap(file => {
    const location = file.locations.find(item => item.volume === volume);
    return location ? [{ id: file.id, occupied_bytes: location.occupied_bytes, size_bytes: file.size_bytes }] : [];
  }).sort((a, b) => (b.occupied_bytes ?? b.size_bytes) - (a.occupied_bytes ?? a.size_bytes)
    || Number(a.occupied_bytes === null) - Number(b.occupied_bytes === null)
    || a.id.localeCompare(b.id)).slice(0, 10)]));
  for (const file of files) {
    file.needs_digest = sizesByName.get(JSON.stringify([file.name, file.size_bytes])) > 1 && !file.sha256;
  }
  return { storage: normalizeStorage(input.storage), files, ranked };
}

export async function getWorkspace(env, id, Problem, guest = null) {
  const row = typeof id === 'string' && ID.test(id)
    ? await env.DB.prepare('SELECT inventory FROM native_storage_workspaces WHERE id=? AND created>? AND guest_hash IS ?')
      .bind(id, freshAfter(), guest).first()
    : null;
  if (!row) throw new Problem(404, 'This storage review has expired or is unavailable.');
  return JSON.parse(row.inventory);
}

export async function workspaceUploadSource(env, workspaceId, sourceId, name, size, type, Problem, guest) {
  const inventory = await getWorkspace(env, workspaceId, Problem, guest);
  const listed = Object.values(inventory.ranked).some(entries => entries.some(item => item.id === sourceId));
  const file = listed && inventory.files.find(item => item.id === sourceId);
  if (!file || file.name !== name || file.size_bytes !== size || file.content_type !== type || file.needs_digest) {
    throw new Problem(422, 'Choose the exact ranked file or leave its preview unavailable.');
  }
  return file;
}

export async function nativeStorageRoute(request, env, path, { body, json, noCache, Problem }, guest = null) {
  const suffix = path.slice(WORKSPACE_PATH.length);
  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && origin !== new URL(request.url).origin) {
    throw new Problem(403, 'Open the private review in MakeRoom.');
  }
  if (request.method === 'POST' && suffix === '/intake') {
    const inventory = normalizeInventory(await body(request, 256 * 1024), Problem);
    const id = crypto.randomUUID();
    await env.DB.prepare('DELETE FROM native_storage_workspaces WHERE created<=?').bind(freshAfter()).run();
    await env.DB.prepare('INSERT INTO native_storage_workspaces (id, created, inventory, guest_hash) VALUES (?, ?, ?, ?)')
      .bind(id, Date.now(), JSON.stringify(inventory), guest).run();
    return json({ id, path: WORKSPACE_PATH + '/' + id }, 201);
  }
  if (request.method !== 'GET') throw new Problem(405, 'This storage action is unavailable.');
  if (suffix === '/intake') return json(inventoryExample);
  const headers = {
    ...noCache, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob:; media-src blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  };
  if (!suffix || suffix === '/') return new Response(storagePage({ example: inventoryExample }), { headers });
  const id = suffix.slice(1);
  const inventory = await getWorkspace(env, id, Problem, guest);
  const { results } = await env.DB.prepare('SELECT id, source_id, status, result FROM browser_reviews WHERE workspace_id=? AND created>?')
    .bind(id, freshAfter()).all();
  const reviews = results.map(row => {
    let evidence = null;
    if (row.status === 'ready' && row.result) {
      const { summary, keep_reason, quote, timeline, page, coverage_note } = JSON.parse(row.result);
      evidence = { summary, keep_reason, quote, timeline, page, coverage_note };
    }
    return { id: row.id, source_id: row.source_id, status: row.status, evidence };
  });
  return new Response(storagePage({ id, inventory, reviews }), { headers });
}
