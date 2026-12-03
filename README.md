# Incarta

Describe what you want to see. Incarta searches a catalog of 12,868 public camera views from 12 operators, chooses relevant locations, and sends up to eight recent frames to Meta’s Muse Ember for visual comparison. A match includes the original frame, its capture or publication time, visible evidence, operator credit, and the live camera link. A no-match result reports how many recent frames were checked.

[Open Incarta](https://incarta.pete887281.chatgpt.site/) · [Watch the 2:58 presentation](https://incarta-presentation.pete887281.chatgpt.site/) · [Explore the five Yosemite views](https://incarta.pete887281.chatgpt.site/?place=Yosemite+National+Park#directory) · [Public app source](incarta/)

Try **Show me Half Dome in Yosemite** or **Show me steam at Old Faithful in Yellowstone**. Searches run live. Cloud, darkness, and camera outages affect what is visible. Recent means the source provided a capture or publication time within 15 minutes of retrieval.

The catalog includes national park landscapes, rivers and beaches, and roads in North America, Europe and Asia. Several views can come from one station. Incarta uses place names, scene descriptions, and camera directions to shortlist up to 20 candidates. It checks candidate frames on demand and records the number actually compared in each result. [Camera sources and attribution](incarta/SOURCES.md)

[Try the Old Faithful plume alert](https://incarta.pete887281.chatgpt.site/demo/old-faithful-alert). Opt in to an eight-second replay of the December 2, 2026 webcam observation. It delivers one in-app notification when a saved Ember assessment identifies sustained plume growth.

## Earlier MakeRoom prototype

MakeRoom helps people free space on their Mac and in iCloud while preserving files that matter. Muse is the interface. It shows what the storage assessment accounted for, reports coverage gaps, and brings exact quotes and timestamped stills into the conversation for videos worth keeping.

## Hackathon prototype

- **Storage assessment** measures approved Mac roots and compares the totals with Apple Settings when those readings are supplied. The iCloud total includes the Apple Backups figure when available and identifies that contribution.
- **Muse approval and ranked results** use recommended wording from `GET /storage-guide`. One approval covers the storage assessment and a bounded set of automatic previews. Your Mac and iCloud rankings show each file’s size, location and labeled date where available. Muse uses its native file access first. The hackathon approval copy names Meta as the AI provider.
- **Inline previews** are prepared for up to two eligible ranked files per storage view, in descending order of occupied bytes regardless of type. A file in both rankings is reviewed once. Muse uses the same operation when the owner asks about another listed file. Prefer uploading the existing whole PDF or MP4 without staging a duplicate. A request can carry one input up to 16 MiB. When only a sample fits, the preview identifies it as partial and retains original page or time offsets. The job service stores the evidence result and handles file bytes in memory for the request.
- **Evidence review** uses Muse for Mac to retrieve the approved synthetic Birthday recording. The private service verifies the original bytes. A media worker preserves the embedded audio and original timeline, then `muse-ember-1.0` supplies the quote, suggested time and reason to keep. The worker extracts the source JPEG. A single timed Ember recheck can resolve a timing mismatch.
- **Verified in Muse for Mac** are a fresh storage assessment within ±10% for both destinations on one test Mac, and a native upload and corrected Birthday evidence card. WhatsApp routing and broader media review are separate milestones.
- **Ember credits** at `/admin` show the day’s MakeRoom Ember spend in Pacific time and the amount remaining out of the $10 project budget. Estimates use the usage returned by Ember. Older ledger entries contribute to the total when they have an estimate; tracking by day starts with this release.
- **Reply format** is available at `GET /storage-guide`. The assessment response includes `result.storage_reply` for the Apple, MakeRoom and Current Max columns. Pass the guide’s `apple_readings_since` timestamp for a fresh assessment. When Apple readings are missing or predate the request, the comparison is pending and stale figures do not contribute to MakeRoom totals. Ready previews live at each file’s `evidence.preview` and `evidence.expanded`. After cleanup, `POST /storage-cleanup-summary` calculates measured savings per destination using Apple’s before and after readings.
- **Ranked results** distinguish Finder folders from app collections and grouped storage. Each file has a stable result number, a preview state and an expandable evidence payload. When the largest files cannot be previewed, the approval can cover the next-largest accessible candidates in `additional_preview_files`, subject to owner exclusions. After Muse selects an approved file, the prototype prefers its whole PDF or the video’s full timeline with audio up to the MakeRoom request limit of 16 MiB. The helper falls back to one PDF page or up to 20 seconds of a Photos video when a whole-file review does not fit. Muse labels these results **Partial preview**. PDFs also have limits of 100 pages for text and 50 pages for images in the model. Cloud-only originals stay in Review if they cannot be read with the existing permissions. See `/openapi.json` for preview and polling operations.
- **Installer recommendations** use current app bundle metadata and dated installation receipts when available. Muse can suggest removing a verified installer-only disk image when the app is confirmed installed or the owner confirms its removal. A receipt records installation. macOS may have no corresponding record for an app removed in Finder.

## MakeRoom app

[Open MakeRoom](https://makeroom-demo.pete887281.chatgpt.site/) to review sample storage or start a private browser-scoped Mac and iCloud review.

## Run the prototype

### Private Mac and iCloud workspace

Open the public MakeRoom app and choose **Review my Mac and iCloud**. The app opens a private browser-scoped review through `/service/guest-review`, with no additional sign-in. The owner can also open `/storage-workspace` directly on the private Site for a separate operator review. Use Muse’s built-in read-only file access and browser to supply a fresh inventory of approved sources. The page documents the inventory format, ranks up to ten candidates per destination, and labels missing Apple readings and unverified occupied sizes.

After approval to send files for analysis, attach the exact file to its ranked row. MakeRoom verifies the file identity, stages supported uploads privately, and puts the resulting evidence beside that file across both storage views. Unavailable sources stay visible as coverage gaps. The service checks the browser’s hashed session credential on each guest workspace and upload request. It reserves against the public review budget before accepting an upload.

### Review large files in the browser

The public MakeRoom link opens a private browser review at `/storage-workspace`. Muse uses its built-in file access to submit a fresh Mac and iCloud inventory with the page’s scan ID and observation times. Measured sources contribute to storage totals, and unavailable sources stay visible as gaps. Known MakeRoom fixtures are excluded from real results. The separate `?diagnostic=fixtures` entry accepts only the two registered synthetic inputs.

The browser reads approved files in place. It prepares accessible QuickTime video as MP4, checking the original timeline and audio before transfer. PDFs use the Files API for whole-file input when supported. MakeRoom verifies the original bytes of large PDFs. When a classic PDF has a large gap containing only PDF whitespace after its objects, MakeRoom can remove the padding and relocate the cross-reference table without changing any PDF objects. The review records the original size and digest separately from the Files API input. If the whole review cannot complete, or the owner chooses a first-page preview, the browser can render that page and mark the result partial. A preview of an ambiguous same-name copy describes only the attachment; it does not establish that the other copy matches.

After a fresh inventory, MakeRoom takes Muse to the file preview queue in the same review. It proposes the largest eligible files per storage view, uses one review for a file ranked in both, and advances when Muse records an access limit. Muse can attach approved files together or use an exact file row when the names and sizes are ambiguous.

When the owner asks to skip scanning, choose **Use previous scan** and provide the approved earlier inventory with its original timestamps. MakeRoom labels stored totals and rankings as previous and continues into the same preview queue. Fresh reviews still require current observations.

If the file must be attached from a separate Mac browser, create a **Mac upload link** on the approved file's row. The link expires after ten minutes and is redeemable by one separate browser session. The Mac upload can submit only that row's file and cannot read the original inventory or its evidence. MakeRoom returns upload progress, the ready preview, and its review ID to the original private storage review. For same-name, same-size copies, use the approved folder when selecting the file. The Mac browser fingerprints the selected bytes when the inventory has no source hash. Evidence describes the attached copy.

Open `/browser-review` on the signed-in, owner-private MakeRoom Site. Choose up to 100 approved MP4, PDF, JPEG, or PNG files. The page shows the ten largest selected files first and sends supported files in that order. Expand **Why keep it** under a file, or download the ranked JSON results for Muse to read. Use the inventory entry's source ID when available. Match imported results by filename and byte count only when that pair is unique.

This flow uses D1 as `DB`, private R2 as `REVIEW_INPUTS`, and the server-side `MODEL_API_KEY`. Set `"r2": "REVIEW_INPUTS"` in the private hosting manifest and apply migration `0005_browser_reviews.sql`. The browser can stage up to 1 GiB in bounded parts. MakeRoom streams the completed upload to the Meta Files API, verifies the returned byte count, and reviews the file ID with Ember. The receipt records a SHA-256 digest and spend. A synthetic 110 MB file completed the live route. A staged 1 GB file received HTTP 413 from the Files API route. A size rejection leaves the row in Review and clears its staged input. Successful reviews clear their temporary inputs and expire after two hours.

Muse's signed-out browser reaches the Site's owner sign-in gate. Muse can use built-in Mac file access to read a downloaded synthetic receipt and attach the evidence to the corresponding ranked file. This flow requires no MakeRoom connector or installed helper. Use synthetic inputs for all public materials.

The separate signed-out demo sends its fixed synthetic clip to the authenticated `/service/public-demo/review` route. Set `MAKEROOM_PUBLIC_DEMO_TOKEN` in the private runtime to enable it. The route checks the exact file digest, reuses the Files API and Ember integration, and records usage in the same Ember credits ledger.

### Earlier paired diagnostics

1. Attach a D1 database as `DB` to an owner-private Sites project and apply the migrations under `drizzle/`. Put your project configuration in `.openai/hosting.json` and keep that file private.
2. Set the keys listed in `.env.example` as hosted runtime secrets. Run `pnpm install --frozen-lockfile` and `pnpm build` to stage the bundled Worker. The image and connector API are under the same private Site origin.
3. Pair the storage worker with `python3 -Bu storage/poll.py`. Supply one JSON line over an echo-disabled stdin with `origin`, `sites_token` and `storage_token`. Run the media worker with `python3 -Bu processor/run.py` using `origin`, `sites_token` and `media_token`. The media worker requires macOS and the Swift command-line tools. Use the private Site origin you control.
4. Connect Muse to the Site’s `/openapi.json` with your Site access credential. Start the approved assessment with `preview_highlights: true` to include automatic previews. The completed assessment returns `highlighted_preview_ids` in review order. Muse sends accessible input through the file evidence operation and queues the helper for an approved PDF or Photos video if native access fails. It polls the affected file IDs and displays the evidence inline. For the separate source-timing diagnostic, use [the synthetic Birthday fixture](fixtures/birthday-original.mov).

The storage worker counts allocations in iCloud Drive, synced Desktop/Documents, the paired home, Applications and Library. It counts regular-file hard links once and includes hidden and small files. Muse handles native access. The paired helper serves approved previews for the exact file ID and keeps local lookup data in memory. The private service processes the supplied input and expires review state. Only synthetic fixtures and cleared results belong in the public repo and demo.

## Release design

The release target is the existing Muse app plus a MakeRoom connector, with no separate MakeRoom installer. MakeRoom’s hosted service handles aggregation, Ember calls and media processing. Muse on the Mac still needs permission to access approved sources. The prototype helper supplies allocated bytes, catalog metadata, and approved bounded previews. A connector-only release depends on native Muse support for those measurements and previews. Current native capabilities cover reachable logical sizes and Apple figures where available.

[Muse file and app access on Mac](https://www.meta.com/help/superintelligence/1126304576638594/) · [Muse connector guidelines](https://platform.muse.ai/docs)
