# MakeRoom public demo

This signed-out demo verifies a public synthetic video upload by size and SHA-256 and returns saved evidence from the successful Ember Files API run for those exact bytes. It has no access to the private MakeRoom Site. The visitor path has no credentials, persistent uploads, or inference calls.

Run `node scripts/build.mjs` to bundle the Worker. For a scripted check, download `/fixtures/synthetic-birthday.mp4`, then send its bytes as a `video/mp4` body to `POST /api/demo/review`. `/api/demo` describes the fixture and route without a sign-in.

Download the two synthetic media assets into `fixtures/` before building. The build verifies the video against the saved receipt.

```sh
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/synthetic-birthday.mp4' --output fixtures/birthday.mp4
curl --fail --location 'https://makeroom-demo.pete887281.chatgpt.site/fixtures/birthday-2s.jpg' --output fixtures/birthday-2s.jpg
node scripts/build.mjs
```
