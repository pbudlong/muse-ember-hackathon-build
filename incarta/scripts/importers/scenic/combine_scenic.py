"""Merge provider imports using unique public image URLs and IDs, and record the measured coverage."""
import collections, json
from pathlib import Path
from import_scenic import iso

def load(path):
    return json.loads(Path(path).read_text())

def save(path, data):
    target = Path(path)
    temporary = target.with_suffix('.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n')
    temporary.replace(target)

def main():
    cameras = []
    images, ids, signatures, parks = set(), set(), set(), set()
    stats = collections.Counter()
    by_region = collections.Counter()
    at_most_15 = 0
    coasts = 0
    for prefix in ('parks', 'air', 'water'):
        if not Path(prefix+'-cameras.json').is_file():
            continue
        probes = {r['id']:r for r in load(prefix+'-probes.json')}
        for c in load(prefix+'-cameras.json'):
            # Air Resource Division's park office and NPS gallery sometimes expose the same JPEG.
            url = c['source'].replace('/features/ard/', '/featurecontent/ard/')
            fingerprint = probes[c['id']]['signature_sha256']
            if url in images or c['id'] in ids or fingerprint in signatures:
                continue
            images.add(url)
            signatures.add(fingerprint)
            ids.add(c['id'])
            cameras.append(c)
            by_region[c['region']] += 1
            stats[prefix] += 1
            if prefix != 'water':
                parks.add(c['area'])
            if c['area'].startswith('USGS CoastCam'):
                coasts += 1
            if probes[c['id']]['seconds_old'] <= 900:
                at_most_15 += 1
    save('cameras.json', cameras)
    save('receipt.json', dict(at=iso(), count=len(cameras),providers=dict(stats),nps_park_areas=len(parks),usgs_coastcam_angles=coasts,
         regions=len(by_region),by_region=by_region,at_most_15_minutes_on_individual_probes=at_most_15))
    print(Path('receipt.json').read_text())
if __name__ == '__main__':
    main()
