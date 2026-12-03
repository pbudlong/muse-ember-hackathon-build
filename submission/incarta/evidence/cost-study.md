# Incarta camera search cost study

On December 2, 2026, Incarta made 97 comparison attempts through the Incarta service for Meta’s Muse Ember API. 96 returned a complete result and 96 returned token usage. The estimated model cost was **$0.076019**.

| JPEGs per search | Calls | Mean input tokens | Mean output tokens | Mean cost | Median cost | p95 cost | Median service time | p95 service time |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 32 | 1279 | 576 | $0.000414 | $0.000389 | $0.000681 | 1.92 s | 4.61 s |
| 4 | 32 | 4487 | 573 | $0.000733 | $0.000752 | $0.001167 | 2.52 s | 4.53 s |
| 8 | 32 | 9067 | 643 | $0.001229 | $0.001117 | $0.001954 | 3.04 s | 5.19 s |

Across the balanced sample, mean cost was $0.000792 per request, or $0.792 per 1,000 comparable requests. Calls used 474,653 input tokens and 57,348 output tokens. Median service time was 2.50 seconds and p95 was 4.74 seconds.

## Method

32 natural-language requests, each repeated with nested sets of one, four and eight labeled original JPEGs. Frame order and request order were randomized with seed 109428. The same original camera frames were reused across related calls to isolate the effect of candidate count. Public production comparison code, model, reasoning and structured-output settings were used. Camera availability and the time to download frames were measured outside the comparison call.

Inputs covered 45 unique frames from 12 operators in 9 countries or territories. The scenarios covered scenery, urban traffic, road surfaces, and light and visibility. Across all calls, the service received 416 image inputs. Camera-provided capture times and operator publication times were preserved separately. The oldest accepted frame was 14.1 minutes old at fetch.

One client transport attempt failed before returning a receipt. The first-pass ledger delta matched the 95 captured receipts exactly. One controlled retry completed the matched set.

The cost is calculated from each response’s reported tokens using the same rates and rounding as the project ledger. Service times include the model API round trip, response handling and spend recording. They exclude discovering and downloading the cameras. Percentiles use nearest rank. This deliberately balanced sample reuses some images and questions. Actual search costs will depend on the production mix, image sizes and output lengths.

## Relation to the accuracy test

The earlier blinded evaluation matched 15 of 16 decisions on eight park cameras for $0.011183. This new study measures the cost of running search at different image counts. The two studies together contain 112 distinct model receipts and $0.087202 in estimated model costs.
