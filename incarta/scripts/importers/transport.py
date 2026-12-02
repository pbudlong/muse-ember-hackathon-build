"""Import publicly released Fintraffic, TfL, Hong Kong and Singapore camera records.
Usage: python3 scripts/importers/transport.py OUTPUT_DIRECTORY
Hourly or older static references are excluded. Finland also publishes the individual preset observation times.
"""
import csv, datetime as dt, gzip, io, json, re, sys
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

FI_BASE = 'https://tie.digitraffic.fi/api/weathercam/v1/stations'
HK_DATA = 'https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.csv'
SG_DATA = 'https://api.data.gov.sg/v1/transport/traffic-images'
GB_DATA = 'https://api.tfl.gov.uk/Place/Type/JamCam'
UTC = dt.timezone.utc
def get(url):
    request=Request(url,headers={'User-Agent':'Incarta public webcam finder/1.0','Accept-Encoding':'gzip','Digitraffic-User':'Incarta'})
    with urlopen(request,timeout=35) as res:
        data=res.read()
        return gzip.decompress(data) if res.headers.get('Content-Encoding')=='gzip' else data
def obj(id,name,area,region,country,provider,zone,source,live,tags,lat,lon):
    return dict(id=id,name=name,area=area,region=region,country=country,provider=provider,zone=zone,
                source=source,liveUrl=live,tags=tags,lat=float(lat),lon=float(lon))
def finland():
    metadata=json.loads(get(FI_BASE))['features'];live=json.loads(get(FI_BASE+'/data'))['stations']
    obs={p['id']:p['measuredTime'] for s in live for p in s['presets'] if p.get('measuredTime')}
    now=dt.datetime.now(UTC)
    for row in metadata:
        a=row['properties'];name=a['name'].replace('_',' ');parts=name.split()
        if not parts or a['collectionStatus']!='GATHERING' or a.get('state') not in (None,'OK'):continue
        for pre in a['presets']:
            k=pre['id'];ts=obs.get(k)
            if not pre['inCollection'] or not ts or not re.fullmatch(r'C\d+',k):continue
            age=(now-dt.datetime.fromisoformat(ts.replace('Z','+00:00'))).total_seconds()
            if not -90<=age<=900:continue
            url='https://weathercam.digitraffic.fi/'+k+'.jpg'
            label={'01':'view 1','02':'view 2','09':'road surface'}.get(k[-2:],'view '+k[-2:])
            yield obj('fi-'+k.lower(),name+' · '+label,parts[1] if len(parts)>1 else name,'Finland','Finland','Fintraffic','Europe/Helsinki',url,url,['road','traffic','road weather','snow','ice','winter','highway'],row['geometry']['coordinates'][1],row['geometry']['coordinates'][0])
def london():
    for row in json.loads(get(GB_DATA)):
        a={p['key']:p['value'] for p in row['additionalProperties']};src=a.get('imageUrl','')
        if a.get('available')!='true' or not src.startswith('https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/'):continue
        k=row['id'].split('_')[-1];name=row['commonName'];tags=['traffic','street','city','cars','buses','road','intersection']
        yield obj('tfl-'+k.replace('.','-'),name,'London','England','United Kingdom','Transport for London','Europe/London',src,src,tags,row['lat'],row['lon'])
def hongkong():
    text=get(HK_DATA).decode('utf-16').lstrip('\ufeff')
    for r in csv.DictReader(io.StringIO(text),delimiter='\t'):
        src=r['url'];k=r['key'];name=re.sub(r'\s*\[[^]]+\]\s*$','',r['description'])
        if not src.lower().startswith('https://tdcctv.data.one.gov.hk/') or not re.fullmatch(r'[A-Za-z0-9]+',k):continue
        yield obj('hk-'+k.lower(),name,r['district'],r['region'],'Hong Kong','Hong Kong Transport Department','Asia/Hong_Kong',src,src,['road','urban','traffic','city street','intersection','hong kong','asia'],r['latitude'],r['longitude'])
def singapore():
    data=json.loads(get(SG_DATA))['items'][0]
    for r in data['cameras']:
        k=r['camera_id'];p=r['location'];url=r['image']
        if not k.isdigit() or urlsplit(url).hostname!='images.data.gov.sg':continue
        area='Woodlands' if p['latitude']>1.41 else 'Tuas' if p['longitude']<103.65 else 'Singapore'
        yield obj('sg-'+k,area+' traffic view '+k,area,'Singapore','Singapore','Singapore LTA','Asia/Singapore',SG_DATA,'https://onemotoring.lta.gov.sg/content/onemotoring/home/driving/traffic_information/traffic-cameras.html',['road','busy','traffic','commute','checkpoint','border'],p['latitude'],p['longitude'])
if __name__=='__main__':
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    for fn in (finland,london,hongkong,singapore):
        rows=list(fn());(out/(fn.__name__+'.json')).write_text(json.dumps(rows,ensure_ascii=False,separators=(',',':')))
        print(fn.__name__,len(rows),flush=True)
