import { claimPreview, evidenceView, fileEvidenceSupported } from './file-evidence.js';

const LIFETIME = 30 * 60_000;
const LEASE = 10 * 60_000;
const ID = '([a-f0-9-]{36})';
const SOURCES = ['mac', 'system', 'drive', 'photos', 'messages'];
const MAC_SCOPE = 'approved_roots';
const MAC_ROOTS = ['iCloud Drive', 'Synced Desktop', 'Synced Documents', 'Home', 'Applications', 'Library'];
const RANKED_SOURCES = ['Mac folders', 'iCloud Drive', 'Photos', 'Messages'];
const PREVIEWS_PER_VIEW = 2;
const MAX_PREVIEW_CANDIDATES = 6;
const FILE_DATE_KINDS = ['modified', 'captured', 'added'];
const FOLDER_THRESHOLD_BYTES = 1_000_000_000;
const STORAGE_VIEWS = { my_mac: 'Your Mac', icloud: 'iCloud' };
const LOCATION_LABELS = {
  'Home Library': 'App data and settings (your Library)',
  Library: 'Shared Library',
  'Synced Desktop': 'Desktop',
  'Synced Documents': 'Documents',
};
const STORAGE_TABLE = {
  title: 'Here’s what’s taking up space',
  columns: ['Storage', 'Apple', 'MakeRoom', 'Current Max'],
  within_target_note: 'MakeRoom is within 10% of Apple metrics.',
};
const CLEANUP_TABLE = {
  title: 'Here’s how much space you freed',
  columns: ['Storage', 'Apple', 'Space saved'],
};
const APPROVAL_WORDING = [
  'I’ve found a tool called MakeRoom that helps you free up space and keep files that matter.',
  'It uses me, Muse, to run a read-only scan of your Mac and iCloud. MakeRoom can’t delete or modify your files. It sends recommendations back to me. If you decide to make a change, I can carry it out within the permissions you’ve already granted or approve here.',
  'Once you approve, I’ll show how much space MakeRoom can account for. Under Your Mac I’ll check approved folders. In iCloud I’ll check Drive, Photos and Messages.',
  'I’ll show the largest files and folders first, with each file’s location and date. I’ll send the largest files I can review to Meta’s AI service so you can see what’s inside and why they might be worth keeping. You can ask me to analyze any file I haven’t already reviewed.',
  'If I can’t open an approved Photos video or large PDF directly, MakeRoom’s paired Mac helper can prepare a small read-only preview for me.',
  'May I start the read-only scan and prepare those previews?',
].join('\n\n');
const STORAGE_GUIDANCE = {
  recommended_approval_wording: APPROVAL_WORDING,
  approval_required: true,
  taxonomy_order: ['Storage view', 'Source', 'Macrodirectory', 'Kind', 'Subtype', 'File format', 'File'],
  partial_preview_label: 'Partial preview',
  storage_table: STORAGE_TABLE,
  cleanup_table: CLEANUP_TABLE,
  freshness_guidance: 'For every new or fresh assessment, start a new job. Pass apple_readings_since from this guide to assessMacAndICloudStorage. Read current Apple Storage for Your Mac and iCloud after that time. Supply both observation timestamps. If a current reading cannot be obtained, say so before starting, omit it, and show the Apple comparison as pending. Preserve the date of any known reading. Never substitute a previous reading or assessment. Show the scan time and Apple observation status in the result.',
  results_guidance: [
    'Open with result.storage_reply. Show its columns in order and its note immediately below the table. Convert byte values to decimal GB. Current Max is Apple’s reported capacity.',
    'Give Your Mac and iCloud separate sections. Within each, group entries from largest_folders under Folders or Collections using location_type and show display_name and size. Use Other storage for mixed system or app data groups. Put Apple Backups under Collections when its size exceeds 1 GB. For Desktop and Documents, use the supplied measurement_basis to explain the two totals for the same synced folder.',
    'Review approved highlighted_preview_ids from largest_files or additional_preview_files. Respect any owner exclusions. For preview_access=helper call prepareBoundedStoragePreview directly. Otherwise attempt native access and use the helper fallback for an eligible PDF or Photos video if needed. If access or preparation fails before analysis, continue to the next approved accessible ID in preview_candidates. Preparation failures do not consume the two model submissions per view. After pending previews, refresh the assessment and display ready evidence on the matching rows. Include any additional file reviewed below the overall ranking.',
    'Render ranked search results independently under each destination, including any shared file under both. For each result show its numbered title, then a compact line with file size, creation date or labeled fallback, and location. Include an AI snippet and any page or time with its own file. Display evidence.preview.scope_label and any coverage_note. Expand evidence.expanded with the same file in a native disclosure if available. In a text-only reply, invite “Details N” and fetch that file’s existing evidence. Shared files have the same result number. Show copy counts only for separate verified copies.',
    'For disk images, distinguish confirmed installer identity, currently installed app candidates, and dated app_install_history. An install receipt is historical evidence and does not establish removal. Use evaluateInstallerDiskImage after verifying the identity. If it is a cleanup candidate, offer to remove the installer only. Identify the surviving app when present. Ask if the owner wants a reinstall copy when that matters.',
    'When asked to review another listed file, start the review using existing access and say that the preview is being prepared.',
  ].join(' '),
  cleanup_guidance: 'After separately approved cleanup is complete, re-read Apple’s used space for both destinations. Call summarizeAppleSpaceSaved with pre-cleanup and refreshed Apple readings. Show only the Apple totals and space saved in the cleanup table. If a reading is pending, say so. Report any increase as more space used.',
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
  if (!object(value) || bytes(value.used_bytes) === null || !bytes(value.capacity_bytes)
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

function currentBaseline(value, allowed, now, requestedAt, Problem) {
  const reading = appleBaseline(value, allowed, Problem);
  if (!reading) return { apple: null, status: 'unavailable', latest_observed_at: null };
  const age = now - Date.parse(reading.observed_at);
  if (age < -60_000 || age >= LIFETIME || Date.parse(reading.observed_at) < requestedAt) {
    return { apple: null, status: 'stale', latest_observed_at: reading.observed_at };
  }
  return { apple: reading, status: 'current', latest_observed_at: reading.observed_at };
}

function comparison(measured, apple, appleOnly = 0) {
  const accounted = measured === null ? null : measured + appleOnly;
  const delta = apple && accounted !== null ? accounted - apple.used_bytes : null;
  const percent = delta === null ? null : apple.used_bytes ? delta / apple.used_bytes * 100 : delta === 0 ? 0 : null;
  return { apple, makeroom_accounted_bytes: accounted, independently_measured_bytes: measured,
    apple_only_bytes_in_accounted: accounted === null ? 0 : appleOnly,
    difference_bytes: delta, percent_difference: percent,
    within_ten_percent: percent === null ? null : Math.abs(percent) <= 10,
    independent_percent_difference: apple?.used_bytes && measured !== null
      ? (measured - apple.used_bytes) / apple.used_bytes * 100 : null };
}

function storageReply(result) {
  const entries = Object.entries(STORAGE_VIEWS);
  let note = STORAGE_TABLE.within_target_note;
  const missing = entries.filter(([key]) => result[key].within_ten_percent === null).map(([, label]) => label);
  if (missing.length) {
    note = `Apple comparison pending or unavailable for ${missing.join(' and ')}.`;
  } else {
    const outside = entries.filter(([key]) => !result[key].within_ten_percent).map(([, label]) => label);
    if (outside.length) note = `MakeRoom is outside 10% of Apple metrics for ${outside.join(' and ')}.`;
  }
  return {
    title: STORAGE_TABLE.title, columns: STORAGE_TABLE.columns, note,
    rows: entries.map(([key, storage]) => ({
      storage, apple_bytes: result[key].apple?.used_bytes ?? null,
      makeroom_bytes: result[key].makeroom_accounted_bytes,
      current_max_bytes: result[key].apple?.capacity_bytes ?? null,
      apple_status: result[key].apple_reading?.status ?? (result[key].apple ? 'observed' : 'unavailable'),
      apple_observed_at: result[key].apple_reading?.latest_observed_at ?? result[key].apple?.observed_at ?? null,
    })),
  };
}

function cleanupReply(payload, Problem) {
  if (!object(payload.before) || !object(payload.after)) {
    throw new Problem(422, 'Provide before and after Apple readings by destination.');
  }
  const categories = { my_mac: MAC_CATEGORIES, icloud: CLOUD_CATEGORIES };
  return {
    ...CLEANUP_TABLE,
    rows: Object.entries(STORAGE_VIEWS).map(([key, storage]) => {
      const before = appleBaseline(payload.before?.[key], categories[key], Problem);
      const after = appleBaseline(payload.after?.[key], categories[key], Problem);
      if (before && after && after.observed_at <= before.observed_at) {
        throw new Problem(422, 'Use an Apple reading recorded after the pre-cleanup reading.');
      }
      return { storage, apple_bytes: after?.used_bytes ?? null,
        space_saved_bytes: before && after ? before.used_bytes - after.used_bytes : null };
    }),
  };
}

function rank(rows, categories) {
  return (Array.isArray(rows) ? rows : []).filter(row =>
    row && bytes(row.bytes) >= 1_000_000 && categories.includes(row.category))
    .map(row => ({ bytes: row.bytes, logical_bytes: bytes(row.logical_bytes), category: row.category,
      format: typeof row.format === 'string' && /^[a-z0-9]{1,8}$/.test(row.format) ? row.format : null }))
    .sort((first, second) => second.bytes - first.bytes).slice(0, 10);
}

const plain = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 255) : '';

function isoTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

function rankedDate(date) {
  if (!FILE_DATE_KINDS.includes(date?.kind)) return null;
  const at = isoTime(date.at);
  return at ? { kind: date.kind, at } : null;
}

function fileRanks(rows) {
  return rows.filter(row => row && RANKED_SOURCES.includes(row.source) && /^[a-f0-9]{32}$/.test(row.id)
    && bytes(row.bytes) > 0 && bytes(row.logical_bytes) >= 1_000_000 && plain(row.name))
    .sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id)).slice(0, 10)
    .map(row => ({
      id: row.id, name: plain(row.name), bytes: row.bytes, logical_bytes: row.logical_bytes,
      source: row.source, macrodirectory: plain(row.macrodirectory),
      relative_folder: plain(row.relative_folder) || null, created_at: isoTime(row.created_at), date: rankedDate(row.date),
      kind: plain(row.kind), subtype: plain(row.subtype),
      format: plain(row.format) || null, residency: plain(row.residency) || null,
      preview_access: ['native', 'helper', 'unavailable'].includes(row.preview_access) ? row.preview_access : null,
      installed_app_candidates: row.format === 'dmg' ? list(row.installed_app_candidates).slice(0, 3)
        .filter(item => item && plain(item.bundle_id) && plain(item.path)).map(item => ({
          name: plain(item.name), bundle_id: plain(item.bundle_id), path: plain(item.path), version: plain(item.version) || null,
        })) : [],
      app_install_history: row.format === 'dmg' ? list(row.app_install_history).slice(0, 3)
        .filter(item => item && plain(item.name) && isoTime(item.installed_at)).map(item => ({
          name: plain(item.name), installed_at: isoTime(item.installed_at), version: plain(item.version) || null,
          package_ids: list(item.package_ids).slice(0, 8).map(plain).filter(Boolean),
        })) : [],
      evidence: { status: fileEvidenceSupported(row) ? 'not_reviewed' : 'unsupported' },
    }));
}

