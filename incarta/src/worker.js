import home from './home.html';
import css from './styles.css';
import { client, files, mark } from 'incarta:assets';
import {cameras} from './network.js';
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
  if(path==='/')return content(page,'text/html; charset=utf-8',0,head);
  if(path==='/app.css')return content(css,'text/css; charset=utf-8',0,head);
  if(path==='/app.js')return content(client,'text/javascript; charset=utf-8',0,head);
  if(path==='/mark.svg')return content(mark,'image/svg+xml',86400,head);
  const asset=files[path];
  if(asset) return content(head?null:Uint8Array.from(atob(asset.data),s=>s.charCodeAt(0)),asset.type,3600,head);
  return new Response('Page not found',{status:404});
}};
