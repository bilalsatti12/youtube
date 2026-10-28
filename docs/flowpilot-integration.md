# FlowPilot Local in Mind Decode US Studio

This integrates the creator's actual **FlowPilot Local 1.3.1** source. Its existing queue, settings/prompt preparation, reference uploader, completion monitor and native download engine remain in charge of Google Flow. See [source provenance, capabilities and permission audit](../integrations/flowpilot-local/README.md).

The source-only build uses Chrome's default extension icon. Original PNG icons stay local and are excluded from Git, with no manifest image dependency.

## Use the integration

1. Review the adapted extension source at `integrations/flowpilot-local/extension`. Load/reload that build through Chrome's permitted user interface; do not overwrite an unrelated installed extension folder. The original powerful `debugger` permission remains, with Trusted input off by default. The new Studio host permission is optional and requested only when pairing. This task did not install, grant permissions to or certify the running Chrome extension.
2. In the existing Studio scene wizard, expand **FlowPilot Local** and get a five-minute pairing code. Enter it in FlowPilot's new Studio section and select **Pair local Studio**. Keep that panel open for its heartbeat/status updates. No Google account data is transferred. The optional Python/AI companion is not used.
3. Approve and lock the Character Master first for proof story scenes. Review the saved scene direction/rights checkbox, optionally include the approved preceding scene and select **Prepare scene for FlowPilot**. Its immutable request contains the exact prompt, scene identity/revision, direction/evidence fields, 16:9/one-image requirement and only relevant approved reference bytes. Reference hashes and the paired connection are checked.
4. When paired and connected, **GENERATE VIA FLOWPILOT** asks for explicit credit authorization for that one request. Receiving it is non-spending. Review the bound Flow project/settings in the original extension, check its single-generation consent and press **Generate authorized scene once**. A final Studio check immediately before submission pauses changed, cancelled, blocked or unreachable requests. No bulk generation or automatic generation retry is added.
5. Let the original queue monitor and download. Then select **this job's exact downloaded image** in FlowPilot. Filename, native download ID, known size, paired job/scene/hash, actual decoding, dimensions and SHA-256 are checked. The manual selection step is required: neither the original extension nor this adapter provides an unrestricted Downloads-folder reader. If automatic attachment/download is unavailable in the current Flow UI, use the existing manual wizard and report the actual gap.
6. Select **View imported image** in Studio. Inspect the original preview and all 14 visual checks, then approve or reject it there. Completed generation/import is never artwork approval. Approved/locked artwork cannot silently be replaced. Missing, stale or rejected artwork still blocks automatic FFmpeg assembly.

## Local contract and safeguards

`utils/flowpilot-service.js` owns a small ledger in the existing SQLite database. `utils/flowpilot-api.js` exposes creator controls under `/api/flowpilot/local/` and the narrow extension bridge under `/api/flowpilot/bridge/`. Bridge requests require an exact loopback Host/socket, the paired extension origin and a dedicated bearer credential. Only the token hash is stored server-side; pairing codes are short-lived and one-use. Ordinary cross-origin Studio writes remain rejected.

A database constraint permits one active job globally. Requests/results retain production ID, scene ID/revision, prompt/contract hashes and the extension's durable job ID. Interrupted actions require review, never automatic resubmission. Imports use the existing `SceneRepairService` with unique exclusive files and an atomic revision/approval/lock/schedule check. Old approved files remain in place. No second image authority or database is introduced.

## Verified scope

Offline synthetic tests exercise Studio contract → shipped extension receive/status → existing queue handoff/reference transfer → native receipt → raw image transfer → existing scene import → personal-QC gate. They are isolated from the creator's database/media. Desktop tests check the disconnected fallback and preservation of current channel/history/artwork. Root tests include this integration; extension regressions run with `node --test integrations/flowpilot-local/tests/*.test.cjs`.

**No live Google Flow generation or paid call occurred.** Managed browser policy blocked the Chrome Extensions surface, and no alternative protocol, browser surface or CDP workaround was used. Actual installed-extension recognition, pairing and real Flow upload/download remain unverified. A live two-scene test still needs separate explicit creator credit approval. The saved visual proof continues awaiting real approved artwork and narration.
