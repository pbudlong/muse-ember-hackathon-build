"""Download the camera metadata published by federal park and observatory operators."""
import json,urllib.request as http,concurrent.futures as cf
from pathlib import Path
urls={'nims':'https://api.waterdata.usgs.gov/nims/v0/cameras','hvoapi':'https://volcanoes.usgs.gov/vsc/api/hvoWebcamsApi/webcam/F1cam','avoapi':'https://avo-volcview.wr.usgs.gov/ashcam-api/webcamApi/webcams','nimsviewer':'https://apps.usgs.gov/hivis/','nimsdoc':'https://api.waterdata.usgs.gov/docs/nims/hivis/','hvolist':'https://volcanoes.usgs.gov/vsc/api/hvoWebcamsApi/'}
def run(kv):
 k,v=kv
 try:
  with http.urlopen(v,timeout=20) as r:
   b=r.read();Path('sources/'+k).write_bytes(b);print(k,r.url,len(b),b[:160])
 except Exception as e:print(k,repr(e))
with cf.ThreadPoolExecutor(max_workers=5) as x:list(x.map(run,urls.items()))
