# Incarta prefetch evaluation

On a frozen set of 111 original camera frames, search using prefetched descriptions returned a relevant frame or correctly said that none matched for **12 of 12 queries**. Directory-only search did so for **9 of 12**. Both had the same catalog, images, timestamps, and final Ember comparison settings.

| Held-out query | Directory search | Prefetched search |
| --- | --- | --- |
| Where can I see fog hiding a granite cliff in Yosemite? | Correct · Half Dome | Correct · Half Dome |
| Which street camera shows a recognizable red double-decker bus? | Correct · No match | Correct · No match |
| Show me the cables or towers of a suspension bridge in California. | Correct · No match | Correct · No match |
| Find a road leading into a tunnel mouth. | Miss · No match | Correct · Coquihalla Great Bear Snowshed - S |
| Show me a road where snow covers most of the driving surface. | Correct · kt92 Utsjoki Kaamasmukka · view 1 | Correct · kt92 Utsjoki Kaamasmukka · view 1 |
| Where can I see a long queue of cars in the same lane? | Correct · I-5 : (46) Los Alisos | Correct · I-5 : (46) Los Alisos |
| Show me a river with an open stretch of water and a visible bank. | Correct · Merced River at Happy Isles Bridge Yosemite | Correct · Merced River at Happy Isles Bridge Yosemite |
| Where can I see a large construction crane above a road? | Correct · No match | Correct · No match |
| Which camera shows a road curving through snow-covered ground? | Miss · Tatoosh Range | Correct · Smithers - E |
| Can I see one roadway passing above another? | Miss · I-5 : (233) Valle Road On (San Juan Creek) | Correct · Woodlands traffic view 2702 |
| Where can I see a boat with its sail raised? | Correct · No match | Correct · No match |
| Show me a brightly lit street intersection in London after dark. | Correct · Montfichet Rd/Hitchcock Lane/Car Park C | Correct · Montfichet Rd/Hitchcock Lane/Car Park C |

Eight queries had a visible target. Directory search passed at least one relevant image to Ember for five. Prefetched search did so for all eight. Both correctly returned no match for four questions without a visible target. The additional hits were a lit snowshed entrance, two roadways at different elevations, and a road curving through snow-covered ground.

The 12 questions and their acceptance criteria were written before inspection. A Codex visual reviewer inspected numbered images and enlarged ambiguous frames, then locked the labels before running either search. These are 12 purposively selected cases from a single snapshot. There was no independent human grader. The benchmark measures retrieval and selection on those questions.

## Timing and cost

The 24 ranking calls cost an estimated $0.022808. Median model-service time was 2.65 s for directory search and 2.43 s for prefetched search. Those times exclude obtaining camera images. Local candidate routing over 111 views had median / p95 0.31 / 0.45 ms for the directory and 0.28 / 0.44 ms with the index.

In a separate live timing test, 32 camera IDs were reread from the cache and their operators. 9 pairs returned identical bytes. 6 also had the exact same source timestamp. On those 6 pairs, median acquisition took **602 ms at the operator** and **334 ms from Incarta’s cache** (p95 946 and 437 ms respectively). The initial index load took 312 ms. New operator frames can appear before a cached observation expires. These small paired timings were measured from one client.

A separate one-frame trial for fi-c0454101 sent byte-identical model payloads, verified by both API receipt hashes. From the start of frame acquisition to response parsing, direct retrieval plus comparison took 2.32 s, including 147 ms of frame acquisition. Cached retrieval plus comparison took 1.84 s, including 249 ms for the image. This single trial includes model-generation variability and excludes initial catalog and index loading.
