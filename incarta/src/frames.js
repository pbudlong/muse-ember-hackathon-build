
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
export function frameReader() {
  let singapore;
  async function locate(camera) {
    if(camera.provider==='DriveBC'){
      const id=camera.id.slice(3);
      if(!/^\d+$/.test(id))throw Error('Unknown source identifier');
      const reply=await fetch('https://www.drivebc.ca/api/webcams/'+id+'/',{signal:AbortSignal.timeout(5000)});
      if(!reply.ok)throw Error('DriveBC metadata unavailable');
      const meta=await reply.json();
      if(String(meta.id)!==id || !meta.last_update_modified)throw Error('No confirmed publication time');
      const image=new URL(meta.links?.imageDisplay || '',camera.source);
      if(image.origin+image.pathname!==camera.source || meta.is_on===false || meta.marked_stale)throw Error('No current image for this camera');
      return {url:image.href,measured:Date.parse(meta.last_update_modified),published:true};
    }
    if(camera.provider!=='Singapore LTA')return {url:camera.source};
    singapore ??= fetch(camera.source,{signal:AbortSignal.timeout(5500)}).then(async r=>{
      if(!r.ok)throw Error('Singapore camera manifest unavailable');
      return (await r.json()).items?.[0]?.cameras || [];
    });
    const view=(await singapore).find(c=>'sg-'+c.camera_id===camera.id);
    if(!view || !view.image.startsWith('https://images.data.gov.sg/api/traffic-images/'))throw Error('Image is unavailable');
    return {url:view.image,measured:Date.parse(view.timestamp)};
  }
  return async camera=>{
    const {url,measured,published}=await locate(camera);
    const address=new URL(url);
    if(camera.featured)address.searchParams.set('t',String(Math.floor(Date.now()/30000)));
    const opts={redirect:'manual',signal:AbortSignal.timeout(5500)};
    if(camera.provider==='Fintraffic')opts.headers={'Digitraffic-User':'Incarta public view search'};
    let res=await fetch(address,opts);
    if([301,302,307,308].includes(res.status)){
      const target=new URL(res.headers.get('location')||'',address);
      if(target.protocol!=='https:' || target.host!==address.host)throw Error('Unexpected source redirect');
      res=await fetch(target,opts);
    }
    if(!res.ok || Number(res.headers.get('content-length'))>maxBytes)throw Error('Image unavailable');
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(bytes.length<1000 || bytes.length>maxBytes || bytes[0]!==255 || bytes[1]!==216)throw Error('No camera JPEG available');
    const exif=(camera.featured || camera.provider==='Statens vegvesen' || camera.id.startsWith('nps-air-'))?cameraTime(bytes,camera.zone):NaN;
    const capture=Number.isFinite(measured)?measured:exif;
    const time=Number.isFinite(capture)?capture:Date.parse(res.headers.get('last-modified')||'');
    if(!Number.isFinite(time) || Date.now()-time>maxAgeMs || time-Date.now()>90000)throw Error('No recent provider timestamp');
    return {camera,bytes,time:new Date(time).toISOString(),clock:Number.isFinite(capture)&&!published?'captured':'published'};
  };
}
export async function freshFrames(candidates) {
  const read=frameReader(),frames=[];
  let attempted=0;
  while(attempted<candidates.length && frames.length<8){
    const batch=candidates.slice(attempted,attempted+8-frames.length);
    const ready=await Promise.allSettled(batch.map(read));
    attempted+=batch.length;
    frames.push(...ready.filter(r=>r.status==='fulfilled').map(r=>r.value));
    if(attempted>=16 && frames.length>=3)break;
  }
  return {frames,attempted};
}
