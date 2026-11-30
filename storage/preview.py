"""Prepare a small evidence input from the paired Mac's private inventory."""

import base64
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

from file_metadata import is_local

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from processor.run import compile_media_tool

MAX_SOURCE_BYTES = 16 * 1024 * 1024


def read_whole(path, expected_bytes):
    with path.open("rb") as original:
        content = original.read(MAX_SOURCE_BYTES + 1)
    if len(content) != expected_bytes:
        raise ValueError("The approved file size changed.")
    return content


def prepare_preview(source):
    if not source:
        return {"reason": "not_local"}
    path = Path(source["path"]) if source.get("path") else None
    if path:
        try:
            if path.resolve(strict=True) != path:
                return {"reason": "identity"}
            info = path.lstat()
        except OSError:
            return {"reason": "access"}
        if not stat.S_ISREG(info.st_mode) or info.st_size != source["bytes"]:
            return {"reason": "identity"}
        if (info.st_dev, info.st_ino, info.st_mtime_ns) != source["file_identity"]:
            return {"reason": "identity"}
        if not is_local(info):
            return {"reason": "not_local"}
    elif source["format"] == "pdf" or not source.get("photos_uuid"):
        return {"reason": "not_local"}

    with tempfile.TemporaryDirectory(prefix="makeroom-preview-") as folder:
        image = Path(folder) / "preview.jpg"
        clip = Path(folder) / "preview.mp4"
        try:
            tool = compile_media_tool()
            if source["format"] == "pdf":
                if source["bytes"] <= MAX_SOURCE_BYTES:
                    metadata = subprocess.check_output([tool, "pdf-pages", path, image], stderr=subprocess.DEVNULL, timeout=15)
                    flags = json.loads(metadata)
                    if flags["source_pdf_pages"] <= 50:
                        raw = read_whole(path, source["bytes"])
                        return {**flags, "source_base64": base64.b64encode(raw).decode("ascii")}
                subprocess.run([tool, "page", path, image, "1"], capture_output=True, check=True, timeout=35)
                flags = {"excerpt_first_page": 1}
            else:
                mode = "preview" if path else "photos-preview"
                if path and path.suffix.casefold() == ".mp4" and source["bytes"] <= MAX_SOURCE_BYTES:
                    raw = read_whole(path, source["bytes"])
                    if raw[4:8] == b"ftyp" and raw[8:12] != b"qt  ":
                        return {"source_base64": base64.b64encode(raw).decode("ascii")}
                command = [tool, mode, path or source["photos_uuid"], clip, image]
                try:
                    result = subprocess.check_output([*command, "whole"], stderr=subprocess.DEVNULL, timeout=30)
                except subprocess.SubprocessError:
                    clip.unlink(missing_ok=True)
                    result = subprocess.check_output([*command, "sample"], stderr=subprocess.DEVNULL, timeout=25)
                flags = json.loads(result)
            media = clip if clip.is_file() else image
            if not 0 < media.stat().st_size <= MAX_SOURCE_BYTES:
                return {"reason": "size"}
            return {**flags, "source_base64": base64.b64encode(media.read_bytes()).decode("ascii")}
        except (OSError, ValueError, subprocess.SubprocessError):
            return {"reason": "format" if path else "not_local"}
