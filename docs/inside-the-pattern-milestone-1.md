# Inside the Pattern — milestone 1

Historical milestone report. The creator subsequently deferred off-device backup setup and established the source-only Git workflow in `AGENTS.md` / `CONTRIBUTING.md`. See `inside-the-pattern-milestone-1.5.md` for current channel evidence, recommendations and backup policy.

Delivered on 28 October 2026. This continues the existing v2.11.0 Express/SQLite application.
No framework, editor, production database, or paid provider was added.

## Source preservation

- Private origin: `https://github.com/bilalsatti12/youtube.git`.
- Working branch: `dev/inside-the-pattern`.
- Argon baseline preserved separately in commit `242561f72c709dc9256c028abe5484aa06339aa3` and pushed before milestone implementation.
- The authenticated GitHub API confirmed private visibility and push permission. The private remote was initially empty, so no unrelated history was overwritten.
- Upstream remains `https://github.com/darkzOGx/youtube-automation-agent.git`, with push URL `DISABLED_UPSTREAM_PUSH_READ_ONLY`.
- Original MIT license, attribution, and upstream history are retained. No initialization, reset, or force push was performed.
- A pattern-based audit of historical source blobs and proposed tracked/untracked source found no credential matches or sensitive runtime-file paths. This is a source audit, not a claim that a scanner proves the absence of every possible secret.
- `.env*` (except the example), credentials/tokens, SQLite runtime files, generated/imported media, encrypted archives, private logs, dependencies, and acceptance screenshots are excluded from source commits.

The exact delivered source SHA is the commit at `origin/dev/inside-the-pattern`, verified after pushing with `git ls-remote origin refs/heads/dev/inside-the-pattern`.

## Desktop workflow

Start locally in PowerShell:

```powershell
$env:PORT = '3457'
$env:STUDIO_SETUP_MODE = 'true'
npm.cmd start
```

Open `http://127.0.0.1:3457`. Setup Mode is the default; loading valid credentials alone does not leave it. This milestone leaves generation, paid provider probes, live scheduling, OAuth and YouTube writes disabled. Local preferences, reference research, planning reviews, manual artwork imports and local FFmpeg scene assembly remain available.

### Channel setup

The existing channel profile now includes language, editorial direction, creative preferences and a revision number. The original Inside the Pattern brief is saved once. Changes create complete snapshots in `channel_profile_revisions` in the same SQLite database. Unchanged saves do not create another revision. Concurrent stale edits return a conflict instead of silently replacing a newer profile. Dashboard refreshes preserve an edited profile form.

Creator preferences are not measured audience findings. Official performance snapshots and analytics retain their existing contracts.

### Competitor desk

Use **Research / Competitor desk → Add competitor / video**. Supported references include HTTPS YouTube channel URLs, handles, valid UC channel IDs, watch URLs, shorts/live/embed URLs and youtu.be links. URLs are normalized and deduplicated. Non-YouTube hosts, credentials, custom ports, insecure schemes, redirect links and malformed IDs are rejected.

References have direct psychology or adjacent visual categories, editable notes, archive/restore controls, saved timestamps, metadata errors and independent inspection records:

| State | How it is recorded |
| --- | --- |
| `METADATA_INSPECTED` | Successful public metadata retrieval only |
| `THUMBNAIL_INSPECTED` | Explicit creator confirmation and a review note |
| `FULL_VIDEO_REVIEWED` | Explicit creator confirmation and a note for an individual video |
| `CREATIVE_LESSON_SAVED` | A saved finding, original application, relevant topic, observation basis and uncertainty |

Public channel-page metadata can supply title, description, image and resolved channel identity. Video oEmbed supplies available title, author and thumbnail; description and public statistics remain explicitly unavailable through that adapter. Private analytics are never inferred. Retrieval uses fixed YouTube hosts, no redirects, a timeout and a response-size limit. Thumbnail hosts are separately allowlisted; failed image loads show a useful fallback.

Fetching a title never marks a thumbnail or video as reviewed. A creator note can be stored without pretending any inspection occurred. An unavailable/private/deleted video leaves the saved reference and earlier evidence intact.

PsychToons, Psych Figure and Ink Explainer have not been seeded as verified competitors. No acceptance fixture remains in the real reference list or creative memory.

### Home recommendations and review

The three original English editorial premises are:

1. **The Message You Rewrote Eleven Times** — spotlight effect and imagined social judgment.
2. **The Favor That Ate Maya’s Saturday** — people pleasing, boundaries and resentment.
3. **Why Jonah Cleans His Desk Instead of Starting** — procrastination and avoiding an imperfect beginning.

These are fictional story premises labelled **Provisional · local editorial candidate**. They are not current YouTube trends. Each card provides the viewer question, channel fit, premise, opening hook, character conflict, consequence/payoff, possible scenes, thumbnail/title direction, evidence, freshness and missing evidence.

The creator brief is genuine editorial context, identified by its stored profile revision and timestamp. Only topic-relevant saved lessons are attached as additional observations. No demand, search volume, difficulty, CTR, retention, revenue or viral score is invented. A profile with insufficient relevant context or blocked topics can return fewer candidates rather than manufacturing evidence.

