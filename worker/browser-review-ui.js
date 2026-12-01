const escape = (value = '') => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function page(title, body) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · MakeRoom</title>
<style>
:root{color-scheme:light;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#202821;background:#f0f3ed}
*{box-sizing:border-box}body{margin:0}header{border-bottom:1px solid #d8e0d5;background:#f9faf6}
nav,main{max-width:860px;margin:auto;padding:18px clamp(20px,5vw,50px)}
nav{display:flex;justify-content:space-between;gap:16px}a{color:#255938;text-underline-offset:3px}
main{padding-top:clamp(28px,7vw,64px)}h1{font-size:clamp(2rem,7vw,3.9rem);letter-spacing:-.06em;line-height:1.05;margin:0 0 14px;overflow-wrap:anywhere}
h2{font-size:1.1rem;letter-spacing:-.015em;margin:0 0 10px}p{margin:0 0 14px}
section,li,details.record{background:#fff;border:1px solid #d8e0d5;padding:18px 20px;border-radius:12px}
section{margin:20px 0}ol{list-style-position:inside;margin:0;padding:0;display:grid;gap:8px}li{overflow-wrap:anywhere}
label{display:block;font-weight:640;margin-bottom:8px}input{font:inherit;max-width:100%}
button{padding:10px 16px;font:inherit;font-weight:650;border:1px solid #255938;border-radius:7px;background:#235337;color:#fff;cursor:pointer;margin-top:15px}
button:disabled{opacity:.55;cursor:default}small,.subtle{color:#495949;font-size:.91rem}
progress{width:100%;height:.6rem;display:block;margin-top:13px;accent-color:#255938}
.row-title{font-weight:650}.row-state{display:block;color:#495949}.row-preview{display:block;margin-top:5px}
blockquote{margin:14px 0;padding-left:14px;border-left:3px solid #79a185}summary{cursor:pointer;font-weight:650}
dl{display:grid;grid-template-columns:minmax(100px,auto) 1fr;gap:8px 16px}dt{color:#495949}dd{margin:0;overflow-wrap:anywhere}
</style><header><nav><strong>MakeRoom</strong><a href="/browser-review">Private review</a></nav></header>
<main>${body}</main></html>`;
}

function runUpload(config) {
  const form = document.querySelector('form');
  const picker = document.querySelector('#files');
  const submit = form.querySelector('button');
  const status = document.querySelector('#status');
  const output = document.querySelector('#ranking');
  const list = output.querySelector('ol');
  const more = document.querySelector('#more');
  const all = more.querySelector('ol');
  const sizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const media = { mp4: 'video/mp4', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
  const sizeLabel = bytes => bytes >= 1e9 ? sizeFormat.format(bytes / 1e9) + ' GB' : sizeFormat.format(bytes / 1e6) + ' MB';
  const statusMessages = new Map();
  const download = document.querySelector('#export');
  const results = new Map();
  let selected = [];
  async function request(path, options) {
    const response = await fetch(path, options);
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || 'MakeRoom returned HTTP ' + response.status + '.');
    return value;
  }
  function json(method, data) {
    return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
  }
  function render(entries) {
    output.hidden = !entries.length;
    more.hidden = entries.length <= 10;
    list.replaceChildren();
    all.replaceChildren();
    for (const [index, file] of entries.entries()) {
      const item = document.createElement('li');
      const heading = document.createElement('span');
      heading.className = 'row-title';
      heading.textContent = file.name;
      const info = document.createElement('span');
      info.className = 'row-state';
      info.textContent = sizeLabel(file.size) + ' · Modified ' + new Date(file.lastModified).toLocaleDateString();
      const detail = document.createElement('span');
      detail.className = 'row-preview';
      detail.textContent = 'Awaiting approval';
      item.append(heading, info, detail);
      (index < 10 ? list : all).append(item);
      statusMessages.set(file, detail);
    }
  }
  picker.addEventListener('change', () => {
    selected = [...picker.files].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)).slice(0, 100);
    statusMessages.clear();
    results.clear();
    download.hidden = true;
    render(selected);
    status.textContent = '';
    submit.disabled = !selected.length;
  });
  download.addEventListener('click', () => {
    const reviews = selected.map((file, index) => ({
      rank: index + 1, name: file.name, bytes: file.size,
      modified_at: new Date(file.lastModified).toISOString(),
      ...(results.get(file) || { status: 'pending' }),
    }));
    const url = URL.createObjectURL(new Blob([JSON.stringify({ reviews }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'MakeRoom-review-results.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  async function upload(file) {
    const detail = statusMessages.get(file);
    const type = media[file.name.split('.').at(-1).toLowerCase()];
    if (!type || file.size < 24 || file.size > config.maxBytes) {
      const message = 'File type or size outside this upload path.';
      detail.textContent = 'Review · ' + message;
      results.set(file, { status: 'review', evidence: { message } });
      return;
    }
    const job = await request('/browser-review/jobs', json('POST', {
      name: file.name, size: file.size, content_type: type, approved: true,
    }));
    const route = '/browser-review/jobs/' + job.id;
    const parts = [];
    const progress = document.createElement('progress');
    progress.max = file.size;
    for (let offset = 0, part = 1; offset < file.size; offset += job.part_bytes, part++) {
      const chunk = file.slice(offset, offset + job.part_bytes);
      const endpoint = route + '/parts/' + part;
      const options = { method: 'PUT', body: chunk };
      let receipt;
      try { receipt = await request(endpoint, options); }
      catch { receipt = await request(endpoint, options); }
      parts.push(receipt);
      progress.value = Math.min(offset + chunk.size, file.size);
      detail.replaceChildren('Uploading · ' + Math.round(100 * progress.value / file.size) + '%', progress);
    }
    await request(route + '/complete', json('POST', { parts }));
    detail.textContent = 'Sending the whole file for analysis…';
    const result = await request(route + '/analyze', { method: 'POST' });
    results.set(file, result);
    detail.textContent = result.evidence?.scope_label
      ? result.evidence.scope_label + ' · ' + result.evidence.summary
      : 'Review · ' + (result.evidence?.message || result.status);
    if (result.status === 'ready') {
      const expanded = document.createElement('details');
      const toggle = document.createElement('summary');
      toggle.textContent = 'Why keep it';
      const reason = document.createElement('p');
      reason.textContent = result.evidence.keep_reason;
      expanded.append(toggle, reason);
      if (result.evidence.quote || result.evidence.page) {
        const proof = document.createElement('p');
        const timeline = result.evidence.timeline;
        const anchor = timeline ? ' · ' + (timeline.start_ms / 1000) + '–' + (timeline.end_ms / 1000) + 's'
          : result.evidence.page ? 'Page ' + result.evidence.page : '';
        proof.textContent = result.evidence.quote ? '“' + result.evidence.quote + '”' + anchor : anchor;
        expanded.append(proof);
      }
      if (result.evidence.coverage_note) {
        const note = document.createElement('p');
        note.textContent = result.evidence.coverage_note;
        expanded.append(note);
      }
      detail.append(expanded);
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    picker.disabled = true;
    for (const [index, file] of selected.entries()) {
      status.textContent = 'Preparing review ' + (index + 1) + ' of ' + selected.length;
      try { await upload(file); }
      catch (error) {
        statusMessages.get(file).textContent = 'Review · ' + error.message;
        results.set(file, { status: 'review', evidence: { message: error.message } });
      }
      download.hidden = false;
    }
    status.textContent = 'Review queue finished.';
    picker.disabled = false;
  });
}

export function browserReviewPage(config) {
  return page('Review large files', `<h1>Review large files</h1>
<p>Choose the files you want Ember to review. MakeRoom starts with the largest and keeps the evidence with each file.</p>
<section><form>
<label for="files">Files to review</label>
<input type="file" id="files" name="files" accept=".mp4,.pdf,.jpg,.jpeg,.png" multiple>
<p class="subtle">MP4, PDF, JPEG or PNG. Up to 1 GiB per file, 100 files per review.</p>
<button disabled>Approve upload and review</button>
<p id="status" role="status"></p>
</form></section>
<section id="ranking" hidden><h2>10 largest files selected</h2><ol></ol></section>
<details id="more" class="record" hidden><summary>Other selected files</summary><ol start="11"></ol></details>
<button id="export" type="button" hidden>Download review results</button>
<script>(${runUpload.toString()})(${JSON.stringify(config)})</script>`);
}

const time = ms => {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' + Math.floor(ms % 1000 / 100);
};

export function browserReviewResult(row) {
  const card = row.evidence ?? {};
  const ready = row.status === 'ready';
  const anchor = card.timeline ? time(card.timeline.start_ms) + '–' + time(card.timeline.end_ms)
    : card.page ? 'Page ' + card.page : '';
  const progress = ['uploading', 'uploaded', 'processing'].includes(row.status);
  return page(row.name, `<h1>${escape(row.name)}</h1>
<p class="subtle">${row.bytes.toLocaleString('en-US')} bytes · ${escape(ready ? card.scope_label : row.status)}</p>
<section aria-labelledby="evidence"><h2 id="evidence">Evidence</h2>${ready ? `
<p>${escape(card.summary)}</p>
${anchor ? '<p class="subtle">' + escape(anchor) + '</p>' : ''}
${card.quote ? '<blockquote>“' + escape(card.quote) + '”</blockquote>' : ''}
<h2>Reason to keep</h2><p>${escape(card.keep_reason)}</p>
${card.coverage_note ? '<p class="subtle">' + escape(card.coverage_note) + '</p>' : ''}
` : '<p>' + escape(card.message || (progress ? 'This review is still in progress.' : 'This file needs review.')) + '</p>'}
</section>
${ready ? `<details class="record"><summary>Review details</summary>
<ul>${card.details.map(detail => '<li>' + escape(detail) + '</li>').join('')}</ul>
<dl>
<dt>File ID</dt><dd>${escape(row.file_id)}</dd><dt>Model</dt><dd>${escape(card.model)}</dd>
<dt>Input SHA-256</dt><dd>${escape(card.input_sha256)}</dd><dt>Response ID</dt><dd>${escape(card.response_id)}</dd>
</dl></details>` : ''}
<p><a href="/browser-review/jobs/${escape(row.id)}">Open JSON receipt</a></p>`);
}
