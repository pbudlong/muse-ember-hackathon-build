#!/usr/bin/env python3
"""Build Incarta's scenic camera catalog from public NPS and USGS feeds.

Run in an empty working directory: python3 /path/to/import_scenic.py
Only public catalog GETs and rate-limited prefix reads of declared JPEGs are made.
"""
import argparse, collections, concurrent.futures as cf, datetime as dt, email.utils, hashlib
from html import unescape
from html.parser import HTMLParser
import json, re, threading, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit, urljoin, unquote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

UTC = dt.timezone.utc
NPS = 'https://developer.nps.gov/api/v1/'
NPS_AIR = 'https://www.nps.gov/featurecontent/ard/webcams/'
NIMS = 'https://api.waterdata.usgs.gov/nims/v0/cameras'
STATE = dict(line.split('|',1) for line in '''
AK|Alaska
AL|Alabama
AR|Arkansas
AZ|Arizona
CA|California
CO|Colorado
CT|Connecticut
DC|District of Columbia
DE|Delaware
FL|Florida
GA|Georgia
GU|Guam
HI|Hawaii
IA|Iowa
ID|Idaho
IL|Illinois
IN|Indiana
KS|Kansas
KY|Kentucky
LA|Louisiana
MA|Massachusetts
MD|Maryland
ME|Maine
MI|Michigan
MN|Minnesota
MO|Missouri
MS|Mississippi
MT|Montana
NC|North Carolina
ND|North Dakota
NE|Nebraska
NH|New Hampshire
NJ|New Jersey
NM|New Mexico
NV|Nevada
NY|New York
OH|Ohio
OK|Oklahoma
OR|Oregon
PA|Pennsylvania
PR|Puerto Rico
RI|Rhode Island
SC|South Carolina
SD|South Dakota
TN|Tennessee
TX|Texas
UT|Utah
VA|Virginia
VI|U.S. Virgin Islands
VT|Vermont
WA|Washington
WI|Wisconsin
WV|West Virginia
WY|Wyoming'''.strip().splitlines())
STATE_ZONES = {s:z for z,states in {
 'America/Los_Angeles':'CA WA OR NV', 'America/Denver':'UT WY CO NM MT ID',
 'America/Chicago':'TX OK KS NE ND SD MN IA MO AR LA WI IL AL MS',
 'America/Anchorage':'AK','Pacific/Honolulu':'HI','America/Phoenix':'AZ',
 'Pacific/Guam':'GU','America/Puerto_Rico':'PR VI'}.items() for s in states.split()}
ZONE_MAP={'US/Eastern':'America/New_York','US/Central':'America/Chicago','US/Pacific':'America/Los_Angeles','US/Mountain':'America/Denver','US/Alaska':'America/Anchorage','US/Arizona':'America/Phoenix','US/East-Indiana':'America/Indiana/Indianapolis'}
# Credit or licensing from separate commercial camera operators is not presumed.
GOV_HOSTS=('nps.gov','usgs.gov','noaa.gov','usda.gov','doi.gov','army.mil')
GROUPS={
 'waterfall':r'waterfall|\bfalls\b|cascade falls','river':r'\briver\b|streamflow|\bcreek\b|\btributary\b|\bbrook\b|\bstream\b|\brapids\b',
 'lake':r'\blake\b|reservoir|\bpond\b|loon lake','coast':r'\bcoast|\bbeach|\bsurf\b|\bocean\b|\bseashore\b|\bshoreline\b|\bseascape\b',
 'ocean':r'\bocean|\bsea\b|\bsurf\b|\btidal\b|\btide\b|\bestuary\b',
 'harbor':r'\bharbo[u]?r\b|\bmarina\b|\bdock\b|\bwharf\b','mountain':r'\bmount(?:ain)?\b|\bmt\.? |\bpeak\b|\bridge\b|\bsummit\b|\balpine\b',
 'geothermal':r'geyser|geothermal|hot spring|thermal feature','volcano':r'volcan|lava|crater|caldera|k[iī]lauea|mauna loa','snow':r'\bsnow|ice field|\bglacier\b|snowcap',
 'desert':r'\bdesert\b|cactus|saguaro|arid','canyon':r'\bcanyon\b|cliff|gorge','forest':r'\bforest|woodland|rainforest',
 'wildlife':r'wildlife|brown bear|caribou|\belk\b|bison|seabird|nesting|osprey|peregrine','birds':r'\bnest\b|nesting|osprey|peregrine|hawk|seabird|eagle',
 'dam':r'\bdam\b|spillway','bridge':r'\bbridge\b','wetlands':r'wetland|swamp|marsh|bayou','ice':r'\bice\b|glacier',
 'traffic':r'parking|entrance station|roadway','lighthouse':r'lighthouse','landmark':r'memorial|monument|statue|historic fort',
}
def tags(text): return [tag for tag,pattern in GROUPS.items() if re.search(pattern,text,re.I)]
def slug(s):return re.sub(r'[^a-z0-9]+','-',s.lower()).strip('-')
def iso():return dt.datetime.now(UTC).isoformat(timespec='seconds')
def urlto(u):return urlsplit(u).hostname or ''
def origin_is_public(u):return urlsplit(u).scheme=='https' and any(urlto(u)==h or urlto(u).endswith('.'+h) for h in GOV_HOSTS)
def clock(s):
 try:return dt.datetime.fromisoformat(s.replace('Z','+00:00'))
 except (ValueError,AttributeError):return None
