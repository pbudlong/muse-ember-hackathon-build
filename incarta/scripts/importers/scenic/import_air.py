"""Import NPS Air Resources Division's current visibility cameras; verify capture dates."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
import re

from import_scenic import NPS, NPS_AIR, STATE, STATE_ZONES, UTC, ZoneInfo, cache, iso, tags, validate, write

PARK_ALIASES = {'brda': 'brca', 'wash': 'nama', 'grpk': 'grsm', 'grcd': 'grsm'}
STATE_CODES = {name: code for code, name in STATE.items()}
# View descriptions used on the parks' webpages.
SCENES = {
    'yose': ['mountain', 'valley', 'Yosemite Valley', 'Sierra Nevada', 'Turtleback Dome', 'granite'],
    'havo': ['volcano', 'crater', 'Kīlauea'],
    'jotr': ['desert', 'mountain'], 'bibe': ['desert', 'mountain'],
    'grca': ['canyon'], 'brda': ['canyon'], 'noca': ['mountain'], 'grte': ['mountain'],
    'mora': ['mountain', 'volcano'], 'dena': ['mountain'],
}
def air_camera(entry, parks):
    code = entry['abbr']
    park = parks.get(PARK_ALIASES.get(code, code))
    if not park:
        return None
    state = entry['state'].replace('Tennesee', 'Tennessee')
    zone = STATE_ZONES.get(STATE_CODES.get(state), 'America/New_York')
    page = 'https://www.nps.gov/AirWebCams/' + code
    try:
        html = cache('air-description-'+code, page).decode(errors='replace')
    except Exception:
        html = ''
    heading = re.search(r'<h3>\s*([^<]{3,230})\s*</h3>', html, re.I)
    name = heading.group(1).strip() if heading else entry['name']+' visibility camera'
    return dict(id='nps-air-'+code, name=name, area=park['fullName'], region=state, country='United States',
                provider='National Park Service', zone=zone,
                source=NPS_AIR+'images/'+code+'large.jpg',
                liveUrl='https://www.nps.gov/subjects/air/webcams.htm?site='+code,
                tags=list(dict.fromkeys(['landscape','visibility',*tags(name),*SCENES.get(code,[])])),
                lat=float(park['latitude']),lon=float(park['longitude']))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--refresh', action='store_true')
    opts=parser.parse_args()
    if opts.refresh:
        from pathlib import Path
        for name in ('airlist', 'parksapi'):
            (Path('sources')/name).unlink(missing_ok=True)
        for path in Path('sources').glob('air-description-*'):
            path.unlink()
    sites=json.loads(cache('airlist', NPS_AIR+'json/NPSsitelist.txt'))['parks']
    parks={p['parkCode']:p for p in json.loads(cache('parksapi', NPS+'parks?limit=500&api_key=DEMO_KEY'))['data']}
    with ThreadPoolExecutor(5) as pool:
        candidates=[c for c in pool.map(lambda s:air_camera(s, parks), sites) if c]
        results=list(pool.map(validate, candidates))
    cameras=[s for s,probe,error in results if not error]
    probes=[probe for s,probe,error in results if not error]
    write('air-cameras.json',cameras)
    write('air-probes.json',probes)
    write('air-receipt.json',dict(at=iso(),metadata_records=len(sites),candidates=len(candidates),
        jpg_verified=len(cameras),at_most_15_minutes_when_probed=sum(p['seconds_old']<=900 for p in probes),
        excluded=[(s['id'],error) for s,_,error in results if error]))
if __name__=='__main__':
    main()
