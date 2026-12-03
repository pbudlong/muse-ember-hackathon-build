# Incarta video script

Narration from the approved December 2 script. The italic paragraphs are picture cues.

**Voice** Kokoro af_heart  ·  **Runtime** 2:40.17

## 0:00.00–0:09.67   A real-time search engine for the physical world.

Welcome to Incarta. A real-time search engine for the physical world. Ask what you want to see, and it finds a recent camera frame that shows it.

*Opening slide with the Incarta pitch.*

## 0:09.67–0:27.00   Ten minutes to air

Let’s say you produce a local weather segment. It’s ten minutes to air. In Yosemite Valley, one camera shows sunlit granite. Another shows fog hiding the cliffs. Both are online. But at this point, how is anybody to know which picture tells the weather story you’re looking for?

*Two Yosemite views recorded at 3:23 p.m. Pacific.*

## 0:27.00–0:38.21   Yosemite search

So you go to Incarta and type, “Where in Yosemite can I see fog covering the cliffs right now?” You know which picture the segment needs. Incarta works out which cameras to check.

*Run the Yosemite search in the app with a real terminal beside it, about a quarter of the screen. Show the request, number of frames compared, actual match or no-match, and source time as the response arrives.*

## 0:38.21–0:57.33   Yosemite result

In our recorded daylight search at three fifty-seven Pacific today, December second, three cameras supplied recent frames. Ember picked the Half Dome view. Look at the right-hand ridge, where the fog meets the granite. You can see exactly when the frame was published and open the original camera before using it.

*Show the saved December 2 daylight result from 3:57 p.m. Pacific for this narration. Keep the new terminal run labeled with its own time and outcome.*

## 0:57.33–1:14.79   A parent’s request

Now let’s look at one way a parent may use Incarta. Your daughter wants to see Old Faithful erupt. You need to know when the plume starts growing so you can show her just after it starts. An Old Faithful eruption usually lasts just a minute and a half to five minutes. You don’t want either of you to miss it.

*Show the parent’s request and the Yellowstone replay. Keep the terminal beside the app and identify the observations as recorded.*

## 1:14.79–1:33.62   Yellowstone alert replay

So you turn on the demo alert. Watch the trees behind the steam. At first the plume drifts sideways. Now a dense column rises. That saved observation triggers the alert at eleven forty-seven and twelve seconds, Mountain Time. An independent observer recorded an eruption that minute.

*Opt in. Show the terminal reporting each observation as this replay processes it, including the plume change, its source time, and the actual alert event. Keep the notification visible in the app.*

## 1:33.62–1:43.38   Choose fresh frames

For that Yosemite search, Incarta shortlisted cameras by place and scene. Three supplied recent frames. These are the two calls that selected them.

*Switch to the larger source-code view. Show the shortlist and freshness check in search.js.*

## 1:43.38–1:55.79   Send the pictures to Ember

Here each camera becomes a labeled image. The worker sends the question and those images to Muse Ember. The response names a selected view, a runner-up, and the visible evidence for the choice.

*Show the labeled JPEG input, required fields and Meta Responses API call.*

## 1:55.79–2:05.88   Return the source frame

If nothing matches, the app says so. Otherwise it maps the selected label back to the original frame and its timestamp. Here’s the fog Ember picked out.

*Show the selected ID lookup and return to the timestamped source frame.*

## 2:05.88–2:32.71   Measured results

We asked twelve questions about the same hundred and eleven camera frames. Using the directory, Incarta got nine right. With Ember’s descriptions, it got all twelve, including four correct no-matches. Across twenty-two matched single-camera searches, the median time to an answer was two point seven seconds on demand and two point two with prefetching. And in a separate study, ninety-six Ember comparisons cost an estimated eight cents altogether.

*Show 9/12 and 12/12 against labels set in advance by a Codex visual reviewer. Show warm-search medians of 2.69 s and 2.19 s across 22 matched pairs. Prefetch finished first in 14 pairs. Show $0.076019 total estimated model cost across 96 separate comparisons.*

## 2:32.71–2:40.17   Try Incarta

Try it with a place and something you want to see. Incarta gives you the frame, the time, and the original camera.

*Display the app address and invite a search of the viewer’s own.*

[Open Incarta](https://incarta.pete887281.chatgpt.site/)
