"""Pack normalized provider records for the public worker. Run with one or more JSON input catalogs."""
import gzip, io, json,sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse
required = ['id','name','area','region','country','provider','zone','source','liveUrl','tags','lat','lon']
def key(x):return str(x or '').strip()
def compact(paths):
    rows=[]; ids=set();urls=set()
    for path in paths:
        for c in json.loads(Path(path).read_text()):
            if not c.get('id') or not c.get('name') or not c.get('provider') or not c.get('zone'):continue
            if any(urlparse(c.get(k,'')).scheme!='https' for k in ('source','liveUrl')):continue
            url=c['source'] if c.get('provider')!='Singapore LTA' else c['id']
            if url in urls or c['id'] in ids:continue
            urls.add(url);ids.add(c['id']);values=[c.get(k) for k in required]
            values[9]=' '.join(values[9]) if isinstance(values[9],list) else key(values[9])
            rows.append(values)
    return rows
if __name__=='__main__':
    out=Path(__file__).resolve().parents[1]/'catalog';out.mkdir(exist_ok=True)
    rows=compact(sys.argv[1:]);rows.sort(key=lambda x:(x[5],x[0]))
    data=json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode()
    target=io.BytesIO()
    with gzip.GzipFile(fileobj=target,mode='wb',compresslevel=9,mtime=0) as f:f.write(data)
    (out/'views.json.gz').write_bytes(target.getvalue())
    print(len(rows),len(data),len(target.getvalue()),dict(Counter(r[5] for r in rows)))
