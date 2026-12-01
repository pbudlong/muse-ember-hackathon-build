const get = id => document.getElementById(id);
const run = get('run');
const picker = get('fixture');
const send = get('send');
const copy = get('copy');
const status = get('status');
let receipt;

async function request(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || 'The synthetic review could not be loaded.');
  }
  return response;
}

const time = milliseconds => (milliseconds / 1000).toFixed(1) + 's';

async function showReview(file) {
  status.textContent = 'Verifying the upload and running Ember…';
  get('result').hidden = true;
  const response = await request('/api/demo/review', {
    method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: file,
  });
  receipt = await response.json();
  if (receipt.analysis_mode !== 'live_ember' || !receipt.evidence?.response_id) {
    throw new Error('A fresh Ember result did not arrive. Reload the demo and try again.');
  }
  const evidence = receipt.evidence;
  status.textContent = 'Upload verified';
  get('scope').textContent = evidence.scope_label + ' · Live Ember result';
  get('description').textContent = evidence.summary;
  const quote = get('quote');
  quote.hidden = !evidence.quote;
  const timeline = evidence.timeline;
  quote.textContent = evidence.quote ? '“' + evidence.quote + '”' + (timeline ? ' · ' + time(timeline.start_ms) + '–' + time(timeline.end_ms) : '') : '';
  get('reason').textContent = evidence.keep_reason;
  get('still').closest('figure').hidden = !evidence.still_path;
  get('details').querySelector('summary').textContent = evidence.still_path ? 'Show source frame and receipt' : 'Show Ember receipt';
  if (evidence.still_path) {
    get('still').src = evidence.still_path;
    const link = document.createElement('a');
    link.href = evidence.still_path;
    link.textContent = 'Source still at ' + time(evidence.still_time_ms);
    const note = evidence.still_in_speech_range === false ? ' · Outside Ember’s estimated speech range' : '';
    get('frame-time').replaceChildren(link, note);
  }
  const responseID = 'Ember response ' + evidence.response_id;
  const responseLabel = get('response-id');
  if (responseLabel) responseLabel.textContent = responseID;
  get('transfer').textContent = 'Transfer receipt ' + receipt.transfer_id + (responseLabel ? '' : ' · ' + responseID);
  copy.textContent = 'Copy JSON receipt';
  get('result').hidden = false;
}

run.addEventListener('click', async () => {
  run.disabled = true;
  send.disabled = true;
  try {
    const sample = await request('/fixtures/synthetic-birthday.mp4');
    await showReview(await sample.blob());
  } catch (error) {
    status.textContent = error.message;
  } finally {
    run.disabled = false;
    send.disabled = !picker.files.length;
  }
});

picker.addEventListener('change', () => { send.disabled = run.disabled || !picker.files.length; });
send.addEventListener('click', async () => {
  const localStatus = get('local-status');
  send.disabled = true;
  run.disabled = true;
  picker.disabled = true;
  try {
    localStatus.textContent = 'Checking the file on this device…';
    const file = picker.files[0];
    const fixture = await (await request('/api/demo')).json();
    if (file.size !== fixture.bytes) throw new Error('Choose the exact demo file from the download above.');
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const checksum = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
    if (checksum !== fixture.sha256) throw new Error('Choose the exact demo file from the download above.');
    await showReview(file);
    get('details').open = true;
    localStatus.textContent = 'Verified. The evidence is shown above.';
  } catch (error) {
    localStatus.textContent = error.message;
  } finally {
    picker.disabled = false;
    run.disabled = false;
    send.disabled = !picker.files.length;
  }
});

copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(receipt, null, 2));
    copy.textContent = 'Receipt copied';
  } catch {
    copy.textContent = 'Clipboard unavailable';
  }
});
