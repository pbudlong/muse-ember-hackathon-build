const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const origin = 'https://incarta.pete887281.chatgpt.site';
const timestamp = () => new Date().toISOString().slice(11,23) + 'Z';
function emit(kind, body) {
  process.stdout.write('[' + timestamp() + '] ' + kind + '\n');
  for (const [key,value] of Object.entries(body)) {
    if (value != null) process.stdout.write('  ' + key + '  ' + String(value).replace(/[\r\n\u001b]/g,' ') + '\n');
  }
}
async function attach(context) {
  await context.exposeBinding('incartaTerminalEvent',({frame},detail)=>{
    if (new URL(frame.url()).origin !== origin || !detail || !['observation','alert'].includes(detail.event)) return;
    emit(detail.event === 'alert' ? 'REPLAY ALERT DELIVERED' : 'RECORDED OBSERVATION DISPLAYED', {
      'Camera clock':detail.clock, 'Verdict':detail.verdict, 'Plume':detail.plumeChange,
      'Saved response':detail.responseId, 'Original SHA-256':detail.sourceSha256
    });
  });
  await context.addInitScript(()=>{
    window.addEventListener('incarta:replay',e=>window.incartaTerminalEvent(e.detail));
  });
  const starts=new WeakMap();
  context.on('request',r=>{
    if (r.method()!=='POST' || r.url()!==origin+'/api/search') return;
    starts.set(r,Date.now());emit('SEARCH REQUEST',{'Question':r.postDataJSON()?.question,'Endpoint':'POST /api/search'});
  });
  context.on('requestfailed',r=>{
    if(starts.has(r))emit('SEARCH TRANSPORT ERROR',{'Reason':r.failure()?.errorText});
  });
  context.on('response',async response=>{
    const request=response.request();if(!starts.has(request))return;
    try{
      const answer=await response.json();
      if(!response.ok()){emit('SEARCH ERROR',{'HTTP':response.status(),'Reason':answer.error});return;}
      const prefix='data:image/jpeg;base64,';
      const hash=answer.frame?.url?.startsWith(prefix)?createHash('sha256').update(Buffer.from(answer.frame.url.slice(prefix.length),'base64')).digest('hex'):null;
      emit('LIVE SEARCH '+String(answer.status).toUpperCase(),{
        'Frames compared':answer.checked,'From prefetch':answer.prefetched,'Camera':answer.camera?.name,
        'Source time':answer.frame?.time,'Source clock':answer.frame?.clock,'Evidence':answer.reason,
        'Real model response':answer.comparison?.responseId,'Original SHA-256':hash,'Elapsed':(Date.now()-starts.get(request))+' ms'
      });
    }catch(err){emit('SEARCH RESPONSE UNREADABLE',{'Reason':err.message});}
  });
}
async function main(){
  const scene=process.argv[2] || 'search';
  if(!['search','yellowstone'].includes(scene))throw Error('Use search or yellowstone.');
  const options={headless:false};
  if(process.env.INCARTA_BROWSER_PATH)options.executablePath=process.env.INCARTA_BROWSER_PATH;
  const browser=await chromium.launch(options);
  try{
    const ctx=await browser.newContext(),p=await ctx.newPage();
    await attach(ctx);
    // The first page existed before addInitScript; the navigation installs the listener.
    await p.goto(origin+(scene==='yellowstone'?'/demo/old-faithful-alert':'/'));
    emit('TERMINAL CONNECTED',{'App':p.url(),'Action':scene==='yellowstone'?'Click Notify me in the app.':'Enter your question in the app.'});
    await new Promise(resolve=>{browser.once('disconnected',resolve);p.once('close',resolve);process.once('SIGINT',resolve);});
  }finally{await browser.close();}
}
module.exports={attach,origin};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
