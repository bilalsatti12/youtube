# Offline demo · Turn narration into shots

Run the real [narration planner](../utils/narration-shot-planner.js) on three sentences. All you need is Node.js and the [extracted source code](https://github.com/bilalsatti12/youtube/archive/refs/heads/master.zip). This example uses no API keys, database, network requests or installed packages.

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
