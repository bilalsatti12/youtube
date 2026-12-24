# Development instructions for AI agents

Follow the source-only Git workflow in `CONTRIBUTING.md` for every development task.

**This repository is public.** Everything committed here, including this file, can be read by anyone. Channel-specific planning notes live in `AGENTS.local.md`, which is ignored by Git. Read it if it exists, and never copy its contents into tracked files.

## Git workflow

- Inspect Git status first and preserve existing changes.
- Continue this existing application on `master`.
- Implement and verify the requested work; run relevant tests and lint.
- Review all changed, new and untracked source, then commit all intended verified source, tests, safe configuration examples, scripts and documentation.
- Push routine verified non-secret source changes to `https://github.com/bilalsatti12/youtube.git` on `master`. This is explicitly authorized by the creator.
- Verify the remote branch SHA equals local HEAD and report the SHA and push status.
- Preserve the public upstream; never push to the original author's repository.
- Never force-push, reset history or overwrite unrelated work without explicit creator authorization.
- Never commit/push `.env`, API keys, OAuth credentials/tokens, runtime SQLite files, generated/imported media, local backup archives, dependencies or private logs.
- Off-device cloud/external/encrypted backup setup is deferred at the creator's request. Do not ask for a backup destination/passphrase or block development on it. GitHub source preservation is the current backup requirement.

## Safety and approvals

- Keep Setup Mode and existing Manual Flow/clean-render safety contracts unless explicitly authorized otherwise. No paid generation or YouTube writes without explicit creator authorization.
- Keep original channel and publication records with their names and timestamps. The local creator profile is authoritative for future planning, not an automatic public YouTube write.
- Distinguish evidence, interpretation, uncertainty and dramatization in all content. Keep measured learning in comparable pillar/format/editorial-era cohorts.
- Use only competitor sources the creator has approved; they are listed in the Git-ignored `config/channel-private.json` (format: `config/channel-private.example.json`). Do not restore retired sources, lessons, fingerprints, previews or legacy environment-configured competitors into active planning.
- Preserve competitor-reset audit and first-party records. Reviews record actual material and partial scope: sampled frames/caption excerpts are not full watches or audio reviews.
- New assistant hypotheses remain pending human approval; actual script generation must not consume pending competitor hypotheses.

## Visual production

- Milestone 2 uses the existing Manual Flow scene wizard and FFmpeg services. Character Masters require nine manually imported references and creator approval before locking. Visual-proof uploads stay unapproved until personal visual QC; no missing/rejected art may become a generic fallback. The saved proof and title are provisional. No canonical MP4 quality claim is allowed before real approved artwork/narration and actual decoded output review. See `docs/mind-decode-us-visual-production.md`.
- Preserve imported Character Master fronts and their provenance. Front-design review is separate from nine-reference Master approval/lock; a changed design uses a separate revision proposal. Full locking binds the exact displayed reference inventory and current database snapshot. A readiness preview creates no job or generation authorization.
- `manual_identity_v1` is an explicit per-production review binding a genuinely approved, intact original front to its Master ID/revision/hash. It requires additional references only where the shot needs them and does not approve individual artwork or change the canonical nine-reference Master lock. Keep all 14 personal image checks, rights and exact-file/revision bindings. Actual narration duration alone is not word alignment: creator-reviewed timestamps must cover the exact audio/text; word-count estimates and uncertain cuts stay labelled estimated and block final rendering. Local technical MP4 checks do not establish creative quality or replace actual visual/audio review. No automatic paid generation or TTS.

## Manual Flow and FlowPilot

- Permanent creator decision, 2026-10-30: the existing content-review Manual Google Flow workspace is the primary image-production route. The creator generates/downloads images manually; narration drives ordered child shots with no fixed creative image cap. Keep FlowPilot optional and its unresolved jobs, pairing and audit history untouched; a disconnected extension must not block manual production. Preserve the original seven-scene Aru proof and existing scene IDs. See `docs/manual-flow-shot-production.md`.
- FlowPilot integration reuses the audited creator-owned 1.3.1 extension under `integrations/flowpilot-local`. Keep the exact loopback/paired-origin/token bridge, durable scene/job identity and final pre-submission authorization check. One job at a time; no automatic spending or generation retries. A live generation requires separate explicit creator credit authorization. Selecting the exact downloaded result remains manual; imports use existing scene assets and stay pending all visual QC checks. Never transfer Google cookies, sessions, OAuth, signed media URLs or arbitrary local files. Offline tests do not verify installed Chrome or real Flow behavior. See `docs/flowpilot-integration.md`.

## Narration alignment

- Local narration alignment uses the installed Windows en-US `System.Speech` recognizer only after an explicit alignment action, with actual decoded PCM and exact approved words. Preserve missing acoustic matches as unassigned, recognizer-relative confidence and low-confidence/corrected-phrase review. Partial playback-review saves do not authorize rendering; acceptance binds audio/text hashes and draft revision, followed by ID/art-preserving reconciliation. Keep the reviewed-JSON importer and playback-capture fallback. Do not download models, invoke paid services or claim recognition candidates are infallible or creator-approved. See `docs/manual-flow-shot-production.md`.
