"""Prepare bounded ranked metadata. File contents stay with Muse."""

from datetime import datetime, timezone
import hashlib
import heapq
from pathlib import Path
from unicodedata import category

from file_metadata import classify

RANK_LIMIT = 10
PREVIEW_LIMIT = 6
REVIEW_BYTES = 1_000_000
FOLDER_THRESHOLD_BYTES = 1_000_000_000
APPLE_EPOCH = 978_307_200


def display_name(name):
    return ''.join(character for character in name if category(character) not in ('Cc', 'Cf'))[:255]


def file_timestamp(seconds, epoch=0):
    if type(seconds) not in (int, float) or not seconds:
        return None
    try:
        at = datetime.fromtimestamp(seconds + epoch, timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None
    return at.isoformat(timespec='seconds')

def file_date(seconds, kind, epoch=0):
    at = file_timestamp(seconds, epoch)
    return {'at': at, 'kind': kind} if at else None


def can_rank(heap, occupied, limit):
    return len(heap) < limit or occupied > heap[0][0]


def push_rank(heap, entry, limit):
    if len(heap) < limit:
        heapq.heappush(heap, entry)
    else:
        heapq.heapreplace(heap, entry)


def preview_access(source, path, logical, resident=True):
    kind, _, extension = classify(Path(path))
    if not resident:
        return "unavailable"
    if extension == "pdf" or (source == "Photos" and kind == "Video"):
        return "helper"
    if source in ("Mac folders", "iCloud Drive") and logical <= 50_000_000:
        if kind == "Video" or extension in ("jpg", "jpeg", "png", "heic", "heif", "tiff", "webp", "avif", "dng"):
            return "native"
    return "unavailable"


def add_file(heap, occupied, logical, path, source, location, identity=None, kind_hint=None, residency=None,
             *, date=None, created_at=None, folder_root=None, preview_source=None,
             previews=None, access=None):
    if occupied <= 0 or logical < REVIEW_BYTES:
        return
    ranked = can_rank(heap, occupied, RANK_LIMIT)
    preview_ranked = previews is not None and access in ("helper", "native") and can_rank(previews, occupied, PREVIEW_LIMIT)
    if not ranked and not preview_ranked:
        return
    name = display_name(Path(path).name)
    if not name:
        return
    file_id = hashlib.sha256(str(identity or path).encode('utf-8', errors='surrogateescape')).hexdigest()[:32]
    kind, subtype, extension = classify(Path(name))
    if kind_hint == 'Video' and kind == 'Other':
        kind, subtype = 'Video', 'Movies and clips'
    elif kind_hint and kind == 'Other':
        kind = kind_hint
    folder = None
    if folder_root is not None:
        relative = Path(path).parent.relative_to(folder_root)
        if relative.parts:
            folder = display_name(relative.as_posix())
    row = {
        'id': file_id, 'name': name, 'bytes': occupied, 'logical_bytes': logical,
        'source': source, 'macrodirectory': location, 'kind': kind, 'subtype': subtype,
        'format': extension, 'residency': residency, 'date': date,
        'created_at': created_at, 'relative_folder': folder, 'preview_access': access,
        '_preview_source': preview_source,
    }
    entry = (occupied, file_id, row)
    if ranked:
        push_rank(heap, entry, RANK_LIMIT)
    if preview_ranked:
        push_rank(previews, entry, PREVIEW_LIMIT)


def ranked_files(heap):
    return [row for _, _, row in sorted(heap, reverse=True)]


def ranked_folders(totals):
    return [
        {'source': source, 'macrodirectory': location, 'name': location, 'bytes': occupied}
        for (source, location), occupied in sorted(totals.items(), key=lambda pair: (-pair[1], pair[0]))
        if occupied > FOLDER_THRESHOLD_BYTES
    ]
