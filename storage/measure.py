"""Measure approved storage metadata without reading or transferring media."""

from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing
from datetime import datetime, timezone
import heapq
import json
import os
from pathlib import Path
import plistlib
import re
import sqlite3
import stat
import subprocess
from tempfile import TemporaryDirectory

from audit_icloud_drive import audit_icloud_drive
from file_metadata import is_local
from ranking import (APPLE_EPOCH, PREVIEW_LIMIT, REVIEW_BYTES, add_file, can_rank, file_date,
                     file_timestamp, preview_access, ranked_files, ranked_folders)
from read_icloud_drive_storage import VIDEO_EXTENSIONS, drive_roots
from read_messages_storage import scan_messages_storage

DATA = Path("/System/Volumes/Data")
MAC_SCOPE = "approved_roots"
SYSTEM_ROOTS = (("Applications", Path("/Applications")), ("Library", Path("/Library")))


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def category(parts, owner, synced):
    if not parts:
        return "System Data"
    if parts[0] == "Applications":
        return "Applications"
    if parts[0] != "Users":
        return "System Data"
    if len(parts) < 3 or parts[1] != owner:
        return "Documents"
    folder = parts[2]
    if folder == "Library" and len(parts) > 3:
        area = parts[3]
        if area == "Mobile Documents":
            return "iCloud Drive"
        if area in ("Messages", "Mail", "Developer"):
            return area
        if parts[3:5] == ("Application Support", "MobileSync"):
            return "iOS Files"
        return "System Data"
    if folder in synced:
        return "iCloud Drive"
    if folder == "Pictures":
        return "Photos"
    if folder == ".Trash":
        return "Trash"
    if folder in ("Music", "Applications"):
        return folder
    return "Documents"


def add_video(heap, size, logical, category_name, format_name):
    entry = (size, logical, category_name, format_name)
    if len(heap) < 10:
        heapq.heappush(heap, entry)
    elif entry > heap[0]:
        heapq.heapreplace(heap, entry)


def ranking_location(parts, label, group):
    if label in ('iCloud Drive', 'Synced Desktop', 'Synced Documents'):
        return 'iCloud Drive', 'Drive root' if label == 'iCloud Drive' else label, True
    if label in ('Applications', 'Library'):
        return 'Mac folders', label, False
    folder = parts[2] if len(parts) > 2 else 'Home'
    area = parts[3] if len(parts) > 3 else ''
    detail = parts[4] if len(parts) > 4 else ''
    if group == 'Messages':
        return 'Messages', 'Attachments' if detail == 'Attachments' else 'Messages data', detail == 'Attachments'
    if group == 'Photos' and area.lower().endswith('.photoslibrary'):
        return 'Photos', 'Photos Library', detail.lower() == 'originals'
    if folder == 'Library':
        return 'Mac folders', 'Home Library', False
    if folder.startswith('.'):
        return 'Mac folders', 'Hidden home data', False
    return 'Mac folders', folder, label == 'Home'


