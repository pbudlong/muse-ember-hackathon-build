import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [homeMarkup, markup, stylesheet, browserScript, source, storageMarkup, storageScript, catalogText] = await Promise.all([
  readFile('worker/home.html', 'utf8'),
  readFile('worker/index.html', 'utf8'), readFile('worker/demo.css', 'utf8'),
  readFile('worker/demo.js', 'utf8'), readFile('worker/index.js', 'utf8'),
  readFile('worker/storage.html', 'utf8'), readFile('worker/storage.js', 'utf8'),
  readFile('fixtures/storage.json', 'utf8'),
]);
const storage = JSON.parse(catalogText);
const media = {};
for (const file of storage.files) {
  const bytes = await readFile('fixtures/' + file.asset);
  if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
    throw new Error(file.name + ' differs from the approved synthetic source.');
  }
  media[file.asset_path] = { type: file.content_type, base64: bytes.toString('base64') };
  for (const frame of file.frames) {
    const path = '/fixtures/' + frame.asset;
    if (!media[path]) {
      media[path] = { type: 'image/jpeg', base64: (await readFile('fixtures/' + frame.asset)).toString('base64') };
    }
  }
}
const assets = { homeMarkup, markup, stylesheet, browserScript, storageMarkup, storageScript, storage, media };
await mkdir('dist/server', { recursive: true });
await writeFile('dist/server/index.js', 'const assets = ' + JSON.stringify(assets) + ';\n' + source);
