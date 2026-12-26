# Contributing

Start with the [offline shot planner](examples/README.md) or the [dashboard setup](README.md#getting-started). If you find a problem, [check existing issues](https://github.com/bilalsatti12/youtube/issues) and include a minimal example. Use [private reporting](SECURITY.md) for security concerns.

## Ground rules

1. **One concern per PR.** Explain the user-visible change and link the issue where possible. If your change has independent parts, stack them as separate PRs.
2. **Don't regenerate `package-lock.json`** unless your PR is specifically about dependencies. Lockfile churn hides real changes and is a supply-chain review burden.
3. **Lint and tests must pass** — CI runs `npm run lint` and `npm test` on every PR. If you fix a bug, add a regression test in `test.js` (see the existing `SystemTest` methods for the pattern).
4. **Rebase on `master`** before opening or updating a PR.
5. **Describe how you tested it.** "Ran `npm start`, generated a video with Gemini-only credentials, verified a real .mp4 appeared in `data/videos/`" beats any amount of code description.

## Getting started

```bash
git clone <your-fork> youtube
cd youtube
npm ci
npx playwright install chromium
npm run lint
npm test
```

Replace `<your-fork>` with your fork URL. Run `npm start` for a local dashboard in Setup Mode. Report which checks you ran, the operating system and Node version, and whether you tested live providers or offline fixtures. Keep private keys, runtime data and personal screenshots out of pull requests.

## Project structure

```
youtube/
├── agents/          # one file per pipeline agent (strategy, script, thumbnail, SEO, production, publishing, analytics)
├── dashboard/       # web dashboard served by index.js
├── database/        # SQLite schema and access layer
├── schedules/       # cron-based automation
├── scripts/         # maintenance scripts (growth snapshot, README screenshots)
├── utils/           # AI text, media, and video providers; operator, readiness, engagement, and other services
├── config/          # credential files (examples are committed)
├── data/            # generated content and the local database
├── docs/            # feature guide, API reference, providers, troubleshooting, design notes
├── examples/        # verified real output from the community
├── index.js         # Express server and agent startup
├── walkthrough.js   # guided setup (npm run walkthrough)
├── setup.js         # classic setup (npm run setup)
└── test.js          # system test suite (npm test)
```

## Extending

### Add a text provider

Any provider with an OpenAI-compatible chat completions API can be added as a preset in `utils/ai-text-service.js`:

```javascript
deepseek: {
  name: 'DeepSeek',
  baseURL: 'https://api.deepseek.com',
  defaultModel: 'deepseek-flash',
  models: ['deepseek-flash', 'deepseek-v4-pro'],
  envKey: 'DEEPSEEK_API_KEY',
},
```

Then add a matching entry to `AI_PROVIDER_GUIDE` in `walkthrough.js` and a setup option in `utils/credential-manager.js`, add the provider to [`docs/providers.md`](docs/providers.md), and run `npm test`. The walkthrough test fails if any provider is missing a complete guide.

### Add a video provider

Video providers live in `utils/video-providers.js`. Each one extends `VideoProvider`, implements `isAvailable`, `createTask`, `getTask`, and `downloadResult`, and is registered in `VideoProviderRegistry`.

## README screenshots

The screenshots in the README are captured by `npm run docs:screenshots`, which starts the dashboard from your checkout and saves PNGs to `assets/screenshots/`. Re-run it after a visible dashboard change. Capture from a database with at least one real production: the project never presents mock or simulated output as real.

## Where help is most wanted

Check the [open issues](https://github.com/bilalsatti12/youtube/issues) and the [roadmap](docs/roadmap.md). Useful first changes include a reproducible narration edge case, an accessibility fix or a clearer installation step tested on your OS.

## Reporting bugs

Use the [bug report form](https://github.com/bilalsatti12/youtube/issues/new?template=bug_report.yml). Include a sanitized error and your setup steps.

## Maintainer development workflow

The creator authorizes routine commits and pushes of verified non-secret project source to `https://github.com/bilalsatti12/youtube.git` on `master`.

For every task, inspect Git status and preserve existing work; implement and verify the requested changes; run relevant tests and lint; review every changed/new/untracked source file; commit all intended source, tests, safe configuration examples, scripts and documentation; push `master`; verify the remote SHA matches local HEAD; and report that SHA and push status.

Preserve the original public upstream as a fetch source. Never push to the original author's repository, force-push, reset history or overwrite unrelated work without explicit authorization. Exclude `.env`, API keys, OAuth credentials/tokens, runtime SQLite databases, generated/imported videos/audio/images, local backup archives, dependencies and private logs.

The current backup requirement is GitHub source preservation. This repository is public, so keep private channel research and strategy out of tracked files. Off-device cloud/external/encrypted backup setup is deferred by the creator. Do not request a destination/passphrase again or block development on off-device backup availability. GitHub source does not include the runtime database/media; make no claim of full disaster recovery.

## Mind Decode US manual production policy

The creator's permanent 30 October 2026 decision makes the existing Manual Google Flow content-review workspace the primary route. Narration determines ordered image shots within the existing production/scene database; there is no fixed creative image quota. Preserve all narration and child-shot associations, and use pagination/batched processing for long timelines. Keep FlowPilot optional and preserve its historical jobs/pairing without retries or state resets.

The versioned, explicitly reviewed `manual_identity_v1` policy uses a genuinely approved original identity front and references needed for each shot. It leaves the full canonical nine-reference Master lock intact. Exact-file rights, all personal visual checks and output viewing/listening still apply. Audio-duration measurements and text estimates must not be presented as verified word/cut alignment; final assembly requires reviewed timestamps for the actual narration and complete approved visual coverage. Never automatically invoke a paid image or voice provider.

See [Manual Google Flow shot production](docs/manual-flow-shot-production.md) for the creator workflow, timing limitations, identity/review boundaries and focused checks. Describe synthetic/offline tests, real desktop inspection and actual creator-approved output separately; an offline pass is not a live provider or browser success claim.
