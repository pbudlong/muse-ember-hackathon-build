"""Import stable image URLs from three official road-camera directories. No API key required."""
import argparse
import collections
import concurrent.futures
import datetime as dt
import gzip
import json
from pathlib import Path
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
SOURCES = {
    "bc": "https://www.drivebc.ca/api/webcams/",
    "es": "https://nap.dgt.es/datex2/v3/dgt/DevicePublication/camaras_datex2_v37.xml",
    "is": "https://gagnaveita.vegagerdin.is/api/vefmyndavelar2014_1",
    "nofull": "https://ogckart-sn1.atlas.vegvesen.no/ogc/features/v1/collections/datex_3_1%3ACctvStatus/items?f=application%2Fgeo%2Bjson&limit=1200",
}
AGENT = "Incarta/1.0 (public webcam search)"
SUMMARY = collections.Counter()


def read_url(url, limit=None):
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=18) as response:
        body = response.read(limit)
        if response.headers.get("Content-Encoding") == "gzip":
            body = gzip.decompress(body)
        return body, response.headers, response.url


def download(name):
    url = SOURCES[name]
    body = read_url(url)[0]
    if name == "es":
        (HERE / "cache" / name).write_bytes(body)
        return
    data = json.loads(body)
    if name == "nofull":
        while url := next((link["href"] for link in data["links"] if link.get("rel") == "next"), None):
            batch = json.loads(read_url(url)[0])
            data["features"].extend(batch["features"])
            data["links"] = batch["links"]
        if len(data["features"]) < int(data["numberMatched"]):
            raise RuntimeError("Incomplete Norwegian directory")
    (HERE / "cache" / name).write_text(json.dumps(data))


def camera(ident, name, area, region, country, provider, zone, source, viewer, tags, coords):
    lon, lat = coords
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError(f"Invalid coordinates for {ident}")
    return dict(id=ident, name=name.strip(), area=area, region=region, country=country,
                provider=provider, zone=zone, source=source, liveUrl=viewer,
                tags=list(dict.fromkeys(t for t in tags if t)), lat=lat, lon=lon)


def bc(rows):
    for x in rows:
        if not x["is_on"] or not x["should_appear"] or x["marked_stale"] or x["marked_delayed"]:
            SUMMARY["DriveBC excluded disabled/delayed/stale"] += 1
            continue
        if re.search(r"courtesy|provided by|cooperation with|maintained by", x["credit"], re.I):
            SUMMARY["DriveBC excluded credited partners"] += 1
            continue
        ident = str(x["id"])
        image = urllib.parse.urljoin("https://www.drivebc.ca", x["links"]["imageDisplay"]).split("?")[0]
        if not image.startswith("https://www.drivebc.ca/images/"):
            continue
        name = x["name_override"] or x["name"]
        desc = x["caption_override"] or x["caption"]
        tags = ["road", "highway", "traffic", "road weather", f"Highway {x['highway_display']}",
                x["highway_description"], re.sub(r"<[^>]+>", "", desc)]
        yield camera("bc-" + ident, name, x["region_name"], "British Columbia", "Canada", "DriveBC",
                     "America/Vancouver", image, image, tags, x["location"]["coordinates"])


def iceland(rows):
    directions = {"vesturs": "west", "austurs": "east", "norðurs": "north", "suðurs": "south",
                  "niður á veg": "road surface"}
    for x in rows:
        url = x["Slod"]
        if not url.startswith("https://www.vegagerdin.is/vgdata/vefmyndavelar/"):
            continue
        ident = Path(urllib.parse.urlsplit(url).path).stem
        desc = x["Skyring"] or x["Myndavel"]
        direction = next((d for word, d in directions.items() if word in desc.lower()), "")
        tags = ["road", "highway", "road weather", x["Vegheiti"], "Route " + str(x["NrVegur"]),
                "Ring Road" if x["NrVegur"] == "1" else "", direction, desc]
        if "heiði" in x["Myndavel"].lower():
            tags.append("highland mountain pass")
        yield camera("is-" + ident, desc, x["Myndavel"], x["Vegheiti"], "Iceland", "Vegagerðin",
                     "Atlantic/Reykjavik", url, url, tags, (x["Lengd"], x["Breidd"]))


