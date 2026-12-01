const get = id => document.getElementById(id);
const button = get('start-review');
const status = get('review-status');
const rows = new Map();
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });

function element(tag, text, style) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (style) item.className = style;
  return item;
}

function size(bytes) {
  if (bytes >= 1e9) return format.format(bytes / 1e9) + ' GB';
  if (bytes >= 1e6) return format.format(bytes / 1e6) + ' MB';
  return format.format(bytes / 1e3) + ' KB';
}

function time(ms) {
  const tenths = Math.round(ms / 100);
  const seconds = Math.floor(tenths / 10);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' + tenths % 10;
}

async function request(path, method = 'GET') {
  const response = await fetch(path, { method });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'The review could not be loaded.');
  return body;
}

function renderVolume(volume) {
  const item = element('article');
  const meter = element('meter');
  meter.max = volume.capacity_bytes;
  meter.value = volume.used_bytes;
  meter.setAttribute('aria-label', 'Storage used on ' + volume.name);
  item.append(
    element('h3', volume.name),
    element('p', size(volume.used_bytes) + ' of ' + size(volume.capacity_bytes) + ' used', 'volume-total'),
    meter,
    element('p', size(volume.capacity_bytes - volume.used_bytes) + ' available', 'meta'),
  );
  return item;
}

function renderFile(file) {
  const item = element('li');
  const card = element('article');
  const metadata = element('p', [size(file.bytes), file.locations.join(' + ') + ' / ' + file.folder,
    'Modified ' + dateFormat.format(new Date(file.date))].join(' · '), 'meta');
  const preview = element('div', 'Preview appears after the storage review starts.', 'file-preview');
  card.append(element('h3', file.name), metadata, preview);
  item.append(card);
  rows.set(file.file_id, preview);
  return item;
}

function renderEvidence(row, receipt) {
  const proof = receipt.evidence;
  row.replaceChildren(element('p', proof.summary));
  if (proof.quote) {
    row.append(element('blockquote', '“' + proof.quote + '”'));
    if (proof.timeline) {
      row.append(element('p', 'Approximate speech time ' + time(proof.timeline.start_ms) + '–' + time(proof.timeline.end_ms), 'meta'));
    }
  }
  row.append(element('h4', 'Why it’s worth keeping'), element('p', proof.keep_reason));
  if (proof.still_path) {
    const caption = proof.still_time_ms === null ? 'Open source image' : 'Source still at ' + time(proof.still_time_ms);
    const figure = element('figure');
    const image = element('img');
    image.src = proof.still_path;
    image.alt = 'Source preview from ' + receipt.name;
    const label = element('figcaption');
    const link = element('a', caption);
    link.href = proof.still_path;
    label.append(link);
    if (proof.still_in_speech_range === false) label.append(' · Outside the estimated speech range');
    figure.append(image, label);
    row.append(figure);
  }
  const details = element('details');
  details.append(element('summary', 'Review details'), element('p', 'MakeRoom review ID ' + receipt.transfer_id, 'meta'));
  row.append(details);
}

async function reviewStorage(files) {
  button.disabled = true;
  let finished = 0;
  let ready = 0;
  status.textContent = 'Preparing previews for ' + files.length + ' files…';
  for (const file of files) rows.get(file.file_id).textContent = 'Preparing preview…';
  await Promise.all(files.map(async file => {
    const row = rows.get(file.file_id);
    try {
      const receipt = await request(file.review_path, 'POST');
      if (receipt.file_id !== file.file_id || receipt.bytes !== file.bytes || receipt.status !== 'ready') {
        throw new Error('The file review could not be verified.');
      }
      renderEvidence(row, receipt);
      ready++;
    } catch (error) {
      row.textContent = 'Preview unavailable. ' + error.message;
    }
    finished++;
    status.textContent = 'Reviewed ' + finished + ' of ' + files.length + ' files.';
  }));
  status.textContent = ready === files.length
    ? 'Storage review complete. Previews are ready for all ' + ready + ' files.'
    : 'Storage review complete. ' + ready + ' of ' + files.length + ' previews are ready.';
  button.textContent = 'Review again';
  button.disabled = false;
}

try {
  const { volumes, files } = JSON.parse(get('storage-snapshot').textContent);
  get('volumes').append(...volumes.map(renderVolume));
  get('ranked-files').append(...files.map(renderFile));
  status.textContent = '';
  button.disabled = false;
  button.addEventListener('click', () => reviewStorage(files));
} catch (error) {
  status.textContent = error.message;
}
