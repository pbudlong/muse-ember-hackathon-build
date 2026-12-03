# Incarta matched overall search latency

From request parsing to the returned search answer, the directory path took a median of **2.69 seconds** and the prefetched-image path **2.19 seconds** across **22 identical-input, one-camera query pairs**. Ember received the exact same question and original JPEG in each paired request.

The median paired speed ratio (directory time divided by cache time) was **1.11×**. The 95% paired bootstrap interval was **0.99–1.26×**. Prefetch was faster on 14 of 22 pairs. The median within-pair latency difference was +0.23 seconds (95% descriptive bootstrap interval -0.01 to +0.61); positive values favor prefetch.

| Timed stage | Directory median | Prefetch median | Directory p95 | Prefetch p95 |
| --- | ---: | ---: | ---: | ---: |
| Parse and shortlist | 0.00 s | 0.00 s | 0.01 s | 0.01 s |
| Fetch and verify frame | 0.27 s | 0.29 s | 0.84 s | 0.61 s |
| Model call, transport and serialization after frame acquisition | 2.27 s | 1.84 s | 3.34 s | 2.95 s |
| Request to parsed answer | 2.69 s | 2.19 s | 3.76 s | 3.24 s |

## Conditions

24 pairs were attempted, 22 qualified. Each matched pair used a distinct camera with an identical capture or publication timestamp, JPEG hash and model request hash in both methods. All matched receipts are included with their per-pair speed ratios. The sample spans 7 operators. Prefetch ran first on 11 pairs, directory search first on 11. Model calls used up to three concurrent pairs and identical reasoning/format settings.

The measurement starts when the client parses the visitor’s question. It includes routing against the 12,868-view catalog, obtaining the image, sending it for a real model comparison, and parsing the final user-facing JSON. Catalog and index were already loaded: their initial loads cost 73 ms and 857 ms respectively. Browser-to-app transit and rendering are outside this test. The median acquisition times were nearly equal. The model and transport stage varied between runs, and the paired interval includes 1.0. A wider range of query types and image counts would be needed to establish a general speedup. Source preflight, warm HTTPS connections and local concurrency can influence times.

All 45 model receipts in this test total an estimated $0.016989. The paired bootstrap interval describes variation in this sample. It does not represent worldwide production traffic.
