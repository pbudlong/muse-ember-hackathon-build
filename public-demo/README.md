# MakeRoom public demo

This signed-out demo verifies the public synthetic MP4 by size and SHA-256. The server sends only those bytes to the private MakeRoom service for a fresh Files API upload and Ember analysis. It returns the model response ID, quote, and timing to the matching file. The preview shows a timestamped still from the synthetic source and labels any still outside Ember’s estimated speech range.

Run `node scripts/build.mjs` to bundle the Worker. For a scripted check, download `/fixtures/synthetic-birthday.mp4`, then send its bytes as a `video/mp4` body to `POST /api/demo/review`. `/api/demo` describes the fixture and route without a sign-in.

Set `MAKEROOM_PRIVATE_ORIGIN`, `MAKEROOM_PRIVATE_SITE_TOKEN`, and `MAKEROOM_PUBLIC_DEMO_TOKEN` as server-side runtime secrets. The private worker uses the shared demo token to authorize its synthetic-only route and keeps the existing Ember API key and spend ledger. The public demo uses part of the existing planned spend and has a separate $0.25 estimate cap.

Download the four synthetic assets before building.

```sh
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/synthetic-birthday.mp4' --output 'fixtures/birthday.mp4'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-2s.jpg' --output 'fixtures/birthday-2s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-8s.jpg' --output 'fixtures/birthday-8s.jpg'
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-10s.jpg' --output 'fixtures/birthday-10s.jpg'
node scripts/build.mjs
```
