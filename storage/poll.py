"""Poll owner-private storage jobs and send only aggregate observations."""

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from uuid import UUID

from measure import MAC_SCOPE, assess

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        return None


def send(config, route, body):
    request = urllib.request.Request(
        config["origin"] + route, method="POST", headers={
            "OAI-Sites-Authorization": "Bearer " + config["sites_token"],
            "Authorization": "Bearer " + config["storage_token"],
            "Content-Type": "application/json",
        }, data=json.dumps(body).encode("utf-8"),
    )
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=12) as response:
        return json.load(response)


def run(config, job):
    identifier = str(UUID(job["assessment_id"]))
    lease = job["lease"]
    route = "/storage-worker/jobs/" + identifier

    def progress(observed):
        try:
            send(config, route + "/progress", {"lease": lease, "progress": observed})
        except OSError:
            pass

    print(f"Measuring storage for assessment {identifier}.", flush=True)
    observation = assess(progress)
    for attempt in range(3):
        try:
            send(config, route + "/result", {"lease": lease, "observation": observation})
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


def main():
    print("Ready for private storage pairing details.", flush=True)
    config = json.loads(sys.stdin.readline())
    origin = urllib.parse.urlsplit(config["origin"])
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.password or origin.path or origin.query or origin.fragment:
        raise ValueError("Set the exact HTTPS origin of your private MakeRoom Site.")
    print("MakeRoom storage worker is waiting for Muse assessments.", flush=True)
    last_error = None
    while True:
        try:
            job = send(config, "/storage-worker/claim", {"mac_scope": MAC_SCOPE, "inventory_version": 2})["job"]
            if job:
                run(config, job)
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