**Select / Review story** opens the existing creator review dialog in topic-planning mode. Saving a planning review stores notes and evidence in `content_ideas.planning_context`; it creates no generation job and grants no production/publication authorization. Changed evidence invalidates an older Home selection. Candidate IDs and creation times remain stable when evidence is unchanged, and obsolete recommended versions are hidden from the active ideas list.

### Reusable learning

`ChannelLearningEngine` stores creative observations in the existing `learning_recommendations` table under `creative_observation`. Entries include the local channel ID, source URL/title, retrieval/observation times, reference revision, honest inspection basis, topic and uncertainty. Duplicate saves reuse the same lesson. Official analytics summaries exclude this category.

The chain is reference evidence → creator finding → relevant recommendation → saved planning context → future strategy/script context. `getCreativeMemory` and `getPlanningContext` retrieve the memory on later requests and after reopening SQLite. Both the strategy and script-planning paths receive it as creator hypotheses, separate from factual research and audience measurements. No model weights were retrained.

## Keyword diagnosis

Reproduction before correction: `Why the sunk cost fallacy keeps us trapped` became `sunk`, `cost`, `fallacy`, `keeps`, `trapped`. `selectOptimalTopic` required a multi-word subject, so it rejected all of them and chose an unrelated evergreen fallback.

The corrected deterministic extractor normalizes punctuation and hyphens, preserves recognized multi-word psychology concepts, removes overlapping shorter phrases and deduplicates results. Selection uses the same vocabulary, including valid single-word psychology topics. Regression examples include sunk cost fallacy, social anxiety, people pleasing and learned helplessness. Original source URLs, publication dates and retrieval dates remain attached. This is a scoped vocabulary-based improvement, not unrestricted semantic topic understanding.

## Verification

| Check | Result |
| --- | --- |
| Accepted Argon baseline | 50/50 system suites; lint passed before implementation |
| Delivered system suite (`npm.cmd test`) | 51/51 suites passed |
| Focused intelligence checks | 48 passed, including profile concurrency and disk reopen persistence |
| ESLint (`npm.cmd run lint`) | No errors or warnings |
| Git diff whitespace | Passed |
| Real desktop Playwright acceptance | 13 workflow checks; zero browser JavaScript errors |
| Live public metadata | Official `@YouTube` title, description, thumbnail URL, channel identity and source timestamp retrieved; no full-video review inferred |
| Preserved local video | Existing 25-second file decoded successfully: H.264, 1920×1080, 30 fps, AAC mono 48 kHz |
| Manual Flow studio | Five existing scenes, copy prompt, next-scene navigation, upload controls and video source inspected |
| Provider/YouTube writes | None; production requests rejected in Setup Mode |

The system suite retains Argon's regressions for missing-artwork pauses, non-cycling images, story-beat prompt count, generic intro removal, scene rebuild blocking, clean illustration HTML and online SQLite backup. The existing video was inspected and decoded; full production was not repeated.

Focused checks run with `node scripts/tests/channel-intelligence.test.js` and are included in `npm.cmd test`. They use disposable test SQLite files, not another production database. Desktop acceptance runs with `node scripts/tests/desktop-acceptance.js` against the real local app; `STUDIO_ACCEPTANCE_PUBLIC_METADATA=true` includes the optional free public metadata probe. Its distinctly labelled references/lessons are removed and the prior planning review is restored in cleanup.

Screenshots and the machine-readable acceptance report are generated under `temp/milestone1-acceptance/` and excluded from Git:

- `home-final.png`, `home-evidence.png`, `home-complete.png`
- `competitor-desk-final.png`, `reference-invalid-url.png`, `reference-details.png`
- `public-metadata-live.png`, `creative-memory-fixture.png`, `channel-profile.png`
- `topic-review.png`, `flow-prerender.png`, `flow-complete.png`
- `verified-existing-frame.png`, `acceptance.json`

Screenshots containing acceptance data are explicitly test fixtures, not genuine competitor findings. The final Home and competitor-desk captures show the cleaned application.

## Outstanding disaster-recovery requirement

Source code is protected in private GitHub. SQLite and media are not automatically backed up by that push.

`npm.cmd run backup:status` reports snapshot `snapshot-2026-10-27T19-42-12-667Z` with `PREPARED=true`, `RESTORE_VERIFIED=true` and `COPIED_OFF_DEVICE=false`. Its recorded restore verified 45 media hashes and SQLite integrity. That snapshot predates milestone 1's new preferences and reference/learning records; it is not a fresh backup of those records.

A current physical-disk inspection found C: and D: on Disk 0, with no separate mounted drive letter. The existing encrypted archive is still on the same SSD. A new encrypted snapshot must be created and copied to a creator-authorized external device or cloud destination, then restored/verified. The remaining requirement is an authorized off-device destination and the creator's backup passphrase. Disaster recovery is not complete. Canonical episode artwork and voice also remain creator inputs, as in Argon's report.
