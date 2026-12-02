import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist/.openai', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
await rm('dist/server', { recursive: true, force: true });
const [browser, pdfWorker] = await Promise.all([
  build({ entryPoints: ['worker/native-preview-media.js'], bundle: true, minify: true,
    format: 'esm', target: 'es2022', write: false }),
  readFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'utf8'),
]);
await build({
  entryPoints: ['worker/index.js'],
  outfile: 'dist/server/index.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  plugins: [{
    name: 'browser-assets',
    setup(builder) {
      builder.onResolve({ filter: /^makeroom:browser-assets$/ }, () => ({ path: 'browser-assets', namespace: 'makeroom' }));
      builder.onLoad({ filter: /.*/, namespace: 'makeroom' }, () => ({
        loader: 'js',
        contents: 'export const previewScript=' + JSON.stringify(browser.outputFiles[0].text)
          + ';export const pdfWorker=' + JSON.stringify(pdfWorker) + ';',
      }));
    },
  }],
});
