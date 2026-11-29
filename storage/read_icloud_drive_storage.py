"""Locate iCloud Drive and read its Foundation sync metadata."""

import json
from pathlib import Path
import stat
import subprocess
from tempfile import TemporaryDirectory

from file_metadata import FILE_FORMATS, is_local


# .mts and .ts also denote TypeScript. The extension alone cannot disambiguate them.
AMBIGUOUS_EXTENSIONS = {'.mts', '.ts'}
VIDEO_EXTENSIONS = (FILE_FORMATS['Video'] - AMBIGUOUS_EXTENSIONS) | {
    '.3g2', '.3gpp', '.asf', '.dv', '.f4v', '.flv', '.h264', '.h265', '.hevc',
    '.mpe', '.mxf', '.ogv', '.vob', '.wmv',
}


def drive_roots(home):
    root = home / 'Library' / 'Mobile Documents' / 'com~apple~CloudDocs'
    root_info = root.lstat()
    if not stat.S_ISDIR(root_info.st_mode) or not is_local(root_info):
        raise RuntimeError('The local iCloud Drive namespace is unavailable')
    roots = {'iCloud Drive': root}
    redirects = set()
    for name in ('Desktop', 'Documents'):
        drive_folder = root / name
        home_folder = home / name
        # The real Desktop and Documents roots can appear as system redirects in iCloud Drive.
        if drive_folder.is_symlink() and drive_folder.resolve() == home_folder.resolve():
            folder_info = home_folder.lstat()
            if stat.S_ISDIR(folder_info.st_mode) and is_local(folder_info):
                roots[name] = home_folder
                redirects.add(drive_folder)
    return roots, redirects


def foundation_statuses(paths, seconds=None):
    if not paths:
        return []
    reader = Path(__file__).with_name('read_icloud_file_status.swift')
    try:
        with TemporaryDirectory(prefix='makeroom-swift-') as cache:
            arguments = ['/usr/bin/swift', '-module-cache-path', cache, str(reader)]
            if seconds is not None:
                arguments.append(str(seconds))
            result = subprocess.run(
                arguments,
                input=json.dumps([str(path) for path in paths]), text=True,
                capture_output=True, timeout=seconds + 45 if seconds is not None else 90, check=True,
            )
        statuses = json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        raise RuntimeError('Could not read the macOS iCloud sync metadata') from error
    if not isinstance(statuses, list) or len(statuses) != len(paths):
        raise RuntimeError('The macOS sync metadata was incomplete')
    return statuses
