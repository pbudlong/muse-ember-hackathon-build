# Incarta

Describe what you want to see. Incarta searches a catalog of 12,868 public camera views from 12 operators, chooses relevant locations, and sends up to eight recent frames to Meta’s Muse Ember for visual comparison. A match includes the original frame, its capture or publication time, visible evidence, operator credit, and the live camera link. A no-match result reports how many recent frames were checked.

[Open Incarta](https://incarta.pete887281.chatgpt.site/) · [Watch the 2:58 presentation](https://incarta-presentation.pete887281.chatgpt.site/) · [Explore the five Yosemite views](https://incarta.pete887281.chatgpt.site/?park=Yosemite+National+Park#directory) · [Public app source](incarta/)

Try **Show me Half Dome in Yosemite** or **Show me steam at Old Faithful in Yellowstone**. Searches run live. Cloud, darkness, and camera outages affect what is visible. Real-time results use source frames from the past 15 minutes. When a real-time match is unavailable, Incarta can show a labeled earlier match from its 30-day archive.

The catalog includes national park landscapes, rivers and beaches, and roads in North America, Europe and Asia. Several views can come from one station. Incarta uses place names, scene descriptions, and camera directions to shortlist up to 20 candidates. It checks candidate frames on demand and records the number actually compared in each result. [Camera sources and attribution](incarta/SOURCES.md)

The hackathon presentation includes a recorded Old Faithful plume alert. The public app focuses on camera search and currently available recommendations.

## Project history

**MakeRoom is deprecated.** We started the hackathon with a Mac and iCloud storage assistant. It measured storage and produced a timestamped quote and still from a synthetic video. In everyday use, we couldn’t reliably pass a person’s large videos and PDFs from Muse to the model and return previews automatically. That broke the experience we wanted to deliver, so we pivoted to Incarta.

Incarta applies what worked there to public webcams. It checks an image against its source, asks Ember what is visible, and shows the original frame alongside the result. The private Incarta Camera Service grew out of MakeRoom and still uses its original hosting address for image storage, Ember requests, and usage tracking. The retained MakeRoom files document the earlier experiment. [Storage prototype](storage/) · [Media processor](processor/)
