import { base64, freshFrames } from './frames.js';
import { getCatalog } from './catalog.js';
import { shortlist } from './routing.js';
import { visualQuestion } from './network.js';
import { viewInfo } from './providers.js';
const endpoint='https://makeroom.pete887281.chatgpt.site/incarta/cameras/compare';
export const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function search(request,env) {
  if(request.headers.get('Origin') && request.headers.get('Origin')!==new URL(request.url).origin) return json({error:'Open Incarta to start a search.'},403);
  if(!request.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'Please send a text search.'},415);
  if(Number(request.headers.get('content-length'))>3000) return json({error:'Please shorten the search.'},413);
  const raw=await request.text();
  if(raw.length>3000) return json({error:'Please shorten the search.'},413);
  let question;
  try {question=JSON.parse(raw)?.question;} catch {}
  if(typeof question!=='string' || !question.trim() || question.length>450) return json({error:'Describe a view in 1–450 characters.'},400);
  const catalog=await getCatalog();
  const candidates=shortlist(question,catalog);
  const {frames,attempted}=await freshFrames(candidates);
  const named=candidates.find(c=>c.provider==='Yosemite Conservancy' && question.toLowerCase().includes(c.name.toLowerCase()));
  const coverage={...(named?{requestedView:viewInfo(named)}:{}),checked:frames.length,total:catalog.rows.length,attempted};
  if(!frames.length)return json({...coverage,status:'no_match',checkedAt:new Date().toISOString(),reason:candidates.length?'No shortlisted source supplied a recent, timestamped image.':'No camera location in the catalog fits this search.'});
  const key=typeof env.INCARTA_SERVICE_TOKEN==='string'?env.INCARTA_SERVICE_TOKEN:await env.INCARTA_SERVICE_TOKEN?.get();
  if(!key) return json({error:'The live comparison service is unavailable.'},503);
  const options=frames.map((f,i)=>({id:String.fromCharCode(65+i),name:(f.camera.name+' · '+f.camera.location).slice(0,120),jpeg:base64(f.bytes)}));
  const res=await fetch(endpoint,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(75000),headers:{'Content-Type':'application/json','X-Incarta-Mode':'public-network','OAI-Sites-Authorization':'Bearer '+key},body:JSON.stringify({question:visualQuestion(question),frames:options})});
  if(!res.ok) {
    console.log('comparison upstream',res.status,'camera count',frames.length);
    return json({error:res.status===429?'The shared search budget is currently at its limit.':'The live camera comparison is temporarily unavailable. Please try again.'},res.status===429?429:502);
  }
  const receipt=await res.json(), result=receipt.observation;
  if(receipt.status!=='completed' || !result || typeof result.evidence!=='string') return json({error:'The camera comparison did not finish. Please try again.'},502);
  const common={...coverage,checkedAt:new Date().toISOString(),reason:result.evidence};
  if(result.selected===null) return json({...common,status:'no_match'});
  const index=options.findIndex(o=>o.id===result.selected);
  if(index<0) return json({error:'The selected camera could not be verified. Please try again.'},502);
  const f=frames[index];
  return json({...common,status:'match',camera:viewInfo(f.camera),frame:{url:'data:image/jpeg;base64,'+options[index].jpeg,time:f.time,clock:f.clock}});
}
