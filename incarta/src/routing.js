import { normalize } from './catalog.js';
const stop=new Set('a an the of for by and or to in at is are me i we us you your looking look see show want some any current currently right now best clear clearest picture live view visible can where what nearby near around camera cameras please how much on with along my could would today find across something it like does there have has from without this'.split(' '));
const aliases=[
  [/\b(?:usa|u s a|u s|america|united states of america)\b/g,'united states'],[/\b(?:uk|u k|great britain|britain)\b/g,'united kingdom'],[/\blondres\b/g,'london'],[/\b(?:hk|hongkong)\b/g,'hong kong'],[/\b(?:calif|california state)\b/g,'california'],[/\bb c\b|\bbc\b/g,'british columbia'],[/\bquebec city\b/g,'quebec city'],[/\bsf bay\b/g,'san francisco bay'],[/\bsf\b/g,'san francisco'],[/\bl a\b/g,'los angeles'],[/\bkil[aā]uea\b/g,'kilauea'],[/\bmt rainier\b/g,'mount rainier'],[/\bnorge\b/g,'norway'],[/\bsuomi\b/g,'finland']
];
const concepts=[
 ['snow winter icy slush plowed plough blizzard snowfall snowy ice', 'snow winter ski summit pass alpine arctic ice tundra snowy'],
 ['waterfall waterfalls cascade cascades falls','waterfall waterfalls falls cascade rapids'],
 ['ocean sea coastal coast surf waves wave swell beach beaches seaside shoreline shore tide tides','coast coastal ocean sea surf beach waves shore'],
 ['harbor harbour boats ship ferry marina port sailboats boat ships ferries','harbour harbor port marina ferry boats waterfront bay'],
 ['river stream waterway rivers flooding flood riverbank rapids','river stream gauge waterway bridge rapids'],
 ['traffic congestion commute cars gridlock junction intersection city streets buses downtown','traffic intersection highway cars city urban road'],
 ['road roads driving highway highways roadway pavement motorway lane asphalt','road highway roadway driving traffic'],
 ['summit peaks peak mountains mountain alpine','mountain summit peaks alpine mountain pass volcano'],
 ['geyser geothermal geysers steam plume eruption thermal','geyser geothermal steam plume thermal volcano volcanic'],
 ['volcano volcanic lava crater','volcano volcanic lava crater'],
 ['wildlife animals bison elk deer moose bears birds heron seals','wildlife meadow wetland reserve refuge forest shore river'],
 ['forest woods woodland trees timber evergreen foliage','forest woodland evergreen trees'],
 ['bridge suspension overpass bridges crossing','bridge crossing overpass suspension'],
 ['desert arid dunes sand cactus','desert sand dunes arid'],
 ['sunrise sunset sun sky clouds storm rain fog weather','sky weather coast mountains summit open scenic landscape']
].map(([a,b])=>[new Set(a.split(' ')),b.split(' ')]);
const has=(text,phrase)=>(' '+text+' ').includes(' '+phrase+' ');
const fingerprint=text=>{let hash=2166136261;for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);return hash>>>0;};
function lookup(query,catalog){
  let text=normalize(query);for(const [re,target] of aliases)text=text.replace(re,target);
  const words=text.split(' ').filter(Boolean), places=[];
  for(let i=0;i<words.length;i++)for(let j=i+1;j<=Math.min(words.length,i+7);j++){
    const phrase=words.slice(i,j).join(' ');if(catalog.places.has(phrase))places.push(phrase);
  }
  let locations=[...new Set(places)].filter(p=>!places.some(other=>other!==p&&has(other,p)));
  const tail=/\b(?:near|at|in|around) (?:the )?([a-z0-9 ]+)$/.exec(text)?.[1]?.trim();
  if(tail){const explicit=locations.filter(p=>has(tail,p));if(explicit.length)locations=explicit;}
  const tokens=[...new Set(words.filter(w=>!stop.has(w)&&w.length>1))];
  const groups=concepts.filter(([input])=>tokens.some(w=>input.has(w))).map(([,outputs])=>outputs);
  return {text,tokens,locations,groups};
}
export function shortlist(query,catalog,limit=20){
  const {text,tokens,locations,groups}=lookup(query,catalog);
  // A location following an explicit preposition can also be a named pass, bridge, or station.
  const placeText=/\b(?:near|at|in|around) (?:the )?([a-z0-9 ]+)$/.exec(text)?.[1]?.trim();
  const landmark=placeText && !locations.includes(placeText) && placeText.length>=3 &&
    catalog.rows.some(c=>has(c.nameKey,placeText)||has(c.placeKey,placeText))?placeText:null;
  const namedYosemite=catalog.rows.filter(c=>c.provider==='Yosemite Conservancy' && has(text,c.nameKey));
  const yosemiteSearch=(locations.includes('yosemite') || locations.includes('yosemite national park') || (!locations.length && namedYosemite.length));
  const scored=[];
  for(const c of catalog.rows){
    let score=0; const relevantLocations=locations.filter(p=>c.placeKeys.includes(p));
    if(locations.length && relevantLocations.length!==locations.length)continue;
    if(landmark&&!has(c.nameKey,landmark)&&!has(c.placeKey,landmark))continue;
    if(yosemiteSearch && c.area!=='Yosemite National Park')continue;
    for(const p of relevantLocations)score+=11+p.split(' ').length*2;
    for(const w of tokens){
      if(has(c.nameKey,w))score+=6;else if(has(c.placeKey,w))score+=3;
      if(has(c.tagKey,w))score+=2;
    }
    if(c.nameKey.length>=4&&has(text,c.nameKey))score+=32;
    for(const g of groups){
      let matches=0;for(const w of g)if(has(c.tagKey,w)||has(c.nameKey,w))matches++;
      score+=matches?4+Math.min(matches,4)*1.5:0;
    }
    if(c.featured)score+=.35;
    scored.push({c,score,tie:fingerprint(text+'|'+c.id)});
  }
  scored.sort((a,b)=>b.score-a.score||a.tie-b.tie);
  // Within similar scores, give separate places and camera stations a chance to appear.
  const result=[],used=new Set(),siteCounts=new Map(),areaCounts=new Map(),providerCounts=new Map();
  for(let n=0;n<limit && scored.length;n++){
    let best=-1,top=-Infinity;
    for(let i=0;i<scored.length;i++){
      const x=scored[i];if(x.score<top)break;if(used.has(x.c.id))continue;
      const area=x.c.area||x.c.region;const station=x.c.lat&&x.c.lon?Math.round(x.c.lat*100)+','+Math.round(x.c.lon*100):x.c.nameKey;
      const combined=x.score-5*(siteCounts.get(station)||0)-1.8*(areaCounts.get(area)||0)-1.15*(providerCounts.get(x.c.provider)||0);
      if(combined>top){top=combined;best=i;}
    }
    if(best<0)break;
    const c=scored[best].c, area=c.area||c.region,station=c.lat&&c.lon?Math.round(c.lat*100)+','+Math.round(c.lon*100):c.nameKey;
    used.add(c.id);result.push(c);for(const [m,k] of [[siteCounts,station],[areaCounts,area],[providerCounts,c.provider]])m.set(k,(m.get(k)||0)+1);
  }
  return result;
}
