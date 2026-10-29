# Character Master reference efficiency proposal

29 October 2026. **Proposed for creator review. Not implemented or approved.** The current nine-reference production gate remains unchanged. This proposal authorizes no generation, credit use, import approval or replacement of an existing design.

## Why the application currently requires nine images

The original Visual Bible asks for front, three-quarter and side views plus an expression sheet. The application expanded that direction into three turnaround slots and six individual expression or pose slots: curiosity, frustration, uncertainty, relief, effort and pointing. Nine separate files are an implementation choice, rather than evidence that nine provider generations are always necessary.

The current safeguards give each slot a distinct imported image, its own byte hash, a link to the same front hash and a personal review before locking. All nine intact references, six Master checks, explicit confirmation and the displayed reference-inventory hash are required. Canonical story jobs then attach the locked front, three-quarter and one scene-specific expression or pose. This makes the required reference unambiguous and prevents an empty or unrelated file from satisfying a production slot.

Those safeguards establish identity and approval history. They do not, by themselves, prove that all nine images improve a particular shot or that the image is attractive. A separate side view helps profile geometry and outfit orientation; expression and action references help brows, mouth, hands and posture. Their value depends on the intended scene and the actual artwork.

## A smaller reference set to evaluate

| Base asset | Purpose | Proposed approval scope |
| --- | --- | --- |
| Front | Identity, proportions, palette, clothing and shoulder-wrap orientation | Creator approves the actual full image and small-size silhouette |
| Three-quarter | Depth, face placement, shoulder overlap and limb proportions | Creator compares it directly with the approved front |
| Multi-expression and pose sheet | Six distinct panels for curiosity, frustration, uncertainty, relief, effort and pointing | Creator inspects and approves each mapped panel, not just the sheet as a whole |
| Side when required | True profile, silhouette or clothing information that the other views cannot establish | Required for shots that need it; not silently waived |

This would be **three base assets, or four when a side view is needed**, instead of nine. It could reduce the number of independently generated files to manage by six or five. It does not establish a credit saving: model pricing, output count, resolution, failures and creator-requested revisions determine actual calls and cost. An inadequate sheet might require extra generations and cost more than separate references. No current price or billed amount has been measured for this alternative.

The sheet should contain the six specific expression/action requirements, with clean gutters and no generated labels, logos or mixed character identities. Panel positions can be labelled in Studio after import. Keep the same face, body proportions, outfit, character-left shoulder wrap, palette and lighting. Expressions need readable brows and mouth; effort and pointing also need clear hands and body contact. A head-only mood grid cannot replace those action references.

## Continuity and approval requirements

Passing a complete sheet to Flow may dilute the intended pose or cause panels to be combined. A safer candidate is to attach the approved front and three-quarter images with only the approved panel needed for the shot. This needs a small explicit panel-selection contract if the creator later approves the policy; it should reuse the existing reference upload and hash checks.

An approved sheet would need its original file hash, approved front hash, Master revision and an explicit semantic panel map. Each extracted reference would retain the parent sheet hash, exact orientation and crop rectangle, crop algorithm/version, resulting file hash and per-panel creator approval. Re-cropping or replacing the sheet would invalidate the affected derived references and any prepared request bound to them. Old sheet files, rejected panels and feedback would remain available for comparison. An old approved Master must remain immutable.

A single provider canvas divided into six panels has fewer pixels per face and hand than separate images. Inspect real panels at their native resolution and actual attachment size; inspect the full character at 160px for silhouette. Do not infer expression quality from dimensions or metadata alone. If a required panel is too small, ambiguous, mirrored, anatomically inconsistent or hidden by clothing, generate and review that reference separately after explicit authorization. Approval of one panel must not approve the other five automatically.

For the current first two scenes, the first scene needs curiosity and the second contract requests effort. The second scene draft now uses three-quarter framing. A later change to a genuine profile would still need an adequate approved side reference. The lean option must not remove information required by the chosen shot.

## Approval and rollout before any gate changes

1. The creator reviews the proposed reference set, per-panel checks and side-view rule. Until that decision, all nine current slots remain mandatory and the canonical scene gate is untouched.
2. With separate explicit generation authorization, produce a real candidate set and review identity, expressions, hands, wrap orientation, proportions, palette and light in the actual files. Record accepted and rejected material and the displayed estimate separately from actual billing.
3. Compare the relevant approved panel with a separately reviewed reference where needed. Review first-scene curiosity and second-scene effort in the actual generated scenes; count attempts, manual corrections and usable results. Two scenes can reveal defects but do not establish a general quality or cost advantage.
4. If the creator approves adoption, version the policy. Preserve existing approved Masters under their original rules and require explicit migration or a new proposal. Map each required scene expression to one approved panel or separate asset; missing or rejected mappings still block preparation.
5. Test missing and duplicate panels, wrong front lineage, tampered bytes, stale crops, changed inventories, profile-dependent side requirements and concurrent replacement. Verify the real extension receives only the intended approved references, one active job remains enforced, explicit credit authorization is fresh, automatic retries stay disabled, and imported scene art remains pending personal QC.

No policy migration, sheet approval or reduced production gate is included in the current work. The immediate creative priority is a reviewed Aru r2 front; a smaller reference policy should be chosen from actual continuity and readability evidence.

## Source basis

- [Original Visual Bible](mind-decode-us-visual-bible.md): character, expression, continuity and acceptance direction.
- [Reference slots and prompts](../utils/visual-proof-plan.js): current three views and six expression/pose requirements.
- [Master validation](../utils/visual-production-service.js): distinct image imports, front binding, integrity checks and explicit inventory-bound locking.
- [FlowPilot contracts](../utils/flowpilot-service.js): canonical front/three-quarter/scene-specific expression reference selection.
