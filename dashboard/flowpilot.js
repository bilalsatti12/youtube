/* global api, $, escapeHTML, showToast, refreshContentDialog, visualChecks, navigator */
let flowpilotState=null;
const FLOWPILOT_VISUAL_CHECKS=['action_readable','expression_readable','character_consistent','prop_geometry','historical_setting','composition','environment_relevant','scale_legible','no_unexpected_text','distinct_scene','anatomy_objects','no_logo_or_copied_art','framing_16_9','evidence_boundary'];
const flowpilotActive=['queued','received','running','completed','needs_review','importing'];
async function loadFlowpilot() {flowpilotState=(await api('/api/flowpilot/local/status')).result;return flowpilotState;}
// eslint-disable-next-line no-unused-vars
function renderFlowpilotPanel(item) {
  const status=item.flowpilot||flowpilotState;
  return `<details class="flowpilot-panel" data-flowpilot-panel data-production-id="${escapeHTML(item.id)}"><summary>FlowPilot Local · <span data-flowpilot-connection>${status?.connected?'paired extension connected':'disconnected · manual Flow remains available'}</span></summary><p>Your FlowPilot 1.3.1 queue, reference uploader and native downloads are reused. Only this scene’s prompt, reviewed direction and approved reference images are transferred. One generation at a time; the extension’s explicit Generate button performs the submission.</p><p>Result transfer: select this job’s native downloaded image in FlowPilot to import it here. Download success never means artwork approval. Live Google Flow behavior remains unverified until a separately authorized real test.</p><button type="button" class="button secondary small" data-flowpilot-pair>Get a five-minute pairing code</button><span data-flowpilot-code></span><button type="button" class="text-button" data-flowpilot-refresh>Refresh connection</button><p>Load/reload the reviewed integration from <code>integrations/flowpilot-local/extension</code> in Chrome, then enter the code in its Studio connection section. No Google cookies, sessions or OAuth tokens are shared.</p><details><summary>Source-inspected capabilities</summary><p>Prompt/settings, local reference upload, durable serial queue, completion monitoring and native downloads: supported in source. Previous-scene linkage: added by this adapter. Automatic image-byte return: unavailable; exact downloaded-file selection stays manual. Chrome debugger is an existing powerful permission; Trusted input stays off by default. Optional AI companion is not used.</p></details></details>`;
}
function sceneFlowpilotJob(item,scene) {
  const matches=(flowpilotState?.jobs||item.flowpilot?.jobs||[]).filter(job=>job.productionId===item.id&&job.sceneId===scene.id);
  return matches.find(job=>flowpilotActive.includes(job.state))||matches[0];
}
// eslint-disable-next-line no-unused-vars
function renderFlowpilotScene(item,scene,index) {
  const job=sceneFlowpilotJob(item,scene),protectedArt=scene.locked||scene.flowMetadata?.sceneApproved;
  const previous=index>0?item.scenes[index-1]:null;
  return `<details class="flowpilot-scene" data-flowpilot-scene="${escapeHTML(scene.id)}" data-production-id="${escapeHTML(item.id)}" data-flowpilot-job="${escapeHTML(job?.id||'')}" data-flowpilot-imported="${escapeHTML(scene.flowMetadata?.flowpilot?.jobId||'')}"><summary>FlowPilot · <span data-flowpilot-job-status>${escapeHTML(job?.state||'not prepared')}</span>${scene.flowMetadata?.flowpilot?` · ${scene.flowMetadata.sceneApproved?'creator approved':'creator review required'}`:''}</summary><p class="danger-text" data-flowpilot-last-error ${job?.lastError?'':'hidden'}>${escapeHTML(job?.lastError||'')}</p><button type="button" class="button secondary small" data-flowpilot-preview hidden>View imported image in the scene review</button>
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
  document.querySelectorAll('[data-flowpilot-connection]').forEach(node=>{node.textContent=status.connected?'paired extension connected':'disconnected · manual Flow remains available';});
  document.querySelectorAll('[data-flowpilot-scene]').forEach(card=>{
    const jobs=status.jobs.filter(job=>job.sceneId===card.dataset.flowpilotScene&&job.productionId===card.dataset.productionId),job=jobs.find(j=>flowpilotActive.includes(j.state))||jobs[0];
    card.querySelector('[data-flowpilot-job-status]').textContent=job?.state||'not prepared';
    const error=card.querySelector('[data-flowpilot-last-error]');error.textContent=job?.lastError||'';error.hidden=!job?.lastError;
    card.querySelector('[data-flowpilot-preview]').hidden=job?.state!=='imported_pending_review'||card.dataset.flowpilotImported===job.id;
    const button=card.querySelector('[data-flowpilot-authorize]');if(button)button.disabled=!status.connected||job?.state!=='prepared'||card.querySelector('[data-flowpilot-requirements]').disabled;
    card.dataset.flowpilotJob=job?.id||'';
  });
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-flowpilot-pair],[data-flowpilot-refresh],[data-flowpilot-prepare],[data-flowpilot-authorize],[data-flowpilot-cancel],[data-flowpilot-reject],[data-flowpilot-preview]');if(!button)return;
  button.disabled=true;
  try {
    if(button.hasAttribute('data-flowpilot-pair')) {const result=(await api('/api/flowpilot/local/pairing-code',{method:'POST',body:'{}'})).result;const node=button.closest('[data-flowpilot-panel]').querySelector('[data-flowpilot-code]');node.textContent=` ${result.code} · expires in five minutes`;await navigator.clipboard.writeText(result.code);showToast('Pairing code copied. Enter it in your reviewed FlowPilot extension.');return;}
    if(button.hasAttribute('data-flowpilot-refresh')) {await refreshFlowpilotConnection();return;}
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