def mac_inventory(home):
    try:
        cloud, redirects = drive_roots(home)
    except (OSError, RuntimeError):
        cloud, redirects = {}, set()
    synced = set(cloud) & {"Desktop", "Documents"}
    roots = [(f"Synced {name}" if name in synced else name, path) for name, path in cloud.items()]
    roots.extend([("Home", home), *SYSTEM_ROOTS])
    root_paths = dict(roots)
    exclusions = {os.fspath(path) for path in set(cloud.values()) | redirects}
    owner = home.name
    categories = defaultdict(Counter)
    coverage = {} if cloud else {"iCloud Drive": "unavailable"}
    videos = []
    files, previews = [], []
    folders = Counter()
    visited = set()
    pending = []
    # The first root owns an inode seen through multiple hard links.
    # Visit the Drive and its redirects first, then home, Applications and Library.
    for label, root in roots:
        if label == 'Home':
            parts = ('Users', owner)
        elif label == 'iCloud Drive':
            parts = ('Users', owner, 'Library', 'Mobile Documents', 'com~apple~CloudDocs')
        elif label.startswith('Synced '):
            parts = ('Users', owner, label.removeprefix('Synced '))
        else:
            parts = (label,)
        group = category(parts, owner, synced)
        try:
            info = root.lstat()
            if not stat.S_ISDIR(info.st_mode) or not is_local(info):
                raise OSError("The root is not a readable local directory.")
        except OSError:
            categories[group]["unreadable"] += 1
            coverage[label] = "unavailable"
            continue
        coverage[label] = "included"
        pending.append((root, parts, group, False, info.st_dev, label))
    if not pending:
        raise RuntimeError("The approved Mac roots are unavailable.")
    pending.reverse()
    while pending:
        folder, parents, group, hidden_parent, device, label = pending.pop()
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    if entry.path in exclusions:
                        continue
                    # Reclassify only near the top of the tree. Keep private names local.
                    parts = parents + (entry.name,) if len(parents) < 5 else parents
                    hidden = hidden_parent or entry.name.startswith(".")
                    kind = category(parts, owner, synced)
                    bucket = categories[kind]
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        bucket["unreadable"] += 1
                        coverage[label] = "partial"
                        continue
                    if info.st_dev != device:
                        bucket["other_volumes"] += 1
                        continue
                    allocated = info.st_blocks * 512
                    mode = info.st_mode
                    location_parts = parts[:2] if len(parts) == 3 and not stat.S_ISDIR(mode) else parts
                    source, location, reviewable = ranking_location(location_parts, label, kind)
                    if stat.S_ISDIR(mode):
                        bucket["directories"] += 1
                        bucket["allocated_bytes"] += allocated
                        folders[(source, location)] += allocated
                        if is_local(info):
                            pending.append((entry.path, parts, kind, hidden, device, label))
                        else:
                            bucket["dataless_directories"] += 1
                            coverage[label] = "partial"
                    elif stat.S_ISLNK(mode):
                        bucket["links"] += 1
                        bucket["allocated_bytes"] += allocated
                        folders[(source, location)] += allocated
                    elif stat.S_ISREG(mode):
                        if info.st_nlink > 1:
                            identity = (info.st_dev, info.st_ino)
                            if identity in visited:
                                bucket["hard_link_aliases"] += 1
                                continue
                            visited.add(identity)
                        bucket["files"] += 1
                        bucket["allocated_bytes"] += allocated
                        folders[(source, location)] += allocated
                        bucket["logical_bytes"] += info.st_size
                        bucket["hidden_files"] += hidden
                        if info.st_size < REVIEW_BYTES:
                            bucket["below_review_allocated_bytes"] += allocated
                        if reviewable and is_local(info) and allocated and info.st_size >= REVIEW_BYTES:
                            folder_root = None
                            if source in ('Mac folders', 'iCloud Drive'):
                                folder_root = root_paths[label]
                                if label == 'Home' and location != 'Home':
                                    folder_root = home / location
                            access = preview_access(source, entry.path, info.st_size)
                            add_file(files, allocated, info.st_size, entry.path, source, location,
                                     date=file_date(info.st_mtime, 'modified'),
                                     created_at=file_timestamp(getattr(info, 'st_birthtime', None)), folder_root=folder_root,
                                     preview_source={'path': entry.path} if access == 'helper' else None,
                                     previews=previews, access=access)
                        if info.st_size >= REVIEW_BYTES and allocated and kind in ("Documents", "iCloud Drive", "Photos", "Messages"):
                            suffix = os.path.splitext(entry.name)[1].lower()
                            if suffix in VIDEO_EXTENSIONS and is_local(info):
                                add_video(videos, allocated, info.st_size, kind, suffix[1:])
        except OSError:
            categories[group]["unreadable"] += 1
            coverage[label] = "partial"
    return {
        "scope": MAC_SCOPE,
        "roots": coverage,
        "categories": dict(categories),
        "largest_files": ranked_files(files),
        "preview_files": ranked_files(previews),
        "largest_folders": ranked_folders(folders),
        "largest_videos": [
            {"bytes": size, "logical_bytes": logical, "category": group, "format": extension}
            for size, logical, group, extension in sorted(videos, reverse=True)
        ],
    }


