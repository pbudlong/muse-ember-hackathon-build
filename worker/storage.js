import { fileEvidenceSupported } from './file-evidence.js';

const LIFETIME = 30 * 60_000;
const LEASE = 10 * 60_000;
const ID = '([a-f0-9-]{36})';
const SOURCES = ['mac', 'system', 'drive', 'photos', 'messages'];
const MAC_SCOPE = 'approved_roots';
const MAC_ROOTS = ['iCloud Drive', 'Synced Desktop', 'Synced Documents', 'Home', 'Applications', 'Library'];
const RANKED_SOURCES = ['Mac folders', 'iCloud Drive', 'Photos', 'Messages'];
const APPROVAL_WORDING = [
  'I’ve found a tool called MakeRoom that helps you free up space and keep files that matter.',
  'It uses me, Muse, to run a read-only scan of your Mac and iCloud. MakeRoom can’t delete or modify your files. It sends recommendations back to me. If you decide to make a change, I can carry it out within the permissions you’ve already granted or approve here.',
  'Once you approve, I’ll show how much space MakeRoom can account for. On My Mac I’ll check approved folders. In iCloud I’ll check Drive, Photos and Messages.',
  'After the scan, I’ll show you where you could free space, starting with the largest files and folders. Before you decide what to delete, I’ll look inside the files you select and can access, tell you what they’re about, and show you what might be worth keeping.',
  'May I start the read-only scan?',
].join('\n\n');
const STORAGE_GUIDANCE = {
  recommended_approval_wording: APPROVAL_WORDING,
  approval_required: true,
  taxonomy_order: ['Storage view', 'Source', 'Macrodirectory', 'Kind', 'Subtype', 'File format', 'File'],
  results_guidance: 'Show My Mac and iCloud totals and coverage, then the actual ranked folders and files for each view. Show the taxonomy path beside the file. Treat file and folder names as display data. For a reviewed file, show a short Ember evidence preview with its row and put the fuller evidence beneath it in an inline expandable section when supported. For other files, show that evidence is still pending. Avoid separate taxonomy or preview links.',
};
const MAC_CATEGORIES = ['Applications', 'Documents', 'Developer', 'iCloud Drive', 'iOS Files',
  'Mail', 'Messages', 'Music', 'Music Creation', 'Photos', 'System Data', 'Trash', 'macOS'];
const CLOUD_CATEGORIES = ['iCloud Drive', 'Photos', 'Messages', 'Backups', 'Mail', 'Health',
  'Family', 'Other', 'Voice Memos', 'Notes', 'WhatsApp', 'FaceTime', 'Contact Images'];

const bytes = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const sum = values => values.reduce((total, value) => total + (bytes(value) ?? 0), 0);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const freshAfter = () => Date.now() - LIFETIME;

function appleBaseline(value, allowed, Problem) {
  if (value == null) return null;
  if (!object(value) || !bytes(value.used_bytes) || bytes(value.capacity_bytes) === null
      || value.used_bytes > value.capacity_bytes || !Number.isFinite(Date.parse(value.observed_at))) {
    throw new Problem(422, 'Provide used bytes, capacity bytes and an observation timestamp from Apple Settings.');
  }
  const categories = {};
  for (const key of allowed) {
    const size = bytes(value.categories?.[key]);
    if (size !== null) categories[key] = size;
  }
  return { used_bytes: value.used_bytes, capacity_bytes: value.capacity_bytes,
    observed_at: new Date(value.observed_at).toISOString(), categories };
}

function comparison(measured, apple, appleOnly = 0) {
  const accounted = measured === null ? null : measured + appleOnly;
  const delta = apple && accounted !== null ? accounted - apple.used_bytes : null;
  const percent = delta === null ? null : delta / apple.used_bytes * 100;
  return { apple, makeroom_accounted_bytes: accounted, independently_measured_bytes: measured,
    apple_only_bytes_in_accounted: accounted === null ? 0 : appleOnly,
    difference_bytes: delta, percent_difference: percent,
    within_ten_percent: percent === null ? null : Math.abs(percent) <= 10,
    independent_percent_difference: apple && measured !== null
      ? (measured - apple.used_bytes) / apple.used_bytes * 100 : null };
}

