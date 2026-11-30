"""Poll owner-private storage jobs and prepare specifically approved previews."""

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from uuid import UUID

from measure import MAC_SCOPE, assess
from preview import prepare_preview

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


def send(config, route, body, *, preview_lease=None, timeout=12):
    headers = {
        "OAI-Sites-Authorization": "Bearer " + config["sites_token"],
        "Authorization": "Bearer " + config["storage_token"],
        "Content-Type": "application/json",
    }
    if preview_lease:
        headers["X-MakeRoom-Preview-Lease"] = preview_lease
    request = urllib.request.Request(
        config["origin"] + route, method="POST", headers=headers, data=json.dumps(body).encode("utf-8"),
    )
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=timeout) as response:
        return json.load(response)


def run(config, job, inventories):
    identifier = str(UUID(job["assessment_id"]))
    lease = job["lease"]
    route = "/storage-worker/jobs/" + identifier

    def progress(observed):
        try:
            send(config, route + "/progress", {"lease": lease, "progress": observed})
        except OSError:
            pass

    print(f"Measuring storage for assessment {identifier}.", flush=True)
    sources = {}
    observation = assess(progress, sources)
    for attempt in range(3):
        try:
            send(config, route + "/result", {"lease": lease, "observation": observation})
            inventories[identifier] = (time.monotonic(), sources)
            print(f"Completed storage assessment {identifier}.", flush=True)
            return
        except urllib.error.HTTPError as error:
            if error.code != 409 and error.code < 500:
                raise
            if error.code == 409:
                return
        except OSError:
            if attempt == 2:
                raise
        time.sleep(2)


def run_preview(config, job, sources):
    identifier = str(UUID(job["assessment_id"]))
    file_id = job["file_id"]
    route = f"/storage-worker/preview/{identifier}/{file_id}"
    preview = prepare_preview(sources.get(file_id))
    step = "preview-unavailable" if "reason" in preview else "evidence"
    result = send(config, f"{route}/{step}", preview, preview_lease=job["lease"], timeout=150)
    print(f"Bounded preview {file_id} finished with status {result['evidence']['status']}.", flush=True)
    return result


def main():
    print("Ready for private storage pairing details.", flush=True)
    config = json.loads(sys.stdin.readline())
    origin = urllib.parse.urlsplit(config["origin"])
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.password or origin.path or origin.query or origin.fragment:
        raise ValueError("Set the exact HTTPS origin of your private MakeRoom Site.")
    print("MakeRoom storage worker is waiting for Muse assessments.", flush=True)
    inventories = {}
    last_error = None
    while True:
        try:
            inventories = {key: item for key, item in inventories.items() if time.monotonic() - item[0] < 1800}
            if inventories:
                preview = send(config, "/storage-worker/preview/claim", {"assessments": list(inventories)[-12:]})["job"]
                if preview:
                    run_preview(config, preview, inventories[preview["assessment_id"]][1])
            job = send(config, "/storage-worker/claim", {"mac_scope": MAC_SCOPE, "inventory_version": 2})["job"]
            if job:
                run(config, job, inventories)
            last_error = None
        except urllib.error.HTTPError as error:
            if error.code != last_error:
                print(f"Storage service returned HTTP {error.code}.", flush=True)
                last_error = error.code
        except OSError:
            if last_error != "connection":
                print("Waiting for the private storage service.", flush=True)
                last_error = "connection"
        time.sleep(3)


if __name__ == "__main__":
    main()
