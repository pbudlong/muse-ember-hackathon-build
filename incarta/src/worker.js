import home from './home.html';
import alertPage from './old-faithful-alert.html';
import css from './styles.css';
import { client, alertClient, files, mark } from 'incarta:assets';
import {cameras} from './network.js';
import {getCatalog,normalize} from './catalog.js';
import {viewInfo} from './providers.js';
import {frameReader,base64} from './frames.js';
import {search,json} from './search.js';
const escape=s=>s.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const cards=cameras.map(c=>`<a class="camera" href="${c.liveUrl}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escape(c.name)} live camera"><div class="camPhoto"><img src="/assets/${c.id}.webp" alt="" loading="lazy"><span class="camArrow" aria-hidden="true">↗</span></div><span class="cameraName">${escape(c.name)}</span><span class="camPark">${escape(c.park)} National Park</span></a>`).join('');
const page=home.replace('{{CAMERAS}}',cards);
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'";
function content(body,type,ttl=0,head=false) {
 return new Response(head?null:body,{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':csp,'Cache-Control':ttl?'public, max-age='+ttl:'no-cache'}});
}
export default {async fetch(request,env) {
  const path=new URL(request.url).pathname,head=request.method==='HEAD';
  if(path==='/api/search'){
    if(request.method!=='POST')return json({error:'Use POST to search.'},405);
    try{return await search(request,env);}catch(error){console.log('search failure',error.name,String(error.message).slice(0,150));return json({error:'The live search is temporarily unavailable. Please try again.'},503);}
  }
  if(!head && request.method!=='GET')return json({error:'Unsupported method.'},405);
  if(path==='/api/directory'){
    const catalog=await getCatalog(),params=new URL(request.url).searchParams;
    const words=normalize(params.get('q')).slice(0,150).split(' ').filter(Boolean),provider=params.get('provider');
    const matches=catalog.rows.filter(c=>(!provider||c.provider===provider)&&words.every(w=>c.nameKey.includes(w)||c.placeKey.includes(w)||c.tagKey.includes(w)));
    const offset=Math.min(Math.max(0,(parseInt(params.get('page'),10)||0)*12),Math.max(0,Math.ceil(matches.length/12)-1)*12);
    return json({views:matches.slice(offset,offset+12).map(viewInfo),count:matches.length,total:catalog.rows.length,providers:catalog.providers,offset});
  }
  if(path.startsWith('/watch/')){
    const catalog=await getCatalog(),c=catalog.ids.get(path.slice(7));
    if(!c)return new Response('Unknown camera',{status:404});
    const info=viewInfo(c),safe=escape;
    let image;
    try{
      const f=await frameReader()(c);
      const stamp=new Date(f.time).toLocaleString('en-US',{timeZone:c.zone,timeZoneName:'short'});
      image='<img src="data:image/jpeg;base64,'+base64(f.bytes)+'" alt="'+safe(c.name)+'"><p>Latest image '+f.clock+' '+safe(stamp)+'</p>';
    }catch{image='<p>A recent timestamped frame is unavailable from this camera.</p>';}
    return content('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="90"><title>'+safe(c.name)+' · Incarta</title><link rel="stylesheet" href="/app.css"></head><body><main class="watch"><a href="/">Incarta</a><h1>'+safe(c.name)+'</h1><p>'+safe(c.location)+'</p>'+image+'<p><a href="'+safe(c.liveUrl)+'">Operator’s camera</a> · <a href="'+safe(info.creditUrl)+'">'+safe(info.credit)+'</a></p></main></body></html>','text/html; charset=utf-8',0,head);
  }
  if(path==='/demo/old-faithful-alert')return content(alertPage,'text/html; charset=utf-8',0,head);
  if(path==='/old-faithful-alert.js')return content(alertClient,'text/javascript; charset=utf-8',0,head);
  if(path==='/')return content(page,'text/html; charset=utf-8',0,head);
  if(path==='/app.css')return content(css,'text/css; charset=utf-8',0,head);
  if(path==='/app.js')return content(client,'text/javascript; charset=utf-8',0,head);
  if(path==='/mark.svg')return content(mark,'image/svg+xml',86400,head);
  const asset=files[path];
  if(asset) return content(head?null:Uint8Array.from(atob(asset.data),s=>s.charCodeAt(0)),asset.type,3600,head);
  return new Response('Page not found',{status:404});
}};
