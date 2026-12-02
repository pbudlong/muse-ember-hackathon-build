"""Refresh Caltrans's public camera directory and optionally verify current stills.

python3 import_caltrans.py --refresh --probe
Uses only the official district JSON, camera viewer list, and named public JPEGs.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import html
import http.client
import json
from pathlib import Path
import random
import re
import threading
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from fetch_districts import BASE, fetch

ROOT = Path(__file__).resolve().parent
VIEWERS = 'https://cwwp2.dot.ca.gov/vm/streamlist.htm'
SOURCES = ['https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm',
           'https://cwwp2.dot.ca.gov/documentation/cctv/cctv-field-description.htm',
           VIEWERS,'https://cwwp2.dot.ca.gov/documentation/district-map-county-chart.htm','https://dot.ca.gov/conditions-of-use']
# County/district map published by the same provider. Out-of-district records can
# occur near boundaries, so omit a conflicting county tag without changing the viewer.
DISTRICT_COUNTIES = {
    1:'Del Norte|Humboldt|Lake|Mendocino',2:'Lassen|Modoc|Plumas|Shasta|Siskiyou|Tehama|Trinity',
    3:'Butte|Colusa|El Dorado|Glenn|Nevada|Placer|Sacramento|Sierra|Sutter|Yolo|Yuba',
    4:'Alameda|Contra Costa|Marin|Napa|San Francisco|San Mateo|Santa Clara|Solano|Sonoma',
    5:'Monterey|San Benito|San Luis Obispo|Santa Barbara|Santa Cruz',
    6:'Fresno|Kern|Kings|Madera|Tulare',7:'Los Angeles|Ventura',8:'Riverside|San Bernardino',
    9:'Inyo|Mono',10:'Alpine|Amador|Calaveras|Mariposa|Merced|San Joaquin|Stanislaus|Tuolumne',
    11:'Imperial|San Diego',12:'Orange',
}
STATE_REGIONS = {1:'North Coast',2:'Northern California',3:'Sacramento and Sierra Nevada',
                 4:'San Francisco Bay Area',5:'Central Coast',6:'Central Valley',
                 7:'Los Angeles and Ventura',8:'Inland Empire',9:'Eastern Sierra',
                 10:'Central California',11:'San Diego and Imperial',12:'Orange County'}
def utc():
    return datetime.now(timezone.utc)
def save(name, value, compact=False):
    path = ROOT / name
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=None if compact else 2,
                               separators=(',',':') if compact else None) + '\n')
    temp.replace(path)

def build():
    viewers = {u.replace('http:', 'https:',1) for u in re.findall(
        r'href="(https?://cwwp2\.dot\.ca\.gov/vm/loc/d\d+/[^"?]+\.htm)"',
        (ROOT/'streamlist.html').read_text())}
    records=[];seen=set();stats={};counts=Counter()
    for d in range(1,13):
        rows=json.loads((ROOT/'districts'/f'{d}.json').read_text())['data']
        district=Counter(records=len(rows));stats[str(d)]=district
        for row in rows:
            c=row['cctv'];loc=c['location'];image=c['imageData']['static']
            if str(c['inService']).lower()!='true':
                district['out_of_service']+=1;continue
            district['in_service']+=1
            source=image['currentImageURL']
            url=urlsplit(source);slug=Path(url.path).stem
            if url.hostname!='cwwp2.dot.ca.gov' or not re.fullmatch(r'/data/d\d+/cctv/image/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\.jpg',url.path,re.I):
                district['rejected_source']+=1;continue
            source='https://cwwp2.dot.ca.gov'+url.path
            if source in seen:
                district['duplicate_source']+=1;continue
            seen.add(source)
            candidate=f'https://cwwp2.dot.ca.gov/vm/loc/d{d}/{slug}.htm'
            live=candidate if candidate in viewers else source
            if live==candidate:district['individual_viewer']+=1
            name=html.unescape(loc['locationName']).strip()
            city=html.unescape(loc['nearbyPlace']).strip()
            county=loc['county'].strip()
            region=STATE_REGIONS[d]
            tags=['road','traffic','highway',region,loc['route']]
            if county in DISTRICT_COUNTIES[d].split('|'):
                tags.append(county+' County')
            elif county:
                district['conflicting_county_tag_omitted']+=1
            if loc['elevation'].lstrip('-').isdigit() and int(loc['elevation'])>=3500:
                tags+=['mountain road','snow conditions']
            tw=f'{name} {city}'.lower()
            for term in ('bridge','beach','tunnel','summit','pass','harbor','pier','downtown','airport','lake','river'):
                if re.search(r'\b'+term+r'\b',tw):tags.append(term)
            lat,lon=float(loc['latitude']),float(loc['longitude'])
            if not(30<=lat<=44 and -126<=lon<=-112):
                district['bad_coordinates']+=1;lat=lon=None
            records.append(dict(id=f'caltrans-d{d}-{slug}',name=name,area=city if city and city!='Not Reported' else region,region='California',country='United States',
                                provider='Caltrans',zone='America/Los_Angeles',source=source,liveUrl=live,
                                tags=tags,lat=lat,lon=lon))
            district['eligible']+=1
        counts.update(district)
    assert len(records)==len(set(c['id'] for c in records))
    return records,{k:dict(v) for k,v in stats.items()},dict(counts)

class Prober:
    def __init__(self):
        self.lock=threading.Lock()
        self.next_request=0
        self.local=threading.local()
    def probe(self,c):
        with self.lock:
            now=time.monotonic();slot=max(now,self.next_request);self.next_request=slot+.15
        time.sleep(max(0,slot-time.monotonic()))
        t=utc()
        row={'id':c['id'],'observed':t.isoformat(timespec='seconds')}
        conn=getattr(self.local,'conn',None)
        if not conn:
            conn=http.client.HTTPSConnection('cwwp2.dot.ca.gov',timeout=8);self.local.conn=conn
        try:
            conn.request('GET',urlsplit(c['source']).path,headers={'Range':'bytes=0-4095','Accept':'image/jpeg','User-Agent':'Incarta public camera directory'})
            resp=conn.getresponse();head=resp.read(4096)
            row['status']=resp.status
            row['type']=resp.getheader('Content-Type','')
            row['published']=resp.getheader('Last-Modified')
            row['size']=int(resp.getheader('Content-Range','/0').split('/')[-1]) or int(resp.getheader('Content-Length','0'))
            row['jpeg']=head[:3]==b'\xff\xd8\xff'
            row['prefix_sha256']=hashlib.sha256(head).hexdigest()
            if row['published']:
                row['age_seconds']=round((t-parsedate_to_datetime(row['published'])).total_seconds())
            if resp.status!=206 or resp.getheader('Connection','').lower()=='close':
                conn.close();self.local.conn=None
        except (OSError,http.client.HTTPException,ValueError) as e:
            row['error']=str(e);conn.close();self.local.conn=None
        return row

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--refresh',action='store_true');parser.add_argument('--probe',action='store_true')
    parser.add_argument('--report',action='store_true',help='Rebuild an export from a complete saved verification pass.')
    args=parser.parse_args()
    if args.refresh:
        (ROOT/'districts').mkdir(exist_ok=True)
        with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(fetch,range(1,13)))
        with urlopen(Request(VIEWERS,headers={'User-Agent':'Incarta public camera directory'}),timeout=30) as r:
            (ROOT/'streamlist.html').write_bytes(r.read())
    records,districts,counts=build()
    save('catalog.json',records,compact=True)
    print('Official catalog totals',counts,flush=True)
    if args.probe or args.report:
        if args.probe:
            start=utc()
            order=records.copy(); random.Random(47).shuffle(order)
            prober=Prober();checks=[];path=ROOT/'observations.jsonl'
            with path.open('w') as output,ThreadPoolExecutor(max_workers=6) as pool:
                for n,r in enumerate(pool.map(prober.probe,order),1):
                    checks.append(r);output.write(json.dumps(r,separators=(',',':'))+'\n')
                    if n%60==0:output.flush()
                    if n%400==0:print('Checked',n,'of',len(order),flush=True)
        else:
            checks=[json.loads(l) for l in (ROOT/'observations.jsonl').read_text().splitlines()]
            if len(checks)!=len(records) or {r['id'] for r in checks}!={c['id'] for c in records}:
                raise ValueError('A complete matching probe pass is required to rebuild the verified directory.')
            start=datetime.fromisoformat(min(r['observed'] for r in checks))
        duplicate=Counter((r.get('prefix_sha256'),r.get('size')) for r in checks if r.get('jpeg'))
        dupkeys={k for k,v in duplicate.items() if v>=4}
        valid={r['id'] for r in checks if r.get('jpeg') and r.get('status') in (200,206) and -90<=r.get('age_seconds',9999999)<=900 and r.get('size',0)>1500 and (r['prefix_sha256'],r.get('size')) not in dupkeys}
        good=[c for c in records if c['id'] in valid]
        save('cameras.json',good,compact=True)
        statuses=Counter(str(r.get('status','error')) for r in checks)
        jpeg=sum(r.get('jpeg',False) for r in checks)
        stale=sum(bool(r.get('jpeg')) and r.get('age_seconds',999999)>900 for r in checks)
        receipt={'provider':'Caltrans','sources':SOURCES,'catalogs':[BASE.format(district=d) for d in range(1,13)],
                 'observations_started':start.isoformat(timespec='seconds'),'observations_finished':max(r['observed'] for r in checks),'catalog_counts':counts,'districts':districts,
                 'checked_images':len(checks),'http_status':dict(statuses),'jpeg_magic':jpeg,'jpeg_older_than_15min_or_missing_time':stale,'current_exported':len(good),'repeated_prefix_and_size_groups':len(dupkeys),
                 'procedure':'GET Range bytes 0-4095 on each distinct in-service official current-image URL, max six concurrent and seven requests per second. An accepted record had HTTP 200 or 206, JPEG signature, reported total size over 1500 bytes, and Last-Modified between 90 seconds ahead and 15 minutes before its individual check. Repeated identical 4096-byte prefix and total size across four or more camera IDs were excluded as potential placeholder images. Freshness is file publication time, not independently verified capture time. Catalog record timestamps describe metadata, not image age.'}
        receipt['eligible_municipality_labels']=len({r['area'] for r in records})
        receipt['eligible_route_labels']=len({r['tags'][4] for r in records})
        receipt['verified_by_district']=dict(Counter(c['id'].split('-')[1] for c in good))
        receipt['verified_viewer_pages']=sum(c['liveUrl']!=c['source'] for c in good)
        save('receipt.json',receipt)
        print('Accepted',len(good),flush=True)
if __name__=='__main__':main()