def system_volumes():
    # A sealed system snapshot shares f_blocks with Data. Use the volume's own Used counter.
    df = subprocess.check_output(["/bin/df", "-k", "/", str(DATA)], text=True, timeout=10).splitlines()
    system, data = df[-2].split(), df[-1].split()
    fields = {"system_bytes": int(system[2]) * 1024 if system[0] != data[0] else 0,
              "data_volume_used_bytes": int(data[2]) * 1024}
    try:
        with TemporaryDirectory(prefix="makeroom-volume-") as cache:
            output = subprocess.check_output(
                ["/usr/bin/swift", "-module-cache-path", cache, str(Path(__file__).with_name("volume_capacity.swift"))],
                timeout=35)
        fields.update(json.loads(output))
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    try:
        disks = plistlib.loads(subprocess.check_output(
            ["/usr/sbin/diskutil", "apfs", "list", "-plist"], stderr=subprocess.DEVNULL, timeout=15))
    except (OSError, subprocess.SubprocessError, plistlib.InvalidFileException):
        return fields
    data_identifier = data[0].removeprefix("/dev/")
    for container in disks.get("Containers", []):
        volumes = container.get("Volumes", [])
        if any(volume.get("DeviceIdentifier") == data_identifier for volume in volumes):
            fields["container_used_bytes"] = container["CapacityCeiling"] - container["CapacityFree"]
            fields["auxiliary_volumes"] = {
                role: volume["CapacityInUse"] for volume in volumes for role in volume.get("Roles", [])
                if role not in ("Data", "System") and isinstance(volume.get("CapacityInUse"), int)
            }
            break
    return fields


def resident_source(paths, logical_bytes):
    for path in paths:
        try:
            info = path.lstat()
            if stat.S_ISREG(info.st_mode) and is_local(info) and info.st_size == logical_bytes:
                return {"path": str(path), "file_identity": (info.st_dev, info.st_ino, info.st_mtime_ns)}
        except OSError:
            continue
    return {}


