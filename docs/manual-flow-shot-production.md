# Manual Google Flow shot production

The creator's permanent production decision of 30 October 2026 makes the existing Studio content-review modal the primary image-production route. The creator operates Google Flow manually. Studio plans narration coverage, tracks individual images, records personal review and assembles approved media locally.

FlowPilot remains an optional historical integration. A disconnected extension does not block this route. Its existing queue, pairing, hashes, unresolved attempts and audit records remain separate and preserved. Opening the manual workspace neither loads FlowPilot status nor creates, authorizes or retries a provider job.

## Creator workflow

Open an existing production from Studio's content review. **Manual Google Flow** appears first. The original seven-scene proof, source/editorial controls, scene-repair wizard and configured narration options remain available below it. FlowPilot history has its own collapsed section.

1. Review the approved script and exact spoken narration. Import the original narration audio with rights confirmation when available. Existing configured TTS options remain explicit creator actions; this workspace never starts paid voice generation automatically.
2. With narration imported, select **Align actual audio locally**. Listen to flagged phrases, correct their boundaries with playback controls and accept the reviewed alignment. Keep the reviewed-JSON importer as a fallback. Without real narration, preparation remains a clearly labelled provisional storyboard. Review the exact storyboard inventory and approve its current plan hash before importing artwork.
3. Choose the original approved character front and personally approve the production's versioned identity policy. Inspect the actual original image and its hash. Add only the additional view/expression references required by the current shot.
4. Open one image requirement. Read its exact spoken text, timestamps, action, framing, environment, props, references and large editable prompt. Copy the prompt and open Google Flow manually. Review the provider's current mode, availability and charges yourself.
5. Generate and download the chosen original using the provider's normal controls. Upload that file into the exact Studio shot with rights confirmation. Inspect its actual full-resolution preview and original-file link. Import remains pending approval.
6. Inspect the grouped 14 personal visual criteria. The explicit **I personally inspected all 14** gesture can record them together; any failed criterion stays unchecked. Accept or reject separately, or use **Accept reviewed image + next**. Controls start fresh for each image. A rejection preserves its file. Saving a revised prompt does not generate anything. Approved artwork cannot be silently replaced.
7. Use **Previous**, **Next**, a chapter/scene selector, a requirement number, or **Jump to missing**. Navigation saves edited shot fields first. **Save progress** persists the current stable shot ID for later resumption.
8. Assemble locally only after the current storyboard, all required artwork and actual narration alignment are approved and intact. Watch and listen to the actual output before making any creative-quality or final-publication claim.

The workspace shows total new images separately from timeline requirements, which can also include reviewed pauses. Imported/bound, missing, rejected and approved counts come from the saved production. It renders one shot card at a time.

## Logical scenes and individual shots

Existing logical scene IDs remain authoritative. Ordered child shots live in the same SQLite database and carry stable IDs, parent scene IDs, revisions, narration coverage, prompts, reference requirements, physical action, camera framing, props, setting, lighting, visual type, file identity, approval, notes and review feedback.

A logical scene can need several images. For example, narration about inspecting a tool, noticing a loose joint and reacting to it can produce an action image, a joint detail and an expressive reaction. Local sentence/clause/action heuristics propose those boundaries. They do not establish artistic quality or replace creator review. The creator can edit the prompt and safely split, merge or reorder where the current artwork and timing allow it. Conflicting edits are refused. Restructuring invalidates the affected storyboard/timing review and preserves existing artwork.

There is no fixed creative image count or quota based on assumed API prices. Every narration section and planned shot stays in the inventory. Meaningful action, reaction, location, framing, reveal and explanation changes determine useful image variety. Two to five seconds per image can inform editorial review; it is not a mandatory duration or image ceiling. Technical file/payload checks and bounded FFmpeg batches protect the application without truncating a longer project.

## Narration timing and reconciliation

An imported audio file is decoded and measured. Measured total duration alone does not provide measured word or sentence timestamps. Without accepted alignment, shot boundaries remain estimates and final rendering is blocked.

### Local automatic proposals

The explicit local alignment action uses the installed Windows `System.Speech` en-US recognizer and the exact approved spoken script. FFmpeg decodes narration into mono 16 kHz PCM; decoded sample count supplies its duration clock. Recognition runs on those actual audio bytes with script-constrained sentence grammar. The adapter records each recognized word's audio fragment position and duration, maps exact words back to the source text in order, then proposes the phrase/action boundaries used by the shot planner. These are acoustic candidates, with recognition omissions and uncertainty retained, rather than word-count timing estimates. Microsoft's [`RecognitionResult.GetAudioForWordRange`](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.recognitionresult.getaudioforwordrange?view=netframework-4.8.1) returns audio associated with recognized words.

