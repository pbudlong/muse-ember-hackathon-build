import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [markup, stylesheet, browserScript, source, fixtureText, video, still, middleStill, laterStill] = await Promise.all([
  readFile('worker/index.html', 'utf8'), readFile('worker/demo.css', 'utf8'),
  readFile('worker/demo.js', 'utf8'), readFile('worker/index.js', 'utf8'),
  readFile('fixtures/fixture.json', 'utf8'), readFile('fixtures/birthday.mp4'),
  readFile('fixtures/birthday-2s.jpg'), readFile('fixtures/birthday-8s.jpg'), readFile('fixtures/birthday-10s.jpg'),
]);
const fixture = JSON.parse(fixtureText);
if (video.length !== fixture.bytes || createHash('sha256').update(video).digest('hex') !== fixture.sha256) {
  throw new Error('The bundled video differs from the reviewed synthetic source.');
}
const assets = {
  markup, stylesheet, browserScript, fixture, video: video.toString('base64'),
  still: still.toString('base64'), middleStill: middleStill.toString('base64'), laterStill: laterStill.toString('base64'),
};
await mkdir('dist/server', { recursive: true });
await writeFile('dist/server/index.js', 'const assets = ' + JSON.stringify(assets) + ';\n' + source);
