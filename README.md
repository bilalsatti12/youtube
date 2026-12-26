# YouTube Automation Agent

**A self-hosted YouTube studio for turning a script into a reviewed video.** Use AI agents to research topics and draft scripts, plan shots from narration, render an MP4 locally with FFmpeg and schedule approved uploads. Create captioned YouTube Shorts from footage you already have.

**[Download ZIP](https://github.com/bilalsatti12/youtube/archive/refs/heads/master.zip)** · **[Try the offline demo](examples/README.md)** · **[Install the dashboard](#getting-started)** · [API reference](docs/api.md) · [Contribute](CONTRIBUTING.md)

[![License MIT](https://img.shields.io/badge/license-MIT-2563eb)](LICENSE) [![Node.js](https://img.shields.io/badge/Node.js-18.17%2B-166534)](package.json) [![CI](https://github.com/bilalsatti12/youtube/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/bilalsatti12/youtube/actions/workflows/ci.yml)

[![YouTube Automation Agent dashboard with channel overview and production queue](assets/screenshots/overview.png)](assets/screenshots/overview.png)

*Dashboard preview with sample data. Select any screenshot to see it full size.*

## From narration to storyboard

A single line of narration can need several pictures. The [offline demo](examples/README.md) sends one scene through the actual shot planner. Here's the result, with example camera directions added by hand.

| Narration | Estimated screen time | Suggested shot |
| --- | ---: | --- |
| The lamp goes out. | 1.6 s | Wide shot of the desk going dark |
| A hand reaches for the switch. | 2.4 s | Close-up of the hand |
| The room lights up. | 1.6 s | Return to the wide shot |

For an illustrated or faceless YouTube video, import the recording and artwork, review the cuts against the audio and approve the images before rendering. Text estimates help plan the work. Final timing needs review against the recording.

[Manual Google Flow workflow](docs/manual-flow-shot-production.md) · [Character consistency](docs/mind-decode-us-visual-production.md) · [Optional FlowPilot extension](docs/flowpilot-integration.md)

## Choose a workflow

| I want to… | Start here |
| --- | --- |
| Find a topic and write a script | [Plan an episode](docs/features.md#autonomous-channel-operator) and [check the sources](docs/features.md#evidence-desk). |
| Fix a shot or replace narration | [Review individual scenes](docs/features.md#scene-repair-studio-and-narration) before rebuilding the video. |
| Improve YouTube SEO | [Check titles, descriptions and tags](docs/features.md#discoverability-preflight) and review thumbnail options. |
| Repurpose a long video | [Create a vertical Shorts draft](docs/features.md#shorts-repurposing-studio) with captions. |
| Manage a channel | [Schedule uploads](docs/features.md#automation-schedule), [review audience retention](docs/features.md#scene-aware-retention) and [manage comments](docs/features.md#audience-engagement-studio). |

| Plan an episode | Review a production |
| --- | --- |
| [![Channel operator planning screen](assets/screenshots/operator.png)](assets/screenshots/operator.png) | [![Content review screen](assets/screenshots/review.png)](assets/screenshots/review.png) |

## Getting Started

**Just exploring?** Run the [shot planner example](examples/README.md) with Node.js alone. For the dashboard, use a current Node.js LTS release and npm. The package declares Node.js 18.17 as its minimum. Git is optional.

### 1. Get the source

[Download and extract the ZIP](https://github.com/bilalsatti12/youtube/archive/refs/heads/master.zip), then open a terminal in the folder containing `package.json`. If you use Git, run these commands instead.

```bash
git clone https://github.com/bilalsatti12/youtube.git
cd youtube
```

### 2. Install and start

```bash
npm ci
npx playwright install chromium
npm start
```

Open [the dashboard](http://127.0.0.1:3456) and select **Production readiness**. A fresh install starts in Setup Mode. You can explore the dashboard without API keys. Provider generation, scheduling and publishing stay disabled.

If the browser cannot connect, check the port printed in the terminal and try [the health endpoint](http://127.0.0.1:3456/health). On Linux, missing Chromium libraries may require `npx playwright install --with-deps chromium`. See [Troubleshooting](docs/troubleshooting.md).

### 3. Connect services when ready

Stop the server with Ctrl+C. Run `npm run walkthrough` to set up the services you intend to use. Review [provider options](docs/providers.md) and [YouTube configuration](#youtube-api-configuration) first. Set `STUDIO_SETUP_MODE=false` in your local `.env` only when you want connected features, then restart with `npm start`. The app checks credentials before leaving Setup Mode.

> [!IMPORTANT]
> Keep the dashboard on localhost. Never share your `.env`, OAuth tokens or private analytics. External providers may receive prompts or media and charge for usage. Check the selected channel, media rights and final playback before approving an upload.

## YouTube API Configuration

<details>
<summary>Connect a Google account for publishing and analytics</summary>

1. Visit [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new Google Cloud project.
3. Enable YouTube Data API v3.
4. Enable YouTube Analytics API.
5. Configure the OAuth consent screen.
6. Create OAuth 2.0 Desktop Application credentials.
7. Download the credentials JSON file.
8. Save the file as:

```text
config/credentials.json
```

9. Add the channel owner's Google account as a test user if the application is in Testing mode.
10. Complete authorization through the interactive walkthrough.

</details>

## Frequently asked questions

**Does it cost money to try?** The MIT-licensed source, offline demo and local dashboard need no paid subscription. Connected AI services have their own pricing and limits.

**Can I use my own voice and images?** Yes. The manual workflow accepts imported narration and artwork. You generate Google Flow images yourself. FlowPilot is optional.

**Where does the video render?** FFmpeg assembles the video locally. If the optional bundled binary is unavailable, set `FFMPEG_PATH` to your installed executable. Check the [production readiness guide](docs/features.md#production-readiness) before a full run.

**Will this grow my channel automatically?** The tools help you prepare videos and evaluate results. Views, monetization and audience growth depend on the content and its viewers.

## Developers and contributors

The Node.js and Express server connects the dashboard, SQLite storage and specialized agents. Explore the [HTTP API](docs/api.md), [feature guide](docs/features.md), [provider integrations](docs/providers.md) and [changelog](CHANGELOG.md).

- **First contribution** — Try the [offline example](examples/README.md) with a different script. If a cut looks wrong, share a short original sentence and the expected split.
- **Found a bug?** [Report it](https://github.com/bilalsatti12/youtube/issues/new?template=bug_report.yml) with the smallest reproducible example. For sensitive reports follow the [security policy](SECURITY.md).
- **Have an idea?** [Suggest a feature](https://github.com/bilalsatti12/youtube/issues/new?template=feature_request.yml) and describe the creator workflow it would improve.
- **Sending a change?** Read the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md). Run `npm run lint` and `npm test` before opening a pull request.

[Get support](SUPPORT.md) · [Development roadmap](docs/roadmap.md) · [Verified output submission guide](examples/README.md#made-with-youtube-automation-agent)

## Maintainer and license

[Bilal Khurshid](https://github.com/bilalsatti12) maintains this independent version of [darkzOGx’s YouTube Automation Agent](https://github.com/darkzOGx/youtube-automation-agent). Changes in this repository include [character reference review](https://github.com/bilalsatti12/youtube/commit/372c52e9819a3c4afc6358c032414d4655a0d182), [FlowPilot integration](https://github.com/bilalsatti12/youtube/commit/77f1b3affa221f1ea6baa8f877e2ed573ed8bb66) and [narration-driven shot planning](https://github.com/bilalsatti12/youtube/commit/0b51d9465ec7a9f3577851773d1c945a7a559518).

[MIT license and original copyright](LICENSE) · [Provider acknowledgments](docs/providers.md#acknowledgments) · [Commit history](https://github.com/bilalsatti12/youtube/commits/master/)