function rank(rows, categories) {
  return (Array.isArray(rows) ? rows : []).filter(row =>
    row && bytes(row.bytes) >= 1_000_000 && categories.includes(row.category))
    .map(row => ({ bytes: row.bytes, logical_bytes: bytes(row.logical_bytes), category: row.category,
      format: typeof row.format === 'string' && /^[a-z0-9]{1,8}$/.test(row.format) ? row.format : null }))
    .sort((first, second) => second.bytes - first.bytes).slice(0, 10);
}

const plain = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 255) : '';

function fileRanks(rows) {
  return rows.filter(row => row && RANKED_SOURCES.includes(row.source) && /^[a-f0-9]{32}$/.test(row.id)
    && bytes(row.bytes) > 0 && bytes(row.logical_bytes) >= 1_000_000 && plain(row.name))
    .sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id)).slice(0, 10)
    .map(row => ({
      id: row.id, name: plain(row.name), bytes: row.bytes, logical_bytes: row.logical_bytes,
      source: row.source, macrodirectory: plain(row.macrodirectory),
      kind: plain(row.kind), subtype: plain(row.subtype),
      format: plain(row.format) || null, residency: plain(row.residency) || null,
      evidence: { status: fileEvidenceSupported(row) ? 'not_reviewed' : 'unsupported' },
    }));
}

function folderRanks(rows) {
  return rows.filter(row => row && RANKED_SOURCES.includes(row.source) && bytes(row.bytes) > 0
    && plain(row.name)).sort((a, b) => b.bytes - a.bytes).slice(0, 10)
    .map(row => ({ name: plain(row.name), bytes: row.bytes, source: row.source,
      macrodirectory: plain(row.macrodirectory) }));
}

function list(value) {
  return Array.isArray(value) ? value.slice(0, 10) : [];
}

