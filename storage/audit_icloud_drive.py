"""Count iCloud Drive file bytes and local allocation without opening files."""

from collections import Counter, defaultdict
import os
from pathlib import Path
import stat

from file_metadata import classify
from ranking import add_file, file_date, file_timestamp, preview_access, ranked_files, ranked_folders
from read_icloud_drive_storage import VIDEO_EXTENSIONS, drive_roots, foundation_statuses, is_local


REVIEW_THRESHOLD = 1_000_000
STATES = ('icloud_only', 'mac_and_icloud', 'mac_excluded', 'mac_upload_unconfirmed', 'unknown')


def inventory(roots, redirects, coverage):
    files = []
    hard_links = set()
    pending = [(root, location, root.lstat().st_dev) for location, root in reversed(roots.items())]
    while pending:
        directory, location, device = pending.pop()
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        coverage['unreadable_entries'] += 1
                        continue
                    path = Path(entry.path)
                    if info.st_dev != device:
                        coverage['other_volume_entries'] += 1
                    elif stat.S_ISDIR(info.st_mode):
                        if is_local(info):
                            pending.append((path, location, device))
                        else:
                            coverage['dataless_directories'] += 1
                    elif stat.S_ISREG(info.st_mode):
                        if info.st_nlink > 1:
                            identity = (info.st_dev, info.st_ino)
                            if identity in hard_links:
                                coverage['hard_link_aliases'] += 1
                                continue
                            hard_links.add(identity)
                        files.append((path, location, info))
                    elif stat.S_ISLNK(info.st_mode):
                        coverage['unfollowed_links'] += path not in redirects
        except OSError:
            coverage['unreadable_entries'] += 1
    files.sort(key=lambda row: (-row[2].st_size, row[0]))
    return files


def cloud_only(info):
    return not is_local(info) and info.st_size > 0 and info.st_blocks == 0


def resident_state(info, status):
    if not status or not is_local(info) or status.get('download') == 'not_downloaded':
        return 'unknown'
    if status.get('excluded') is True:
        return 'mac_excluded'
    if status.get('uploaded') is True:
        return 'mac_and_icloud'
    if status.get('uploaded') is False:
        return 'mac_upload_unconfirmed'
    return 'unknown'


def audit_icloud_drive(home):
    roots, redirects = drive_roots(home)
    coverage = Counter(dict.fromkeys((
        'unreadable_entries', 'other_volume_entries', 'dataless_directories',
        'hard_link_aliases', 'unfollowed_links', 'legacy_placeholders',
        'unsized_dataless_files', 'sync_lookups', 'sync_lookup_failed',
    ), 0))
    files = inventory(roots, redirects, coverage)
    # Only downloaded files need upload verification. Largest files go first.
    # The time limit leaves smaller files in the unknown bucket, with their
    # full logical and allocated sizes included in the inventory.
    candidates = [path for path, _, info in files
                  if is_local(info) and path.suffix.lower() != '.icloud']
    try:
        statuses = foundation_statuses(candidates, seconds=110)
    except RuntimeError:
        coverage['sync_lookup_failed'] = 1
        statuses = []
    status_by_path = dict(zip(candidates, statuses))
    coverage['sync_lookups'] = sum(status is not None for status in statuses)
    totals = {location: {state: {'files': 0, 'logical_bytes': 0, 'mac_allocated_bytes': 0}
                         for state in STATES} for location in roots}
    largest = defaultdict(list)
    cloud_videos, cloud_files, previews = [], [], []
    cloud_folders = Counter()
    review_count = small_logical = small_allocated = 0
    for path, location, info in files:
        logical = info.st_size
        allocated = info.st_blocks * 512
        if path.suffix.lower() == '.icloud':
            coverage['legacy_placeholders'] += 1
            logical, state = 0, 'unknown'
        elif cloud_only(info):
            state = 'icloud_only'
        else:
            coverage['unsized_dataless_files'] += not is_local(info) and logical == 0
            state = resident_state(info, status_by_path.get(path))
        bucket = totals[location][state]
        bucket['files'] += 1
        bucket['logical_bytes'] += logical
        bucket['mac_allocated_bytes'] += allocated
        verified = state in ('icloud_only', 'mac_and_icloud')
        group = 'Drive root' if location == 'iCloud Drive' else f'Synced {location}'
        if verified:
            cloud_folders[('iCloud Drive', group)] += logical
        if logical < REVIEW_THRESHOLD:
            small_logical += logical
            small_allocated += allocated
            continue
        review_count += 1
        if verified:
            access = preview_access('iCloud Drive', path, logical, resident=state == 'mac_and_icloud')
            add_file(cloud_files, logical, logical, path, 'iCloud Drive', group, residency=state,
                     date=file_date(info.st_mtime, 'modified'),
                     created_at=file_timestamp(getattr(info, 'st_birthtime', None)), folder_root=roots[location],
                     preview_source={'path': str(path)} if access == 'helper' else None,
                     previews=previews, access=access)
            if path.suffix.lower() in VIDEO_EXTENSIONS and len(cloud_videos) < 10:
                cloud_videos.append({'bytes': logical, 'category': 'iCloud Drive', 'format': path.suffix.lower()[1:]})
        if len(largest[state]) < 3:
            kind, _, format_name = classify(path)
            largest[state].append({
                'location': location,
                'kind': kind,
                'format': format_name,
                'logical_bytes': logical,
                'mac_allocated_bytes': allocated,
            })
    return {
        'coverage': dict(coverage),
        'locations': totals,
        'review': {
            'threshold_bytes': REVIEW_THRESHOLD,
            'files': review_count,
            'below_threshold_logical_bytes': small_logical,
            'below_threshold_mac_allocated_bytes': small_allocated,
            'largest': {state: largest[state] for state in STATES},
            'largest_cloud_videos': cloud_videos,
            'largest_cloud_files': ranked_files(cloud_files),
            'preview_files': ranked_files(previews),
            'largest_cloud_folders': ranked_folders(cloud_folders),
        },
    }
