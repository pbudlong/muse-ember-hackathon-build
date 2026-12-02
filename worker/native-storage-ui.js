import { escape, page } from './browser-review-ui.js';
import { reviewAttachment, uploadBrowserFile } from './browser-upload.js';
import { planPreviews, supportsPreview } from './native-preview-queue.js';

const STORAGE_TITLE = "Your Storage Optimizer - MakeRoom without losing what's important";

const size = bytes => {
  if (bytes === null) return 'Pending';
  const units = bytes >= 1e9 ? ['GB', 1e9] : bytes >= 1e6 ? ['MB', 1e6] : bytes >= 1e3 ? ['KB', 1e3] : ['bytes', 1];
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(bytes / units[1]) + ' ' + units[0];
};
const safeJSON = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const amount = value => value === null ? 'Pending' : size(value);
const date = value => value ? escape(value.slice(0, 10)) : '';

function submitInventory() {
  const form = document.querySelector('form');
  const status = document.querySelector('#intake-status');
  const usePrevious = form.querySelector('input[name="use_previous"]');
  const button = form.querySelector('button');
  usePrevious?.addEventListener('change', () => {
    button.textContent = usePrevious.checked ? 'Review previous scan' : 'Show storage review';
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = 'Preparing your private workspace…';
    try {
      const inventory = JSON.parse(form.querySelector('textarea').value);
      const scanId = form.querySelector('input[name="scan_id"]')?.value;
      if (scanId) inventory.scan_id = scanId;
      if (usePrevious) inventory.use_previous = usePrevious.checked;
      const response = await fetch('/storage-workspace/intake', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inventory),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      location.assign(result.path + '#file-preview-queue');
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'The inventory must be valid JSON.' : error.message;
      button.disabled = false;
    }
  });
}

function runMacHandoffs(config, { consent, active, done, showEvidence, state, sync }) {
  const buttons = [...document.querySelectorAll('button[data-mac-upload]')];
  const pending = new Set();
  const issuing = new Set();
  const root = '/storage-workspace/' + config.id;
  let timer;
  let inFlight = false;
  async function request(path, options) {
    const response = await fetch(root + path, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not get the preview status.');
    return result;
  }
  function updateButtons() {
    for (const button of buttons) button.disabled = !consent.checked || active.has(button.dataset.macUpload)
      || done.has(button.dataset.macUpload) || pending.has(button.dataset.macUpload) || issuing.has(button.dataset.macUpload);
  }
  async function refresh() {
    if (inFlight) return;
    clearTimeout(timer);
    inFlight = true;
    try {
      const { reviews, handoffs } = await request('/preview-status');
      const previous = new Set(pending);
      pending.clear();
      for (const handoff of handoffs) {
        const id = handoff.source_id;
        const review = reviews.findLast(candidate => candidate.source_id === id);
        if (done.has(id) || active.has(id) || review?.evidence) continue;
        pending.add(id);
        const messages = {
          waiting_for_mac: 'Waiting for the approved file on the Mac.',
          waiting_for_file: 'Mac upload opened. Waiting for the approved file.',
          uploading: 'Uploading the approved file…', uploaded: 'Upload verified. Waiting for analysis.',
          processing: 'Reviewing the approved file…',
        };
        state(id, review?.message || messages[review?.status] || messages[handoff.status]);
      }
      for (const id of previous) {
        if (!pending.has(id) && !done.has(id) && !active.has(id)
            && !reviews.some(review => review.source_id === id && review.evidence)) {
          state(id, 'The Mac upload link expired. Create a new link if the file still needs review.');
        }
      }
      for (const review of reviews) {
        const id = review.source_id;
        if (!review.evidence || done.has(id) || active.has(id)) continue;
        done.add(id);
        showEvidence(id, review.evidence, review.id);
      }
      sync();
    } catch {
      // Keep the last known state and retry a pending Mac upload on transient failures.
    } finally {
      inFlight = false;
      updateButtons();
      if (pending.size) timer = setTimeout(refresh, 4000);
    }
  }
  consent.addEventListener('change', updateButtons);
  for (const button of buttons) button.addEventListener('click', async () => {
    const id = button.dataset.macUpload;
    const details = button.nextElementSibling;
    if (!consent.checked || done.has(id) || active.has(id) || pending.has(id) || issuing.has(id)) return;
    issuing.add(id);
    updateButtons();
    try {
      const { path } = await request('/handoff', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source_id: id, approved: true }),
      });
      if (!/^\/mac-upload#[0-9a-f]{64}$/.test(path)) throw new Error('Invalid Mac upload link.');
      const link = document.createElement('a');
      link.href = path;
      link.textContent = 'Open private upload on the Mac';
      details.replaceChildren(link, document.createTextNode(' · Open in the dedicated local Chrome window. This review updates here.'));
      pending.add(id);
      void refresh();
    } catch (error) {
      details.textContent = error.message;
    } finally {
      issuing.delete(id);
      updateButtons();
    }
  });
  updateButtons();
  void refresh();
}