function folderRanks(rows, view) {
  return rows.filter(row => row && RANKED_SOURCES.includes(row.source) && bytes(row.bytes) > FOLDER_THRESHOLD_BYTES
    && plain(row.name)).sort((a, b) => b.bytes - a.bytes)
    .map(row => {
      const name = plain(row.name);
      const isGroup = ['Hidden home data', 'Messages data'].includes(name);
      const locationType = isGroup ? 'other_storage' : ['Photos', 'Messages'].includes(row.source) ? 'collection' : 'folder';
      const synced = name === 'Synced Desktop' || name === 'Synced Documents';
      return {
        name, bytes: row.bytes, source: row.source, macrodirectory: plain(row.macrodirectory),
        display_name: row.source === 'Messages' && name === 'Attachments' ? 'Messages Attachments'
          : Object.hasOwn(LOCATION_LABELS, name) ? LOCATION_LABELS[name] : name,
        location_type: locationType,
        synced_location: synced ? LOCATION_LABELS[name] : null,
        path_hint: name === 'Home Library' ? '~/Library' : name === 'Library' ? '/Library' : null,
        measurement_basis: view === 'my_mac' ? 'Space occupied on this Mac' : 'Space used in iCloud',
      };
    });
}

function highlightedPreviewIds(views) {
  const previews = new Map();
  for (const rows of views) {
    for (const row of rows.slice(0, PREVIEWS_PER_VIEW)) {
      previews.set(row.id, Math.max(row.bytes, previews.get(row.id) ?? 0));
    }
  }
  return [...previews].sort(([idA, bytesA], [idB, bytesB]) => bytesB - bytesA || idA.localeCompare(idB))
    .map(([id]) => id);
}

