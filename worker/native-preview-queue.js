export function supportsPreview(file) {
  return Boolean(file.content_type && file.size_bytes >= 24
    && (file.size_bytes <= 1024 ** 3 || file.content_type === 'application/pdf'));
}

export function planPreviews(queues, completed, skipped) {
  const next = new Set();
  for (const ids of Object.values(queues)) {
    const remaining = 2 - ids.filter(id => completed.has(id)).length;
    for (const id of ids.filter(id => !completed.has(id) && !skipped.has(id)).slice(0, Math.max(remaining, 0))) {
      next.add(id);
    }
  }
  return [...next];
}
