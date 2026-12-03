# Incarta hackathon presentation

[Watch the 2:40 film](https://incarta-presentation.pete887281.chatgpt.site/) · [Try your own live search](https://incarta.pete887281.chatgpt.site/) · [Download the editable deck](https://incarta-presentation.pete887281.chatgpt.site/pitch.pptx) · [Download the timed script](https://incarta-presentation.pete887281.chatgpt.site/script.docx)

| Film time | What to look for |
| --- | --- |
| 0:27 | A real Yosemite search compares three evening views. It returns no match in the dark. The terminal shows the actual request and response. |
| 0:38 | The earlier 3:57 p.m. Pacific result shows fog meeting granite on the right-hand ridge of the Half Dome view. |
| 1:15 | The Yellowstone replay displays three saved observations and triggers its alert at 11:47:12 a.m. Mountain time. |
| 1:34 | See how Incarta chooses cameras, sends labeled source frames to Ember and returns the selected original. |
| 2:06 | Compare search accuracy, warm search times and estimated model cost. |

On the same 111 frozen frames, directory-based search answered 9 of 12 questions correctly. Adding Ember’s scene descriptions raised that to 12 of 12. Both systems used Ember to compare the final shortlist. On 22 matched warm single-camera searches the observed medians were 2.69 seconds on demand and 2.19 seconds with prefetch. In a separate study, 96 comparisons cost an estimated $0.076019. [Accuracy](evidence/prefetch-evaluation.md) · [Latency](evidence/prefetch-latency-study.md) · [Cost and sample design](evidence/cost-study.md)

The Yellowstone example replays recorded observations. A separate steam-only control also triggered a false alert. [Run the replay](https://incarta.pete887281.chatgpt.site/demo/old-faithful-alert) · [Inspect the two terminal traces](evidence/film-terminal-traces.json)

## Camera index run

On December 2 we checked 12,868 different public camera views from 12 operators. The initial scans and refreshes recorded descriptions for 11,729 distinct images. [Coverage, cost and live search checks](evidence/prefetch-results.md) · [Machine-readable counts](evidence/prefetch-run-summary.json)
