# FlowPilot Local 1.3.1 — Studio reuse adapter

This directory reuses the creator's supplied extension. It does not replace its Flow queue or add another application, database, browser automation framework or background companion service.

Original package: `C:\Users\HP\Downloads\FlowPilot-Local-v1.3.1.zip`, SHA-256 `3B1BFB2D926336A315B8C4076781B75CB019D5383BF8FCBD9038B6EAA176662A`. The ZIP was inspected as source and extracted only into ignored workspace `temp/`. Its extension source and three relevant offline regression files were copied here. The three original PNG icons remain ignored local files and are excluded from Git under the source-only media rule; the manifest uses Chrome's default extension icon and has no PNG dependency. Optional Python companion, guides, generated media, browser data, keys and dependencies were not copied into tracked source.

## Original architecture and actual capabilities

The source is Manifest V3, version 1.3.1, Chrome minimum 120. Its service worker owns a resumable Chrome-storage queue; a Flow-only content adapter operates the visible interface. The side panel retains its original Agent, Queue, Flow controls, Assets, Diagnose and Settings functions. Reference-image blobs use the original IndexedDB store.

| Capability | Source inspection result |
| --- | --- |
| Prompt preparation/submission and selectable generation settings | SUPPORTED in source; installed MV3 execution unverified here |
| Named existing references and locally uploaded character images | SUPPORTED in source; installed file-input interception unverified |
| Previous-scene references | PARTIALLY_SUPPORTED originally through ordinary images; this adapter supplies explicit scene-bound reference files |
| Multiple outputs | SUPPORTED originally, 1–4; Studio intentionally requests one image per authorized job |
| Completion monitoring, serial jobs, pause/recovery and failures | SUPPORTED in source and offline regressions; live account behavior unverified |
| Native downloads and filename verification | SUPPORTED in source; installed download hooks unverified |
| Returning files to Studio | MISSING originally; adapter imports a creator-selected exact downloaded file, checked against its native receipt |

Original downloaded results retain a basename, not file bytes or an unrestricted local-file API. Existing JSON exports also omit durable job/asset identities. The adapter adds persistent Studio identity instead of pretending those exports provide automatic import.

## Small integration

`lib/studio.js` validates the narrow contract and formats non-secret status. `studio-background.js` pairs, receives one authorized contract, verifies reference SHA-256/size and stores it through existing `FlowAssets`. It passes the resulting IDs to the original reference-upload path and reuses the existing single-job enqueue/monitor/download engine. Job metadata retains production ID, scene ID/revision, contract hash, prompt hash and paired Studio job ID. A durable attempted-job record prevents uncertain acknowledgements from generating a second job. Studio-linked generic generation retries are blocked; monitoring/download-only actions remain available.

`studio-panel.js` adds one small block to the existing panel. Pairing explicitly requests only the optional `http://127.0.0.1:3457/*` host access. The panel polls that loopback bridge every five seconds only while open. Receiving a scene does **not** generate it. After reviewing its exact prompt/reference requirements, the creator checks the single-generation credit consent and clicks **Generate authorized scene once**. Studio authorization is required too. Existing unrelated queue work is preserved and must be resolved first.

Reference bytes must come from the exact paired Studio job/reference endpoint and match the declared SHA-256 and size, with an 8 MB limit per original FlowPilot reference. The request fixes standard Image mode, 16:9, one output and the original prompt; it does not substitute generic characters or activate the optional AI planner.

When FlowPilot has an exact complete native download, the creator selects **this job's downloaded image**. Basename, known size, download ID and original scene/job identity are checked. The raw PNG/JPEG/WebP goes to the existing Studio import endpoint, which performs actual image decoding/dimension/hash checks. The result stays pending creator approval. There is no arbitrary filesystem reader, Google signed-media URL transfer or second image authority. This explicit file-selection step remains manual; full unattended result transfer is not claimed.

