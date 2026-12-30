# Offline storyboard and caption tools

Use Node.js 22.9 or newer. This local package contains two commands and sample files. It has no runtime dependencies and no network, account or upload step.

From a folder containing your own files, run the installed commands. Choose new output filenames to avoid overwriting existing work.

```sh
draft-captions narration.txt 150 > draft.srt
draft-captions narration.txt 150 --vtt > draft.vtt
storyboard-plan export.json --text
storyboard-plan export.json > plan.json
```

Input is UTF-8 plain text for captions or a version 2 [storyboard export](https://youtube-automation-agent-lime.vercel.app/#demo) for planning. Caption pacing is estimated from words separated by spaces. Review against audio before use.

```js
const { tsvPlan } = require('youtube-automation-agent-offline');
const tsv = tsvPlan(storyboardJson);
```

For a browser preview, put the VTT beside your own local MP4 and reference it with a subtitles track in a video element. Serve both from the same local HTTP origin. Use the correct language for your narration.

```html
<video controls src="sample.mp4">
  <track kind="subtitles" label="English" srclang="en" src="draft.vtt" default>
</video>
```