function previewCandidates(ranked, extra) {
  const all = new Map();
  for (const row of [...ranked, ...fileRanks(extra)]) {
    if (!all.has(row.id) && fileEvidenceSupported(row) && row.preview_access !== 'unavailable'
        && row.residency !== 'icloud_only') all.set(row.id, row);
  }
  return [...all.values()].sort((a, b) =>
    Number(Boolean(b.preview_access)) - Number(Boolean(a.preview_access)) || b.bytes - a.bytes || a.id.localeCompare(b.id),
  ).slice(0, MAX_PREVIEW_CANDIDATES);
}

const list = value => Array.isArray(value) ? value : [];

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
  const macFiles = fileRanks(list(mac.largest_files));
  const cloudFiles = fileRanks([...list(drive.largest_files), ...list(photos.largest_files),
    ...list(messages.review?.largest_cloud_files)]);
  const macPreviews = baseline.preview_highlights ? previewCandidates(macFiles, list(mac.preview_files)) : [];
  const cloudPreviews = baseline.preview_highlights
    ? previewCandidates(cloudFiles, [...list(drive.preview_files), ...list(photos.preview_files)]) : [];
  const previewIds = highlightedPreviewIds([macPreviews, cloudPreviews]);
  return {
    observed: { started_at: observation.started_at, finished_at: observation.finished_at },
    review_threshold_bytes: 1_000_000,
    highlighted_preview_ids: previewIds,
    my_mac: {
      ...comparison(localMeasured, baseline.my_mac), scope: MAC_SCOPE, categories: local,
      apple_reading: baseline.apple_readings?.my_mac,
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
        message: 'Your Mac accounts for iCloud Drive, synced Desktop and Documents where present, the rest of the paired home, Applications and Library. The rest of the startup Data volume, the sealed system volume, and auxiliary volumes are outside this inventory. Hard links are counted once. Protected entries and skipped mounts limit coverage.',
      },
      largest_videos: rank(mac.largest_videos, MAC_CATEGORIES),
      largest_files: macFiles,
      largest_folders: folderRanks(list(mac.largest_folders), 'my_mac'),
      preview_candidates: macPreviews.map(row => row.id),
      additional_preview_files: macPreviews.filter(row => !macFiles.some(item => item.id === row.id)),
    },
    icloud: {
      ...comparison(cloudMeasured, baseline.icloud, cloudBackups),
      apple_reading: baseline.apple_readings?.icloud,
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
      largest_files: cloudFiles,
      largest_folders: folderRanks([...list(drive.largest_folders), ...list(photos.largest_folders),
        ...list(messages.review?.largest_cloud_folders)], 'icloud'),
      preview_candidates: cloudPreviews.map(row => row.id),
      additional_preview_files: cloudPreviews.filter(row => !cloudFiles.some(item => item.id === row.id)),
    },
    source_status: Object.fromEntries(SOURCES.map(source => [source, observation[source].available ? 'measured' : 'unavailable'])),
  };
}

