# Incarta demo terminal

The terminal listens to one isolated session of the public Incarta app. It prints the actual HTTP search request and response, source timestamp, response ID, and SHA-256 of the returned JPEG. The Old Faithful demo emits an event when it displays a recorded observation and another when its alert branch reveals the notification. Those response IDs identify the saved model calls.

Use Node 20 or later. From this folder, run:

```sh
npm install
npx playwright install chromium
node watch.cjs search
```

Place the terminal beside its new browser window and search normally. For the recorded Yellowstone example, navigate to the public app’s alert replay in that same tab or start `node watch.cjs yellowstone` and click **Notify me**. Close the isolated window or press Ctrl-C when finished. Set `INCARTA_BROWSER_PATH` to a local Chromium-compatible executable if desired. No key or connection to an existing browser session is needed.
