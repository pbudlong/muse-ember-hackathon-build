export const LARGE_PDF_BYTES = 128 * 1024 ** 2;

const prefixLimit = 2 * 1024 ** 2;
const trailerLimit = 64 * 1024;
const decoder = new TextDecoder('latin1');
const encoder = new TextEncoder();
const nonWhitespace = /[^\x00\t\n\f\r ]/;
const startXref = /(startxref[ \t\r\n]+)([0-9]+)([ \t\r\n]+%%EOF[ \t\r\n]*)$/;

async function readRange(bucket, key, offset, length) {
  const object = await bucket.get(key, { range: { offset, length } });
  if (!object) return null;
  const input = new Uint8Array(await object.arrayBuffer());
  return input.length === length ? input : null;
}

// Only compact a classic PDF with one cross-reference table and a verified
// whitespace gap after every indirect object. All object offsets stay intact.
export async function removePdfPadding(bucket, key, size) {
  if (size < LARGE_PDF_BYTES) return null;
  const [head, tail] = await Promise.all([
    readRange(bucket, key, 0, prefixLimit),
    readRange(bucket, key, size - trailerLimit, trailerLimit),
  ]);
  if (!head || !tail) return null;

  const prefix = decoder.decode(head);
  const lastObjectEnd = prefix.lastIndexOf('endobj');
  if (lastObjectEnd < 0 || !prefix.startsWith('%PDF-')
      || /\/(?:ByteRange|Linearized)\b|#[0-9a-f]{2}/i.test(prefix)) return null;
  const gapStart = lastObjectEnd + 'endobj'.length;
  if (nonWhitespace.test(prefix.slice(gapStart))) return null;

  const ending = decoder.decode(tail);
  const xrefStart = Number(startXref.exec(ending)?.[2]);
  const xrefInTail = xrefStart - (size - tail.length);
  if (!Number.isSafeInteger(xrefInTail) || xrefInTail < 0
      || nonWhitespace.test(ending.slice(0, xrefInTail))) return null;
  const xref = ending.slice(xrefInTail);
  if (/[^\t\n\r -~]/.test(xref)) return null;
  const match = /^xref[ \t]*\r?\n0[ \t]+(\d+)[ \t]*\r?\n((?:\d{10} \d{5} [nf][ \t]*\r?\n)+)trailer\b([\s\S]*)$/.exec(xref);
  if (!match || /\/(?:Prev|XRefStm|Encrypt)\b|#[0-9a-f]{2}/i.test(match[3])) return null;
  const entries = match[2].trimEnd().split(/\r?\n/);
  if (entries.length !== Number(match[1]) || entries[0][17] !== 'f') return null;
  const objectCount = entries.filter(line => line[17] === 'n').length;
  if (!objectCount || !entries.every((line, objectNumber) => {
    if (line[17] === 'f') return true;
    const offset = Number(line.slice(0, 10));
    const generation = Number(line.slice(11, 16));
    return offset < lastObjectEnd && new RegExp(`^${objectNumber}\\s+${generation}\\s+obj\\b`).test(prefix.slice(offset, offset + 64));
  })) return null;

  const gapLength = size - tail.length - head.length;
  const gap = await bucket.get(key, { range: { offset: head.length, length: gapLength } });
  if (!gap) return null;
  let checked = 0;
  for await (const chunk of gap.body) {
    if (nonWhitespace.test(decoder.decode(chunk))) return null;
    checked += chunk.length;
  }
  if (checked !== gapLength) return null;

  const separator = encoder.encode('\n');
  const newXrefOffset = gapStart + separator.length;
  const relocated = encoder.encode(xref.replace(startXref, (_, before, original, after) => before + newXrefOffset + after));
  const compact = new Uint8Array(newXrefOffset + relocated.length);
  compact.set(head.subarray(0, gapStart));
  compact.set(separator, gapStart);
  compact.set(relocated, newXrefOffset);
  return compact;
}
