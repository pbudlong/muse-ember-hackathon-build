export async function uploadBrowserFile(file, { type, sourceId, workspaceId, report, original, preparation, sourceSha, jobsPath = '/browser-review/jobs' }) {
  async function request(path, options) {
    const response = await fetch(path, options);
    const reply = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(reply.error || 'MakeRoom could not finish the file review.');
    return reply;
  }
  const post = data => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const job = await request(jobsPath, post({
    name: original?.name ?? file.name, size: file.size, content_type: type, approved: true,
    source_id: sourceId, workspace_id: workspaceId, preparation,
    source_size: original?.size, source_sha256: sourceSha,
  }));
  const route = jobsPath + '/' + job.id;
  if (job.status === 'uploading') {
    const parts = [];
    for (let offset = 0, part = 1; offset < file.size; offset += job.part_bytes, part++) {
      const chunk = file.slice(offset, offset + job.part_bytes);
      const endpoint = route + '/parts/' + part;
      const options = { method: 'PUT', body: chunk };
      let receipt;
      try { receipt = await request(endpoint, options); }
      catch { receipt = await request(endpoint, options); }
      parts.push(receipt);
      report('Uploading · ' + Math.round(100 * Math.min(offset + chunk.size, file.size) / file.size) + '%');
    }
    await request(route + '/complete', post({ parts }));
  }
  report('Reviewing the file…');
  let review = await request(route + '/analyze', { method: 'POST' });
  for (let attempt = 0; review.status === 'processing' && attempt < 45; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    review = await request(route);
  }
  return review;
}

export async function reviewAttachment(file, expected, {
  upload, media: { checkSource, firstPdfPage, prepareMovie }, workspaceId, jobsPath, report, firstPage,
}) {
  let prepared;
  let input = file, type = expected.content_type;
  const send = (preparation, sourceSha = expected.sha256) => upload(input, {
    type, sourceId: expected.id, workspaceId, jobsPath, report, original: file, preparation, sourceSha,
  });
  try {
    let review;
    const pdf = type === 'application/pdf';
    if (type === 'video/quicktime') {
      const sourceSha = await checkSource(file, expected.sha256);
      report('Preparing the QuickTime video with its audio…');
      prepared = await prepareMovie(file, report);
      input = prepared.attachment;
      type = 'video/mp4';
      review = await send('mov', sourceSha);
    } else if (!pdf || (!firstPage && file.size <= 1024 ** 3)) {
      review = await send('whole').catch(error => {
        if (!pdf || !error.message.includes('size')) throw error;
        return null;
      });
    }
    if (pdf && (!review || ['review', 'retry_upload'].includes(review.status))) {
      if (expected.sha256) report('Checking the selected PDF against the source…');
      const sourceSha = await checkSource(file, expected.sha256);
      report('Rendering the first page of the PDF…');
      input = await firstPdfPage(file);
      type = 'image/jpeg';
      review = await send('pdf_page', sourceSha);
    }
    return { review, input, type, release: prepared?.release };
  } catch (error) {
    await prepared?.release();
    throw error;
  }
}
