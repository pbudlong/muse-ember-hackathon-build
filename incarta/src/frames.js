import { cameras } from './network.js';

export const maxAgeMs = 15 * 60 * 1000;
const maxBytes = 3100000;

function localExifTime(clock, zone) {
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(clock);
  if (!match) return NaN;
  const [, y, month, day, h, m, s] = match.map(Number);
  const wall = Date.UTC(y, month - 1, day, h, m, s);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' });
  const offset = date => Number(formatter.formatToParts(date).find(p=>p.type==='timeZoneName').value.replace('GMT','') || 0);
  const estimate = wall - offset(wall)*3600000;
  return wall - offset(estimate)*3600000;
}

export function cameraTime(bytes, zone) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let pos=2; pos+4<=bytes.length && bytes[pos]===255;) {
    const marker=bytes[pos+1];
    if (marker===218 || marker===217) break;
    const size=v.getUint16(pos+2), end=pos+2+size;
    if (size<2 || end>bytes.length) break;
    if (marker===225 && size>=16 && v.getUint32(pos+4)===0x45786966 && v.getUint16(pos+8)===0) {
      const base=pos+10, little=v.getUint16(base)===0x4949;
      if (v.getUint16(base+2,little)!==42) break;
      const dir=base+v.getUint32(base+4,little);
      if (dir+2>end) break;
      const count=v.getUint16(dir,little);
      for (let i=0;i<count;i++) {
        const off=dir+2+i*12;
        if (off+12>end) break;
        if (v.getUint16(off,little)!==306 || v.getUint16(off+2,little)!==2 || v.getUint32(off+4,little)<19) continue;
        const start=base+v.getUint32(off+8,little);
        if (start+19<=end) return localExifTime(new TextDecoder().decode(bytes.subarray(start,start+19)),zone);
      }
    }
    pos=end;
  }
  return NaN;
}
export function base64(bytes) {
  const chunks=[];
  for (let i=0;i<bytes.length;i+=24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return chunks.join('');
}
async function frame(camera) {
  const url=new URL(camera.source);
  url.searchParams.set('t',String(Math.floor(Date.now()/30000)));
  const res=await fetch(url, {redirect:'manual',signal:AbortSignal.timeout(10000)});
  if(!res.ok) throw Error('source HTTP '+res.status);
  if(Number(res.headers.get('content-length'))>maxBytes) throw Error('frame exceeds size limit');
  const bytes=new Uint8Array(await res.arrayBuffer());
  if(bytes.length>maxBytes || bytes.length<1500 || bytes[0]!==255 || bytes[1]!==216) throw Error('invalid frame, '+res.headers.get('content-type')+', '+bytes.length+' bytes');
  const capture=cameraTime(bytes,camera.zone);
  const time=Number.isFinite(capture)?capture:Date.parse(res.headers.get('last-modified') || '');
  const age=Date.now()-time;
  if(!Number.isFinite(age) || age>maxAgeMs || age< -90000) throw Error('invalid age in seconds: '+Math.round(age/1000));
  return {camera, time:new Date(time).toISOString(), clock:Number.isFinite(capture)?'captured':'published', bytes};
}
export async function freshFrames(issues = []) {
  const settled=await Promise.allSettled(cameras.map(frame));
  for(const [i,r] of settled.entries())if(r.status==='rejected') { const reason=String(r.reason?.message).slice(0,120); issues.push({camera:cameras[i].id,reason}); console.warn('frame unavailable',cameras[i].id,reason); }
  return settled.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
}