def photo_inventory(home):
    libraries = sorted(path for path in (home / "Pictures").glob("*.photoslibrary")
                       if stat.S_ISDIR(path.lstat().st_mode))
    if len(libraries) != 1:
        raise RuntimeError("A single Photos library could not be identified.")
    directory = libraries[0] / "database"
    database = directory / "Photos.sqlite"
    if not stat.S_ISDIR(directory.lstat().st_mode) or not stat.S_ISREG(database.lstat().st_mode):
        raise RuntimeError("The Photos catalog is unavailable.")
    # Tahoe stores photo originals as type 0 and video originals as type 1.
    # Match the original's length and require a remote record, excluding derivative stores.
    query = """
        SELECT a.ZKIND, attrs.ZORIGINALFILESIZE, a.Z_PK, a.ZFILENAME, EXISTS (
            SELECT 1 FROM ZINTERNALRESOURCE r
            WHERE r.ZASSET = a.Z_PK AND r.ZDATASTORESUBTYPE = 1 AND r.ZRESOURCETYPE = a.ZKIND
              AND r.ZDATALENGTH = attrs.ZORIGINALFILESIZE AND r.ZTRASHEDSTATE = 0
              AND r.ZREMOTEAVAILABILITY = 1
        ) AND m.ZCLOUDLOCALSTATE = 3 AS remote_original, {asset_date}, {asset_uuid}, {asset_directory}
        FROM ZASSET a
        LEFT JOIN ZADDITIONALASSETATTRIBUTES attrs ON attrs.ZASSET = a.Z_PK
        LEFT JOIN ZCLOUDMASTER m ON m.Z_PK = a.ZMASTER
        WHERE a.ZTRASHEDSTATE = 0
    """
    totals, videos, files, previews = Counter(), [], [], []
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=5)) as database:
        database.execute("PRAGMA query_only=ON")
        photo_columns = {column[1].upper() for column in database.execute("PRAGMA table_info(ZASSET)")}
        asset_date = "a.ZDATECREATED" if "ZDATECREATED" in photo_columns else "NULL"
        asset_uuid = "a.ZUUID" if "ZUUID" in photo_columns else "NULL"
        asset_directory = "a.ZDIRECTORY" if "ZDIRECTORY" in photo_columns else "NULL"
        for kind, size, asset_id, filename, remote, captured, uuid, folder in database.execute(
            query.format(asset_date=asset_date, asset_uuid=asset_uuid, asset_directory=asset_directory)
        ):
            totals["records"] += 1
            if type(size) is not int or size <= 0:
                totals["unknown_size"] += 1
            elif remote:
                totals["remote_original_bytes"] += size
                totals["remote_originals"] += 1
                if filename and size >= REVIEW_BYTES:
                    origin = None
                    access = "unavailable"
                    if kind == 1:
                        origin = {"photos_uuid": uuid}
                        if uuid and re.fullmatch(r"[0-9a-fA-F-]{36}", uuid) and can_rank(previews, size, PREVIEW_LIMIT):
                            original_dir = libraries[0] / "originals"
                            suffix = Path(filename).suffix
                            paths = [original_dir / uuid[0] / (uuid + suffix)]
                            if folder and Path(folder).name == folder and Path(filename).name == filename:
                                paths.append(original_dir / folder / filename)
                            origin.update(resident_source(paths, size))
                            if "path" in origin:
                                access = "helper"
                    add_file(files, size, size, filename, "Photos", "Photos Library", f"Photos:{asset_id}",
                             kind_hint="Video" if kind == 1 else "Photos and Images",
                             date=file_date(captured, 'captured', APPLE_EPOCH),
                             created_at=file_timestamp(captured, APPLE_EPOCH), preview_source=origin,
                             previews=previews, access=access)
                if kind == 1 and size >= REVIEW_BYTES:
                    add_video(videos, size, size, "Photos", None)
            else:
                totals["original_bytes_with_unknown_cloud_state"] += size
    folders = {("Photos", "Photos Library"): totals["remote_original_bytes"]}
    return {**totals, "largest_files": ranked_files(files), "largest_folders": ranked_folders(folders),
            "preview_files": ranked_files(previews),
            "largest_videos": [
        {"bytes": size, "category": group} for size, _, group, _ in sorted(videos, reverse=True)
    ]}


def drive_inventory(home):
    result = audit_icloud_drive(home)
    if not result["locations"]:
        raise RuntimeError("The iCloud Drive namespace is unavailable.")
    totals = Counter()
    for states in result["locations"].values():
        for name, values in states.items():
            totals[name] += values["logical_bytes"]
    return {"states": dict(totals), "coverage": result["coverage"],
            "largest_files": result["review"]["largest_cloud_files"],
            "preview_files": result["review"]["preview_files"],
            "largest_folders": result["review"]["largest_cloud_folders"],
            "largest_videos": result["review"].get("largest_cloud_videos", [])}


def safe_measure(function, *args):
    try:
        return {"available": True, **function(*args)}
    except (OSError, RuntimeError, ValueError, sqlite3.Error, subprocess.SubprocessError):
        return {"available": False}


