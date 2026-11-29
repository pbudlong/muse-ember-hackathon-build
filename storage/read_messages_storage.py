"""Compare local Messages allocation with server-referenced attachment metadata."""

from collections import Counter, defaultdict
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import stat
from unicodedata import normalize

from file_metadata import classify
from file_metadata import is_local
from ranking import APPLE_EPOCH, add_file, file_date, ranked_files, ranked_folders


REVIEW_THRESHOLD_BYTES = 1_000_000
ATTACHMENT_QUERY = """
    SELECT a.filename, a.total_bytes, a.mime_type,
           CASE WHEN a.ck_server_change_token_blob IS NOT NULL THEN NULLIF(a.ck_record_id, '') END server_id,
           j.attachment_id IS NOT NULL AS linked, {added_at} AS added_at
    FROM attachment a
    LEFT JOIN (SELECT DISTINCT attachment_id FROM message_attachment_join) j ON j.attachment_id = a.ROWID
    ORDER BY a.ROWID
"""
MEDIA_KINDS = {'video': 'Video', 'image': 'Photos and Images', 'audio': 'Audio', 'text': 'Documents and Projects'}
DISK_FIELDS = ('store_files', 'store_allocated_bytes', 'store_under_threshold_allocated_bytes',
               'attachment_files', 'attachment_allocated_bytes', 'indexed_attachment_allocated_bytes')
INDEX_FIELDS = ('attachment_records', 'indexed_logical_bytes', 'records_without_known_size',
                'server_referenced_records', 'server_referenced_logical_bytes', 'server_records_without_known_size',
                'server_unlinked_records', 'server_unlinked_logical_bytes', 'server_records_with_local_file',
                'server_logical_bytes_with_local_file', 'server_records_without_identified_local_file',
                'server_logical_bytes_without_identified_local_file')


def managed_path(filename, root):
    if not filename:
        return None
    path = Path(filename)
    if path.parts and path.parts[0] == '~':
        path = root.parent.parent.joinpath(*path.parts[1:])
    if path.is_absolute() and '..' not in path.parts and root / 'Attachments' in path.parents:
        return path
    return None


def catalog_kind(path, mime):
    if mime:
        if mime == 'application/pdf':
            return 'Documents and Projects'
        kind = MEDIA_KINDS.get(mime.partition('/')[0])
        if kind:
            return kind
    return classify(path)[0] if path else 'Other'


def path_key(path):
    return normalize('NFC', str(path)).casefold()


def resolve_indexed_path(path, files, alternatives, attachments):
    if path is None or path in files:
        return path
    matches = alternatives.get(path_key(path), [])
    if len(matches) != 1:
        return path
    candidate = matches[0]
    try:
        resolved = path.resolve(strict=True)
        if attachments not in resolved.parents:
            return path
        info = resolved.lstat()
    except (RuntimeError, OSError):
        return path
    observed = files[candidate]
    if stat.S_ISREG(info.st_mode) and (info.st_dev, info.st_ino) == (observed.st_dev, observed.st_ino):
        return candidate
    return path


def stored_files(root, gaps):
    root_info = root.lstat()
    if not stat.S_ISDIR(root_info.st_mode) or not is_local(root_info):
        raise RuntimeError('The local Messages store is unavailable')
    files = {}
    pending = [root]
    while pending:
        folder = pending.pop()
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        gaps['unreadable_entries'] += 1
                        continue
                    if info.st_dev != root_info.st_dev:
                        gaps['skipped_directories'] += 1
                        continue
                    path = Path(entry.path)
                    if stat.S_ISREG(info.st_mode):
                        files[path] = info
                    elif stat.S_ISDIR(info.st_mode):
                        if is_local(info):
                            pending.append(path)
                        else:
                            gaps['skipped_directories'] += 1
                    elif stat.S_ISLNK(info.st_mode):
                        gaps['ignored_links'] += 1
        except OSError:
            gaps['unreadable_entries'] += 1
    return files


def allocation(files, attachments, indexed_paths):
    unique = {}
    for path, info in files.items():
        key = info.st_dev, info.st_ino
        existing = unique.get(key)
        if existing is None or (path in indexed_paths and existing[0] not in indexed_paths):
            unique[key] = (path, info)
    sizes = Counter(dict.fromkeys(DISK_FIELDS, 0))
    review = []
    for path, info in unique.values():
        allocated = info.st_blocks * 512
        sizes['store_files'] += 1
        sizes['store_allocated_bytes'] += allocated
        if info.st_size < REVIEW_THRESHOLD_BYTES:
            sizes['store_under_threshold_allocated_bytes'] += allocated
        if attachments not in path.parents:
            continue
        sizes['attachment_files'] += 1
        sizes['attachment_allocated_bytes'] += allocated
        if path in indexed_paths:
            sizes['indexed_attachment_allocated_bytes'] += allocated
        if info.st_size >= REVIEW_THRESHOLD_BYTES and allocated > 0 and is_local(info):
            review.append((path, info.st_size, allocated))
    sizes['unindexed_attachment_allocated_bytes'] = sizes['attachment_allocated_bytes'] - sizes['indexed_attachment_allocated_bytes']
    sizes['other_store_allocated_bytes'] = sizes['store_allocated_bytes'] - sizes['attachment_allocated_bytes']
    largest = sorted(review, key=lambda item: (-item[2], -item[1], item[0]))[:3]
    return sizes, [{'kind': classify(path)[0], 'logical_bytes': logical, 'mac_allocated_bytes': allocated}
                   for path, logical, allocated in largest], len(review)


