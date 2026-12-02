export async function uploadBrowserFile(file, { type, sourceId, workspaceId, report, original, preparation, sourceSha }) {
  async function request(path, options) {
    const response = await fetch(path, options);
    const reply = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(reply.error || 'MakeRoom could not finish the file review.');
    return reply;
  }
  const post = data => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const job = await request('/browser-review/jobs', post({
    name: original?.name ?? file.name, size: file.size, content_type: type, approved: true,
    source_id: sourceId, workspace_id: workspaceId, preparation,
    source_size: original?.size, source_sha256: sourceSha,
  }));
  const route = '/browser-review/jobs/' + job.id;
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
