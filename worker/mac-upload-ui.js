import { page } from './browser-review-ui.js';
import { reviewAttachment, uploadBrowserFile } from './browser-upload.js';

async function runMacUpload(upload, prepareReview, media) {
  const status = document.querySelector('#mac-upload-status');
  const form = document.querySelector('#mac-upload-form');
  const title = document.querySelector('#mac-source');
  const input = document.querySelector('#mac-file');
  const report = message => { status.textContent = message; };
  async function json(path, options) {
    const response = await fetch(path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'This Mac upload is unavailable.');
    return data;
  }
  try {
    const token = location.hash.slice(1);
    let id = new URL(location.href).searchParams.get('resume');
    if (token) {
      ({ id } = await json('/mac-upload/redeem', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      }));
      history.replaceState(null, '', '/mac-upload?resume=' + encodeURIComponent(id));
    }
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Open the private Mac upload link from your storage review.');
    const { file } = await json('/mac-upload/' + id);
    title.textContent = file.name + ' · ' + file.size_bytes.toLocaleString() + ' bytes';
    document.querySelector('#mac-copy-note').hidden = !file.ambiguous;
    input.accept = file.content_type === 'video/quicktime' ? '.mov,video/quicktime' : file.content_type;
    form.hidden = false;
    report('Choose the approved file from this Mac.');
    input.addEventListener('change', async () => {
      const selected = input.files[0];
      if (!selected) return;
      let release;
      input.disabled = true;
      try {
        if (selected.name !== file.name || selected.size !== file.size_bytes) {
          throw new Error('Choose the exact file shown above.');
        }
        if (file.ambiguous && !file.sha256) report('Fingerprinting the selected copy…');
        const verified = file.ambiguous && !file.sha256
          ? { ...file, sha256: await media.fingerprintSource(selected) } : file;
        const prepared = await prepareReview(selected, verified, {
          upload, media, report, jobsPath: '/mac-upload/' + id + '/jobs',
        });
        const { review } = prepared;
        release = prepared.release;
        if (review.status !== 'ready') throw new Error(review.message || 'MakeRoom could not finish the preview.');
        report('Preview ready in the original MakeRoom review. Review ID ' + review.id);
        form.hidden = true;
      } catch (error) {
        report(error.message);
      } finally {
        await release?.();
        input.value = '';
        input.disabled = false;
      }
    });
  } catch (error) {
    report(error.message);
  }
}

export function macUploadPage() {
  return page('Upload an approved file · MakeRoom', `<h1>Upload an approved file</h1>
<p>MakeRoom will put the preview in the original storage review.</p>
<section>
<p id="mac-source"></p>
<p id="mac-copy-note" hidden>Choose the approved copy from its specific folder. The evidence will describe the attached copy.</p>
<div id="mac-upload-form" hidden>
<label for="mac-file">Choose the approved file</label>
<input id="mac-file" type="file">
</div>
<p id="mac-upload-status" role="status">Opening the private Mac upload…</p>
</section>
<script type="module">import * as media from '/storage-workspace/assets/preview.js';
(${runMacUpload.toString()})(${uploadBrowserFile.toString()}, ${reviewAttachment.toString()}, media)</script>`);
}
