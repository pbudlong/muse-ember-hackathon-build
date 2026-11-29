import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist/.openai', { recursive: true });
await mkdir('dist/server', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
await copyFile('worker/index.js', 'dist/server/index.js');
await copyFile('worker/storage.js', 'dist/server/storage.js');
await copyFile('worker/ember-budget.js', 'dist/server/ember-budget.js');
await copyFile('worker/file-evidence.js', 'dist/server/file-evidence.js');