The adapter compiles repository-owned C# with the existing .NET compiler. It uses the installed en-US engine, downloads no model, invokes no paid provider and opens no microphone. This inspected route is Windows-specific; it does not promise equivalent engines on other operating systems or language support. If the compiler/engine is unavailable, a recognition deadline is reached, or words cannot be matched safely, Studio shows the blocker and preserves unknown boundaries as `null`. It never fills missing words with estimated timestamps. A challenging recording may still require substantial playback review.

Confidence is an engine-relative score, **not a calibrated probability or an approval**. Low-confidence, missing and corrected phrases require personal review. Microsoft's [word-confidence documentation](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.recognizedwordunit.confidence?view=netframework-4.8.1) explicitly distinguishes relative scores from the likelihood of a correct result.

### Playback correction and persistence

The same Manual Flow modal displays one narration phrase at a time, its proposed bounds, relative confidence, reason for review and a count of remaining flagged phrases. Use the actual audio player's playback/scrub controls, **Play this phrase**, **Start at playback position**, **End at playback position**, and **Jump to phrase needing review**. Correct only uncertain boundaries and personally confirm those phrases. The final acceptance confirms the complete candidate inventory, including high-confidence matches; recognition never automatically approves timing or artwork.

**Save alignment review progress** persists partial bounds and personal review flags without making them render authority. **Accept reviewed audio alignment** validates the complete exact spoken coverage and flagged/corrected reviews, bound to the current narration hash, source-text hash and draft revision. A changed audio/script snapshot cannot accept a stale draft. Use **Reconcile changed narration** afterwards to retain existing shot IDs and imported artwork while reviewing its new timeline. None of these controls approves a Character Master, an image or a video.

When automatic recognition is unavailable, **Prepare playback review** creates the same phrase list with unassigned bounds, so listening and capture controls can build a reviewed alignment without writing JSON. The existing collapsed importer remains available for an already reviewed alignment file. It accepts a named method, exact spoken segments and real start/end timestamps for the current audio hash; it rejects omitted/extra text, invalid/overlapping/out-of-audio timestamps and word-count estimates presented as measured alignment.

For example, the JSON shape is:

```json
{
  "method": "creator_reviewed_cut_alignment",
  "segments": [
    {"text": "Exact first spoken segment.", "start": 0, "end": 2.4},
    {"text": "Exact next spoken segment.", "start": 2.4, "end": 5.1}
  ]
}
```

These example words and numbers illustrate the fallback format only. They are not timing evidence for Aru or any saved production. Normal local alignment/playback review does not require a creator to write this file. The UI binds reviewed requests to the current narration SHA-256 automatically.

Reviewed sentence alignment can still contain an estimated image cut inside a sentence. The planner flags those cuts instead of labelling them measured. Import exact reviewed cut boundaries and reconcile before final rendering. A changed narration file invalidates timing/storyboard review. Reconciliation preserves shot IDs and artwork; an ambiguous change is refused or remains explicitly estimated for further review.

Known pauses are represented explicitly. A supported reviewed hold uses the exact approved adjacent illustration identified by the timeline, records why it is appropriate, and still needs creator review. It does not request another image or supply generic fallback art. A hold without its eligible approved image remains blocked. No unexplained gap, overlap, clipped narration or unreviewed repeated image can authorize a final render.

## Versioned manual character identity

`manual_identity_v1` is a per-production, creator-approved identity contract for manual shots. It binds an intact, rights-confirmed, genuinely approved original front image to the exact Character Master ID, revision and SHA-256. An unapproved revision, a revision-requested front or text instructions alone cannot satisfy it.

The front-design approval and this policy are separate creator decisions. The policy does not approve any scene image, authorize credits, approve a redesign or lock the full Master. A character change uses its own revision and review. A primary character keeps its approved identity front; additional three-quarter, side or expression references are required only when the shot needs them. Missing, changed or unapproved required references block acceptance/rendering. Supporting diagrams and appearances that do not require a character identity use their appropriate reference requirements.

The existing canonical **nine-reference Character Master approval/lock remains unchanged**: front, three-quarter, side, curiosity, frustration, uncertainty, relief, effort and pointing, with the original inventory/revision checks. The manual policy does not mark that full gate satisfied. Existing canonical FlowPilot and legacy scene contracts retain their own gates.

## Image and output review

Every accepted shot requires rights confirmation and all 14 personal checks:

- Readable action and expression; consistent original character.
- Correct prop geometry, historical setting, composition and relevant environment.
- Legible scale; no unexpected text; a distinct scene image.
- Readable anatomy/objects; no logo or copied artwork; 16:9 framing.
- A clear evidence boundary between supported claims and illustrative staging.