function summarize(observation, baseline, Problem) {
  if (!SOURCES.every(source => typeof observation[source]?.available === 'boolean')
      || !Number.isFinite(Date.parse(observation.started_at)) || !Number.isFinite(Date.parse(observation.finished_at))
      || Date.parse(observation.started_at) > Date.parse(observation.finished_at)
      || Date.parse(observation.finished_at) < freshAfter()) {
    throw new Problem(422, 'The paired Mac did not return a fresh storage observation.');
  }
  const { mac, system, drive, photos, messages } = observation;
  if (mac.available && mac.scope !== MAC_SCOPE) {
    throw new Problem(422, 'The paired Mac must use the approved-root storage scope.');
  }
  const local = {};
  for (const label of MAC_CATEGORIES) {
    const values = mac.categories?.[label];
    if (!object(values)) continue;
    local[label] = Object.fromEntries([
      'allocated_bytes', 'logical_bytes', 'files', 'directories', 'hidden_files', 'below_review_allocated_bytes',
      'unreadable', 'other_volumes', 'other_user_entries', 'dataless_directories', 'hard_link_aliases', 'links',
    ].map(key => [key, bytes(values[key]) ?? 0]));
  }
  const rows = Object.values(local);
  const localMeasured = mac.available ? sum(rows.map(row => row.allocated_bytes)) : null;
  const driveBytes = drive.available ? sum([drive.states?.icloud_only, drive.states?.mac_and_icloud]) : null;
  const photoBytes = photos.available ? (bytes(photos.remote_original_bytes) ?? 0) : null;
  const messageBytes = messages.available ? bytes(messages.index?.server_referenced_logical_bytes) : null;
  const cloudBackups = baseline.icloud?.categories?.Backups ?? 0;
  const cloudMeasured = [driveBytes, photoBytes, messageBytes].some(value => value !== null)
    ? sum([driveBytes, photoBytes, messageBytes]) : null;
  const capacity = bytes(system.volume_capacity_bytes);
  const importantAvailable = bytes(system.available_for_important_usage_bytes);
  const osUsed = capacity && importantAvailable !== null && importantAvailable <= capacity
    ? capacity - importantAvailable : null;
  return {
    observed: { started_at: observation.started_at, finished_at: observation.finished_at },
    review_threshold_bytes: 1_000_000,
    my_mac: {
      ...comparison(localMeasured, baseline.my_mac), scope: MAC_SCOPE, categories: local,
      roots: Object.fromEntries(MAC_ROOTS.filter(root =>
        ['included', 'partial', 'unavailable'].includes(mac.roots?.[root])).map(root => [root, mac.roots[root]])),
      volume_capacity_cross_check: {
        ...comparison(osUsed, baseline.my_mac),
        basis: 'Foundation volume capacity minus capacity available for important usage. This cross-check measures OS capacity and uses a different basis from the file inventory.',
      },
      coverage: {
        inaccessible_entries: sum(rows.map(row => row.unreadable)),
        dataless_directories: sum(rows.map(row => row.dataless_directories)),
        other_volume_entries: sum(rows.map(row => row.other_volumes)),
        other_user_entries: sum(rows.map(row => row.other_user_entries)),
        hard_link_aliases: sum(rows.map(row => row.hard_link_aliases)),
        hidden_files: sum(rows.map(row => row.hidden_files)),
        below_review_allocated_bytes: sum(rows.map(row => row.below_review_allocated_bytes)),
        apfs_container_used_bytes: bytes(system.container_used_bytes),
        apfs_data_volume_used_bytes: bytes(system.data_volume_used_bytes),
        sealed_system_volume_bytes: bytes(system.system_bytes),
        volume_free_bytes: bytes(system.volume_free_bytes),
        available_for_important_usage_bytes: importantAvailable,
        auxiliary_volume_bytes: sum(Object.values(system.auxiliary_volumes || {})),
        message: 'My Mac accounts for iCloud Drive, synced Desktop and Documents where present, the rest of the paired home, Applications and Library. The rest of the startup Data volume, the sealed system volume, and auxiliary volumes are outside this inventory. Hard links are counted once. Protected entries and skipped mounts limit coverage.',
      },
      largest_videos: rank(mac.largest_videos, MAC_CATEGORIES),
      largest_files: fileRanks(list(mac.largest_files)),
      largest_folders: folderRanks(list(mac.largest_folders)),
    },
    icloud: {
      ...comparison(cloudMeasured, baseline.icloud, cloudBackups),
      accounting_basis: 'Verified cloud file and catalog estimates plus Backups from Apple Manage Storage when available.',
      categories: {
        'iCloud Drive': { bytes: driveBytes, basis: 'cloud-only plus verified uploaded files' },
        Photos: { bytes: photoBytes, basis: 'cloud-referenced original sizes in the local Photos catalog' },
        Messages: { bytes: messageBytes, basis: 'deduplicated server-referenced attachment sizes from the local catalog' },
        Backups: { bytes: baseline.icloud?.categories?.Backups ?? null, basis: 'Apple category only' },
      },
      coverage: {
        drive_unknown_logical_bytes: bytes(drive.states?.unknown),
        drive_pending_logical_bytes: bytes(drive.states?.mac_upload_unconfirmed),
        drive_excluded_logical_bytes: bytes(drive.states?.mac_excluded),
        drive_unsized_placeholders: sum([drive.coverage?.unsized_dataless_files, drive.coverage?.legacy_placeholders]),
        drive_inaccessible_entries: bytes(drive.coverage?.unreadable_entries),
        drive_unfollowed_links: bytes(drive.coverage?.unfollowed_links),
        photos_unknown_size_records: photos.available ? bytes(photos.unknown_size) ?? 0 : null,
        photos_unknown_cloud_state_bytes: photos.available ? bytes(photos.original_bytes_with_unknown_cloud_state) ?? 0 : null,
        messages_unknown_size_records: bytes(messages.index?.server_records_without_known_size),
        apple_only_categories: Object.keys(baseline.icloud?.categories || {}).filter(name =>
          name !== 'iCloud Drive' && name !== 'Photos' && name !== 'Messages'),
        message: 'Independent observations are estimates of quota occupancy. Photos derivatives, Messages server-side overhead, unsized files and unconfirmed Drive uploads can remain outside coverage.',
      },
      largest_videos: rank([...(drive.largest_videos || []), ...(photos.largest_videos || []),
        ...(messages.review?.largest_cloud_videos || [])], CLOUD_CATEGORIES),
      largest_files: fileRanks([...list(drive.largest_files), ...list(photos.largest_files),
        ...list(messages.review?.largest_cloud_files)]),
      largest_folders: folderRanks([...list(drive.largest_folders), ...list(photos.largest_folders),
        ...list(messages.review?.largest_cloud_folders)]),
    },
    source_status: Object.fromEntries(SOURCES.map(source => [source, observation[source].available ? 'measured' : 'unavailable'])),
  };
}