function runPreviews(config, upload, media, prepareReview, nextPreviews, manageMacHandoffs) {
  const consent = document.querySelector('#preview-approval');
  const inputs = [...document.querySelectorAll('input[data-source]')];
  const skips = [...document.querySelectorAll('button[data-skip]')];
  const batch = document.querySelector('#preview-files');
  const queue = document.querySelector('#next-previews');
  const queueStatus = document.querySelector('#preview-queue-status');
  const files = new Map(config.files.map(file => [file.id, file]));
  const rows = new Map();
  const active = new Set();
  const done = new Set();
  const skipped = new Set(config.files.filter(file => file.preview_blocked).map(file => file.id));
  const skipKey = 'makeroom-preview-skips-' + config.id;
  let inBatch = false;
  const clock = ms => {
    const tenths = Math.round(ms / 100);
    const seconds = Math.floor(tenths / 10);
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' + tenths % 10;
  };
  const element = (tag, value) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    return node;
  };
  for (const row of document.querySelectorAll('[data-preview]')) {
    const id = row.dataset.preview;
    const views = rows.get(id) || [];
    views.push(row);
    rows.set(id, views);
  }
  function sync() {
    const next = nextPreviews(config.queues, done, skipped);
    for (const input of inputs) input.disabled = !consent.checked || inBatch || active.has(input.dataset.source) || done.has(input.dataset.source);
    for (const button of skips) button.hidden = !next.includes(button.dataset.skip) || active.has(button.dataset.skip);
    batch.disabled = !consent.checked || inBatch || active.size > 0 || next.length === 0;
    queue.replaceChildren(...next.map(id => {
      const input = inputs.find(item => item.dataset.source === id);
      const link = element('a', files.get(id).name);
      link.href = '#' + input.closest('li').id;
      link.addEventListener('click', () => {
        const details = input.closest('details');
        if (details) details.open = true;
      });
      const item = element('li');
      item.append(link);
      return item;
    }));
    queueStatus.textContent = next.length
      ? consent.checked ? 'Attach the approved files to start their previews.' : 'Previews are waiting for approval to send the listed files for analysis.'
      : done.size ? 'No more files are queued for automatic previews.' : 'No files have been previewed in this review.';
  }
  function state(id, message) {
    for (const row of rows.get(id) || []) row.textContent = message;
  }
  function showEvidence(id, evidence, reviewId) {
    for (const row of rows.get(id) || []) {
      row.replaceChildren(element('p', evidence.summary));
      if (evidence.scope_label) row.append(element('p', evidence.scope_label));
      if (files.get(id).ambiguous) row.append(element('p', 'Evidence from the attached copy. Its folder location and other copies remain unverified.'));
      if (evidence.quote) row.append(element('blockquote', '“' + evidence.quote + '”'));
      if (evidence.timeline) {
        row.append(element('p', 'Approximate speech time ' + clock(evidence.timeline.start_ms) + '–' + clock(evidence.timeline.end_ms)));
      }
      if (evidence.page) row.append(element('p', 'Source page ' + evidence.page));
      row.append(element('h4', 'Why it’s worth keeping'), element('p', evidence.keep_reason));
      if (evidence.coverage_note) row.append(element('p', evidence.coverage_note));
      if (reviewId) row.append(element('p', 'MakeRoom review ID ' + reviewId));
    }
  }
  function mediaReady(video, event, start) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 5000);
      const finish = ready => {
        clearTimeout(timer);
        video.removeEventListener(event, success);
        video.removeEventListener('error', failure);
        if (ready) resolve();
        else reject(new Error('No visual preview was available.'));
      };
      const success = () => finish(true);
      const failure = () => finish(false);
      video.addEventListener(event, success);
      video.addEventListener('error', failure);
      start();
    });
  }
  async function sourceImage(file, type, timeline) {
    if (type.startsWith('image/')) return { src: URL.createObjectURL(file), caption: 'Source image' };
    if (type !== 'video/mp4' || !timeline) return null;
    const video = element('video');
    video.muted = true;
    video.preload = 'auto';
    const source = URL.createObjectURL(file);
    try {
      await mediaReady(video, 'loadeddata', () => { video.src = source; });
      if (!video.videoWidth || !Number.isFinite(video.duration)) return null;
      const target = Math.min(Math.max(0, video.duration - .04), (timeline.start_ms + timeline.end_ms) / 2000);
      if (Math.abs(target - video.currentTime) > .01) {
        await mediaReady(video, 'seeked', () => { video.currentTime = target; });
      }
      const canvas = element('canvas');
      canvas.width = Math.min(video.videoWidth, 640);
      canvas.height = Math.max(1, Math.round(canvas.width * video.videoHeight / video.videoWidth));
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
      return image ? { src: URL.createObjectURL(image), caption: 'Source still near ' + clock(video.currentTime * 1000) } : null;
    } finally {
      URL.revokeObjectURL(source);
    }
  }
  function showImage(id, image, name) {
    if (!image) return;
    for (const row of rows.get(id) || []) {
      const figure = element('figure');
      const picture = element('img');
      picture.alt = 'Source preview from ' + name;
      picture.src = image.src;
      figure.append(picture, element('figcaption', image.caption));
      row.append(figure);
    }
  }
  consent.addEventListener('change', sync);
  try {
    for (const id of JSON.parse(sessionStorage.getItem(skipKey) || '[]')) {
      if (!files.has(id)) continue;
      skipped.add(id);
      state(id, 'Preview unavailable · Muse could not attach this file.');
    }
  } catch {}
  for (const existing of config.reviews) {
    if (existing.evidence) {
      done.add(existing.source_id);
      showEvidence(existing.source_id, existing.evidence, existing.id);
    } else if (existing.status === 'review' && !done.has(existing.source_id)) {
      skipped.add(existing.source_id);
      state(existing.source_id, existing.message || 'Preview unavailable for this review.');
    }
  }
  for (const button of skips) button.addEventListener('click', () => {
    const id = button.dataset.skip;
    skipped.add(id);
    state(id, 'Preview unavailable · Muse could not attach this file.');
    try { sessionStorage.setItem(skipKey, JSON.stringify([...skipped])); } catch {}
    sync();
  });
  sync();
  if (config.macHandoff) manageMacHandoffs(config, { consent, active, done, showEvidence, state, sync });
  async function review(id, file, firstPage) {
    const expected = files.get(id);
    if (!file || !consent.checked || active.has(id) || done.has(id)) return;
    if (file.name !== expected.name || file.size !== expected.size_bytes) {
      state(id, 'Choose the exact file shown in this row.');
      return;
    }
    active.add(id);
    sync();
    let release;
    try {
      const report = message => state(id, message);
      const prepared = await prepareReview(file, expected, { upload, media, workspaceId: config.id, report, firstPage });
      const { review: result, input: analyzedFile, type: analyzedType } = prepared;
      release = prepared.release;
      if (result.file_id !== id || result.bytes !== analyzedFile.size || result.status !== 'ready' || !result.evidence) {
        if (result.status === 'review') skipped.add(id);
        state(id, result.evidence?.message || 'Preview unavailable for this review.');
      } else {
        done.add(id);
        showEvidence(id, result.evidence, result.id);
        const image = await sourceImage(analyzedFile, analyzedType, result.evidence.timeline).catch(() => null);
        showImage(id, image, expected.name);
      }
    } catch (error) {
      state(id, error.message);
    } finally {
      await release?.();
      active.delete(id);
      sync();
    }
  }
  for (const input of inputs) input.addEventListener('change', async () => {
    await review(input.dataset.source, input.files[0], input.parentElement.querySelector('input[data-first-page]')?.checked);
    input.value = '';
  });
  batch.addEventListener('change', async () => {
    if (!consent.checked || !batch.files.length || inBatch) return;
    const next = nextPreviews(config.queues, done, skipped);
    const attachments = new Map();
    const rejected = [];
    for (const file of batch.files) {
      const matches = config.files.filter(item => item.name === file.name && item.size_bytes === file.size);
      const match = matches[0];
      if (matches.length !== 1 || !next.includes(match.id)) rejected.push(file.name);
      else attachments.set(match.id, file);
    }
    inBatch = true;
    sync();
    try {
      for (const id of next) if (attachments.has(id)) await review(id, attachments.get(id), false);
    } finally {
      inBatch = false;
      batch.value = '';
      sync();
      if (rejected.length) queueStatus.textContent = 'Use the exact file row to attach ' + rejected.join(', ') + '.';
    }
  });
}

