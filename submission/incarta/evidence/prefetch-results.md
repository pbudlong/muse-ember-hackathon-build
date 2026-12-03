# Incarta prefetch results

On December 2, Incarta checked **12,868 distinct public camera views** from 12 operators. **11,954** supplied an image with a verifiable source clock inside the 15-minute window at acquisition. **11,452** of the original camera views received a new or reusable description. Across the initial scans and refreshes, the local receipts identify **11,729 distinct images with successful descriptions**.

## Coverage and freshness

| Acquisition measure | Result |
| --- | ---: |
| Public camera views in the directory | 12,868 |
| Different camera views attempted | 12,868 |
| Passed the source-clock check at fetch | 11,954 |
| Distinct image hashes at fetch | 11,828 |
| Captured-time / operator-publication-time images | 867 / 11,087 |
| Distinct views with a verified description in the initial scan | 11,452 |
| Of those, views Ember labeled unusable | 1,199 |
| Qualified images that expired in the ingestion queue (final local status) | 497 |

Acquisition ran from 4:50:31 PM to 5:51:01 PM Pacific (60.5 minutes, 212.7 candidate views per minute). Clock-qualified frames came from 9 countries or territories. Camera-provided capture times and operator publication times are recorded separately. A timely source can still show an outage graphic. The original scan encountered 128 views with one of two visually confirmed operator placeholders.

At 5:52:50 PM Pacific the database held descriptions for **11,735 images** and **1,417 camera entries** were inside the live 15-minute window. These are point-in-time counts. They change as images age and operators publish new ones. Coverage varies by operator and time of day.

| Operator | Attempted | Passed clock check | Described views |
| --- | ---: | ---: | ---: |
| Caltrans | 3,422 | 3,406 | 3,386 |
| Dirección General de Tráfico | 1,982 | 1,914 | 1,781 |
| DriveBC | 1,014 | 962 | 802 |
| Fintraffic | 2,227 | 2,216 | 2,137 |
| Hong Kong Transport Department | 980 | 979 | 947 |
| National Park Service | 113 | 94 | 90 |
| Singapore LTA | 8 | 8 | 8 |
| Statens vegvesen | 893 | 849 | 846 |
| Transport for London | 779 | 772 | 753 |
| U.S. Geological Survey | 948 | 265 | 243 |
| Vegagerðin | 499 | 486 | 456 |
| Yosemite Conservancy | 3 | 3 | 3 |

## Model usage

Local logs contained 11,731 distinct model response IDs across all prefetch and refresh waves, 7,375,346 input tokens and 5,109,050 output tokens. Their estimated cost was $3.297025, including $0.003690 for model replies that failed validation. The database linked 11,735 distinct successful receipts to stored descriptions, at an estimated $3.297136, or $0.281 per 1,000 stored descriptions. Logs can miss the reply to an interrupted request that completed on the service. An unchanged image reuses its earlier description without a new call.

The shared project ledger, including prior work, search traffic, calibration and evaluation, showed **$3.5274 used** and **$6.4726 remaining** against the $10 project ceiling at the snapshot. These estimates use model-reported tokens and project rates. They exclude hosting and camera network costs.

## What changed for viewers

On 111 frozen camera frames, adding Ember’s descriptions increased correct answers from **9/12 to 12/12**. Both methods correctly declined all four absent targets. Both used Ember for the final choice. The 12 queries were judged against labels locked by a Codex visual reviewer. [Accuracy report](prefetch-evaluation.md)

In 22 warm same-camera pairs, median time to an answer was **2.69 seconds on demand** and **2.19 seconds with prefetch**. Prefetch finished first in 14 pairs. Model and network variability limits what this sample establishes about speed. In a separate study 96 one-, four- and eight-image comparisons cost an estimated **$0.076019**. [Latency report](prefetch-latency-study.md) · [Cost study](cost-study.md)

During the rapid pilot revisit, 51 of 114 comparable camera images were unchanged after a median 83 seconds. The corresponding ingestion log recorded 43 actual reuses. The source-clock window and successful prior ingestion determine which repeats can be served.

The acquisition receipts identified 750 sources with an old publication time, 109 with another stale or unverified clock, and 55 unavailable sources. Median image age at acquisition was 204 seconds, and p95 was 628 seconds.

An exploratory lighting check used every accepted target in the frozen answer key. Directory and prefetched search both answered 3/3 daylight-only queries correctly. On the four twilight or night-only queries they answered 2/4 and 4/4, respectively. On the one query with accepted views in both lighting conditions they scored 0/1 and 1/1. The four no-target queries had no target illumination to classify. Lighting groups were assigned after scoring, so these small subgroups are descriptive.

## Signed-out checks during the larger run

- “Show me a road with snow on the shoulders and visible pavement” returned **vt28 Eskola · view 1**. 8 of 8 frames came from prefetch. The selected bytes and source clock matched the prefetched original.
- “Where can I see lit city traffic at night?” returned **I-405 : (14) SR-73**. 8 of 8 frames came from prefetch. The selected bytes and source clock matched the prefetched original.
- “Where in Yosemite can I see fog on the cliffs?” returned **no match**. 2 of 2 frames came from prefetch.