def number(v):
 try:return float(v)
 except (TypeError,ValueError):return None
class Pacer:
 def __init__(self,qps):self.lock=threading.Lock();self.next=0;self.step=1/qps
 def wait(self):
  with self.lock:
   slot=max(time.monotonic(),self.next);self.next=slot+self.step
  time.sleep(max(0,slot-time.monotonic()))
POLICY=collections.defaultdict(lambda:Pacer(8));POLICY_LOCK=threading.Lock()
def fetch(u,prefix=False):
 host=urlto(u)
 with POLICY_LOCK:pacer=POLICY[host]
 pacer.wait();headers={'User-Agent':'Incarta public camera catalog/1.0; metadata and timestamp validation'}
 if prefix:headers['Range']='bytes=0-65535'
 with urlopen(Request(u,headers=headers),timeout=12) as r:return r.read(65536 if prefix else 10000000),dict(r.headers.items()),r.url
def cache(key,u):
 f=Path('sources')/key
 if not f.exists():
  b,_,_=fetch(u);f.parent.mkdir(exist_ok=True,parents=True);f.write_bytes(b)
 return f.read_bytes()
class Page(HTMLParser):
 def __init__(self):super().__init__();self.image=None
 def handle_starttag(self,t,attrs):
  a=dict(attrs)
  if t=='img' and a.get('id')=='webcamRefreshImage':self.image=a.get('src')
def scenic_nps(x,parks):
 try:
  code=x['relatedParks'][0]['parkCode'];park=parks[code];state=park['states'].split(',')[0]
  pp=Page();pp.feed(cache('viewer-'+x['id'],x['url']).decode(errors='replace'));u=pp.image
  if not u:return None
  if u.startswith('//'):u='https:'+u
  if not origin_is_public(u) or 'inactive' in u.lower() or 'placeholder' in u.lower():return None
  if u.endswith('.png') or re.search(r'/(?:common|static|gallery)/',urlsplit(u).path):return None
  tv=tags(' '.join([x['title'],x['description'],*x.get('tags',[])]))
  a=x.get('latitude');b=x.get('longitude');a=number(a) if a is not None else number(park['latitude']);b=number(b) if b is not None else number(park['longitude'])
  if a is None or b is None:return None
  name=unescape(x['title'])
  if code=='yell':
   state='MT' if 'West Entrance' in name or 'North Entrance' in name else 'WY'
  if code=='glca':state='UT' if a>=37 else 'AZ'
  if code=='grsm':
   state='NC' if 'Purchase Knob' in name else 'TN'
  reg=STATE.get(state,state);area=park['fullName']
  provider='U.S. Geological Survey' if ('usgs.gov' in urlto(u) or 'USGS Hawaiian Volcano Observatory' in x['description']) else 'National Park Service'
  return dict(id='nps-'+x['id'].lower().split('-')[0],name=name,area=area,region=reg,country='United States',provider=provider,zone=STATE_ZONES.get(state,'America/New_York'),source=u,liveUrl=x['url'],tags=tv or ['landscape'],lat=a,lon=b)
 except Exception:return None

def nims_list(records):
 result=[]
 for x in records:
  stamp=clock(x.get('newestImageDT'))
  if x.get('hideCam') is not False or not stamp or (dt.datetime.now(UTC)-stamp).total_seconds() not in rangehours:continue
  base=x.get('smallDir') or '';id=x.get('camId','');name=x.get('camName','').strip()
  if not name or urlto(base)!='usgs-nims-images.s3.amazonaws.com' or not id:continue
  lat,lon=number(x['lat']),number(x['lng'])
  if lat is None or lon is None:continue
  zone=ZONE_MAP.get(x.get('tz'),x.get('tz',''))
  if not zone:continue
  try:ZoneInfo(zone)
  except Exception:continue
  st=x.get('stateAbrv','');reg=STATE.get(st,st);tv=tags(name+' '+str(x.get('camDesc') or ''))
  coast=bool(re.search(r'CoastCam|coastal change|beach slope', x.get('camDesc') or '', re.I))
  if coast:tv+=['coast','ocean','beach','waves','surf','shoreline']
  area=('USGS CoastCam · ' if coast else 'USGS water monitoring · ')+reg
  frame=base+quote(id,safe='')+'_newest.jpg'
  live=frame
  if id=='CA_Merced_River_at_Happy_Isles_Bridge_Yosemite':
   area='Yosemite National Park';tv+=['Yosemite Valley','Sierra Nevada','Happy Isles']
   live='https://www.nps.gov/media/webcam/view.htm?id=81B46521-1DD8-B71B-0BB6424139EC91BE'
  result.append(dict(id='usgs-water-'+slug(id),name=name,area=area,region=reg,country='United States',provider='U.S. Geological Survey',zone=zone,source=frame,liveUrl=live,tags=list(dict.fromkeys(tv+(['water'] if coast else ['water','streamgage']))),lat=lat,lon=lon))
 return result