function intakePage(example, scan) {
  const now = scan ? new Date(scan.started).toISOString() : '<current ISO timestamp>';
  const format = scan ? { files: [], storage: Object.fromEntries(
    Object.entries(example.storage).map(([key, value]) => [key, {
      apple: null, method: 'native', observed_at: '<time observed after ' + now + '>',
      coverage: value.coverage.map(entry => ({ ...entry, occupied_bytes: null, observed_at: null })),
    }]),
  ) } : example;
  return `<h1>Free up storage</h1>
<p>Private read-only review of Your Mac and iCloud. Start with files Muse can already access.</p>
<p>${scan?.diagnostic ? 'Synthetic file test. Use only the approved MakeRoom fixtures.' : 'Start a fresh inventory or use a previous scan.'}</p>
<section><h2>Storage overview</h2><p>Apple’s totals are optional. Your review can start with both totals pending.</p>
<details open><summary>Send a read-only inventory with Muse</summary>
${scan ? '<p>If the owner asks to skip scanning or use a previous scan, select <strong>Use previous scan</strong> before submitting their previous inventory. Keep the original dates. Leave unknown dates blank. If you cannot find the previous inventory, tell the owner and wait for direction.</p>' : ''}
<ol>
<li>For a fresh scan, use Muse’s native file access to list the largest files in currently accessible Mac and iCloud locations. Inspect both destinations and use metadata observed for this request. ${scan?.diagnostic ? 'Only include the approved synthetic fixtures.' : 'Exclude MakeRoom test files.'} Reuse a file ID across destinations only for the same file.</li>
<li>Record when you observed each destination and set its method to <code>native</code> or <code>unavailable</code>. Include file dates, sizes, locations and occupied bytes when measured. For a storage total, report fresh, non-overlapping <code>coverage</code> measurements with <code>occupied_bytes</code> and <code>observed_at</code> for each measured source. Mark restricted areas as gaps.</li>
<li>Send the inventory in this browser using <strong>Show storage review</strong>. The workspace ranks the files automatically. Mark coverage gaps for Mac folders, iCloud Drive, Photos, Messages, and Backups.</li>
<li>Include current Apple totals if already available. Otherwise send <code>"apple": null</code> for each missing reading and continue. Leave System Settings closed and use the browser for this workflow.</li>
<li>Continue into the file preview queue in this same request. If you already know that a file cannot be attached, set <code>preview_access.status</code> to <code>unavailable</code> and include a <code>reason</code>. The queue will move to the next eligible file.</li>
</ol>
</details>
<form><label for="inventory">Storage inventory from Muse</label>
${scan ? '<input type="hidden" name="scan_id" value="' + escape(scan.id) + '">' : ''}
${scan ? '<label><input type="checkbox" name="use_previous"> Use previous scan</label>' : ''}
<textarea id="inventory" rows="8" required spellcheck="false" placeholder="Paste the inventory JSON for this scan"></textarea>
<button>Show storage review</button><p id="intake-status" role="status"></p></form>
<details><summary>Inventory example for this scan</summary><pre>${escape(JSON.stringify({ ...format, ...(scan ? { files: example.files } : {}) }, null, 2))}</pre></details></section>
<script>(${submitInventory.toString()})()</script>`;
}