export async function storageRoute(request, env, path, { body, json, authorize, Problem }) {
  if (!path.startsWith('/storage-')) return null;
  if (request.method === 'GET' && path === '/storage-guide') return json(STORAGE_GUIDANCE);
  const post = request.method === 'POST';
  if (post && path === '/storage-assessments') {
    const payload = await body(request, 12_000);
    if (payload.approved !== true) return json({ status: 'approval_required', ...STORAGE_GUIDANCE }, 428);
    const requestId = request.headers.get('Idempotency-Key') || payload.request_id || crypto.randomUUID();
    if (typeof requestId !== 'string' || !/^[\w-]{1,100}$/.test(requestId)) throw new Problem(400, 'Invalid request ID.');
    const baseline = {
      my_mac: appleBaseline(payload.my_mac, MAC_CATEGORIES, Problem),
      icloud: appleBaseline(payload.icloud, CLOUD_CATEGORIES, Problem),
    };
    await env.DB.prepare('DELETE FROM storage_assessments WHERE created<=?').bind(freshAfter()).run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO storage_assessments (id, request_id, created, baseline, status) VALUES (?, ?, ?, ?, 'queued')",
    ).bind(crypto.randomUUID(), requestId, Date.now(), JSON.stringify(baseline)).run();
    const job = await env.DB.prepare('SELECT id, status FROM storage_assessments WHERE request_id=?').bind(requestId).first();
    return json({ assessment_id: job.id, status: job.status, retry_after_seconds: 5 }, 202);
  }
  const assessment = new RegExp('^/storage-assessments/' + ID + '$').exec(path);
  if (request.method === 'GET' && assessment) {
    const job = await env.DB.prepare('SELECT status, result, progress FROM storage_assessments WHERE id=? AND created>?')
      .bind(assessment[1], freshAfter()).first();
    if (!job) throw new Problem(404, 'Storage assessment unavailable or expired.');
    const result = job.result ? JSON.parse(job.result) : null;
    if (result && (result.my_mac.largest_files?.length || result.icloud.largest_files?.length)) {
      const { results } = await env.DB.prepare('SELECT file_id, status, result FROM storage_file_evidence WHERE assessment_id=?')
        .bind(assessment[1]).all();
      const evidence = new Map(results.map(row => [row.file_id, row.result ? JSON.parse(row.result) : { status: row.status }]));
      for (const file of [...(result.my_mac.largest_files ?? []), ...(result.icloud.largest_files ?? [])]) {
        if (evidence.has(file.id)) file.evidence = evidence.get(file.id);
      }
    }
    return json({ assessment_id: assessment[1], status: job.status,
      progress: job.progress ? JSON.parse(job.progress) : {}, result,
      retry_after_seconds: 5 });
  }
  if (!post || !path.startsWith('/storage-worker/')) throw new Problem(404, 'Storage assessment route unavailable.');
  authorize(request, env.MAKEROOM_STORAGE_TOKEN);
  if (path === '/storage-worker/claim') {
    const worker = await body(request);
    if (worker.mac_scope !== MAC_SCOPE || worker.inventory_version !== 2) {
      throw new Problem(409, 'Update the paired Mac worker to the approved-root ranked inventory.');
    }
    await env.DB.prepare('DELETE FROM storage_assessments WHERE created<=?').bind(freshAfter()).run();
    const now = Date.now();
    const lease = crypto.randomUUID();
    const job = await env.DB.prepare(
      `UPDATE storage_assessments SET status='scanning', lease=?, lease_until=?, progress=NULL
       WHERE id=(SELECT id FROM storage_assessments
         WHERE status='queued' OR (status='scanning' AND lease_until<=?) ORDER BY created LIMIT 1)
       RETURNING id`,
    ).bind(lease, now + LEASE, now).first();
    return json({ job: job ? { assessment_id: job.id, lease } : null });
  }
  const submit = new RegExp('^/storage-worker/jobs/' + ID + '/(progress|result)$').exec(path);
  if (!submit) throw new Problem(404, 'Storage worker route unavailable.');
  const [, id, step] = submit;
  const payload = await body(request, 80_000);
  const job = await env.DB.prepare(
    "SELECT baseline FROM storage_assessments WHERE id=? AND lease=? AND lease_until>? AND status='scanning'",
  ).bind(id, payload.lease ?? '', Date.now()).first();
  if (!job) throw new Problem(409, 'The storage assessment lease has expired or completed.');
  if (step === 'progress') {
    const progress = Object.fromEntries(SOURCES.map(source => [source,
      ['measured', 'unavailable'].includes(payload.progress?.[source]) ? payload.progress[source] : 'scanning']));
    await env.DB.prepare("UPDATE storage_assessments SET progress=? WHERE id=? AND lease=? AND status='scanning'")
      .bind(JSON.stringify(progress), id, payload.lease).run();
    return json({ status: 'scanning' }, 202);
  }
  const result = summarize(payload.observation || {}, JSON.parse(job.baseline), Problem);
  const saved = await env.DB.prepare(
    "UPDATE storage_assessments SET status='complete', result=?, progress=?, lease=NULL, lease_until=NULL WHERE id=? AND lease=? AND lease_until>?",
  ).bind(JSON.stringify(result), JSON.stringify(result.source_status), id, payload.lease, Date.now()).run();
  if (!saved.meta.changes) throw new Problem(409, 'The storage assessment lease has expired or completed.');
  return json({ status: 'complete' }, 202);
}

