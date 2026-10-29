/* global api, $, escapeHTML, showToast, refreshContentDialog, visualChecks, navigator, renderVisualStudio, visualStudioState */
let flowpilotState=null;
const FLOWPILOT_VISUAL_CHECKS=['action_readable','expression_readable','character_consistent','prop_geometry','historical_setting','composition','environment_relevant','scale_legible','no_unexpected_text','distinct_scene','anatomy_objects','no_logo_or_copied_art','framing_16_9','evidence_boundary'];
const flowpilotActive=['queued','received','running','completed','needs_review','importing'];
function flowpilotDiagnosticTime(value) {
  const date=Number.isSafeInteger(value)&&value>0?new Date(value):null;
  return date&&Number.isFinite(date.getTime())?date.toISOString():'Not recorded';
}
function renderFlowpilotNativeDiagnostic(job) {
  const detail=job?.nativeDiagnostic;
  if(!detail)return job?.lastError?`<p class="danger-text" data-flowpilot-last-error>${escapeHTML(job.lastError)}</p>`:'';
  const error=detail.error||{},stage=detail.lastKnownStage||detail.stage||'Unknown';
  const row=(label,value)=>`<dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd>`;
  const flag=(value,yes,no)=>value===true?yes:value===false?no:'Unknown';
  const resultCount=Number.isSafeInteger(detail.resultCount)&&detail.resultCount>=0?String(detail.resultCount):'Unknown';
  return `<section class="flowpilot-native-diagnostic" aria-label="Last native FlowPilot attempt"><h4>Last native FlowPilot attempt · read-only</h4>
    ${error.present?`<p class="danger-text" data-flowpilot-last-error><strong>Native error: <code>${escapeHTML(error.code||'unrecognized_native_error')}</code></strong><br>${escapeHTML(error.message||'Native error text was withheld for privacy.')}${error.redacted?' Free text was redacted for privacy.':''}</p>`:''}
    <dl>${row('Last known native stage',stage)}${detail.stage&&detail.stage!==stage?row('Native queue status',detail.stage):''}${row('Provider acceptance','Unconfirmed; a submission action does not prove acceptance or rejection.')}${row('Detected result count',resultCount)}${row('Native download',detail.downloadStatus||'Unknown')}${row('Download armed',flag(detail.nativeDownloadArmed,'Yes','No'))}${row('Native receipt',flag(detail.receiptAvailable,'Reported; exact receipt validation is still required for import.','No receipt reported'))}${row('Studio import',job.state==='imported_pending_review'?'Imported; creator visual review is pending.':'No imported image recorded for this job.')}${row('Submission action (UTC)',flowpilotDiagnosticTime(detail.submittedAt))}${row('Native completion (UTC)',flowpilotDiagnosticTime(detail.completedAt))}${row('Last native event (UTC)',flowpilotDiagnosticTime(detail.lastEventAt))}${row('Snapshot observed (UTC)',flowpilotDiagnosticTime(detail.observedAt))}</dl>
    <p class="freshness">This saved diagnostic does not retry, resubmit or approve the job. Inspect any existing result in the bound Flow project before deciding on a separately authorized recovery. Manual Flow remains available.</p></section>`;
}
// eslint-disable-next-line no-unused-vars
function renderCharacterReferencePanel(master) {
  const state=master.characterFlowpilot;
  if(!state||state.error)return `<section class="character-reference-panel"><h4>Character front preparation</h4><p>${escapeHTML(state?.error||'Refresh Studio to load the exact revision plan.')}</p></section>`;
  const plan=state.plan,source=plan.source,job=state.jobs.find(item=>item.state!=='cancelled'&&item.state!=='failed')||state.jobs[0];
  return `<section class="character-reference-panel" data-character-reference="${escapeHTML(master.id)}" data-character-job="${escapeHTML(job?.id||'')}" data-character-ready="${state.readyForAuthorization}"><h4>Aru r${master.revision} front · one reference job</h4><p>Character reference generation is separate from canonical story scenes. The nine-reference production gate stays in place. Preparing a job does not submit it or authorize credits.</p>
    ${source?`<div class="character-source"><a href="${escapeHTML(source.previewUrl||source.url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(source.previewUrl||source.url)}" alt="Actual preserved parent front used only as a revision reference"></a><div><p>Actual parent r${source.revision} · ${escapeHTML(source.approvalStatus)}. It is not the approved r${master.revision} design.</p><p class="master-hash">SHA-256 ${escapeHTML(source.sha256)} · ${source.size} bytes</p><a href="${escapeHTML(source.previewUrl||source.url)}" download>Save exact r1 reference for manual Flow attachment</a><p>The paired adapter uploads these exact hash-checked bytes through FlowPilot's existing Assets path after authorization. Manual Flow: save this file, attach it as the image reference, then use the exact prompt below.</p></div></div>`:'<p>The preserved parent reference is unavailable; generation preparation is blocked.</p>'}
    <label>Exact front revision prompt<textarea readonly rows="10" data-character-prompt>${escapeHTML(plan.prompt)}</textarea></label><button type="button" class="button secondary small" data-character-copy>Copy exact r2 front prompt</button><p class="master-hash">Prompt SHA-256 ${escapeHTML(plan.promptSha256)}</p>
    <p data-character-connection>${state.connection.connected?'Paired extension connected':'Extension heartbeat not current'} · ${state.connection.supportedTargetKinds.includes('character_reference')?'character target supported':'updated extension reload and refresh required'}</p>${state.blockers.length?`<ul>${state.blockers.map(message=>`<li>${escapeHTML(message)}</li>`).join('')}</ul>`:''}
    <label><input type="checkbox" data-character-requirements>I reviewed this exact revision prompt and preserved reference, and confirm rights to use them.</label><div class="scene-actions"><button type="button" class="button secondary" data-character-prepare ${state.readyForPreparation?'':'disabled'}>${job?.state==='prepared'?'Show existing prepared front job':'Prepare one front job · no credit use'}</button><button type="button" class="text-button" data-character-refresh>Refresh readiness</button></div>
    ${job?`<p>Job <code>${escapeHTML(job.id)}</code> · <b data-character-job-state>${escapeHTML(job.state)}</b> · target r${master.revision} front. ${job.state==='prepared'?'Not authorized; nothing sent to Flow.':''}</p><p class="master-hash">Frozen contract SHA-256 ${escapeHTML(job.contractHash)}</p>`:'<p>No job prepared.</p>'}
    <div data-flowpilot-native-diagnostic>${renderFlowpilotNativeDiagnostic(job)}</div>
    ${job?.state==='prepared'?`<details><summary>Review current Flow settings and authorize this one front</summary><p>Open the actual bound Flow project. Confirm standard Image / 16:9 / x1, the model and its displayed expected credit estimate. Earlier expected-zero pricing is not a current estimate. Leave Trusted Input disabled.</p><label>Model exactly as displayed<input data-character-model maxlength="120" placeholder="Read the current Flow model"></label><label>Expected credits currently displayed<input data-character-credits type="number" min="0" step="any" placeholder="Unknown until inspected"></label><label><input type="checkbox" data-character-settings-reviewed>I just inspected those actual Flow settings and the expected credit estimate.</label><label><input type="checkbox" data-character-credit-consent>I authorize exactly this one front generation and its displayed possible credit use. This does not approve artwork.</label><button type="button" class="button primary" data-character-authorize disabled>Authorize this front job for FlowPilot</button><p>After authorization, review the received target in FlowPilot and press Generate authorized front once. No automatic retry. The exact native downloaded image must be selected manually; import stays pending creator visual review.</p></details>`:''}
    ${job&&job.state!=='imported_pending_review'?'<button type="button" class="text-button" data-character-cancel>Resolve / cancel this front request</button>':''}${job?.state==='imported_pending_review'?'<p>Front imported pending review. Inspect the actual image above and record approval, feedback or a revision request. It is not a locked Master.</p>':''}</section>`;
}
function characterAuthorizationReady(panel) {
  const model=panel.querySelector('[data-character-model]')?.value.trim(),credits=panel.querySelector('[data-character-credits]');
  const review=panel.querySelector('[data-character-settings-reviewed]'),age=Date.now()-Date.parse(review?.dataset.reviewedAt);
  return Boolean(panel.dataset.characterReady==='true'&&model&&credits?.value!==''&&Number.isFinite(Number(credits?.value))&&Number(credits.value)>=0&&panel.querySelector('[data-character-requirements]')?.checked&&review?.checked&&Number.isFinite(age)&&age>=-30000&&age<=15*60000&&panel.querySelector('[data-character-credit-consent]')?.checked);
}
document.addEventListener('input',event=>{
  const panel=event.target.closest('[data-character-reference]');if(!panel)return;
  if(event.target.matches('[data-character-model],[data-character-credits]')) {const check=panel.querySelector('[data-character-settings-reviewed]');if(check){check.checked=false;delete check.dataset.reviewedAt;}const consent=panel.querySelector('[data-character-credit-consent]');if(consent)consent.checked=false;}
  const button=panel.querySelector('[data-character-authorize]');if(button)button.disabled=!characterAuthorizationReady(panel);
});
document.addEventListener('change',event=>{
  const panel=event.target.closest('[data-character-reference]');if(!panel)return;
  if(event.target.matches('[data-character-settings-reviewed]'))event.target.dataset.reviewedAt=event.target.checked?new Date().toISOString():'';
  const button=panel.querySelector('[data-character-authorize]');if(button)button.disabled=!characterAuthorizationReady(panel);
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-character-copy],[data-character-prepare],[data-character-refresh],[data-character-authorize],[data-character-cancel]');if(!button)return;
  const panel=button.closest('[data-character-reference]'),id=panel.dataset.characterReference,master=visualStudioState.masters.find(item=>item.id===id),state=master.characterFlowpilot,jobId=panel.dataset.characterJob;
  button.disabled=true;
  try {
    if(button.hasAttribute('data-character-copy')){await navigator.clipboard.writeText(state.plan.prompt);showToast('Exact revision prompt copied. Attach the preserved parent reference; no generation authorized.');return;}
    if(button.hasAttribute('data-character-prepare')){
      if(!panel.querySelector('[data-character-requirements]').checked)throw new Error('Review the exact prompt, preserved reference and rights before preparing.');
      const plan=state.plan;await api(`/api/flowpilot/local/masters/${encodeURIComponent(id)}/front/prepare`,{method:'POST',body:JSON.stringify({requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:plan.targetSnapshotHash,promptSha256:plan.promptSha256,sourceSha256:plan.source.sha256})});
    }
    if(button.hasAttribute('data-character-authorize')){
      if(!characterAuthorizationReady(panel))throw new Error('A supported connected extension and explicit current settings, rights and single-job credit review are required.');
      const model=panel.querySelector('[data-character-model]').value.trim(),expectedCredits=Number(panel.querySelector('[data-character-credits]').value);
      if(!confirm(`Authorize only ${jobId}, Aru r${master.revision} front, ${model}, Image / 16:9 / x1, displayed expected ${expectedCredits} credits? FlowPilot's final Generate authorized front once action submits it. No automatic retries.`))return;
      await api(`/api/flowpilot/local/jobs/${encodeURIComponent(jobId)}/authorize`,{method:'POST',body:JSON.stringify({confirmCredits:true,requirementsApproved:true,rightsConfirmed:true,settingsReview:{model,expectedCredits,confirmed:true,reviewedAt:panel.querySelector('[data-character-settings-reviewed]').dataset.reviewedAt}})});
    }
    if(button.hasAttribute('data-character-cancel')){if(!confirm('Confirm any FlowPilot submission is paused and resolved. This closes the Studio request and never refunds or retries a generation.'))return;await api(`/api/flowpilot/local/jobs/${encodeURIComponent(jobId)}/cancel`,{method:'POST',body:JSON.stringify({confirmResolved:true})});}
    await renderVisualStudio(true);
  }catch(error){showToast(error.message,'error');}finally{if(button.isConnected)button.disabled=button.hasAttribute('data-character-authorize')?!characterAuthorizationReady(panel):button.hasAttribute('data-character-prepare')&&!state.readyForPreparation;}
});
async function loadFlowpilot() {flowpilotState=(await api('/api/flowpilot/local/status')).result;return flowpilotState;}
// eslint-disable-next-line no-unused-vars
function renderFlowpilotPanel(item) {
  const status=item.flowpilot||flowpilotState;
  const firstScene=[...(item.scenes||[])].filter(scene=>scene.flowMetadata?.visualType==='story_scene').sort((a,b)=>a.position-b.position)[0];
  const readiness=firstScene?`<h4>First bounded scene readiness</h4><p>One target: ${escapeHTML(firstScene.label)} · revision ${escapeHTML(String(firstScene.revision))}. This check reads the saved scene; it does not prepare, authorize or submit a job.</p><button type="button" class="button secondary small" data-flowpilot-readiness data-readiness-scene="${escapeHTML(firstScene.id)}">Check first scene readiness — no job or credit use</button><div data-flowpilot-readiness-result aria-live="polite"></div>`:'';
  return `<details class="flowpilot-panel" data-flowpilot-panel data-production-id="${escapeHTML(item.id)}"><summary>FlowPilot Local · <span data-flowpilot-connection>${status?.connected?'paired extension connected':status?.paired?'paired · heartbeat stale · manual Flow remains available':'disconnected · manual Flow remains available'}</span></summary><p>Your FlowPilot 1.3.1 queue, reference uploader and native downloads are reused. Only this scene’s prompt, reviewed direction and approved reference images are transferred. One generation at a time; the extension’s explicit Generate button performs the submission.</p><p>Result transfer: select this job’s native downloaded image in FlowPilot to import it here. Download success never means artwork approval. Live Google Flow behavior remains unverified until a separately authorized real test.</p><button type="button" class="button secondary small" data-flowpilot-pair>Get a five-minute pairing code</button><span data-flowpilot-code></span><button type="button" class="text-button" data-flowpilot-refresh>Refresh connection</button><p>Load/reload the reviewed integration from <code>integrations/flowpilot-local/extension</code> in Chrome, then enter the code in its Studio connection section. No Google cookies, sessions or OAuth tokens are shared.</p>${readiness}<details><summary>Source-inspected capabilities</summary><p>Prompt/settings, local reference upload, durable serial queue, completion monitoring and native downloads: supported in source. Previous-scene linkage: added by this adapter. Automatic image-byte return: unavailable; exact downloaded-file selection stays manual. Chrome debugger is an existing powerful permission; Trusted input stays off by default. Optional AI companion is not used.</p></details></details>`;
}
function renderFlowpilotReadiness(result) {
  const refs=result.references.map(reference=>`<li>${escapeHTML(reference.slot)}: ${reference.available?(reference.intact?'image intact':'image failed validation'):'missing'} · ${reference.approved?'Master approved and locked':'not approved for scene use'}${reference.sha256?` · SHA-256 ${escapeHTML(reference.sha256)}${reference.size?` · ${escapeHTML(String(reference.size))} bytes`:''}`:''}</li>`).join('');
  return `<h4>${result.readyForLiveReview?'Requirements ready for creator review':'Live readiness blocked'}</h4><p>${escapeHTML(result.scene.label)} · scene ${escapeHTML(result.scene.id)} · revision ${escapeHTML(String(result.scene.revision))} · Image / 16:9 / x1.</p><p>Pairing: ${result.connection.paired?'paired':'not paired'}; heartbeat: ${result.connection.connected?'connected':'not current'}${result.connection.lastSeenAt?` · last seen ${escapeHTML(result.connection.lastSeenAt)}`:''}.</p>${result.blockers.length?`<ul>${result.blockers.map(message=>`<li>${escapeHTML(message)}</li>`).join('')}</ul>`:'<p>No readiness blocker detected. This is a preview; no job or generation authorization was created.</p>'}<p><strong>Intended character references</strong></p><ul>${refs||'<li>This scene contract does not require Character Master references.</li>'}</ul><details><summary>Exact saved prompt and fingerprint</summary><p>SHA-256 ${escapeHTML(result.scene.promptSha256)}</p><label>Saved scene prompt<textarea readonly rows="8">${escapeHTML(result.scene.prompt)}</textarea></label></details><p><strong>Credit estimate unknown.</strong> ${escapeHTML(result.creditEstimate.message)}</p><p>${escapeHTML(result.creatorAction)}</p><p>${escapeHTML(result.resultAction)}</p><p class="freshness">Preview only. No job created, no credits authorized or used. Real FlowPilot upload, submission, completion and download remain unverified. ${escapeHTML(result.trustedInput)}</p>`;
}
function sceneFlowpilotJob(item,scene) {
  const matches=(flowpilotState?.jobs||item.flowpilot?.jobs||[]).filter(job=>job.productionId===item.id&&job.sceneId===scene.id);
  return matches.find(job=>flowpilotActive.includes(job.state))||matches[0];
}
// eslint-disable-next-line no-unused-vars
function renderFlowpilotScene(item,scene,index) {
  const job=sceneFlowpilotJob(item,scene),protectedArt=scene.locked||scene.flowMetadata?.sceneApproved;
  const previous=index>0?item.scenes[index-1]:null;
  return `<details class="flowpilot-scene" data-flowpilot-scene="${escapeHTML(scene.id)}" data-production-id="${escapeHTML(item.id)}" data-flowpilot-job="${escapeHTML(job?.id||'')}" data-flowpilot-imported="${escapeHTML(scene.flowMetadata?.flowpilot?.jobId||'')}"><summary>FlowPilot · <span data-flowpilot-job-status>${escapeHTML(job?.state||'not prepared')}</span>${scene.flowMetadata?.flowpilot?` · ${scene.flowMetadata.sceneApproved?'creator approved':'creator review required'}`:''}</summary><div data-flowpilot-native-diagnostic>${renderFlowpilotNativeDiagnostic(job)}</div><button type="button" class="button secondary small" data-flowpilot-preview hidden>View imported image in the scene review</button>
    <label class="confirmation-label"><input type="checkbox" data-flowpilot-requirements ${protectedArt?'disabled':''}>I reviewed this exact prompt, character/clothing, action/expression, props, environment, lighting, framing, continuity and evidence boundary; I have rights to the references/result.</label>
    ${previous?.flowMetadata?.sceneApproved&&previous.assetType==='image'?`<label class="confirmation-label"><input type="checkbox" data-flowpilot-previous="${escapeHTML(previous.id)}">Also attach the approved preceding scene for physical continuity.</label>`:''}
    <div class="scene-actions"><button type="button" class="button secondary small" data-flowpilot-prepare ${protectedArt?'disabled':''}>Prepare scene for FlowPilot</button><button type="button" class="button primary small" data-flowpilot-authorize ${protectedArt||!flowpilotState?.connected||job?.state!=='prepared'?'disabled':''}>GENERATE VIA FLOWPILOT</button>${job&&job.state!=='imported_pending_review'?'<button type="button" class="text-button" data-flowpilot-cancel>Resolve / cancel request</button>':''}${scene.flowMetadata?.flowpilot?'<button type="button" class="text-button" data-flowpilot-reject>Reject artwork · keep asset for review</button>':''}</div><p class="freshness">Generation requires explicit credit authorization here and “Generate authorized scene once” in FlowPilot. Copy / Upload / Preview / Approve / Next remain available below.</p>
    ${job?`<details><summary>Reviewed request and references</summary><p>Image · 16:9 · one output · Flow’s current model unless you review its choice in FlowPilot.</p><p>${escapeHTML(job.contract.prompt)}</p><ul>${job.contract.references.map(ref=>`<li>${escapeHTML(ref.label)} · approved reference · ${(ref.size/1024).toFixed(0)} KB</li>`).join('')}</ul><p>${escapeHTML(job.contract.fields.reconstructionNote)}</p></details>`:''}</details>`;
}
// eslint-disable-next-line no-unused-vars
function renderFlowpilotQC(scene) {
  if(!scene.flowMetadata?.flowpilot)return '';
  return `<div class="proof-scene-qc"><p>Imported via FlowPilot. Inspect the actual original image; no automatic aesthetic approval is performed.</p>${visualChecks(FLOWPILOT_VISUAL_CHECKS,'visual-check')}<label>Continuity/similarity note<textarea data-continuity-note maxlength="1500"></textarea></label><label class="confirmation-label"><input type="checkbox" data-visual-confirmed>I personally inspected this exact image and all 14 checks.</label></div>`;
}
async function refreshFlowpilotConnection() {
  const status=await loadFlowpilot();
  document.querySelectorAll('[data-flowpilot-connection]').forEach(node=>{node.textContent=status.connected?'paired extension connected':status.paired?'paired · heartbeat stale · manual Flow remains available':'disconnected · manual Flow remains available';});
  document.querySelectorAll('[data-flowpilot-scene]').forEach(card=>{
    const jobs=status.jobs.filter(job=>job.sceneId===card.dataset.flowpilotScene&&job.productionId===card.dataset.productionId),job=jobs.find(j=>flowpilotActive.includes(j.state))||jobs[0];
    card.querySelector('[data-flowpilot-job-status]').textContent=job?.state||'not prepared';
    card.querySelector('[data-flowpilot-native-diagnostic]').innerHTML=renderFlowpilotNativeDiagnostic(job);
    card.querySelector('[data-flowpilot-preview]').hidden=job?.state!=='imported_pending_review'||card.dataset.flowpilotImported===job.id;
    const button=card.querySelector('[data-flowpilot-authorize]');if(button)button.disabled=!status.connected||job?.state!=='prepared'||card.querySelector('[data-flowpilot-requirements]').disabled;
    card.dataset.flowpilotJob=job?.id||'';
  });
  document.querySelectorAll('[data-character-reference]').forEach(card=>{
    const job=status.jobs.find(item=>item.id===card.dataset.characterJob);if(!job)return;
    const state=card.querySelector('[data-character-job-state]');if(state)state.textContent=job.state;
    const detail=card.querySelector('[data-flowpilot-native-diagnostic]');if(detail)detail.innerHTML=renderFlowpilotNativeDiagnostic(job);
  });
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-flowpilot-pair],[data-flowpilot-refresh],[data-flowpilot-readiness],[data-flowpilot-prepare],[data-flowpilot-authorize],[data-flowpilot-cancel],[data-flowpilot-reject],[data-flowpilot-preview]');if(!button)return;
  button.disabled=true;
  try {
    if(button.hasAttribute('data-flowpilot-pair')) {const result=(await api('/api/flowpilot/local/pairing-code',{method:'POST',body:'{}'})).result;const node=button.closest('[data-flowpilot-panel]').querySelector('[data-flowpilot-code]');node.textContent=` ${result.code} · expires in five minutes`;await navigator.clipboard.writeText(result.code);showToast('Pairing code copied. Enter it in your reviewed FlowPilot extension.');return;}
    if(button.hasAttribute('data-flowpilot-refresh')) {await refreshFlowpilotConnection();return;}
    if(button.hasAttribute('data-flowpilot-readiness')) {const panel=button.closest('[data-flowpilot-panel]'),id=panel.dataset.productionId,sceneId=button.dataset.readinessScene;const result=(await api(`/api/flowpilot/local/productions/${encodeURIComponent(id)}/scenes/${encodeURIComponent(sceneId)}/readiness`)).result;panel.querySelector('[data-flowpilot-readiness-result]').innerHTML=renderFlowpilotReadiness(result);return;}
    const card=button.closest('[data-flowpilot-scene]'),id=card.dataset.productionId,sceneId=card.dataset.flowpilotScene,jobId=card.dataset.flowpilotJob;
    if(button.hasAttribute('data-flowpilot-preview')) {await refreshContentDialog(id,'Inspect the imported original image and complete creator visual review.');return;}
    if(button.hasAttribute('data-flowpilot-prepare')) {if(!card.querySelector('[data-flowpilot-requirements]').checked)throw new Error('Review the exact scene requirements and rights checkbox first.');await api(`/api/flowpilot/local/productions/${id}/scenes/${sceneId}/prepare`,{method:'POST',body:JSON.stringify({requirementsApproved:true,rightsConfirmed:true,previousSceneId:card.querySelector('[data-flowpilot-previous]')?.checked?card.querySelector('[data-flowpilot-previous]').dataset.flowpilotPrevious:null})});}
    if(button.hasAttribute('data-flowpilot-authorize')) {if(!card.querySelector('[data-flowpilot-requirements]').checked)throw new Error('Confirm the reviewed prompt/reference requirements and rights.');if(!confirm('Authorize exactly one Google Flow image job that may consume your Flow credits? FlowPilot will receive it; click Generate authorized scene once in the extension after checking its visible project/settings. No bulk generation or automatic retries.'))return;await api(`/api/flowpilot/local/jobs/${jobId}/authorize`,{method:'POST',body:JSON.stringify({confirmCredits:true,requirementsApproved:true,rightsConfirmed:true})});}
    if(button.hasAttribute('data-flowpilot-cancel')) {if(!confirm('Confirm you paused and resolved any submission in FlowPilot. This closes only the Studio request; it does not undo a Flow generation or refund credits.'))return;await api(`/api/flowpilot/local/jobs/${jobId}/cancel`,{method:'POST',body:JSON.stringify({confirmResolved:true})});}
    if(button.hasAttribute('data-flowpilot-reject')) {await api(`/api/content/${id}/scenes/${sceneId}`,{method:'PATCH',body:JSON.stringify({sceneApproved:false,rejectArtwork:true})});}
    await loadFlowpilot();await refreshContentDialog(id,'FlowPilot request updated. Artwork approval stays manual.');
  }catch(e){showToast(e.message,'error');}finally{button.disabled=false;}
});
setInterval(()=>{if($('#content-dialog')?.open&&$('[data-flowpilot-panel]'))refreshFlowpilotConnection().catch(()=>{});},5000);
