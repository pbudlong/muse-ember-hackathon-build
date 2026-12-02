import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir=await mkdtemp(join(tmpdir(),'incarta-search-'));
try {
  const target=join(dir,'catalog.mjs');
  await build({stdin:{contents:"export {shortlist} from './src/routing.js'; export {getCatalog} from './src/catalog.js';",resolveDir:process.cwd()},bundle:true,format:'esm',loader:{'.gz':'binary'},outfile:target});
  const {getCatalog,shortlist}=await import(pathToFileURL(target));
  const catalog=await getCatalog();
  for (const [query,expected] of [
    ['Show me Half Dome in Yosemite','yc-half-dome'],
    ['Can I see El Capitan in Yosemite?','yc-el-capitan'],
    ['Show me the waterfall at Yosemite Falls','yc-yosemite-falls'],
    ['Show me steam at Old Faithful in Yellowstone','old-faithful'],
    ['Show me the Merced River in Yosemite','usgs-water-ca-merced-river-at-happy-isles-bridge-yosemite'],
    ['Show me Turtleback Dome in Yosemite','nps-air-yose'],
    ['Snow near Donner Summit','caltrans-d3-hwy80atdonnersummit'],
  ]) {
    const rows=shortlist(query,catalog);
    assert.equal(rows[0]?.id,expected,query);
    if(query.includes('Yosemite'))assert.ok(rows.every(c=>c.area==='Yosemite National Park'));
  }
  for(const [query,region] of [['Traffic in Hong Kong','Hong Kong'],['A road in Norway','Norway'],['Traffic in London','United Kingdom'],['A road in Spain','Spain']]){
    const rows=shortlist(query,catalog);
    assert.ok(rows.length>0 && rows.length<=20 && rows.every(c=>c.country===region),query);
  }
  console.log('Verified search routing across '+catalog.rows.length+' indexed views.');
} finally {
  await rm(dir,{recursive:true,force:true});
}
