import { copyFile, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist/.openai', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
await rm('dist/server', { recursive: true, force: true });
await build({
  entryPoints: ['worker/index.js'],
  outfile: 'dist/server/index.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
});
