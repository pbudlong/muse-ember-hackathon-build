import { escape, page } from './browser-review-ui.js';
import { uploadBrowserFile } from './browser-upload.js';

const size = bytes => {
  if (bytes === null) return 'Pending';
  const units = bytes >= 1e9 ? ['GB', 1e9] : bytes >= 1e6 ? ['MB', 1e6] : bytes >= 1e3 ? ['KB', 1e3] : ['bytes', 1];
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(bytes / units[1]) + ' ' + units[0];
};
const safeJSON = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const amount = value => value === null ? 'Pending' : size(value);
const date = value => value ? escape(value.slice(0, 10)) : '';
const limit = 1024 ** 3;

function submitInventory() {
  const form = document.querySelector('form');
  const status = document.querySelector('#intake-status');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = 'Preparing your private workspace…';
    try {
      const inventory = JSON.parse(form.querySelector('textarea').value);
      const response = await fetch('/storage-workspace/intake', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(inventory),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      location.assign(result.path);
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'The inventory must be valid JSON.' : error.message;
      button.disabled = false;
    }
  });
}

function runPreviews(config, upload) {
  const consent = document.querySelector('#preview-approval');
  const inputs = [...document.querySelectorAll('input[data-source]')];
  const files = new Map(config.files.map(file => [file.id, file]));
  const rows = new Map();
  const active = new Set();
  const done = new Set();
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
    for (const input of inputs) input.disabled = !consent.checked || active.has(input.dataset.source) || done.has(input.dataset.source);
  }
  function state(id, message) {
    for (const row of rows.get(id) || []) row.textContent = message;
  }
  function showEvidence(id, evidence) {
    for (const row of rows.get(id) || []) {
      row.replaceChildren(element('p', evidence.summary));
      if (evidence.quote) row.append(element('blockquote', '“' + evidence.quote + '”'));
      if (evidence.timeline) {
        row.append(element('p', 'Approximate speech time ' + clock(evidence.timeline.start_ms) + '–' + clock(evidence.timeline.end_ms)));
      }
      if (evidence.page) row.append(element('p', 'Source page ' + evidence.page));
      row.append(element('h4', 'Why it’s worth keeping'), element('p', evidence.keep_reason));
      if (evidence.coverage_note) row.append(element('p', evidence.coverage_note));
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
  for (const existing of config.reviews) {
    if (existing.evidence) {
      done.add(existing.source_id);
      showEvidence(existing.source_id, existing.evidence);
    } else if (existing.status === 'review') {
      state(existing.source_id, 'Preview unavailable for this review.');
    }
  }
  sync();
  for (const input of inputs) input.addEventListener('change', async () => {
    const id = input.dataset.source;
    const file = input.files[0];
    const expected = files.get(id);
    if (!file || !consent.checked || active.has(id) || done.has(id)) return;
    if (file.name !== expected.name || file.size !== expected.size_bytes) {
      state(id, 'Choose the exact file shown in this row.');
      input.value = '';
      return;
    }
    active.add(id);
    sync();
    try {
      const result = await upload(file, { type: expected.content_type, sourceId: id, workspaceId: config.id, report: message => state(id, message) });
      if (result.file_id !== id || result.bytes !== expected.size_bytes || result.status !== 'ready' || !result.evidence) {
        state(id, result.evidence?.message || 'Preview unavailable for this review.');
      } else {
        done.add(id);
        showEvidence(id, result.evidence);
        const image = await sourceImage(file, expected.content_type, result.evidence.timeline).catch(() => null);
        showImage(id, image, expected.name);
      }
    } catch (error) {
      state(id, error.message);
    } finally {
      active.delete(id);
      input.value = '';
      sync();
    }
  });
}

function intakePage(example) {
  return `<h1>Free up storage</h1>
<p>Review your Mac and iCloud storage. This workspace only reads information you share with MakeRoom.</p>
<section><h2>Storage overview</h2><p>Your Mac and iCloud · Waiting for current readings</p>
<details open><summary>Send a read-only inventory with Muse</summary>
<ol>
<li>Use Muse’s built-in read-only Mac and iCloud access to check current Apple Storage readings. Include the observation time. Leave a reading blank if you cannot verify it.</li>
<li>Find the largest files from accessible locations. Include the filename, date, size, location, and any verified space occupied on each destination. Reuse a file ID across destinations only when it is the same file. Report gaps for Mac folders, iCloud Drive, Photos, Messages, and Backups.</li>
<li>Enter the inventory as JSON here and choose <strong>Show storage review</strong>. The workspace ranks the files automatically. Keep restricted or unavailable sources marked as gaps.</li>
<li>After the owner approves sending files for previews, attach the accessible ranked files to their exact rows using the browser. Leave a preview unavailable when the source cannot be retrieved. Show the resulting evidence beside the corresponding file.</li>
</ol>
<a href="/storage-workspace/intake">View inventory format</a>
</details>
<form><label for="inventory">Storage inventory from Muse</label>
<textarea id="inventory" rows="8" required spellcheck="false" placeholder="${escape(JSON.stringify(example, null, 2))}"></textarea>
<button>Show storage review</button><p id="intake-status" role="status"></p></form></section>
<script>(${submitInventory.toString()})()</script>`;
}

function storageSummary(label, storage) {
  const observed = storage.apple ? '' : storage.apple_status === 'stale'
    ? 'Apple’s last reading is out of date.' : 'Current Apple reading pending.';
  const comparable = storage.apple?.used_bytes > 0 && storage.accounted_bytes !== null;
  const delta = comparable ? 100 * (storage.accounted_bytes - storage.apple.used_bytes) / storage.apple.used_bytes : null;
  const variance = delta === null ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% from Apple’s reading`;
  return `<section><h2>${label}</h2>
<dl><dt>Apple</dt><dd>${amount(storage.apple?.used_bytes ?? null)}</dd>
<dt>MakeRoom</dt><dd>${amount(storage.accounted_bytes)}</dd>
<dt>Current Max</dt><dd>${amount(storage.apple?.capacity_bytes ?? null)}</dd></dl>
<p class="subtle">${observed || 'Apple reading · ' + escape(storage.apple.observed_at)}${variance ? ' · ' + variance : ''}</p>
<details><summary>Coverage</summary><ul>${storage.coverage.map(item => `<li>${escape(item.source)} · ${escape(item.status)}${item.note ? ' · ' + escape(item.note) : ''}</li>`).join('')}</ul></details></section>`;
}

function fileList(label, volume, ranked, files) {
  return `<section><h2>${label} · Largest files</h2>${ranked.length ? '<ol>' + ranked.map(entry => {
    const file = files.get(entry.id);
    const location = file.locations.find(item => item.volume === volume);
    const available = file.content_type && file.size_bytes >= 24 && file.size_bytes <= limit && !file.needs_digest;
    const oldDate = file.modified_at || file.created_at;
    const when = file.modified_at ? 'Modified ' : 'Created ';
    const measure = location.occupied_bytes === null ? size(file.size_bytes) + ' file size · occupied space pending' : size(location.occupied_bytes) + ' occupied';
    const attach = available
      ? `<label for="${volume}-${escape(file.id)}">Attach ${escape(file.name)} for preview</label>
<input disabled type="file" id="${volume}-${escape(file.id)}" data-source="${escape(file.id)}" accept="${file.content_type}">`
      : '';
    const reason = file.needs_digest ? 'Preview pending · matching files require a verified source hash.'
      : available ? 'Preview pending.' : 'Preview unavailable for this file type or size.';
    return `<li><strong>${escape(file.name)}</strong><p class="subtle">${escape(measure)}${location.path ? ' · ' + escape(location.path) : ''}${oldDate ? ' · ' + when + date(oldDate) : ''}</p>
<div data-preview="${escape(file.id)}" aria-live="polite">${reason}</div>${attach}</li>`;
  }).join('') + '</ol>' : '<p>No verified file candidates for this location.</p>'}</section>`;
}

export function storagePage({ id, inventory, reviews, example }) {
  const style = `<style>textarea{display:block;width:100%;margin:.4rem 0;font:inherit;padding:.7rem}textarea::placeholder{color:#647069}
.storage-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.storage-grid>section{margin-bottom:0}
.storage-workspace li input{margin-bottom:.5rem}.storage-workspace figure{margin:.75rem 0}.storage-workspace img{display:block;max-width:100%;max-height:18rem}h4{margin:.6rem 0 .2rem}form label{margin-top:1rem}@media(max-width:650px){.storage-grid{grid-template-columns:1fr}}</style>`;
  if (!inventory) return page('Your storage', style + intakePage(example));
  const files = new Map(inventory.files.map(file => [file.id, file]));
  return page('Your storage', style + `<div class="storage-workspace"><h1>Free up storage</h1>
<p>Private read-only review · <a href="/storage-workspace">Start a fresh review</a></p>
<div class="storage-grid">${storageSummary('Your Mac', inventory.storage.mac)}${storageSummary('iCloud', inventory.storage.icloud)}</div>
<section><h2>File previews</h2><p>Review the largest accessible files. Only attach copies the owner approves for analysis by the AI service.</p>
<label><input type="checkbox" id="preview-approval"> I approve sending the files I attach for analysis</label></section>
${fileList('Your Mac', 'mac', inventory.ranked.mac, files)}${fileList('iCloud', 'icloud', inventory.ranked.icloud, files)}
</div><script>(${runPreviews.toString()})(${safeJSON({ id, files: inventory.files, reviews })}, ${uploadBrowserFile.toString()})</script>`);
}
