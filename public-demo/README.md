# MakeRoom browser workspace

The public landing page shares `/start-review`, which opens the private workspace directly. Muse can use its browser to submit the largest files it can inventory with existing read-only access. Unavailable Apple totals are marked pending while the review proceeds.

An expiring, HttpOnly, host-only cookie scopes requests to the same browser without a separate sign-in. The server verifies ownership of every inventory and file-review request before forwarding it to storage.

`/browser-review` is a separate public sample workspace with example storage totals and synthetic files. Starting the sample review prepares each file’s preview on its matching row. Source images are frames from sample videos or the sample photo itself.

Run `node scripts/build.mjs` to bundle the Worker. `/storage.json` returns the sample inventory and review actions. The server sends the exact bundled bytes for a fresh Files API upload and Ember analysis. Private verification checks each file’s length and SHA-256. Operator logs correlate the MakeRoom review ID with the model response ID. `/sample-review` remains available for the focused synthetic MP4 diagnostic.

Set `MAKEROOM_PRIVATE_ORIGIN`, `MAKEROOM_PRIVATE_SITE_TOKEN`, and `MAKEROOM_PUBLIC_DEMO_TOKEN` as server-side runtime secrets. The private worker uses the shared demo token to authorize its synthetic-only route and keeps the existing Ember API key and spend ledger. The public demo uses part of the existing planned spend and has a separate $0.25 estimate cap.