# Keep cameras known to have published in the past 24 hours; the app's 15-minute rule decides whether their current frame can actually be shown.
class AgeWindow:
 def __contains__(self,x):return -90 <= x <= 86400
rangehours=AgeWindow()

def exif_capture(prefix,zone):
 # NPS cameras provide EXIF DateTime in camera-local time. Only use timestamps inside the EXIF segment.
 start=prefix.find(b'Exif\x00\x00')
 if start<4:return None
 length=int.from_bytes(prefix[start-2:start],'big')
 segment=prefix[start:start+length-2]
 stamp=re.search(rb'(?<![0-9])([12][0-9]{3}:[0-9]{2}:[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2})',segment)
 if not stamp:return None
 try:return dt.datetime.strptime(stamp.group(1).decode(),'%Y:%m:%d %H:%M:%S').replace(tzinfo=ZoneInfo(zone)).astimezone(UTC)
 except (ValueError,KeyError):return None
def validate(x):
 try:
  b,h,u=fetch(x['source'],True);hd={k.lower():v for k,v in h.items()}
  if not b.startswith(b'\xff\xd8\xff'):return x,None,'non-jpeg'
  lm=email.utils.parsedate_to_datetime(hd['last-modified']);exif=exif_capture(b,x['zone']);age=(dt.datetime.now(UTC)-(exif or lm)).total_seconds()
  if age not in rangehours:return x,None,'last publication older than 24h or in future'
  return x,dict(id=x['id'],published=lm.isoformat(),capture=exif and exif.isoformat(),clock='EXIF' if exif else 'HTTP Last-Modified',seconds_old=round(age),probe_time=iso(),signature_sha256=hashlib.sha256(b[:2048]).hexdigest()[:20]),None
 except Exception as e:return x,None,type(e).__name__+' '+str(getattr(e,'code',''))
def write(name,data):Path(name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
def main():
 parser=argparse.ArgumentParser();parser.add_argument('kind',choices=['parks','water']);parser.add_argument('--refresh',action='store_true');opts=parser.parse_args()
 if opts.refresh:
  if opts.kind=='parks':
   for f in Path('sources').glob('viewer-*'):f.unlink()
  for f in ('npsapi','parksapi','nims','airlist'):
   p=Path('sources')/f
   if p.is_file():p.unlink()
 if opts.kind=='parks':
  api=json.loads(cache('npsapi',NPS+'webcams?limit=500&api_key=DEMO_KEY'));parks={x['parkCode']:x for x in json.loads(cache('parksapi',NPS+'parks?limit=500&api_key=DEMO_KEY'))['data']};live=[x for x in api['data'] if x['status']=='Active' and not x.get('isStreaming') and x['relatedParks']]
  with cf.ThreadPoolExecutor(max_workers=8) as pool:rows=[c for c in pool.map(lambda x:scenic_nps(x,parks),live) if c]
  discovered=int(api['total'])
 else:
  records=json.loads(cache('nims',NIMS));rows=nims_list(records);discovered=len(records)
 rows=list({r['source']:r for r in rows}.values())
 print(opts.kind,'discovered',discovered,'JPEG candidates',len(rows),flush=True)
 good=[];proof=[];skips=collections.Counter()
 with cf.ThreadPoolExecutor(max_workers=10) as pool:
  for x,receipt,error in pool.map(validate,rows):
   if error:skips[error]+=1
   else:good.append(x);proof.append(receipt)
 print(opts.kind,'accepted',len(good),'reasons',dict(skips),flush=True)
 write(opts.kind+'-cameras.json',good);write(opts.kind+'-probes.json',proof)
 write(opts.kind+'-receipt.json',dict(at=iso(),metadata_records=discovered,candidates=len(rows),jpg_verified=len(good),at_most_15_minutes_when_probed=sum(r['seconds_old']<=900 for r in proof),excluded=dict(skips)))
if __name__=='__main__':main()
