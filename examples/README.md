# Offline demo · Turn narration into shots

Run the real [narration planner](../utils/narration-shot-planner.js) on three sentences. All you need is Node.js and the [extracted source code](https://github.com/bilalsatti12/youtube-automation-agent/archive/refs/heads/master.zip). This example uses no API keys, database, network requests or installed packages.

## Run the example

Open a terminal in the folder containing `package.json`. Run `node`, paste the following JavaScript into the Node prompt and press Enter.

```js
const { buildShotPlan } = require('./utils/narration-shot-planner');
const plan = buildShotPlan([{
  id: 'desk',
  scriptText: 'The lamp goes out. A hand reaches for the switch. The room lights up.'
}]);
console.table(plan.shots.map(s => ({
  shot: s.position + 1,
  words: s.spokenText,
  seconds: s.duration
})));
console.log(plan.timingBasis);
```

| Shot | Words | Seconds |
| --- | --- | ---: |
| 1 | The lamp goes out. | 1.6 |
| 2 | A hand reaches for the switch. | 2.4 |
| 3 | The room lights up. | 1.6 |

The final line is `estimated_text`. The planner estimates timing from the words. To try another scene in the same session, run this expression with your own text.

```js
buildShotPlan([{ id: 'train', scriptText: 'The doors close. The train pulls away.' }]).shots.map(s => s.spokenText)
```

Type `.exit` to leave Node. For the next step, [open the dashboard](../README.md#getting-started) or read [how to review timing against a real recording](../docs/manual-flow-shot-production.md). The demo only plans shots. It generates no audio, images or video.

## Made with YouTube Automation Agent

Use the template below to submit a real finished video for the gallery. Only share material you have permission to publish. Keep simulated runs and planning estimates out of the gallery.

For each example, provide:

```markdown
## Video title

- Niche or prompt:
- Text provider and model:
- Image provider and model:
- TTS provider and model:
- Started at:
- Finished at:
- Elapsed generation time:
- Estimated API cost and calculation source:
- Human editing time:
- YouTube Automation Agent version or commit:
- Final video URL:
- Verification: non-simulated MP4 container signature confirmed
```

The preferred launch gallery contains three materially different niches and preserves truthful failures, retries, and manual edits in the notes.


## Render a local MP4

Install dependencies from the repository root with `npm ci`. The sample uses Sharp and the studio's local FFmpeg renderer. Run the command below from that same folder.

```bash
npm run demo:render
```

Open the printed path under `temp/sunrise-*/sunrise.mp4`. The sun should rise over the mountains in three shots. The file is silent, 1920 × 1080, 30 fps and three seconds long. Each run uses a fresh directory. Delete that generated directory when finished.

The [source](render-storyboard.js) checks the duration and decodes the entire MP4. To experiment, change the three sky colours and run it again. Missing provider warnings do not affect this local example. If it fails, run `npm run doctor` and include the failing check, Node version and operating system in your issue. Never include credentials.

## Storyboard `durationSec` vs. TSV narration timing

In `examples/storyboard.json`, the three scenes list `durationSec` values of `3`, `3.5`, and `3` seconds (`9.5` seconds total). Running `node scripts/import-storyboard.js examples/storyboard.json --tsv` outputs `0 → 2.4`, `2.4 → 5.2`, and `5.2 → 7.6` seconds (`7.6` seconds total).

- **Storyboard `durationSec` (`9.5s`):** The visual scene duration used by the storyboard preview.
- **TSV planner (`7.6s`):** A word-count-based narration estimate derived from `spoken_text` at the default speaking pace.
- Neither value measures actual recorded audio; replace them with real audio durations once voiceover is recorded.

## Narration pace and subtitle timing

Running `node scripts/subtitle-drafts.js examples/train.txt` at two different paces produces the same text with scaled timestamps:

| Pace (words/min) | Final cue end timestamp |
| --- | --- |
| `90` | `00:00:10,000` |
| `150` | `00:00:06,000` |

The words do not change; only the estimated duration per word changes. These timestamps are text-only estimates and do not account for natural pauses, so always review subtitle timing against the recorded audio.