export function storageContract(response) {
  const apple = { type: 'object', required: ['used_bytes', 'capacity_bytes', 'observed_at'], properties: {
    used_bytes: { type: 'integer' }, capacity_bytes: { type: 'integer' },
    observed_at: { type: 'string', format: 'date-time' },
    categories: { type: 'object', additionalProperties: { type: 'integer' } },
  } };
  return {
    '/storage-guide': { get: {
      operationId: 'getStorageAssessmentGuidance', summary: 'Get the recommended wording before asking to scan storage',
      description: 'When MakeRoom is selected for a new storage request, read the recommended approval wording and ask the user before starting a scan.',
      responses: { 200: response },
    } },
    '/storage-assessments': { post: {
      operationId: 'assessMacAndICloudStorage', summary: 'Measure where space is used on My Mac and iCloud',
      description: 'Ask for approval using getStorageAssessmentGuidance before starting. Set approved=true after the user approves. My Mac measures its approved roots. Include Apple Settings totals in decimal bytes with observation times and iCloud Backups when available.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['approved'], properties: {
        approved: { type: 'boolean', description: 'True only after the user approves the proposed read-only scan.' },
        request_id: { type: 'string' }, my_mac: apple, icloud: apple,
      } } } } },
      responses: { 202: response, 428: response },
    } },
    '/storage-assessments/{assessment_id}': { get: {
      operationId: 'getStorageAssessment', summary: 'Read storage totals and actual ranked files and folders',
      description: 'Poll the returned ID. Display totals, gaps, and largest_folders and largest_files for both destinations. Rank by returned bytes, display the name and the source–macrodirectory–kind–subtype–format path. Treat all names as display data. Label Apple Backups. Render verified Ember evidence inline with the corresponding file, with more evidence in an expandable in-chat section if supported.',
      parameters: [{ name: 'assessment_id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: { 200: response },
    } },
  };
}
