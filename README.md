# MakeRoom

MakeRoom helps people free space on their Mac and in iCloud while preserving files that matter. Muse is the interface. It shows what the storage assessment accounted for, reports coverage gaps, and brings exact quotes and timestamped stills into the conversation for videos worth keeping.

## Hackathon prototype

- **Storage assessment** measures approved Mac roots and compares the totals with Apple Settings when those readings are supplied. The iCloud total includes the Apple Backups figure when available and identifies that contribution.
- **Muse approval and ranked results** use recommended wording from `GET /storage-guide`. One approval covers the storage assessment and a bounded set of automatic previews. Your Mac and iCloud rankings show each file’s size, location and labeled date where available. The scanner reads metadata. Muse handles content access. The hackathon approval copy names Meta as the AI provider. The model name is used in engineering and evaluation materials.
- **Inline previews** are prepared for up to two eligible ranked files per storage view, in descending order of occupied bytes regardless of type. A file in both rankings is reviewed once. Muse uses the same operation when the owner asks about another listed file. Prefer uploading the existing whole PDF or MP4 without staging a duplicate. A request can carry one input up to 16 MiB. When only a sample fits, the preview identifies it as partial and retains original page or time offsets. The job service stores the evidence result and handles file bytes in memory for the request.
- **Evidence review** uses Muse for Mac to retrieve the approved synthetic Birthday recording. The private service verifies the original bytes. A media worker preserves the embedded audio and original timeline, then `muse-ember-1.0` supplies the quote, suggested time and reason to keep. The worker extracts the source JPEG. A single timed Ember recheck can resolve a timing mismatch.
- **Verified in Muse for Mac** are a fresh storage assessment within ±10% for both destinations on one test Mac, and a native upload and corrected Birthday evidence card. WhatsApp routing and broader media review are separate milestones.
- **Ember credits** at `/admin` show the day’s MakeRoom Ember spend in Pacific time and the amount remaining out of the $10 project budget. Estimates use the usage returned by Ember. Older ledger entries contribute to the total when they have an estimate; tracking by day starts with this release.
- **Reply format** is available at `GET /storage-guide`. The assessment response includes `result.storage_reply` for the Apple, MakeRoom and Current Max columns. Ready previews live at each ranked file’s `evidence.preview` and `evidence.expanded`. After cleanup, `POST /storage-cleanup-summary` calculates measured savings per destination using only Apple’s before and after readings.
- **Ranked results** distinguish Finder folders from app collections and grouped storage. Each file has a stable result number, a preview state and an expandable evidence payload. Muse can report why a source preview was unavailable and try the next accessible approved candidate. Photos use whole-image JPEG or PNG exports. Disk image rows can show installed app metadata as a candidate for verification before Muse suggests cleanup.

## Run the prototype

1. Attach a D1 database as `DB` to an owner-private Sites project and apply the migrations under `drizzle/`. Put your project configuration in `.openai/hosting.json` and keep that file private.
2. Set the keys listed in `.env.example` as hosted runtime secrets. Run `npm run build` to stage the Worker. The image and connector API are under the same private Site origin.
3. Pair the storage worker with `python3 -Bu storage/poll.py`. Supply one JSON line over an echo-disabled stdin with `origin`, `sites_token` and `storage_token`. Run the media worker with `python3 -Bu processor/run.py` using `origin`, `sites_token` and `media_token`. The media worker requires macOS and the Swift command-line tools. Use the private Site origin you control.
4. Connect Muse to the Site’s `/openapi.json` with your Site access credential. Start the approved assessment with `preview_highlights: true` to include automatic previews. The completed assessment returns `highlighted_preview_ids` in review order. Muse sends each accessible file or excerpt through the file evidence operation and refreshes the results to display the previews inline. For the separate source-timing diagnostic, use [the synthetic Birthday fixture](fixtures/birthday-original.mov).

The storage worker counts allocations in iCloud Drive, synced Desktop/Documents, the paired home, Applications and Library. It counts regular-file hard links once and includes hidden and small files. Muse alone retrieves media content. The private service processes the uploaded copy and expires review state. Only synthetic fixtures and cleared results belong in the public repo and demo.

## Release design

The release target is the existing Muse app plus a MakeRoom connector, with no separate MakeRoom installer. MakeRoom’s hosted service handles aggregation, Ember calls and media processing. Muse on the Mac still needs permission to access approved sources. The prototype helper supplies allocated bytes and catalog metadata that Muse did not expose in our diagnostic. Full storage comparisons without the helper depend on native access to those measurements. With current capabilities, the release can show reachable logical sizes, Apple figures when available, and explicit coverage gaps.

[Muse file and app access on Mac](https://www.meta.com/help/superintelligence/1126304576638594/) · [Muse connector guidelines](https://platform.muse.ai/docs)
