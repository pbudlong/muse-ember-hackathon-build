"""Process only the verified copies uploaded by Muse to the private Site."""

import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from uuid import UUID

FIXTURE_SHA256 = "d5d80d68e18fa3e24a343d78db2b43afd885cea1b32910ae00ced936156fb0c8"
ROOT = Path(__file__).resolve().parents[1]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


def compile_media_tool():
    source = Path(__file__).with_name("Media.swift")
    local = ROOT / ".local"
    local.mkdir(exist_ok=True)
    tool = local / "makeroom-media"
    if not tool.is_file() or tool.stat().st_mtime < source.stat().st_mtime:
        subprocess.run([
            "/usr/bin/swiftc", "-parse-as-library", "-module-cache-path", str(local / "swift-cache"),
            str(source), "-o", str(tool),
        ], check=True)
    return tool


def call(config, path, payload):
    request = urllib.request.Request(
        config["origin"] + path,
        method="POST",
        headers={
            "Authorization": "Bearer " + config["media_token"],
            "OAI-Sites-Authorization": "Bearer " + config["sites_token"],
            "Content-Type": "application/json",
        },
        data=json.dumps(payload).encode("utf-8"),
    )
    timeout = 110 if path.endswith(("/media", "/recheck")) else 25
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=timeout) as response:
        return json.loads(response.read(1_100_000))


def encoded(path):
    return base64.b64encode(path.read_bytes()).decode("ascii")


def process_job(config, job, tool):
    job_id = str(UUID(job["review_id"]))
    endpoint = f"/media-worker/jobs/{job_id}"
    info = {"lease": job["lease"], "source_sha256": FIXTURE_SHA256}
    try:
        source = base64.b64decode(job["source_base64"], validate=True)
        if len(source) != 653_608 or hashlib.sha256(source).hexdigest() != FIXTURE_SHA256:
            raise ValueError("The uploaded original did not match the paired fixture.")
        with tempfile.TemporaryDirectory(prefix="makeroom-upload-") as folder:
            working = Path(folder)
            original = working / "source.mov"
            original.write_bytes(source)
            if job["stage"] == "queued_media":
                mp4 = working / "model-input.mp4"
                timing = json.loads(subprocess.check_output([tool, "package", original, mp4], timeout=45))
                params = {**info, "timing": timing, "media": encoded(mp4)}
                step = "media"
            elif job["stage"] == "queued_recheck":
                mp4 = working / "timed-excerpt.mp4"
                excerpt = json.loads(subprocess.check_output(
                    [tool, "excerpt", original, mp4, str(job["excerpt_start_ms"])], timeout=45))
                params = {**info, **excerpt, "media": encoded(mp4)}
                step = "recheck"
            elif job["stage"] == "queued_frame":
                jpeg = working / "source-still.jpg"
                frame = json.loads(subprocess.check_output(
                    [tool, "still", original, jpeg, str(job["frame_ms"])], timeout=45))
                params = {**info, **frame, "jpeg": encoded(jpeg)}
                step = "frame"
            else:
                raise ValueError("The MakeRoom media job stage is invalid.")
    except (OSError, ValueError, subprocess.SubprocessError):
        call(config, endpoint + "/fail", info)
        print(f"Source verification or media packaging failed for review {job_id}.", flush=True)
        return
    result = call(config, endpoint + "/" + step, params)
    print(f"Completed {step} for review {job_id}: {result['status']}.", flush=True)


def main():
    print("Ready for private media pairing details.", flush=True)
    config = json.loads(sys.stdin.readline())
    site = urllib.parse.urlsplit(config["origin"])
    if site.scheme != "https" or not site.hostname or site.username or site.password or site.path or site.query or site.fragment:
        raise ValueError("Set the exact HTTPS origin of your private MakeRoom Site.")
    tool = compile_media_tool()
    print("MakeRoom media processor is waiting for Muse uploads.", flush=True)
    last_failure = None
    while True:
        try:
            job = call(config, "/media-worker/jobs/claim", {})["job"]
            if job:
                process_job(config, job, tool)
            last_failure = None
        except urllib.error.HTTPError as error:
            if error.code not in (409, last_failure):
                print(f"MakeRoom returned HTTP {error.code}.", flush=True)
            last_failure = error.code
        except OSError:
            if last_failure != "network":
                print("Waiting for the private Site connection.", flush=True)
            last_failure = "network"
        time.sleep(2)


if __name__ == "__main__":
    main()
