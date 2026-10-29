/* global chrome, btoa */
/* The Studio block is independent of FlowPilot's original queue, Agent and controls UI. */
(()=>{
  "use strict";
  const panel=globalThis.FlowPilotPanel;if(!panel)return;
  const section=document.createElement("section");section.className="card studio-integration";section.setAttribute("aria-labelledby","studioBridgeHeading");
  section.innerHTML=`<div class="eyebrow">MIND DECODE US STUDIO · LOCAL ADAPTER</div><h2 id="studioBridgeHeading">One original image. Your approval.</h2><p class="hint">Pair only with your local Studio. Receiving a job does not use provider credits; the explicit generation button below can consume Flow credits. Existing Manual Flow remains available.</p><div class="row"><label>Studio pairing code<input id="studioPairCode" type="password" autocomplete="off" maxlength="80" placeholder="Code from Studio"></label><button id="studioPair" class="secondary" type="button">Pair local Studio</button></div><div class="row wrap spaced"><button id="studioRefresh" class="secondary" type="button">Receive / refresh job</button><button id="studioDisconnect" class="text-button" type="button">Disconnect Studio</button></div><p id="studioBridgeStatus" class="hint" role="status">Studio disconnected. Pairing does not start a generation.</p><div id="studioSceneDetails" hidden><p id="studioSceneIdentity"></p><details><summary>Exact original prompt and reference requirements</summary><textarea id="studioScenePrompt" readonly rows="5"></textarea><ul id="studioReferenceList"></ul><p id="studioFields" class="hint"></p></details><p id="studioSettingsReview" class="hint"></p><label class="checkbox"><input id="studioGenerationConsent" type="checkbox"><span id="studioConsentText">I authorize this one received image generation and its possible Flow credit use.</span></label><button id="studioGenerateOnce" class="primary" type="button" disabled>Generate authorized scene once</button><p class="hint">Uses FlowPilot's existing standard-image queue and exact hash-bound reference uploads. No bulk run or automatic generation retry. Resolve any existing queue job first.</p><div id="studioFileStep" hidden><label class="secondary file-label">Select this job’s downloaded image and import to Studio<input id="studioImportFile" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><p id="studioReceipt" class="hint"></p></div><p id="studioApprovalState" class="hint">A completed generation is never approved artwork. Preview and approve or reject it in Studio.</p></div>`;
  const connection=document.querySelector("section.connection");if(connection)connection.after(section);else document.querySelector("main").prepend(section);
  const $=id=>document.getElementById(id);let current=null,polling=false,stopped=false,lastJob=null,lastReview=null,busy=false;
  const renewal=document.createElement("div");renewal.id="studioRenewReview";renewal.hidden=true;
  renewal.innerHTML=`<details><summary>Review and renew this unused front job</summary><p class="hint">Check the exact prompt and preserved r1 reference above, then inspect the same Flow project: Image, 16:9, one output. Enter the model and expected credits currently displayed there. Unknown credits cannot be entered as zero. Renewal keeps this same job and does not start generation.</p><label>Current Flow image model<input id="studioRenewModel" type="text" maxlength="120" autocomplete="off" placeholder="Exact model displayed in Flow"></label><label>Current displayed expected credits<input id="studioRenewCredits" type="number" min="0" step="any" autocomplete="off" placeholder="Enter only a known displayed estimate"></label><label class="checkbox"><input id="studioRenewConsent" type="checkbox"><span>I have reviewed this front prompt, the preserved reference and its rights, and the current Flow settings. I authorize renewal for this same unused job and one front generation with these displayed credits.</span></label><button id="studioRenewAuthorization" class="secondary" type="button" disabled>Renew this job's authorization only</button><p class="hint">Generation stays separate. Any earlier submission or queue entry blocks renewal; no job is reset or retried.</p></details>`;
  $("studioSettingsReview").after(renewal);
  const continuation=document.createElement("div");continuation.id="studioPreparationContinuation";continuation.hidden=true;
  continuation.innerHTML=`<p class="hint">This existing reservation stopped at the initial page acknowledgement. Continuation preserves its job and attempt identity and can complete its one authorized generation. Check the actual Flow settings still match the reviewed model, Image, 16:9 and one output. Billed credits remain unverified.</p><label class="checkbox"><input id="studioContinueConsent" type="checkbox"><span>I have rechecked the prompt, reference rights, current Flow model and displayed expected credits. I authorize this same reserved front job to continue preparation and complete its one generation.</span></label><button id="studioContinuePreparation" class="primary" type="button" disabled>Continue existing preparation once</button>`;
  $("studioSettingsReview").after(continuation);
  const restore=document.createElement("button");restore.id="studioRestoreConnection";restore.className="primary";restore.type="button";restore.textContent="Restore existing connection";
  const firstPair=$("studioPair"),codeRow=firstPair.parentElement;codeRow.classList.add("wrap");firstPair.replaceWith(restore);
  const firstSetup=document.createElement("details"),setupTitle=document.createElement("summary"),setupHint=document.createElement("p");
  setupTitle.textContent="First-time Studio setup";setupHint.className="hint";setupHint.textContent="For initial setup when no received job exists. A preserved job uses Restore existing connection above.";firstSetup.append(setupTitle,setupHint,firstPair);section.append(firstSetup);
  const localDetails=document.createElement("details");localDetails.innerHTML=`<summary>Saved Studio record · read-only</summary><p class="hint">This snapshot inspects only local job identity and safety flags. It does not change the connection, queue, authorization or artwork.</p><button id="studioInspectLocal" class="secondary" type="button">Refresh saved record details</button><pre id="studioLocalRecordOutput" class="diagnostic">Checking saved local record…</pre>`;section.append(localDetails);
  const buildLabel=$("studioBuildLabel");if(buildLabel)buildLabel.textContent="Studio recovery 2026-10-29 · adapter ready";
  $("studioPairCode").placeholder="Pairing or recovery code from Studio";
  const demo=!globalThis.chrome?.runtime?.id;
  if(demo){$("studioBridgeStatus").textContent="Extension preview only. Open the installed FlowPilot side panel in Chrome to connect.";$("studioRefresh").disabled=true;$("studioPair").disabled=true;$("studioRestoreConnection").disabled=true;}
  function enableActions(){
    $("studioGenerateOnce").disabled=busy||!current?.canGenerate||!$("studioGenerationConsent").checked;
    $("studioContinuePreparation").disabled=busy||!current?.canContinuePreparation||!$("studioContinueConsent").checked;
    const model=$("studioRenewModel").value.trim(),credits=$("studioRenewCredits").value.trim();
    $("studioRenewAuthorization").disabled=busy||!current?.canRenew||!$("studioRenewConsent").checked||!model||credits===""||!Number.isFinite(Number(credits))||Number(credits)<0;
  }
  function render(value){
    current=value;
    $("studioBridgeStatus").textContent=value.connected?`Studio connected · ${String(value.status||"idle").replaceAll("_"," ")}${value.lastError?" · "+value.lastError:""}`:`No saved Studio connection in this Chrome profile.${value.lastError?" "+value.lastError:" For an existing received job, use Restore existing connection with its recovery code. No generation has started."}`;
    $("studioSceneDetails").hidden=!value.scene;$("studioDisconnect").disabled=!value.connected;
    $("studioRestoreConnection").hidden=value.connected;
    const reviewKey=`${value.studioJobId}:${value.authorizationHash||""}:${value.scene?.settingsReview?.reviewedAt||""}`;
    if(value.studioJobId!==lastJob||reviewKey!==lastReview){$("studioGenerationConsent").checked=false;$("studioContinueConsent").checked=false;$("studioRenewConsent").checked=false;$("studioRenewModel").value="";$("studioRenewCredits").value="";lastJob=value.studioJobId;lastReview=reviewKey;}
    $("studioRenewReview").hidden=!value.canRenew;
    $("studioPreparationContinuation").hidden=!value.canContinuePreparation;
    if(value.scene){
      const character=value.scene.kind==="character_reference";
      $("studioSceneIdentity").textContent=`${character?"Character Master front":"Current scene"}: ${value.scene.label} · revision ${value.scene.revision}`;$("studioScenePrompt").value=value.scene.prompt;
      $("studioGenerateOnce").textContent=character?"Generate authorized front once":"Generate authorized scene once";
      $("studioConsentText").textContent=character?"I authorize this exact Character Master front generation after checking Flow's current model and expected credit estimate. This does not approve or lock artwork.":"I authorize this one received scene generation and its possible Flow credit use.";
      const review=value.scene.settingsReview;
      $("studioSettingsReview").textContent=character?`Creator-reviewed model: ${value.scene.model}; expected ${review?.expectedCredits??"unknown"} credits, reviewed ${review?.reviewedAt||"unknown"}. Check the actual Flow UI still matches before submission. Billed credits remain unverified.`:"";
      $("studioReferenceList").replaceChildren(...value.scene.references.map(reference=>{const item=document.createElement("li");item.textContent=`${reference.label} · ${(reference.size/1024).toFixed(0)} KB · SHA-256 ${reference.sha256.slice(0,12)}…`;return item;}));
      if(!value.scene.references.length){const item=document.createElement("li");item.textContent="No Studio reference images supplied; use Manual Flow if this beat requires references not present in this contract.";$("studioReferenceList").append(item);}
      $("studioFields").textContent=Object.entries(value.scene.fields||{}).map(([key,entry])=>`${key.replaceAll("_"," ")}: ${entry}`).join(" · ");
      $("studioFileStep").hidden=!value.canImport;
      $("studioReceipt").textContent=value.receipt?`Select exactly ${value.receipt.filename}${value.receipt.size?" ("+value.receipt.size+" bytes)":""}. Studio will decode the file and keep it pending creator review.`:"Use this job's existing FlowPilot queue Download action first. A generated status without a verified downloaded file is not importable.";
      $("studioApprovalState").textContent=value.status==="imported_pending_review"?`Image imported into the ${character?"target Character Master front":"existing Studio scene"}. Creator visual approval is still required.`:"A completed generation is never approved artwork. Preview and approve or reject it in Studio.";
    }
    enableActions();
  }
  async function invoke(type,data={}){if(demo)throw Error("Install or reload the adapted FlowPilot extension to pair with Studio.");return panel.api(type,data);}
  async function inspectLocal(){
    if(demo){$("studioLocalRecordOutput").textContent="Preview only. Open the installed FlowPilot side panel for local record inspection.";return;}
    try{$("studioLocalRecordOutput").textContent=JSON.stringify(await invoke("STUDIO_LOCAL_DIAGNOSTICS"),null,2);}catch(error){$("studioLocalRecordOutput").textContent=error.message;}
  }
  async function refresh(){if(polling||stopped||demo)return;polling=true;try{render(await invoke("STUDIO_POLL"));}catch(error){$("studioBridgeStatus").textContent=error.message;$("studioGenerateOnce").disabled=true;}finally{polling=false;}}
  function action(id,handler){$(id).addEventListener("click",async()=>{if(busy)return;const button=$(id);busy=true;button.disabled=true;enableActions();try{await handler();}catch(error){panel.notice(error.message,true);}finally{busy=false;button.disabled=false;enableActions();}});}
  action("studioPair",async()=>{
    if(demo)throw Error("Install or reload the adapted FlowPilot extension first.");
    const code=$("studioPairCode").value;
    if(!code.trim())throw Error("Enter the pairing code shown in Studio.");
    // Optional localhost access is requested only during this deliberate creator click.
    if(!await chrome.permissions.request({origins:["http://127.0.0.1:3457/*"]}))throw Error("Local Studio permission was not granted.");
    render(await invoke("STUDIO_PAIR",{code}));$("studioPairCode").value="";await refresh();
  });
  action("studioRefresh",refresh);
  action("studioInspectLocal",inspectLocal);
  action("studioRestoreConnection",async()=>{
    if(demo)throw Error("Open the installed FlowPilot side panel first.");
    const code=$("studioPairCode").value;
    if(!code.trim())throw Error("Enter the recovery code for the existing Studio job.");
    if(!await chrome.permissions.contains({origins:["http://127.0.0.1:3457/*"]})&&!await chrome.permissions.request({origins:["http://127.0.0.1:3457/*"]}))throw Error("Local Studio permission was not granted.");
    render(await invoke("STUDIO_RESTORE_CONNECTION",{code}));$("studioPairCode").value="";$("studioGenerationConsent").checked=false;
    panel.notice("Existing connection restored. The same job and reference are preserved; no generation started. Review and renew this unused front job before generating.");await refresh();await inspectLocal();
  });
  action("studioDisconnect",async()=>{render(await invoke("STUDIO_DISCONNECT"));$("studioGenerationConsent").checked=false;});
  $("studioGenerationConsent").addEventListener("change",enableActions);
  $("studioContinueConsent").addEventListener("change",enableActions);
  action("studioContinuePreparation",async()=>{
    const model=current?.scene?.model,expectedCredits=current?.scene?.settingsReview?.expectedCredits;
    if(!current?.canContinuePreparation||!$("studioContinueConsent").checked||typeof model!=="string"||!model.trim()||typeof expectedCredits!=="number"||!Number.isFinite(expectedCredits)||expectedCredits<0)throw Error("Review the current model, known displayed credits, prompt and reference before continuing this existing reservation.");
    render(await invoke("STUDIO_CONTINUE_PREPARATION",{studioJobId:current.studioJobId,model,expectedCredits,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true}));
    $("studioGenerationConsent").checked=false;$("studioContinueConsent").checked=false;await panel.refresh();
  });
  for(const id of ["studioRenewModel","studioRenewCredits","studioRenewConsent"])$(id).addEventListener(id==="studioRenewConsent"?"change":"input",()=>{$("studioRenewConsent").checked=id==="studioRenewConsent"?$(id).checked:false;enableActions();});
  action("studioRenewAuthorization",async()=>{
    const model=$("studioRenewModel").value.trim(),estimate=$("studioRenewCredits").value.trim(),expectedCredits=Number(estimate);
    if(!current?.canRenew||!$("studioRenewConsent").checked||!model||estimate===""||!Number.isFinite(expectedCredits)||expectedCredits<0)throw Error("Review the actual Flow model, known expected credits, prompt and reference before renewal.");
    render(await invoke("STUDIO_RENEW_AUTHORIZATION",{studioJobId:current.studioJobId,model,expectedCredits,confirmUnused:true,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true}));
    $("studioGenerationConsent").checked=false;$("studioRenewConsent").checked=false;
    panel.notice("The same unused front job is authorized with a fresh settings review. No generation started. Check its settings and use Generate authorized front once when ready.");
  });
  action("studioGenerateOnce",async()=>{
    if(!current?.canGenerate||!$("studioGenerationConsent").checked)throw Error("Personally authorize the current single image target first.");
    render(await invoke("STUDIO_GENERATE",{studioJobId:current.studioJobId}));$("studioGenerationConsent").checked=false;await panel.refresh();
  });
  $("studioImportFile").addEventListener("change",async event=>{
    const file=event.target.files[0];if(!file)return;
    try{
      if(!current?.canImport)throw Error("A verified completed download for the current Studio image target is required.");
      if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>30*1024*1024)throw Error("Use this job's PNG, JPEG or WebP up to 30 MB.");
      if(file.name!==current.receipt.filename||current.receipt.size&&file.size!==current.receipt.size)throw Error("Select the exact filename and known size shown in this job's download receipt.");
      const bytes=new Uint8Array(await file.arrayBuffer());let binary="";for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
      await invoke("STUDIO_IMPORT",{studioJobId:current.studioJobId,filename:file.name,type:file.type,size:file.size,base64:btoa(binary)});panel.notice("Imported into Studio. Inspect the original image there and complete creator visual approval.");await refresh();
    }catch(error){panel.notice(error.message,true);}finally{event.target.value="";}
  });
  window.addEventListener("beforeunload",()=>{stopped=true;clearInterval(interval);});
  const interval=setInterval(refresh,5000);refresh();inspectLocal();
})();
