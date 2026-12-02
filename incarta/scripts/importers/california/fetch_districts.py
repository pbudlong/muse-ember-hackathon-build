"""Read one Caltrans district's public JSON camera directory."""
from pathlib import Path
from urllib.request import Request, urlopen
import json

ROOT = Path(__file__).resolve().parent
BASE = 'https://cwwp2.dot.ca.gov/data/d{district}/cctv/cctvStatusD{district:02d}.json'

def fetch(district):
    url = BASE.format(district=district)
    request = Request(url, headers={'User-Agent': 'Incarta public camera directory'})
    with urlopen(request, timeout=20) as response:
        payload = response.read()
    document = json.loads(payload)
    if not isinstance(document.get('data'), list):
        raise ValueError(f'District {district} returned an invalid catalog')
    target = ROOT/'districts'/f'{district}.json'
    temp = target.with_suffix('.tmp')
    temp.write_bytes(payload)
    temp.replace(target)
    return len(document['data'])