function storageSummary(label, storage) {
  const previous = storage.observation?.method === 'previous';
  const previousApple = storage.apple_status === 'previous';
  const observed = storage.apple ? '' : storage.apple_status === 'stale'
    ? 'Apple’s last reading is out of date.' : 'Current Apple reading pending.';
  const comparable = storage.apple?.used_bytes > 0 && storage.accounted_bytes !== null;
  const delta = comparable ? 100 * (storage.accounted_bytes - storage.apple.used_bytes) / storage.apple.used_bytes : null;
  const variance = delta === null ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% from Apple’s reading`;
  return `<section><h2>${label}</h2>
<dl><dt>${previousApple ? 'Apple (previous)' : 'Apple'}</dt><dd>${amount(storage.apple?.used_bytes ?? null)}</dd>
<dt>${previous ? 'MakeRoom (previous)' : 'MakeRoom'}</dt><dd>${amount(storage.accounted_bytes)}</dd>
<dt>${previousApple ? 'Max (previous)' : 'Current Max'}</dt><dd>${amount(storage.apple?.capacity_bytes ?? null)}</dd></dl>
<p class="subtle">${observed || (previousApple ? 'Previous Apple reading · ' : 'Apple reading · ') + escape(storage.apple.observed_at)}${variance ? ' · ' + variance : ''}</p>
${storage.observation ? '<p class="subtle">' + (previous ? 'Previous inventory · ' : storage.observation.method === 'unavailable' ? 'Access unavailable · ' : 'Inventory reported · ') + escape(storage.observation.observed_at ?? 'Original date unavailable') + '</p>' : ''}
<details><summary>Coverage</summary><ul>${storage.coverage.map(item => `<li>${escape(item.source)} · ${escape(item.status)}${item.note ? ' · ' + escape(item.note) : ''}</li>`).join('')}</ul></details></section>`;
}

function fileList(volume, ranked, files, macHandoff) {
  return ranked.length ? '<ol>' + ranked.map(entry => {
    const file = files.get(entry.id);
    const location = file.locations.find(item => item.volume === volume);
    const pdf = file.content_type === 'application/pdf';
    const available = supportsPreview(file);
    const oldDate = file.modified_at || file.created_at;
    const when = file.modified_at ? 'Modified ' : 'Created ';
    const measure = location.occupied_bytes === null ? size(file.size_bytes) + ' file size · occupied space pending' : size(location.occupied_bytes) + ' occupied';
    const attach = available
      ? `<label for="${volume}-${escape(file.id)}">Attach ${escape(file.name)} for preview</label>
<input disabled type="file" id="${volume}-${escape(file.id)}" data-source="${escape(file.id)}" accept="${file.content_type === 'video/quicktime' ? '.mov,video/quicktime' : file.content_type}">
${file.preview_blocked ? '' : '<button hidden type="button" data-skip="' + escape(file.id) + '">Skip unavailable preview</button>'}
${pdf && file.size_bytes > 50_000_000 ? '<label><input type="checkbox" data-first-page> Preview only the first page</label>' : ''}`
      : '';
    const macAction = macHandoff && available && (!file.ambiguous || file.sha256 || location.path)
      ? '<button disabled type="button" data-mac-upload="' + escape(file.id) + '" aria-label="Create Mac upload link for ' + escape(file.name)
        + '">Create Mac upload link</button><p aria-live="polite"></p>' : '';
    const reason = file.preview_blocked ? 'Preview unavailable · ' + file.preview_blocked
      : !available ? 'Preview unavailable for this file type or size.'
      : file.ambiguous ? 'Preview pending · choose the exact copy from the displayed location.' : 'Preview pending.';
    return `<li id="file-${volume}-${escape(file.id)}"><strong>${escape(file.name)}</strong><p class="subtle">${escape(measure)}${location.path ? ' · ' + escape(location.path) : ''}${oldDate ? ' · ' + when + date(oldDate) : ''}</p>
<div data-preview="${escape(file.id)}" aria-live="polite">${escape(reason)}</div>${attach}${macAction}</li>`;
  }).join('') + '</ol>' : '<p>No verified file candidates for this location.</p>';
}

function storageFiles(label, volume, ranked, candidates, files, macHandoff) {
  const shown = new Set(ranked.map(entry => entry.id));
  const more = candidates.filter(entry => !shown.has(entry.id));
  return `<section><h2>${label} · Largest files</h2>${fileList(volume, ranked, files, macHandoff)}
${more.length ? '<details><summary>More files for preview</summary>' + fileList(volume, more, files, macHandoff) + '</details>' : ''}
</section>`;
}

export function storagePage({ id, inventory, reviews, example, scan, macHandoff = false }) {
  const style = `<style>textarea{display:block;width:100%;margin:.4rem 0;font:inherit;padding:.7rem}textarea::placeholder{color:#647069}pre{white-space:pre-wrap;overflow-wrap:anywhere}
.storage-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.storage-grid>section{margin-bottom:0}
.storage-workspace li input{margin-bottom:.5rem}.storage-workspace figure{margin:.75rem 0}.storage-workspace img{display:block;max-width:100%;max-height:18rem}h4{margin:.6rem 0 .2rem}form label{margin-top:1rem}@media(max-width:650px){.storage-grid{grid-template-columns:1fr}}</style>`;
  if (!inventory) return page(STORAGE_TITLE, style + intakePage(example, scan));
  const files = new Map(inventory.files.map(file => [file.id, file]));
  const candidates = inventory.preview_ranked ?? Object.fromEntries(Object.entries(inventory.ranked)
    .map(([volume, entries]) => [volume, entries.filter(entry => supportsPreview(files.get(entry.id)))]));
  const queues = Object.fromEntries(Object.entries(candidates).map(([volume, entries]) => [volume, entries.map(entry => entry.id)]));
  const complete = new Set(reviews.filter(review => review.evidence).map(review => review.source_id));
  const unavailable = new Set(inventory.files.filter(file => file.preview_blocked).map(file => file.id));
  const next = planPreviews(queues, complete, unavailable);
  return page(STORAGE_TITLE, style + `<div class="storage-workspace"><h1>Free up storage</h1>
<p>Private read-only ${inventory.scan?.diagnostic ? 'synthetic test' : 'review'} · <a href="/storage-workspace">Start a fresh review</a></p>
${inventory.scan?.reused ? '<p>Using a previous scan. The rankings and storage figures are from the earlier inventory.</p>' : ''}
${inventory.scan?.excluded ? '<p class="subtle">' + inventory.scan.excluded + ' out-of-scope file entries excluded.</p>' : ''}
<div class="storage-grid">${storageSummary('Your Mac', inventory.storage.mac)}${storageSummary('iCloud', inventory.storage.icloud)}</div>
<section id="file-preview-queue"><h2>File preview queue</h2>
<p>Continue into previews as part of this review. The queue starts with the largest eligible files, up to two successful previews per storage location. A file in both views is reviewed once.</p>
<ol id="next-previews">${next.map(id => '<li>' + escape(files.get(id).name) + '</li>').join('')}</ol>
<p id="preview-queue-status" role="status">${next.length ? 'Previews are waiting for approval to send the listed files for analysis.' : 'The automatic preview queue is complete.'}</p>
<details open><summary>Continue with Muse</summary>
<p>Before returning the review, ask once to send the named files for analysis if approval is still needed. Activate the approval checkbox and attach accessible files.</p>
${macHandoff ? '<p>Use <strong>Create Mac upload link</strong> for a supported file on the Mac or iCloud Drive, including files larger than the direct copy-out limit. If copies have the same name and size, use the specific folder the owner approved and select that exact path. Open the upload link using Muse Computer Control in the dedicated local Chrome window. Keep this original review open and wait for the evidence and MakeRoom review ID. If Mac access fails, report that the preview could not start.</p>' : ''}
<p>Report completed previews and any access gaps in Muse. A file listing gives location and size only.</p></details>
<label><input type="checkbox" id="preview-approval"> I approve sending the files I attach for analysis</label>
<label for="preview-files">Attach the approved files for preview</label><input id="preview-files" type="file" multiple disabled accept=".mov,.mp4,.pdf,.jpg,.jpeg,.png">
</section>
${storageFiles('Your Mac', 'mac', inventory.ranked.mac, candidates.mac, files, macHandoff)}${storageFiles('iCloud', 'icloud', inventory.ranked.icloud, candidates.icloud, files, macHandoff)}
</div><script type="module">import * as media from '/storage-workspace/assets/preview.js';
(${runPreviews.toString()})(${safeJSON({ id, files: inventory.files, reviews, queues, macHandoff })}, ${uploadBrowserFile.toString()}, media, ${reviewAttachment.toString()}, ${planPreviews.toString()}, ${runMacHandoffs.toString()})</script>`);
}
