# Incarta timed judge script

Runtime **2:58**. Narrated by Kokoro’s `af_heart` voice. The Yosemite answer is the December 2 daylight capture. The Yellowstone notification replays saved observations.

| Start | End | Slide or shot | Narration | On screen |
| --- | --- | --- | --- | --- |
| 00:00 | 00:12 | 1 · A real-time search engine for the physical world. | Incarta. A real-time search engine for the physical world. Ask what you want to see, and it finds a recent camera frame that shows it. | Hold on the opening slide. |
| 00:12 | 00:30 | 2 · Ten minutes to air | You produce a local weather segment. It’s ten minutes to air. In Yosemite Valley, one camera shows sunlit granite. Another shows fog hiding the cliffs. Both are online. Which picture tells the weather story? | Show the two source frames captured in the same minute, then open Incarta. |
| 00:30 | 00:47 | 3 · Yosemite search | The producer types, “Where in Yosemite can I see fog covering the cliffs right now?” They know which picture the segment needs. Incarta works out which cameras to check. | Enter the exact daylight search or show the captured search. Keep the question visible. |
| 00:47 | 01:10 | 3 · Yosemite result | At three fifty-seven Pacific, three cameras supplied recent frames. Ember picked the Half Dome view. Look at the right-hand ridge, where the fog meets the granite. The producer can see exactly when the frame was published and open the original camera before using it. | Hold on the captured answer, point to the right-hand ridge, frame time, and source link. Label this capture December 2. |
| 01:10 | 01:29 | 4 · A parent’s request | My daughter wants to see Old Faithful erupt. Tell me when the plume starts growing so I can show her after it starts. An eruption usually lasts just a minute and a half to five minutes. I don’t want us to miss it. | Transition directly into the Yellowstone alert demo. Show the parent’s request, then press Notify me. |
| 01:29 | 01:53 | 4 · Yellowstone alert replay | I turn on the demo alert. Watch the trees behind the steam. At first the plume drifts sideways. Now a dense column rises. That saved observation triggers the alert at eleven forty-seven and twelve seconds, Mountain Time. An independent observer recorded an eruption that minute. | Play the signed-out UI recording. At notification delivery, put the guard from old-faithful-alert.js lines 34–35 beside the actual notification. Keep the replay label and recorded time visible. |
| 01:53 | 02:02 | 5 · Choose fresh frames | For that Yosemite search, Incarta shortlisted cameras by place and scene. Three supplied recent frames. These are the two calls that selected them. | Show src/search.js lines 18–19 beside the Yosemite question and the actual count. |
| 02:02 | 02:17 | 5 · Send the pictures to Ember | Here each camera becomes a labeled image. The worker sends the question and those images to Muse Ember. The response names a selected view, a runner-up, and the visible evidence for the choice. | Show the labeled JPEG and schema from worker/incarta-cameras.js, then the model call in worker/incarta-observation.js lines 58–62. |
| 02:17 | 02:29 | 5 · Return the source frame | If nothing matches, the app says so. Otherwise it maps the selected label back to the original frame and its timestamp. Here’s the fog Ember picked out. | Show src/search.js lines 34–38. Cut back to the real 3:57 p.m. Yosemite result and the right-hand ridge. |
| 02:29 | 02:48 | 6 · Measured result | We hid the camera labels and wrote the answer key before running Ember. Across sixteen decisions on eight park cameras, Ember agreed with the key fifteen times. Estimated model cost for all sixteen decisions was just over one cent. | Show the sample size and estimated cost. Clarify the evaluation used repeated layouts of eight park cameras. |
| 02:48 | 02:58 | 6 · Try Incarta | Try it with a place and something you want to see. Incarta gives you the frame, the time, and the original camera. | Hold the public app link through the end of the video. |

## Code shown in the film

| Time | Source |
| --- | --- |
| 1:39 | [incarta/src/old-faithful-alert.js](https://github.com/pbudlong/muse-ember-hackathon-build/blob/ea8bd3bcfaf344e28ec491b64eded1e39e1887b1/incarta/src/old-faithful-alert.js#L34-L35) |
| 1:53 | [incarta/src/search.js](https://github.com/pbudlong/muse-ember-hackathon-build/blob/ea8bd3bcfaf344e28ec491b64eded1e39e1887b1/incarta/src/search.js#L18-L19) |
| 2:02 | [worker/incarta-cameras.js](https://github.com/pbudlong/muse-ember-hackathon-build/blob/ea8bd3bcfaf344e28ec491b64eded1e39e1887b1/worker/incarta-cameras.js#L30-L36) |
| 2:09 | [worker/incarta-observation.js](https://github.com/pbudlong/muse-ember-hackathon-build/blob/ea8bd3bcfaf344e28ec491b64eded1e39e1887b1/worker/incarta-observation.js#L58-L62) |
| 2:17 | [incarta/src/search.js](https://github.com/pbudlong/muse-ember-hackathon-build/blob/ea8bd3bcfaf344e28ec491b64eded1e39e1887b1/incarta/src/search.js#L34-L38) |

## Presenter links


- [Yosemite search](https://incarta.pete887281.chatgpt.site/?q=Where+in+Yosemite+can+I+see+fog+covering+the+cliffs+right+now%3F). The captured December 2 result was recorded at 3:57 p.m. Pacific. Live conditions may select a different frame.
- [Old Faithful alert replay](https://incarta.pete887281.chatgpt.site/demo/old-faithful-alert). The demo replays saved model decisions. A shorter steam-only test also produced a false alert.
- [National Park Service eruption intervals and duration](https://www.nps.gov/yell/planyourvisit/exploreoldfaithful.htm) and [the independent December 2 eruption observation](https://geysertimes.org/eruption.php?id=1573725).
- [Caltrans weather-desk context](https://dot.ca.gov/-/media/dot-media/programs/traffic-operations/documents/trafficops/202602-tom-ch-110-transportation-mgmt-centers-a11y.pdf#page=46). The producer and parent are illustrative scenarios.
- Evaluation scope: four viewer questions, two captures of eight park cameras, repeated layouts. The 16 model calls cost an estimated $0.011183 in total.

Timing is the edit target, pending the final Kokoro af_heart voice render.