def scan_messages_storage(root):
    gaps = Counter()
    files = stored_files(root, gaps)
    attachments = root / 'Attachments'
    alternatives = defaultdict(list)
    for path in files:
        if attachments in path.parents:
            alternatives[path_key(path)].append(path)
    database = root / 'chat.db'
    if not stat.S_ISREG(database.lstat().st_mode):
        raise RuntimeError('The Messages attachment catalog is unavailable')
    with closing(sqlite3.connect(database.as_uri() + '?mode=ro', uri=True, timeout=5)) as db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        columns = {column[1].lower() for column in db.execute('PRAGMA table_info(attachment)')}
        added_at = 'a.created_date' if 'created_date' in columns else 'NULL'
        records = db.execute(ATTACHMENT_QUERY.format(added_at=added_at)).fetchall()
        message_count = db.execute('SELECT COUNT(*) FROM message').fetchone()[0]

    index = Counter(dict.fromkeys(INDEX_FIELDS, 0))
    indexed_paths = set()
    server_records = {}
    for record in records:
        path = resolve_indexed_path(managed_path(record['filename'], root), files, alternatives, attachments)
        info = files.get(path)
        if info is not None:
            indexed_paths.add(path)
        present = info is not None and is_local(info)
        value = record['total_bytes']
        size = value if isinstance(value, int) and value > 0 else 0
        index['attachment_records'] += 1
        index['indexed_logical_bytes'] += size
        index['records_without_known_size'] += not size
        server_id = record['server_id']
        if server_id:
            date = file_date(record['added_at'], 'added', APPLE_EPOCH)
            candidate = (size, present, bool(record['linked']), catalog_kind(path, record['mime_type']),
                         record['filename'], date)
            previous = server_records.get(server_id)
            if previous is None or (present, bool(size), size) > (previous[1], bool(previous[0]), previous[0]):
                server_records[server_id] = candidate

    nonlocal_review = []
    cloud_videos, cloud_files = [], []
    for server_id, (size, present, linked, kind, filename, date) in server_records.items():
        index['server_referenced_records'] += 1
        index['server_referenced_logical_bytes'] += size
        index['server_records_without_known_size'] += not size
        if size >= REVIEW_THRESHOLD_BYTES and kind == 'Video':
            cloud_videos.append(size)
        if filename:
            add_file(cloud_files, size, size, filename, 'Messages', 'Attachments', f'Messages:{server_id}',
                     kind_hint=kind, residency='local_copy_found' if present else 'local_copy_unidentified',
                     date=date)
        if not linked:
            index['server_unlinked_records'] += 1
            index['server_unlinked_logical_bytes'] += size
        if present:
            index['server_records_with_local_file'] += 1
            index['server_logical_bytes_with_local_file'] += size
        else:
            index['server_records_without_identified_local_file'] += 1
            index['server_logical_bytes_without_identified_local_file'] += size
            if size >= REVIEW_THRESHOLD_BYTES:
                nonlocal_review.append((size, kind))

    disk, largest_local, local_count = allocation(files, attachments, indexed_paths)
    return {
        'disk': {**disk, 'unreadable_entries': gaps['unreadable_entries'],
                 'skipped_directories': gaps['skipped_directories'], 'ignored_links': gaps['ignored_links']},
        'index': {**index, 'message_rows': message_count},
        'review': {
            'threshold_bytes': REVIEW_THRESHOLD_BYTES,
            'local_count': local_count,
            'nonlocal_reference_count': len(nonlocal_review),
            'largest_local': largest_local,
            'largest_nonlocal_reference': [{'kind': kind, 'logical_bytes': size}
                                           for size, kind in sorted(nonlocal_review, reverse=True)[:3]],
            'largest_cloud_videos': [{'bytes': size, 'category': 'Messages'}
                                     for size in sorted(cloud_videos, reverse=True)[:10]],
            'largest_cloud_files': ranked_files(cloud_files),
            'largest_cloud_folders': ranked_folders({('Messages', 'Attachments'): index['server_referenced_logical_bytes']}),
        },
    }