def norway(data):
    for f in data["features"]:
        z = f["properties"]["data"][0]["datex"]
        status = z["status"]["cctvStillImageServiceStatus"]
        if not any(r["cctvStillImageAvailability"]["value"] == "videoOrImagesAvailable" for r in status):
            SUMMARY["Norway excluded fault/unavailable"] += 1
            continue
        images = [img["stillImageUrl"]["urlLinkAddress"] for img in z["cctvStillImageService"]
                  if img.get("cctvStillImageFormat", {}).get("value") == "jpeg"]
        if not images or not images[0].startswith("https://kamera.atlas.vegvesen.no/api/images/"):
            SUMMARY["Norway excluded unsupported JPEG URL"] += 1
            continue
        pos = z["cctvCameraLocation"]["supplementaryPositionalDescription"]
        county = pos["namedArea"]["areaName"]["values"]["value"][0]["value"]
        road = pos["roadInformation"][0]["roadNumber"]
        station = z["cctvCameraSiteLocalDescription"]["values"]["value"][0]["value"]
        dest = z["cctvCameraOrientationDescription"] or ""
        name = station + (" to " + dest if dest and dest != station else "")
        tags = ["road", "highway", "road weather", road, dest]
        yield camera("no-" + z["id"], name, station, county, "Norway", "Statens vegvesen",
                     "Europe/Oslo", images[0], images[0], tags, f["geometry"]["coordinates"])


def spain(xml):
    for node in ET.fromstring(xml).findall(".//{*}device"):
        def field(name):
            return (node.findtext(".//{*}" + name) or "").strip()
        url = field("deviceUrl")
        if field("typeOfDevice") != "camera" or not re.fullmatch(r"https://etraffic[.]dgt[.]es/camarasEtraffic/[0-9]+[.]jpg", url):
            SUMMARY["Spain excluded unsupported camera source"] += 1
            continue
        road, km = field("roadName"), field("kilometerPoint")
        province, dest = field("province").title(), field("roadDestination").title()
        name = f"{road} km {km}" + (f" toward {dest}" if dest else "")
        zone = "Atlantic/Canary" if float(field("longitude")) < -13 else "Europe/Madrid"
        yield camera("es-" + node.get("id"), name, dest or province, province, "Spain",
                     "Dirección General de Tráfico", zone, url, url,
                     ["road", "traffic", "road weather", road, dest], (float(field("longitude")), float(field("latitude"))))


def probe(c):
    now = dt.datetime.now(dt.timezone.utc)
    url = c["source"] + "?t=" + str(int(time.time() / 30))
    record = dict(id=c["id"], source=c["source"], checkedAt=now.isoformat(timespec="seconds"))
    try:
        raw, hdr, final = read_url(url, 16384)
        record["jpeg"] = raw[:3] == b"\xff\xd8\xff"
        record["mime"] = hdr.get_content_type()
        record["redirect"] = final != url
        stamp = hdr.get("last-modified")
        if stamp:
            record["lastModified"] = parsedate_to_datetime(stamp).isoformat()
        if c["id"].startswith("no-") and b"Exif\0\0" in raw:
            dates = re.findall(rb"20\d\d:\d\d:\d\d \d\d:\d\d:\d\d", raw[:12000])
            if dates:
                value = dt.datetime.strptime(dates[0].decode(), "%Y:%m:%d %H:%M:%S")
                record["localExif"] = value.replace(tzinfo=ZoneInfo(c["zone"])).isoformat()
        if c["id"].startswith("bc-"):
            meta = json.loads(read_url(SOURCES["bc"] + c["id"].split("-")[1] + "/")[0])
            record["providerModified"] = meta["last_update_modified"]
        t = record.get("localExif") or record.get("lastModified") or record.get("providerModified")
        if t:
            record["ageSeconds"] = round((now - dt.datetime.fromisoformat(t)).total_seconds())
    except Exception as error:
        record["error"] = str(error)
    return record


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--refresh", action="store_true")
    p.add_argument("--probe", action="store_true")
    args = p.parse_args()
    (HERE / "cache").mkdir(exist_ok=True)
    catalog = []
    groups = []
    for key, convert in (("bc", bc), ("is", iceland), ("nofull", norway), ("es", spain)):
        if args.refresh or not (HERE / "cache" / key).exists():
            download(key)
        raw = (HERE / "cache" / key).read_bytes()
        if key != "es":
            raw = json.loads(raw)
        cams = sorted(convert(raw), key=lambda c: c["id"])
        catalog.extend(cams)
        groups.append(cams)
        SUMMARY["Included " + key] = len(cams)
    assert len(catalog) == len(set(c["id"] for c in catalog)) == len(set(c["source"] for c in catalog))
    (HERE / "cameras.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":"))+"\n")
    print(dict(SUMMARY), flush=True)
    if args.probe:
        selected = [group[round(i*(len(group)-1)/9)] for group in groups for i in range(10)]
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            receipts = list(pool.map(probe, selected))
        (HERE / "verification.json").write_text(json.dumps({"counts":SUMMARY, "checks":receipts},
                                                       ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