## Permissions and security findings

The original manifest requests storage, unlimitedStorage, tabs, scripting, alarms, downloads, sidePanel and powerful install-time debugger access. Trusted input remains **off by default**. The original debugger helper validates the connected Flow tab, sends only input-dispatch commands and detaches afterward; no cookie/network-debugger extraction was found. The original Google host permissions are limited to Flow/labs paths. A separate optional 4318 host belongs to the original AI planner and is not enabled by this integration.

Static scans of 35 original text/source files found no recognizable private keys, GitHub/Google/OpenAI/OAuth/AWS tokens. This is a bounded source audit, not a security certification. The optional companion's AI context filtering includes selected control values/history despite a stronger comment; leaving that unrelated component disabled avoids transmitting that context.

Studio pairing credentials are kept separately from the original queue/export in `chrome.storage.local`. Only the extension's own panel can invoke bridge commands. Requests use the fixed loopback origin with credentials omitted, no referrer and redirects refused. No Google cookies, sessions, account details, signed download URLs, whole queue state or logs are sent to Studio. Status contains whitelisted scene/job fields and a receipt basename/size/download ID. Disconnect clears local credentials. The Studio server independently enforces its loopback Host, paired extension origin, bearer token and scene-state authorization.

## Verification and remaining manual work

The updated adapter also supports a typed Character Master front-revision job, distinct from a canonical scene. It attaches the actual preserved parent front as an explicitly unapproved revision reference, freezes Master/revision/slot, prompt and file hashes, and requires a fresh creator-reviewed model and finite expected credit estimate. The same queue, one-active-job constraint, final authorization guard, native download and exact manual file selection apply. Imports enter the existing empty proposed Master with provenance and pending review; they cannot overwrite the original front or unlock a canonical scene.

Reload the existing adapted build through permitted Chrome UI and refresh its Studio panel so its heartbeat advertises `character_reference`. The server refuses character authorization for older installed clients. Existing scene contracts remain compatible. No new host permissions, account data or external companion are introduced. A prepared front request is not a submitted generation.

The current extension suite has **79 passing offline checks**, including 12 character-target regressions added to the earlier 67. They exercise typed identity, preserved parent bytes, reviewed model/credit settings, no replay, final target/model/state validation, receipt-bound Master result transfer and recovery. Expired settings block submission while preserving monitoring/import of an already-generated result. These remain isolated fixtures and do not verify real Flow upload/submission/download.

Run `node --test integrations/flowpilot-local/tests/*.test.cjs` from the repository root. **67 offline checks pass**: 52 original core/worker/naming regressions, three additional worker submission-guard regressions and 12 adapter tests. They cover non-spending receive, exact reference transfer, one-job identity, no replay, stale/busy/refusal paths, final authorization revalidation before submission, receipt-bound import, Chrome filename uniquification, uncertain import acknowledgement, pending approval and panel-only commands. The original worker regression harness models multiple message listeners and an offline fetch stub. Its assertions still exercise the existing queue engine. Root tests additionally exercise the adapter against the Studio server.

No live Google Flow generation was performed during this adapter update. No installed-MV3 certification is claimed. During the original integration, managed browser policy blocked the Chrome Extensions surface; another browser, CDP or alternate protocol was not used to work around that restriction. The creator subsequently installed and paired the adapted build and its heartbeat was verified. The earlier direct-UI Aru image remains separate from a FlowPilot job. Actual reference upload, submission, completion and native download still require a separately authorized live check. Do not equate the offline VM tests with those live checks.

Load/reload this `extension/` build only through Chrome's permitted user interface after reviewing its permissions. Keep Manual Flow as fallback. The current bounded test is one Aru r2 front, prepared without authorization or submission. It needs fresh current model/credit review and explicit authorization. The two revised story-scene prompts are drafts and have no generation authorization. Character Master approval, scene artwork approval/rejection and final video approval remain in Studio.
