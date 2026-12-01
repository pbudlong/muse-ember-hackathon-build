# MakeRoom sample workspace

The public MakeRoom workspace uses example storage totals and synthetic files. It opens with the Mac and iCloud overview and the largest sample files in order. Starting the storage review prepares each file’s preview on its matching row. The source images are frames from the sample videos or the sample photo itself.

**Review my Mac and iCloud** opens a private workspace in the same browser without a separate sign-in. An expiring, HttpOnly, host-only cookie scopes requests to that browser, while the server verifies ownership of every inventory and file-review request before forwarding it to storage. The shared public sample view never displays private inventory or file contents.

Run `node scripts/build.mjs` to bundle the Worker. `/storage.json` returns the sample inventory and review actions. The server sends the exact bundled bytes for a fresh Files API upload and Ember analysis. Private verification checks each file’s length and SHA-256. Operator logs correlate the MakeRoom review ID with the model response ID. `/sample-review` remains available for the focused synthetic MP4 diagnostic.

Set `MAKEROOM_PRIVATE_ORIGIN`, `MAKEROOM_PRIVATE_SITE_TOKEN`, and `MAKEROOM_PUBLIC_DEMO_TOKEN` as server-side runtime secrets. The private worker uses the shared demo token to authorize its synthetic-only route and keeps the existing Ember API key and spend ledger. The public demo uses part of the existing planned spend and has a separate $0.25 estimate cap.

Download the synthetic assets before building the sample workspace.

```sh
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/synthetic-birthday.mp4' --output 'fixtures/birthday.mp4'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-2s.jpg' --output 'fixtures/birthday-2s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-8s.jpg' --output 'fixtures/birthday-8s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-10s.jpg' --output 'fixtures/birthday-10s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-short.mp4' --output 'fixtures/birthday-short.mp4'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-short-2s.jpg' --output 'fixtures/birthday-short-2s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/family-photo.jpg' --output 'fixtures/family-photo.jpg'
node scripts/build.mjs
```