def match_installer_names(measured, home, history_path=Path("/Library/Receipts/InstallHistory.plist")):
    rows = [*measured["mac"].get("largest_files", []), *measured["drive"].get("largest_files", []),
            *measured["messages"].get("review", {}).get("largest_cloud_files", [])]
    installers = [row for row in rows if row["format"] == "dmg"]
    if not installers:
        return
    def candidates(name):
        pattern = re.escape(name.casefold()) + r"(?:$|[-_ .](?:v?\d|latest|installer|arm64|x64).*)"
        return [row for row in installers if re.match(pattern, Path(row["name"]).stem.casefold())]

    for folder, display in ((Path("/Applications"), "/Applications"), (home / "Applications", "~/Applications")):
        try:
            apps = sorted(folder.glob("*.app"))
        except OSError:
            continue
        for app in apps:
            if app.is_symlink() or not app.is_dir():
                continue
            matches = candidates(app.stem)
            if not matches:
                continue
            try:
                with (app / "Contents" / "Info.plist").open("rb") as receipt:
                    info = plistlib.load(receipt)
                bundle_id = info["CFBundleIdentifier"]
                if not isinstance(bundle_id, str) or not bundle_id:
                    continue
            except (OSError, KeyError, TypeError, ValueError, plistlib.InvalidFileException):
                continue
            candidate = {"name": app.stem, "bundle_id": bundle_id, "path": f"{display}/{app.name}",
                         "version": info.get("CFBundleShortVersionString")}
            for row in matches:
                row.setdefault("installed_app_candidates", []).append(candidate)
    try:
        with history_path.open("rb") as history:
            records = plistlib.load(history)
    except (OSError, ValueError, plistlib.InvalidFileException):
        return
    if not isinstance(records, list):
        return
    for receipt in reversed(records):
        if not isinstance(receipt, dict) or not isinstance(receipt.get("displayName"), str):
            continue
        date = receipt.get("date")
        if not isinstance(date, datetime):
            continue
        packages = receipt.get("packageIdentifiers")
        package_ids = [package for package in packages if isinstance(package, str)][:8] if isinstance(packages, list) else []
        for row in candidates(receipt["displayName"]):
            matches = row.setdefault("app_install_history", [])
            if len(matches) >= 3:
                continue
            matches.append({
                "name": receipt["displayName"], "installed_at": date.replace(tzinfo=timezone.utc).isoformat(),
                "version": receipt.get("displayVersion"),
                "package_ids": package_ids,
            })


def assess(on_progress=None, preview_sources=None):
    home = Path.home()
    started = now()
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = {
            pool.submit(safe_measure, mac_inventory, home): "mac",
            pool.submit(safe_measure, system_volumes): "system",
            pool.submit(safe_measure, drive_inventory, home): "drive",
            pool.submit(safe_measure, photo_inventory, home): "photos",
            pool.submit(safe_measure, scan_messages_storage, home / "Library" / "Messages"): "messages",
        }
        measured = {}
        for future in as_completed(jobs):
            measured[jobs[future]] = future.result()
            if on_progress:
                on_progress({key: "measured" if result["available"] else "unavailable"
                             for key, result in measured.items()})
    match_installer_names(measured, home)
    rows = [row for source in ("mac", "drive", "photos") for key in ("largest_files", "preview_files")
            for row in measured[source].get(key, [])]
    rows.extend(measured["messages"].get("review", {}).get("largest_cloud_files", []))
    for row in rows:
        origin = row.pop("_preview_source", None)
        if origin and preview_sources is not None:
            if "path" in origin and "file_identity" not in origin:
                origin.update(resident_source([Path(origin.pop("path"))], row["logical_bytes"]))
                if "path" not in origin:
                    row["preview_access"] = "unavailable"
            if origin.get("path") or origin.get("photos_uuid"):
                preview_sources[row["id"]] = {**origin, "bytes": row["logical_bytes"], "format": row["format"]}
    return {"started_at": started, "finished_at": now(), **measured}


if __name__ == "__main__":
    print(json.dumps(assess(), indent=2))
