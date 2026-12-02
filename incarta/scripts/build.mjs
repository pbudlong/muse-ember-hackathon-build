import { build } from 'esbuild';
import { mkdir, copyFile, readFile, readdir } from 'node:fs/promises';
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
const files={};
for(const name of await readdir('assets')){
  const type=name.endsWith('.png')?'image/png':name.endsWith('.webp')?'image/webp':name.endsWith('.ttf')?'font/ttf':name.endsWith('.txt')?'text/plain; charset=utf-8':null;
  if(type)files['/assets/'+name]={type,data:(await readFile('assets/'+name)).toString('base64')};
}
const alertBundle=await build({entryPoints:['src/old-faithful-alert.js'],bundle:true,format:'esm',write:false,target:'es2022'});
const alertClient=alertBundle.outputFiles[0].text;
const client=await readFile('src/client.js','utf8'),mark=await readFile('assets/mark.svg','utf8');
await build({entryPoints:['src/worker.js'],bundle:true,format:'esm',target:'es2022',outfile:'dist/server/index.js',minify:true,loader:{'.html':'text','.css':'text','.gz':'binary'},plugins:[{name:'incarta-assets',setup(b){
 b.onResolve({filter:/^incarta:assets$/},()=>({path:'assets',namespace:'incarta'}));
 b.onLoad({filter:/.*/,namespace:'incarta'},()=>({contents:'export const client='+JSON.stringify(client)+',alertClient='+JSON.stringify(alertClient)+',mark='+JSON.stringify(mark)+',files='+JSON.stringify(files)+';',loader:'js'}));
}}]});