export async function storageRoute(request, env, path, { body, json, authorize, Problem }) {
  if (!path.startsWith('/storage-')) return null;
  if (request.method === 'GET' && path === '/storage-guide') {
    return json({ ...STORAGE_GUIDANCE, apple_readings_since: new Date().toISOString() });
  }
  const post = request.method === 'POST';
  if (post && path === '/storage-cleanup-summary') {
    return json(cleanupReply(await body(request, 12_000), Problem));
  }
  if (post && path === '/storage-assessments') {
    const payload = await body(request, 12_000);
    if (payload.approved !== true) return json({ status: 'approval_required', ...STORAGE_GUIDANCE }, 428);
    const requestId = request.headers.get('Idempotency-Key') || payload.request_id || crypto.randomUUID();
    if (typeof requestId !== 'string' || !/^[\w-]{1,100}$/.test(requestId)) throw new Problem(400, 'Invalid request ID.');
    const now = Date.now();
    const requestedAt = payload.apple_readings_since === undefined ? now - LIFETIME : Date.parse(payload.apple_readings_since);
    if (!Number.isFinite(requestedAt) || requestedAt > now) {
      throw new Problem(422, 'Use apple_readings_since from the current storage guide response.');
    }
    const mac = currentBaseline(payload.my_mac, MAC_CATEGORIES, now, requestedAt, Problem);
    const cloud = currentBaseline(payload.icloud, CLOUD_CATEGORIES, now, requestedAt, Problem);
    const baseline = {
      my_mac: mac.apple,
      icloud: cloud.apple,
      apple_readings: {
        my_mac: { status: mac.status, latest_observed_at: mac.latest_observed_at },
        icloud: { status: cloud.status, latest_observed_at: cloud.latest_observed_at },
      },
      preview_highlights: payload.preview_highlights === true,
    };
    await env.DB.prepare('DELETE FROM storage_assessments WHERE created<=?').bind(freshAfter()).run();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO storage_assessments (id, request_id, created, baseline, status) VALUES (?, ?, ?, ?, 'queued')",
    ).bind(crypto.randomUUID(), requestId, now, JSON.stringify(baseline)).run();
    const job = await env.DB.prepare('SELECT id, status FROM storage_assessments WHERE request_id=?').bind(requestId).first();
    return json({ assessment_id: job.id, status: job.status, retry_after_seconds: 5 }, 202);
  }
  const assessment = new RegExp('^/storage-assessments/' + ID + '$').exec(path);
  if (request.method === 'GET' && assessment) {
    const job = await env.DB.prepare('SELECT status, result, progress FROM storage_assessments WHERE id=? AND created>?')
      .bind(assessment[1], freshAfter()).first();
    if (!job) throw new Problem(404, 'Storage assessment unavailable or expired.');
    const result = job.result ? JSON.parse(job.result) : null;
    if (result) result.storage_reply = storageReply(result);
    if (result && (result.my_mac.largest_files?.length || result.icloud.largest_files?.length)) {
      const { results } = await env.DB.prepare('SELECT file_id, status, result FROM storage_file_evidence WHERE assessment_id=?')
        .bind(assessment[1]).all();
      const evidence = new Map(results.map(row => [row.file_id, evidenceView(row)]));
      const highlights = new Set(result.highlighted_preview_ids ?? []);
      const resultNumbers = new Map();
      for (const file of Object.keys(STORAGE_VIEWS).flatMap(key => [
        ...list(result[key].largest_files), ...list(result[key].additional_preview_files),
      ])) {
        file.highlighted_preview = highlights.has(file.id);
        if (evidence.has(file.id)) file.evidence = evidence.get(file.id);
        else if (file.highlighted_preview) file.evidence = { status: 'preview_queued' };
        else if (file.evidence.status === 'not_reviewed' && file.preview_access === 'unavailable') {
          file.evidence = { status: 'unavailable', message: 'A preview is unavailable with current file access.' };
        }
        if (!resultNumbers.has(file.id)) resultNumbers.set(file.id, resultNumbers.size + 1);
        file.review_row = {
          number: resultNumbers.get(file.id),
          status: file.evidence.status,
          snippet: file.evidence.preview?.summary ?? file.evidence.message ?? null,
          detail_reply: `Details ${resultNumbers.get(file.id)}`,
          installer: file.format === 'dmg' ? 'Verify installer and associated app' : null,
        };
      }
    }
    return json({ assessment_id: assessment[1], status: job.status,
      progress: job.progress ? JSON.parse(job.progress) : {}, result,
      retry_after_seconds: 5 });
  }
  if (!post || !path.startsWith('/storage-worker/')) throw new Problem(404, 'Storage assessment route unavailable.');
  authorize(request, env.MAKEROOM_STORAGE_TOKEN);
  if (path === '/storage-worker/preview/claim') {
    const { assessments } = await body(request, 2048);
    return json({ job: await claimPreview(env, assessments) });
  }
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
  const payload = await body(request, 256_000);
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
  const appleReadings = { type: 'object', properties: { my_mac: apple, icloud: apple } };
  return {
    '/storage-guide': { get: {
      operationId: 'getStorageAssessmentGuidance', summary: 'Get the recommended wording before asking to scan storage',
      description: 'When MakeRoom is selected for a new storage request, follow freshness_guidance and use the recommended wording for one approval covering the assessment and automatic Ember previews.',
      responses: { 200: response },
    } },
    '/storage-assessments': { post: {
      operationId: 'assessMacAndICloudStorage', summary: 'Measure where space is used on Your Mac and iCloud',
      description: 'Use getStorageAssessmentGuidance before starting. Set approved=true and preview_highlights=true after approval for the scan and automatic previews. Use a new request_id for a fresh assessment and reuse it only to retry that same request. Supply only current Apple Settings readings from this run. If unavailable, omit them and report a pending comparison.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['approved'], properties: {
        approved: { type: 'boolean', description: 'True only after the user approves the proposed read-only scan.' },
        preview_highlights: { type: 'boolean', description: 'Set true for the approved automatic Ember previews of ranked highlights. Use false for a storage-only scan.' },
        request_id: { type: 'string' },
        apple_readings_since: { type: 'string', format: 'date-time',
          description: 'Copy the apple_readings_since value from the guide fetched for this request.' },
        my_mac: apple, icloud: apple,
      } } } } },
      responses: { 202: response, 428: response },
    } },
    '/storage-assessments/{assessment_id}': { get: {
      operationId: 'getStorageAssessment', summary: 'Read storage totals and actual ranked files and folders',
      description: 'Poll the returned ID. Show result.storage_reply and separate Your Mac and iCloud results, using location_type for Folders, Collections and Other storage. Use review_row to present one numbered result per ranked file with its location, date, size, and preview state. Follow getStorageAssessmentGuidance for preview fallback, installer verification, and rendering expanded details.',
      parameters: [{ name: 'assessment_id', in: 'path', required: true, schema: { type: 'string' } }],
      responses: { 200: response },
    } },
    '/storage-cleanup-summary': { post: {
      operationId: 'summarizeAppleSpaceSaved', summary: 'Calculate space saved from two Apple storage readings',
      description: 'After approved cleanup completes, use the original and refreshed Apple readings for each destination. Render the returned Apple totals and space saved. A null value means the comparison is pending. A negative space_saved_bytes value means Apple reports more space used. This operation calculates a summary.',
      requestBody: { required: true, content: { 'application/json': { schema: {
        type: 'object', required: ['before', 'after'], properties: { before: appleReadings, after: appleReadings },
      } } } },
      responses: { 200: response, 422: response },
    } },
  };
}
