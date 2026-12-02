const encoder = new TextEncoder();
const MAX_AGE = 30 * 60_000;
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');

async function key(guest) {
  return crypto.subtle.importKey('raw', encoder.encode(guest), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function newScan(guest, diagnostic) {
  const started = Date.now();
  const claim = [started, diagnostic ? 'fixtures' : 'real', crypto.randomUUID()].join('.');
  const signature = await crypto.subtle.sign('HMAC', await key(guest), encoder.encode(claim));
  return { id: claim + '.' + hex(signature), started, diagnostic };
}

export async function readScan(guest, id, Problem) {
  const match = typeof id === 'string' && /^(\d{13})\.(real|fixtures)\.[a-f0-9-]{36}\.([a-f0-9]{64})$/.exec(id);
  const started = Number(match?.[1]);
  if (!match || started > Date.now() || Date.now() - started > MAX_AGE) {
    throw new Problem(422, 'Open a fresh MakeRoom review and use the scan ID shown on that page.');
  }
  const signature = Uint8Array.from(match[3].match(/../g), pair => parseInt(pair, 16));
  const valid = await crypto.subtle.verify('HMAC', await key(guest), signature, encoder.encode(id.slice(0, -65)));
  if (!valid) throw new Problem(422, 'Open a fresh MakeRoom review in this browser.');
  return { id, started, diagnostic: match[2] === 'fixtures' };
}

export function scanObservation(input, scan, label, Problem) {
  const observed = typeof input?.observed_at === 'string' ? Date.parse(input.observed_at) : NaN;
  if (scan.reused) {
    if (input?.observed_at != null && (!Number.isFinite(observed) || observed > scan.started)) {
      throw new Problem(422, label + ' needs the original timestamp for the previous scan, or a blank timestamp if the date is unknown.');
    }
    return {
      method: !input || typeof input !== 'object' || Array.isArray(input) || input.method === 'unavailable'
        ? 'unavailable' : 'previous',
      observed_at: Number.isFinite(observed) ? new Date(observed).toISOString() : null,
    };
  }
  if (!['native', 'unavailable'].includes(input?.method)
      || !Number.isFinite(observed) || observed < scan.started || observed > Date.now() + 60_000) {
    throw new Problem(422, label + ' needs a current inventory or access-attempt timestamp. Select “Use previous scan” to reuse an earlier inventory the owner has approved.');
  }
  return { method: input.method, observed_at: new Date(observed).toISOString() };
}

export const diagnosticFiles = new Map([
  ['Synthetic Birthday.mp4', { bytes: 653190, sha: '8b6d162c803d8e0bb7bc1823bf3c75e340ceaa1292e238f06144b441d05a46e4' }],
  ['Synthetic Photos family recording.mov', { bytes: 1253608, sha: '01d6ed02ce6274115741faa757a31becb6e49f169647fb4c25b5d42a4ceca688' }],
  ['Synthetic family archive.pdf', { bytes: 512999677, sha: '05cec9a701cfb2c996f11888287bd633e82e32602630565f2a2800c8d4490d26' }],
]);

export function isTestFile(item) {
  const name = typeof item?.name === 'string' ? item.name.trim() : '';
  return item?.synthetic === true || diagnosticFiles.has(name)
    || /^(?:Synthetic Birthday(?: - \d+ (?:MB|GB))?\.mp4|Ranking sample \d{2}\.mp4)$/i.test(name)
    || (Array.isArray(item?.locations) && item.locations.some(location =>
      /(?:^|[/\\])(?:makeroom-(?:bounded-fixture|files-fixtures)|makeroom-(?:public-demo|site)[/\\]fixtures)(?:[/\\]|$)/i.test(location?.path ?? '')));
}
