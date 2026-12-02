import { featured, yosemite } from './network.js';
import packed from '../catalog/views.json.gz';

export const normalize = value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const ignorePlace=new Set(['north','south','east','west','central','western','eastern','northern','southern','park','national park','unknown','state','summit','mountain','city','valley','coast','bridge','river','lake','county','island','airport','junction','international','water','station','border','capital','urban','road','united','washington county']);
let cached;
async function buildCatalog(){
  const decoded=await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  const rows=[...featured,...yosemite];
  const sources=new Set(rows.map(c=>c.source)),ids=new Map(rows.map(c=>[c.id,c]));
  for(const [id,name,area,region,country,provider,zone,source,liveUrl,tags,lat,lon] of decoded){
    if(ids.has(id) || (provider!=='Singapore LTA' && sources.has(source)))continue;
    const location=[...new Set([area,region,country].filter(Boolean))].join(', ');
    const c={id,name,area,region,country,provider,zone,source,liveUrl,tags,lat,lon,location};
    rows.push(c);ids.set(id,c);sources.add(source);
  }
  const places=new Set(),providers=new Map();
  for(const c of rows){
    c.placeKeys=[...new Set([c.area,c.region,c.country,c.park].map(normalize).filter(Boolean))];
    for(const key of [...c.placeKeys]) {
      const short=key.replace(/ (?:national park(?: and preserve)?|national monument|national seashore|national recreation area)$/,'');
      if(short && short!==key)c.placeKeys.push(short);
    }
    if(/yosemite/i.test(c.name+' '+c.area))c.placeKeys.push('yosemite');
    for(const place of c.placeKeys)if(place.length>=3 && place.length<=80 && !ignorePlace.has(place))places.add(place);
    c.nameKey=normalize(c.name);c.tagKey=normalize(c.tags);c.placeKey=normalize(c.location);c.providerKey=normalize(c.provider);
    providers.set(c.provider,(providers.get(c.provider)||0)+1);
  }
  return {rows,ids,places,providers:[...providers].sort((a,b)=>a[0].localeCompare(b[0]))};
}
export function getCatalog(){
  return cached || buildCatalog().then(catalog=>(cached=catalog));
}