Uploads and approvals bind exact file bytes, shot revision and prompt identity. Prompt/reference changes invalidate relevant approval. Actual dimensions, decoding and identity checks complement personal inspection; they cannot judge beauty, engaging storytelling or originality by themselves.

Local FFmpeg assembly consumes the entire ordered reviewed timeline in manageable batches, preserves the images' aspect ratio, supports restrained permitted camera movement and adds no compulsory text/scrim or missing-art fallback. It checks real narration identity/duration, shot coverage, frame rounding, all approved input files and a decoded 1920×1080/30fps MP4. Technical checks and sampled output frames are not a completed creative review. Creator viewing and listening remain necessary.

The existing seven-scene, 54-second Aru proof and its original IDs are preserved. A provisional test or synthetic FFmpeg fixture is not a canonical finished episode. Real approved narration/artwork must exist before a production can pass the corresponding gates. Manual Google Flow's current free option does not promise permanent unlimited provider access or justify bypassing provider restrictions.

## Implementation and verification

The primary implementation is `dashboard/manual-shots.js`, `utils/manual-production-service.js`, `utils/narration-alignment-service.js`, `scripts/narration/WindowsSpeechAlign.cs`, `utils/narration-shot-planner.js` and `utils/manual-shot-renderer.js`. The existing content/scene API, database, Manual Flow wizard and FFmpeg services remain in use. The shot API is under `/api/content/:id/manual-flow`; alignment proposals/reviews live inside the existing production's narration state. Mutations require current identity/revision, explicit review and the existing editable-production authority.

Focused checks:

```text
node scripts/tests/manual-shots-ui.js
node scripts/tests/automatic-narration-alignment.js
node scripts/tests/manual-alignment-review.js
node scripts/tests/windows-speech-alignment.js
node scripts/tests/narration-shot-planner.js
node scripts/tests/manual-shot-renderer.js
npm test
npm run lint
```

UI tests use offline data and a virtual DOM harness; planner tests use synthetic narration. Renderer tests use isolated synthetic files. The Windows integration test uses disposable locally spoken audio, checks real word fragments, compares the timing shift after adding actual leading silence, and leaves unrelated speech unassigned. Missing installed components are reported as explicit skips; no download is started. These tests are separate from actual desktop/browser inspection, creator-approved narration/artwork, provider generation and a canonical output. This guide records behavior and review requirements, not evidence that a live browser or saved production has completed them.

### Recorded local speech verification, 30 October 2026

The installed `MS-1033-80-DESK` recognizer and offline David test voice were exercised without downloading a model or calling a provider. A two-sentence fixture matched all 13 source words and produced three meaningful image phrases. Adding exactly one second of real leading silence moved the first recognized word by one second. An unrelated script yielded zero matched words and unassigned boundaries. These controls test acoustic evidence, not a creator's production voice.

The separate seven-role Aru reconstruction in `scripts/tests/aru-voice-alignment.js` produced **67.027875 seconds** of decoded offline speech and **20 image requirements**: establishing views, action, object details, reactions and consequences. All 179 script words stayed in the storyboard; 148 received safe acoustic matches. In the recorded run, ten phrases required listening review, including four with unassigned boundaries. The matcher does not claim complete alignment. Extra unmatched speech and incomplete/error runs remain explicit review requirements. Partial edits cannot reactivate older accepted timestamps through reconciliation or rendering.

That fixture creates its own temporary SQLite production and never fills the empty spoken fields of the canonical seven-scene, 54-second proof. It generates no canonical artwork, records no creator approval, and remains blocked on alignment/storyboard review, approved character identity and all twenty original images. Its optional CLI deliverables stay under ignored `temp/deliverables/aru-actual-audio-alignment` for listening and inspection.

Reproducible checks include `scripts/tests/automatic-narration-alignment.js` (mocked recognition controls), `scripts/tests/windows-speech-alignment.js` (actual installed recognition), `scripts/tests/manual-alignment-review.js` (draft/approval/restart protection), `scripts/tests/decoded-audio-duration.js` (real PCM clock), and `scripts/tests/aru-voice-alignment.js` (the labelled reconstruction). A speech test that lacks its installed engine/voice reports that limitation rather than downloading one. These results do not establish a live desktop UI pass; real browser inspection must use its normal permission gate.

Follow the [private source-only workflow](../CONTRIBUTING.md#mind-decode-us-private-development-workflow-formerly-inside-the-pattern) for verified source changes. Never commit runtime databases, narration, images, rendered videos, tokens or private logs. Off-device backup setup stays deferred.
