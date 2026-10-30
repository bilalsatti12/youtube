/* global api, escapeHTML, showToast, navigator, URLSearchParams */
// One manually produced image requirement at a time. No provider or FlowPilot actions.
const manualShotWorkspaces=new Map();
const MANUAL_SHOT_CHECKS=['action_readable','expression_readable','character_consistent','prop_geometry','historical_setting','composition','environment_relevant','scale_legible','no_unexpected_text','distinct_scene','anatomy_objects','no_logo_or_copied_art','framing_16_9','evidence_boundary'];
const MANUAL_REFERENCE_SLOTS=['front','three_quarter','side','curiosity','frustration','uncertainty','relief','effort','pointing'];
const manualShotBase=id=>`/api/content/${encodeURIComponent(id)}/manual-flow`;
const manualShotLabel=value=>String(value||'').replaceAll('_',' ');
const manualShotTime=value=>Number.isFinite(Number(value))&&value!==null?`${Number(value).toFixed(2)}s`:'Not aligned';
const manualAssetURL=value=>typeof value==='string'&&/^\/api\/(?:content|visual-production)\//.test(value)?value:'';
const manualShotNode=id=>document.querySelector(`[data-manual-production="${id}"]`);
const manualShotCurrent=detail=>detail?.shots?.[0]||null;
const manualShotScene=(detail,shot)=>(detail.sceneSummaries||[]).find(scene=>scene.id===shot?.parentSceneId);
const manualBoundary=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const manualSegmentValid=(segment,duration)=>manualBoundary(segment.start)!==null&&manualBoundary(segment.end)!==null&&segment.start>=0&&segment.end>segment.start&&segment.end<=duration+0.001;
function manualAlignmentEditor(state){
  const review=state.detail?.alignmentReview;if(!review)return null;
  const previous=state.alignmentEditor;
  if(previous&&previous.audioSha256===review.audioSha256&&previous.sourceTextSha256===review.sourceTextSha256&&previous.expectedRevision===review.revision)return previous;
  if(state.alignmentDirty)throw Error('The saved narration review changed. Save or reload the current audio review before editing another snapshot.');
  const segments=(review.segments||[]).map(segment=>({...segment,start:manualBoundary(segment.start),end:manualBoundary(segment.end)})),duration=Number(state.detail.narration?.duration||state.detail.timing?.duration)||0;
  state.alignmentEditor={audioSha256:review.audioSha256,sourceTextSha256:review.sourceTextSha256,expectedRevision:review.revision,index:Math.max(0,segments.findIndex(segment=>!manualSegmentValid(segment,duration)||segment.needsReview&&!segment.reviewed)),segments};
  return state.alignmentEditor;
}
function renderManualAlignmentCard(detail,editor,canReview){
  const review=detail.alignmentReview||{},segments=editor?.segments||review.segments||[],index=Math.max(0,Math.min((editor?.index||0),segments.length-1)),segment=segments[index],duration=Number(detail.narration?.duration||detail.timing?.duration)||0,disabled=canReview&&!review.stale?'':'disabled';
  if(!segment)return '<p>No phrase review is prepared. Align the actual audio locally, or prepare a playback review when automatic alignment is unavailable.</p>';
  const flagged=segments.filter(item=>!manualSegmentValid(item,duration)||item.needsReview&&!item.reviewed).length,confidence=typeof segment.confidence==='number'&&Number.isFinite(segment.confidence)?`${segment.confidence.toFixed(3)} / 1`:'not supplied';
  return `<div class="manual-alignment-summary"><strong>Phrase ${index+1} of ${segments.length}</strong><span>${flagged} require attention</span><span>Relative recognizer confidence: ${escapeHTML(confidence)}</span></div><p class="manual-alignment-phrase">${escapeHTML(segment.text||'')}</p><p class="${segment.needsReview&&!segment.reviewed?'danger-text':''}">${review.stale?'This phrase belongs to previous audio or spoken text. Prepare a fresh alignment proposal before reviewing it.':!manualSegmentValid(segment,duration)?'Boundary unassigned or invalid: listen and mark the actual start/end.':segment.needsReview&&!segment.reviewed?'This phrase needs your listening review.':segment.reviewed?'This phrase was personally reviewed.':'Audio-derived candidate; include it in the final playback review.'}</p>${segment.reason?`<p class="manual-alignment-reason">${escapeHTML(segment.reason)}</p>`:''}<div class="form-grid two"><label>Actual phrase start (seconds)<input type="number" min="0" step="0.000001" data-manual-boundary="start" value="${manualBoundary(segment.start)===null?'':segment.start}" ${disabled}></label><label>Actual phrase end (seconds)<input type="number" min="0" step="0.000001" data-manual-boundary="end" value="${manualBoundary(segment.end)===null?'':segment.end}" ${disabled}></label></div><div class="scene-actions"><button type="button" class="button secondary small" data-manual-action="alignment-play" ${review.stale?'disabled':''}>Play this phrase</button><button type="button" class="text-button" data-manual-action="alignment-start" ${disabled}>Start at playback position</button><button type="button" class="text-button" data-manual-action="alignment-end" ${disabled}>End at playback position</button></div><label class="confirmation-label"><input type="checkbox" data-manual-segment-reviewed ${segment.reviewed?'checked':''} ${disabled}>I listened to this phrase and checked its actual start and end.</label><nav class="scene-actions" aria-label="Narration phrase navigation"><button type="button" class="text-button" data-manual-action="alignment-previous" ${index===0?'disabled':''}>← Previous phrase</button><button type="button" class="text-button" data-manual-action="alignment-next" ${index>=segments.length-1?'disabled':''}>Next phrase →</button><button type="button" class="button secondary small" data-manual-action="alignment-flagged">Jump to phrase needing review</button></nav>`;
}
function renderManualAlignmentReview(detail,canReview){
  const review=detail.alignmentReview||{},url=manualAssetURL(detail.narration?.url),disabled=canReview&&url?'':'disabled',state=manualShotWorkspaces.get(detail.productionId);
  const editor=state?.alignmentEditor&&state.alignmentEditor.audioSha256===review.audioSha256&&state.alignmentEditor.sourceTextSha256===review.sourceTextSha256&&state.alignmentEditor.expectedRevision===review.revision?state.alignmentEditor:null;
  const segments=editor?.segments||review.segments||[];
  return `<section class="manual-audio-alignment"><h4>Align narration and review its playback</h4><p>Use the approved words and actual imported audio. Unknown boundaries stay unassigned; phrase timing is never invented from word counts.</p>${url?`<div class="manual-narration-preview"><audio controls preload="metadata" src="${escapeHTML(url)}" data-manual-alignment-audio></audio><p>Playback position: <output data-manual-audio-position>0.000s</output> · Actual duration ${manualShotTime(detail.narration?.duration||detail.timing?.duration)}</p><p>Audio SHA-256 ${escapeHTML(detail.timing?.audioSha256||detail.narration?.sha256||'')}</p><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Open original narration</a></div>`:'<p>Import rights-confirmed narration audio above to begin.</p>'}<div class="scene-actions"><button type="button" class="button secondary small" data-manual-action="alignment-automatic" ${!url||!canReview||review.automaticAvailable===false?'disabled':''}>Align actual audio locally</button><button type="button" class="text-button" data-manual-action="alignment-draft" ${disabled}>Prepare playback review</button></div>${review.blocker?`<p class="danger-text">${escapeHTML(review.blocker)}</p>`:''}<p>Timing method: ${escapeHTML(review.method||'not run')} · ${escapeHTML(review.status||'not prepared')}. Review uncertain phrases and any boundaries you change; high-confidence candidates remain subject to your final listening confirmation. Recognizer confidence is a relative score, not the probability of a correct match.</p><div data-manual-alignment-editor>${renderManualAlignmentCard(detail,editor,canReview)}</div><div class="scene-actions"><button type="button" class="button secondary small" data-manual-action="alignment-save" ${!segments.length||!canReview||review.stale?'disabled':''}>Save alignment review progress</button></div><label class="confirmation-label"><input type="checkbox" data-manual-alignment-accept ${!url||!canReview||review.stale?'disabled':''}>I reviewed the actual audio alignment, corrected flagged boundaries and accept these exact spoken timings. These are not word-count estimates.</label><button type="button" class="button primary small" data-manual-action="alignment-accept" ${!segments.length||!canReview||review.stale?'disabled':''}>Accept reviewed audio alignment</button><p>Saving partial progress does not verify timing or authorize rendering. After accepting, use “Reconcile changed narration” below to preserve existing shot IDs and artwork.</p></section>`;
}
function manualAlignmentRender(workspace,state){
  const body=workspace.querySelector('[data-manual-alignment-editor]');if(body)body.innerHTML=renderManualAlignmentCard(state.detail,state.alignmentEditor,state.canReview);
  const accept=workspace.querySelector('[data-manual-alignment-accept]');if(accept)accept.checked=false;
}
function manualAlignmentMarkChanged(workspace,state,segment){
  segment.reviewed=false;segment.needsReview=true;state.alignmentDirty=true;
  const accept=workspace.querySelector('[data-manual-alignment-accept]');if(accept)accept.checked=false;
}
async function manualAlignmentAction(workspace,state,action){
  const reading=['alignment-play','alignment-previous','alignment-next','alignment-flagged'].includes(action);
  if(!reading&&!state.canReview)throw Error('This production is read-only.');
  if(state.dirty)throw Error('Save current shot edits before working on narration alignment. Your unsaved prompt and notes remain here.');
  if(['alignment-automatic','alignment-draft'].includes(action)){
    if(state.alignmentDirty)throw Error('Save alignment review progress before preparing a different timing draft.');
    if(!manualAssetURL(state.detail.narration?.url))throw Error('Import the actual narration audio before alignment.');
    await manualShotMutation(state,action==='alignment-automatic'?'/alignment/automatic':'/alignment/draft',{confirmed:true,audioSha256:state.detail.timing.audioSha256});
    state.alignmentEditor=null;state.alignmentDirty=false;await loadManualShotWorkspace(state.item.id);return;
  }
  if(state.detail.alignmentReview?.stale)throw Error('This alignment belongs to previous audio or spoken text. Prepare a fresh local alignment or playback proposal first.');
  const editor=manualAlignmentEditor(state),segments=editor?.segments||[],segment=segments[editor?.index||0];if(!segment)throw Error('Prepare narration alignment or a playback review first.');
  const duration=Number(state.detail.narration?.duration||state.detail.timing?.duration)||0;
  if(['alignment-previous','alignment-next','alignment-flagged'].includes(action)){
    let next=editor.index+(action==='alignment-previous'?-1:1);
    if(action==='alignment-flagged'){
      next=segments.findIndex((item,index)=>index>editor.index&&(!manualSegmentValid(item,duration)||item.needsReview&&!item.reviewed));
      if(next<0)next=segments.findIndex(item=>!manualSegmentValid(item,duration)||item.needsReview&&!item.reviewed);
      if(next<0){showToast('No flagged narration phrases remain. Complete your final listening review.');return;}
    }
    editor.index=Math.max(0,Math.min(segments.length-1,next));manualAlignmentRender(workspace,state);return;
  }
  if(['alignment-play','alignment-start','alignment-end'].includes(action)){
    const audio=workspace.querySelector('[data-manual-alignment-audio]');if(!audio)throw Error('The actual narration player is unavailable.');
    if(action==='alignment-play'){
      if(!manualSegmentValid(segment,duration))throw Error('Mark valid phrase boundaries first, or use the full narration player to listen and scrub.');
      state.alignmentPlayUntil=segment.end;audio.currentTime=segment.start;await audio.play();return;
    }
    const at=Number(audio.currentTime);if(!Number.isFinite(at)||at<0||at>duration+0.001)throw Error('Choose a position within the actual narration audio.');
    segment[action==='alignment-start'?'start':'end']=Number(Math.min(at,duration).toFixed(6));manualAlignmentMarkChanged(workspace,state,segment);manualAlignmentRender(workspace,state);return;
  }
  if(action==='alignment-save'||action==='alignment-accept'){
    const accept=action==='alignment-accept';
    if(accept){
      if(!workspace.querySelector('[data-manual-alignment-accept]')?.checked)throw Error('Listen to the actual narration, check its flagged phrases and confirm the exact audio alignment.');
      let end=0;for(const item of segments){if(!manualSegmentValid(item,duration)||item.start<end-0.001||item.needsReview&&!item.reviewed)throw Error('Correct unassigned, overlapping or unreviewed flagged boundaries before accepting alignment.');end=item.end;}
    }
    await manualShotMutation(state,'/alignment/review',{confirmed:true,accept,audioSha256:editor.audioSha256,sourceTextSha256:editor.sourceTextSha256,expectedRevision:editor.expectedRevision,segments:segments.map(item=>({id:item.id,text:item.text,start:manualBoundary(item.start),end:manualBoundary(item.end),reviewed:item.reviewed===true}))});
    state.alignmentEditor=null;state.alignmentDirty=false;await loadManualShotWorkspace(state.item.id);showToast(accept?'Reviewed audio alignment accepted. Reconcile the existing storyboard next.':'Alignment review progress saved; incomplete timing stays unverified.');return;
  }
  throw Error('Unknown narration review action.');
}
function renderManualQualityReview(canReview,hasImage){
  const disabled=canReview&&hasImage?'':'disabled';
  const groups=[['Action and story',['action_readable','expression_readable','scale_legible','distinct_scene']],['Character, props and original craft',['character_consistent','prop_geometry','anatomy_objects','no_logo_or_copied_art']],['Framing and environment',['historical_setting','composition','environment_relevant','framing_16_9']],['Evidence and unwanted text',['evidence_boundary','no_unexpected_text']]];
  return `<section class="manual-quality-review"><h5>Personal image review · all 14 standards</h5><p>Inspect this actual original at full resolution. Keep any failed criterion unchecked and record feedback before rejecting or revising.</p><div class="manual-quality-groups">${groups.map(([label,keys])=>`<fieldset><legend>${escapeHTML(label)}</legend>${keys.map(key=>`<label><input type="checkbox" data-manual-shot-check="${key}" ${disabled}>${escapeHTML(manualShotLabel(key))}</label>`).join('')}</fieldset>`).join('')}</div><label class="confirmation-label"><input type="checkbox" data-manual-all-checks ${disabled}>I personally inspected all 14 standards for this exact image. Mark every criterion as checked.</label><p class="freshness">This gesture records your inspection only. Accepting artwork is a separate deliberate action; nothing is approved automatically.</p></section>`;
}
function renderManualIdentityPreview(master){
  const url=manualAssetURL(master?.frontUrl);
  return master&&url?`<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(url)}" alt="Actual approved ${escapeHTML(master.name||master.id)} front identity"><span>Inspect / save this exact approved front original</span></a><small>${escapeHTML(master.id)} · r${escapeHTML(master.revision)} · SHA-256 ${escapeHTML(master.frontSha256||'')}</small>`:'<p>Select an approved front to inspect the actual identity image before saving the policy.</p>';
}
function renderManualOutputReview(detail,canReview){
  const output=detail.output;if(!output)return '';
  const url=manualAssetURL(output.url),blocked=output.stale===true||!url||!canReview,disabled=blocked?'disabled':'';
  const labels={visual:'I watched the complete actual render and inspected its illustrations, continuity and visual changes.',audio:'I listened to the complete actual narration and checked intelligibility, level and unwanted clipping.',coverage:'I checked all shot transitions, narration coverage and deliberate holds; no missing section or accidental cut remains.'};
  return `<section class="manual-output-preview"><h4>Actual assembled output · creator review required</h4>${url?`<video controls preload="metadata" src="${escapeHTML(url)}"></video><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Open actual full-resolution video</a>`:'<p class="danger-text">Actual output preview is unavailable. Quality approval is blocked.</p>'}<p>Technical assembly does not approve creative quality. Watch and listen to this exact output.</p>${output.stale?'<p class="danger-text">This output is stale because its source timeline changed. Reconcile, review and assemble the current approved timeline before recording output approval.</p>':''}<p>${output.creatorVisualAudioReview?'A creator visual/audio review is recorded for this exact render.':'Personal output review is pending.'} · SHA-256 ${escapeHTML(output.renderSha256||'unavailable')}</p><fieldset class="source-checklist"><legend>Actual output visual/audio review</legend>${Object.entries(labels).map(([key,label])=>`<label><input type="checkbox" data-manual-output-check="${key}" ${disabled}>${escapeHTML(label)}</label>`).join('')}</fieldset><label class="confirmation-label"><input type="checkbox" data-manual-output-confirm ${disabled}>I personally performed these checks on this exact output, not only the source images or technical test results.</label><button type="button" class="button primary small" data-manual-action="output-review" ${disabled}>Record this output's visual/audio approval</button><p>Publishing remains a separate creator action.</p></section>`;
}

// eslint-disable-next-line no-unused-vars
function renderManualShotWorkspace(item,canReview=true){
  const previous=manualShotWorkspaces.get(item.id);
  manualShotWorkspaces.set(item.id,{...previous,item,canReview,sequence:previous?.sequence||0});
  return `<section class="manual-shot-workspace" data-manual-production="${escapeHTML(item.id)}" aria-label="Manual Google Flow shot studio"><p class="eyebrow">PRIMARY PRODUCTION ROUTE · MANUAL GOOGLE FLOW</p><h3>Narration → meaningful image shots → creator review</h3><p>You create each original image in Google Flow. Studio tracks references, exact shot imports, approval and local assembly. Image count follows the story; no assumed paid-image quota or FlowPilot connection is required.</p><div data-manual-workspace-body aria-live="polite"><p>Loading saved shot progress…</p></div></section>`;
}

function renderManualShotReferences(shot){
  const references=shot.referenceRequirements||[];
  if(!references.length)return '<p>No character reference is required by this shot. Preserve the reviewed setting and prop continuity.</p>';
  return `<ul class="manual-shot-references">${references.map(reference=>{
    if(typeof reference==='string')return `<li>${escapeHTML(reference)}</li>`;
    const url=manualAssetURL(reference.url||reference.previewUrl),name=reference.label||reference.slot||reference.kind||'Reviewed reference';
    return `<li><strong>${escapeHTML(name)}</strong> ${reference.required===false?'· optional when useful':'· required'}${reference.reason?`<p>${escapeHTML(reference.reason)}</p>`:''}${url?`<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(url)}" alt="Actual ${escapeHTML(name)} reference" loading="lazy">Open / save original reference</a>`:'<span class="danger-text">Reference image unavailable; do not invent or redesign it.</span>'}${reference.ready===false?'<p class="danger-text">This reference is not currently approved and intact for this shot. Resolve the identity/reference requirement before accepting artwork.</p>':''}${reference.sha256?`<small>SHA-256 ${escapeHTML(reference.sha256)}</small>`:''}</li>`;
  }).join('')}</ul>`;
}

function renderManualShotBody(detail,canReview=true){
  const shot=manualShotCurrent(detail),counts=detail.counts||{},timing=detail.timing||{},total=Number(detail.total)||0,index=Number(detail.currentIndex)||0;
  const warnings=(timing.warnings||[]).map(warning=>`<li>${escapeHTML(typeof warning==='string'?warning:warning.message||JSON.stringify(warning))}</li>`).join('');
  const verified=timing.status==='verified_alignment'&&timing.alignmentVerified===true;
  const timingLabel=verified?'Verified imported alignment':timing.status==='alignment_required'?'Real audio measured · alignment required':timing.status==='estimated_within_alignment'?'Real audio aligned · image cuts still estimated':'Provisional text estimates · not measured word timings';
  const policy=detail.policy||{},storyboard=detail.storyboard||{};
  const disabled=canReview?'':'disabled';
  const masters=detail.masters||[];
  const policyOptions=masters.map(master=>`<option value="${escapeHTML(master.id)}" data-revision="${escapeHTML(master.revision)}" data-front-hash="${escapeHTML(master.frontSha256||'')}" ${master.id===policy.masterId?'selected':''} ${master.frontApproved?'':'disabled'}>${escapeHTML(master.name||master.id)} · r${escapeHTML(master.revision)}${master.frontApproved?' · front identity approved':' · front identity needs creator approval'}</option>`).join('');
  const summaries=detail.sceneSummaries||[],scene=manualShotScene(detail,shot);
  const currentStatus=shot?.approval?.status||'pending',assetURL=manualAssetURL(shot?.asset?.url);
  const previous=detail.previousApprovedShot||detail.previousApproved;
  const previousURL=manualAssetURL(previous?.asset?.url||previous?.url);
  const hold=shot?.requiresNewImage===false,reviewURL=assetURL||(hold?previousURL:''),holdSide=shot?.holdNext?'next':'preceding';
  return `<div class="manual-shot-summary"><strong>${Number(counts.totalImages??total)||0} planned images</strong><span>${total} timeline requirements including holds</span><span>${Number(counts.completed)||0} imported / bound</span><span>${Number(counts.missing)||0} missing</span><span>${Number(counts.rejected)||0} rejected</span><span>${Number(counts.approved)||0} approved</span></div>
    <p class="callout ${verified?'':'manual-estimated-timing'}"><strong>${escapeHTML(timingLabel)}</strong>${Number.isFinite(Number(timing.duration))?` · ${manualShotTime(timing.duration)} narration`:''}${timing.method?` · ${escapeHTML(timing.method)}`:''}. ${verified?'Inspect the imported alignment and actual audio before final output approval.':'Estimated boundaries are planning aids. Final rendering requires real narration and verified coverage.'}</p>${warnings?`<ul class="manual-shot-warnings">${warnings}</ul>`:''}
    <details class="manual-shot-planning"><summary>Narration, storyboard and reference policy</summary><p>The full nine-reference Master lock stays unchanged. This separately reviewed <code>manual_identity_v1</code> path binds an already approved front identity and requires additional references only for shots that need them. It does not approve individual artwork or authorize paid generation.</p>
      <label>Original Character Master<select data-manual-master ${disabled}><option value="">Choose a genuinely approved identity front</option>${policyOptions}</select></label><div class="manual-identity-preview" data-manual-identity-preview>${renderManualIdentityPreview(masters.find(master=>master.id===policy.masterId))}</div><label class="confirmation-label"><input type="checkbox" data-manual-identity-confirm ${disabled}>I personally reviewed this exact approved front and choose manual_identity_v1 for this production.</label><button type="button" class="button secondary small" data-manual-action="identity" ${disabled}>Save reviewed identity policy</button><p>${policy.creatorApproved?`Reviewed policy · ${escapeHTML(policy.masterId)} r${escapeHTML(policy.masterRevision)} · SHA-256 ${escapeHTML(policy.frontSha256)}`:'No manual identity policy approved for this production.'}</p>
      <label class="upload-button button secondary small">Import approved narration audio<input type="file" data-manual-audio accept="audio/*" ${disabled}></label><label class="confirmation-label"><input type="checkbox" data-manual-audio-rights ${disabled}>I have rights to this approved narration audio.</label>
      ${renderManualAlignmentReview(detail,canReview)}
      <details class="manual-alignment-import"><summary>Import an existing reviewed alignment file · fallback</summary><label>Verified alignment JSON<textarea data-manual-alignment rows="5" placeholder='{"method":"creator_reviewed_alignment","segments":[{"text":"Exact spoken sentence.","start":0,"end":3.2}]}' ${disabled}></textarea></label><label class="confirmation-label"><input type="checkbox" data-manual-alignment-confirm ${disabled}>I checked these real audio timestamps and exact spoken segments; these are not word-count estimates.</label><button type="button" class="button secondary small" data-manual-action="alignment" ${disabled}>Import reviewed alignment</button></details><button type="button" class="text-button" data-manual-action="reconcile" ${disabled}>Reconcile changed narration · preserve artwork</button>
      <label class="confirmation-label"><input type="checkbox" data-manual-plan-confirm ${disabled}>I reviewed the narration and want a provisional or aligned shot storyboard for creator review. No image or voice generation.</label><button type="button" class="button secondary" data-manual-action="prepare" ${disabled}>${detail.prepared?'Resume existing storyboard':'Prepare narration-driven shots'}</button><p>Storyboard ${storyboard.approved?'approved for manual production':'awaits personal review'}${storyboard.planHash?` · SHA-256 ${escapeHTML(storyboard.planHash)}`:''}</p><label class="confirmation-label"><input type="checkbox" data-manual-storyboard-confirm ${disabled}>I reviewed this exact shot inventory, spoken coverage and timing limitations.</label><button type="button" class="button secondary small" data-manual-action="approve-storyboard" ${!detail.prepared||!canReview?'disabled':''}>Approve this exact storyboard</button>
    </details>
    ${shot?`<nav class="manual-shot-navigation" aria-label="Image shot navigation"><label>Chapter / scene<select data-manual-scene>${summaries.map(summary=>`<option value="${escapeHTML(summary.id)}" ${summary.id===shot.parentSceneId?'selected':''}>${escapeHTML(summary.label)} · ${Number(summary.shotCount)||0} requirements</option>`).join('')}</select></label><label>Requirement number<input data-manual-jump type="number" min="1" max="${total}" value="${index+1}"></label><button type="button" class="text-button" data-manual-action="jump">Go</button><button type="button" class="button secondary small" data-manual-action="previous" ${index===0?'disabled':''}>← Previous</button><button type="button" class="button secondary small" data-manual-action="next" ${index>=total-1?'disabled':''}>Next →</button><button type="button" class="text-button" data-manual-action="missing">Jump to missing</button></nav>
      <article class="manual-shot-card" data-manual-shot="${escapeHTML(shot.id)}" data-manual-revision="${escapeHTML(shot.revision)}"><header><p class="eyebrow">SCENE ${escapeHTML(scene?.label||shot.parentSceneId)} · REQUIREMENT ${index+1} OF ${total}</p><h4>${hold?'Narration pause · reviewed hold':escapeHTML(shot.label||`${shot.cameraFraming||'Original image'} · ${shot.action||'Narration moment'}`)}</h4><p><code>${escapeHTML(shot.id)}</code> · revision ${escapeHTML(shot.revision)} · ${escapeHTML(currentStatus)}</p></header>
      <div class="manual-shot-narration"><strong>${hold?'Narration pause':'Exact spoken text covered'} · ${manualShotTime(shot.narrationStart)} → ${manualShotTime(shot.narrationEnd)}</strong><p>${escapeHTML(shot.spokenText||(hold?'No spoken words during this audio interval.':'No spoken text bound; review before production.'))}</p><small>${escapeHTML(shot.timingConfidence||timing.status||'estimated')} · rendering duration ${manualShotTime(shot.duration)}</small></div>
      ${hold?`<p class="callout">No new illustration required. ${escapeHTML(shot.holdReason||'Review whether the exact adjacent approved image can hold through this pause.')} Acceptance binds that ${holdSide} approved artwork; it does not generate or invent an image.</p>`:''}
      <div class="manual-shot-visual">${reviewURL?`<a href="${escapeHTML(reviewURL)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(reviewURL)}" alt="${hold&&!assetURL?'Adjacent approved original proposed for this hold':'Actual imported original image'} for ${escapeHTML(shot.id)}"><span>Open full-resolution original${hold&&!assetURL?' · proposed hold, not yet bound':''}</span></a><p>${Number((shot.asset||previous?.asset)?.width)||'?'} × ${Number((shot.asset||previous?.asset)?.height)||'?'} · SHA-256 ${escapeHTML((shot.asset||previous?.asset)?.sha256||'')}</p>`:`<div class="preview-placeholder">${hold?`The ${holdSide} image must be imported and approved before reviewing this hold.`:'Missing original shot artwork'}</div>`}</div>
      ${hold?'':`<label>Exact Google Flow image prompt<textarea data-manual-field="prompt" class="manual-shot-prompt" rows="9" ${disabled}>${escapeHTML(shot.prompt||'')}</textarea></label><div class="scene-actions"><button type="button" class="button primary small" data-manual-action="copy">Copy exact prompt</button><a class="button secondary small" href="https://flow.google.com/" target="_blank" rel="noopener noreferrer">Open Google Flow manually ↗</a></div>`}
      <details open><summary>Attach only the relevant references</summary>${renderManualShotReferences(shot)}${previousURL&&!(shot.referenceRequirements||[]).some(reference=>reference.slot==='previous_approved_shot')?`<p>${hold?`Exact ${holdSide} approved image · required for this reviewed hold.`:'Previous approved image · optional when its geometry, prop placement or lighting benefits this shot.'}</p><a href="${escapeHTML(previousURL)}" target="_blank" rel="noopener noreferrer">Open ${hold?holdSide:'previous'} approved original</a>`:''}${hold?'':`<details><summary>Review additional Character Master references needed for this shot</summary><p>Keep the approved front identity for a primary character. Add a three-quarter view, side or expression reference only when the visible action needs it. Changes require a fresh storyboard and artwork review; this does not generate references or unlock the full Master.</p><div class="source-checklist">${MANUAL_REFERENCE_SLOTS.map(slot=>`<label><input type="checkbox" data-manual-reference-slot value="${slot}" ${(shot.requiredSlots||(shot.characterImportance==='none'||shot.visualType==='supporting_diagram'?[]:['front'])).includes(slot)?'checked':''} ${disabled}>${escapeHTML(manualShotLabel(slot))}</label>`).join('')}</div></details>`}</details>
      <div class="form-grid two"><label>Physical action<input data-manual-field="action" value="${escapeHTML(shot.action||'')}" ${disabled}></label><label>Camera framing<input data-manual-field="cameraFraming" value="${escapeHTML(shot.cameraFraming||'')}" ${disabled}></label></div><p><strong>Setting:</strong> ${escapeHTML(shot.setting||'Review setting')} <strong>Lighting:</strong> ${escapeHTML(shot.lighting||'Review lighting')}</p><p><strong>Props & continuity:</strong> ${escapeHTML(shot.propsContinuity||'Review physical continuity')}</p>
      <label>Creator notes<textarea data-manual-field="notes" rows="2" ${disabled}>${escapeHTML(shot.notes||'')}</textarea></label><label>Review feedback / next prompt revision<textarea data-manual-field="feedback" rows="2" ${disabled}>${escapeHTML(shot.feedback||'')}</textarea></label><div class="scene-actions"><button type="button" class="button secondary small" data-manual-action="save" ${disabled}>Save progress</button><button type="button" class="text-button" data-manual-action="revise" ${disabled}>Retry manually with revised prompt · no generation</button></div>
      <label class="confirmation-label"><input type="checkbox" data-manual-rights ${disabled}>I have rights to this original illustration${hold?' and approve its use during this hold':''}.</label>${hold?'':`<label class="upload-button button secondary">Upload chosen image into this exact shot<input type="file" data-manual-image accept="image/png,image/jpeg,image/webp" ${disabled}></label><p>Import stays pending visual review. A revised prompt never triggers Google Flow or silently replaces approved artwork.</p>`}
      ${renderManualQualityReview(canReview,!!reviewURL)}<label class="confirmation-label"><input type="checkbox" data-manual-visual-confirm ${disabled}>I inspected this actual full-resolution image and all visual checks${hold?', including continuity through this pause':''}.</label><div class="scene-actions"><button type="button" class="button primary small" data-manual-action="approve" ${!reviewURL||!canReview?'disabled':''}>${hold?`Accept exact ${holdSide} image for this hold`:'Accept reviewed image'}</button><button type="button" class="button primary small" data-manual-action="approve-next" ${!reviewURL||!canReview?'disabled':''}>Accept reviewed image + next →</button><button type="button" class="button danger small" data-manual-action="reject" ${!reviewURL||!canReview?'disabled':''}>Reject · preserve original file</button></div>
      <details><summary>Safe shot split / merge / reorder</summary><p>Changes are saved explicitly and can invalidate storyboard/timing review. Existing artwork is never silently deleted; conflicting edits are refused.</p><label>Split after character offset in spoken text<input data-manual-split type="number" min="1" max="${Math.max(1,(shot.spokenText||'').length-1)}" value="${Math.max(1,Math.floor((shot.spokenText||'').length/2))}" ${disabled}></label><button type="button" class="text-button" data-manual-action="split" ${disabled}>Split this image requirement</button><button type="button" class="text-button" data-manual-action="merge" ${index>=total-1||!canReview?'disabled':''}>Merge with next image requirement</button><button type="button" class="text-button" data-manual-action="up" ${index===0||!canReview?'disabled':''}>Move earlier</button><button type="button" class="text-button" data-manual-action="down" ${index>=total-1||!canReview?'disabled':''}>Move later</button></details></article>`:'<p class="empty-inline">No shot storyboard prepared. Review narration and identity requirements above, then prepare the non-spending plan.</p>'}
    <div class="scene-actions manual-shot-footer"><button type="button" class="button secondary" data-manual-action="refresh">Reload saved progress</button><a href="${manualShotBase(detail.productionId)}/manifest" class="text-button" target="_blank" rel="noopener noreferrer">Review ordered timeline manifest</a><button type="button" class="button primary" data-manual-action="render" ${!detail.prepared||!canReview?'disabled':''}>Assemble approved shots locally</button></div>${renderManualOutputReview(detail,canReview)}<p class="freshness">Manual images remain under your control. Current Google Flow availability is not a promise of permanent free or unlimited provider usage. Final video approval requires actual visual/audio review.</p>`;
}

async function loadManualShotWorkspace(productionId,query={}){
  const state=manualShotWorkspaces.get(productionId);if(!state)return;
  const sequence=++state.sequence,params=new URLSearchParams();
  for(const [key,value]of Object.entries(query))if(value!==null&&value!==undefined)params.set(key,String(value));
  const result=await api(`${manualShotBase(productionId)}${params.size?`?${params}`:''}`),detail=result.result||result;
  if(state.sequence!==sequence)return;
  detail.productionId=productionId;state.detail=detail;state.dirty=false;if(detail.alignmentReview)manualAlignmentEditor(state);
  const body=manualShotNode(productionId)?.querySelector('[data-manual-workspace-body]');
  if(body)body.innerHTML=renderManualShotBody(detail,state.canReview);
  return detail;
}

function manualShotDraft(workspace,state){
  const shot=manualShotCurrent(state.detail);if(!shot)return null;
  const draft={expectedRevision:shot.revision};
  for(const field of ['prompt','notes','feedback','action','cameraFraming'])draft[field]=workspace.querySelector(`[data-manual-field="${field}"]`)?.value??shot[field]??'';
  const references=MANUAL_REFERENCE_SLOTS.map(slot=>workspace.querySelector(`[data-manual-reference-slot][value="${slot}"]`)).filter(Boolean);
  if(references.length)draft.requiredSlots=references.filter(node=>node.checked).map(node=>node.value);
  return draft;
}
async function saveManualShotDraft(workspace,state){
  const shot=manualShotCurrent(state.detail);if(!shot||!state.dirty)return;
  const result=await api(`${manualShotBase(state.item.id)}/shots/${encodeURIComponent(shot.id)}`,{method:'PATCH',body:JSON.stringify(manualShotDraft(workspace,state))});
  const response=result.result||result,saved=manualShotCurrent(response)||response.shot||response;
  if(saved.id!==shot.id)throw Error('Saved shot acknowledgement is missing. Reload the existing shot before importing or reviewing.');
  if(response.shots)state.detail=response;else state.detail.shots[0]={...shot,...saved};
  state.dirty=false;
}
async function manualShotNavigate(workspace,state,query){
  await saveManualShotDraft(workspace,state);
  const detail=await loadManualShotWorkspace(state.item.id,query),shot=manualShotCurrent(detail);
  if(shot&&state.canReview)await api(`${manualShotBase(state.item.id)}/progress`,{method:'POST',body:JSON.stringify({shotId:shot.id})});
}
async function manualShotMutation(state,suffix,body){
  return api(manualShotBase(state.item.id)+suffix,{method:'POST',body:JSON.stringify(body)});
}

document.addEventListener('input',event=>{
  const workspace=event.target.closest('[data-manual-production]');if(!workspace)return;
  const state=manualShotWorkspaces.get(workspace.dataset.manualProduction);if(!state)return;
  if(event.target.matches('[data-manual-boundary]')){
    const editor=manualAlignmentEditor(state),segment=editor?.segments[editor.index];if(!segment||!state.canReview||state.detail.alignmentReview?.stale)return;
    const key=event.target.dataset.manualBoundary;if(!['start','end'].includes(key))return;
    segment[key]=event.target.value.trim()===''?null:manualBoundary(Number(event.target.value));manualAlignmentMarkChanged(workspace,state,segment);
    const reviewed=workspace.querySelector('[data-manual-segment-reviewed]');if(reviewed)reviewed.checked=false;
    return;
  }
  if(event.target.matches('[data-manual-field],[data-manual-reference-slot]'))state.dirty=true;
});

document.addEventListener('timeupdate',event=>{
  if(!event.target.matches?.('[data-manual-alignment-audio]'))return;
  const workspace=event.target.closest('[data-manual-production]'),state=manualShotWorkspaces.get(workspace?.dataset.manualProduction);if(!state)return;
  const position=workspace.querySelector('[data-manual-audio-position]');if(position)position.textContent=`${Number(event.target.currentTime).toFixed(3)}s`;
  if(typeof state.alignmentPlayUntil==='number'&&event.target.currentTime>=state.alignmentPlayUntil){event.target.pause();state.alignmentPlayUntil=null;}
},true);
document.addEventListener('pause',event=>{
  if(!event.target.matches?.('[data-manual-alignment-audio]'))return;
  const workspace=event.target.closest('[data-manual-production]'),state=manualShotWorkspaces.get(workspace?.dataset.manualProduction);if(state)state.alignmentPlayUntil=null;
},true);

document.addEventListener('change',async event=>{
  const workspace=event.target.closest('[data-manual-production]');if(!workspace)return;
  const state=manualShotWorkspaces.get(workspace.dataset.manualProduction);if(!state||state.busy)return;
  try{
    if(event.target.matches('[data-manual-boundary]')){manualAlignmentRender(workspace,state);return;}
    if(event.target.matches('[data-manual-segment-reviewed]')){
      if(!state.canReview)throw Error('This production is read-only.');
      if(state.detail.alignmentReview?.stale)throw Error('Prepare a fresh proposal for the current audio and spoken script before reviewing phrases.');
      const editor=manualAlignmentEditor(state),segment=editor?.segments[editor.index],duration=Number(state.detail.narration?.duration||state.detail.timing?.duration)||0;
      if(!segment||event.target.checked&&!manualSegmentValid(segment,duration)){event.target.checked=false;throw Error('Mark valid start and end positions in the actual audio before reviewing this phrase.');}
      segment.reviewed=event.target.checked===true;state.alignmentDirty=true;manualAlignmentRender(workspace,state);return;
    }
    if(event.target.matches('[data-manual-all-checks]')){
      const shot=manualShotCurrent(state.detail),available=manualAssetURL(shot?.asset?.url)||shot?.requiresNewImage===false&&manualAssetURL(state.detail.previousApprovedShot?.asset?.url);
      if(!state.canReview||event.target.disabled||!available){event.target.checked=false;throw Error('Inspect an available original image before marking its visual checks.');}
      for(const key of MANUAL_SHOT_CHECKS){const node=workspace.querySelector(`[data-manual-shot-check="${key}"]`);if(node)node.checked=event.target.checked===true;}
      const consent=workspace.querySelector('[data-manual-visual-confirm]');if(consent)consent.checked=false;
      return;
    }
    if(event.target.matches('[data-manual-shot-check]')){
      const all=workspace.querySelector('[data-manual-all-checks]');if(all)all.checked=false;
      const consent=workspace.querySelector('[data-manual-visual-confirm]');if(consent)consent.checked=false;
      return;
    }
    if(event.target.matches('[data-manual-master]')){
      workspace.querySelector('[data-manual-identity-preview]').innerHTML=renderManualIdentityPreview((state.detail.masters||[]).find(master=>master.id===event.target.value));
      const consent=workspace.querySelector('[data-manual-identity-confirm]');if(consent)consent.checked=false;
      return;
    }
    if(event.target.matches('[data-manual-scene]')){await manualShotNavigate(workspace,state,{sceneId:event.target.value});return;}
    const image=event.target.matches('[data-manual-image]'),audio=event.target.matches('[data-manual-audio]');if(!image&&!audio)return;
    const file=event.target.files?.[0];if(!file)return;
    if(!state.canReview)throw Error('This production is read-only.');
    if(audio&&state.alignmentDirty)throw Error('Save alignment review progress before replacing the narration audio.');
    const rights=workspace.querySelector(audio?'[data-manual-audio-rights]':'[data-manual-rights]')?.checked;
    if(!rights)throw Error('Confirm rights to this exact original file before importing.');
    state.busy=true;await saveManualShotDraft(workspace,state);const shot=manualShotCurrent(state.detail);
    const route=audio?'/narration':`/shots/${encodeURIComponent(shot.id)}/asset`;
    await api(manualShotBase(state.item.id)+route,{method:'PUT',body:file,headers:{'Content-Type':file.type||'application/octet-stream','x-file-name':file.name,'x-rights-confirmed':'true',...(audio?{}:{'x-shot-revision':String(shot.revision)})}});
    await loadManualShotWorkspace(state.item.id,shot?{shotId:shot.id}:{});showToast(audio?'Narration imported. Verify real alignment before final timing.':'Exact shot image imported; creator visual approval remains pending.');
  }catch(error){showToast(error.message,'error');}finally{state.busy=false;event.target.value='';}
});

document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-manual-action]');if(!button)return;
  event.preventDefault();
  const workspace=button.closest('[data-manual-production]'),state=manualShotWorkspaces.get(workspace?.dataset.manualProduction);if(!state||state.busy)return;
  const action=button.dataset.manualAction,shot=manualShotCurrent(state.detail),baseIndex=Number(state.detail?.currentIndex)||0;
  state.busy=true;button.disabled=true;
  try{
    if(action==='copy'){await navigator.clipboard.writeText(workspace.querySelector('[data-manual-field="prompt"]').value);showToast('Exact original image prompt copied. Generate manually in Google Flow.');return;}
    if(action==='previous'||action==='next'){await manualShotNavigate(workspace,state,{index:baseIndex+(action==='next'?1:-1)});return;}
    if(action==='jump'){const index=Number(workspace.querySelector('[data-manual-jump]').value)-1;if(!Number.isSafeInteger(index)||index<0||index>=state.detail.total)throw Error('Choose a planned image number.');await manualShotNavigate(workspace,state,{index});return;}
    if(action==='missing'){await manualShotNavigate(workspace,state,{missing:true});return;}
    if(action==='refresh'){if((state.dirty||state.alignmentDirty)&&!confirm('Reload saved progress and discard unsaved shot or alignment edits?'))return;state.alignmentDirty=false;state.alignmentEditor=null;await loadManualShotWorkspace(state.item.id,shot?{shotId:shot.id}:{});return;}
    if(action.startsWith('alignment-')){await manualAlignmentAction(workspace,state,action);return;}
    if(!state.canReview)throw Error('This production is read-only.');
    if(state.dirty&&['identity','alignment','prepare'].includes(action))throw Error('Save current shot edits before changing identity, narration alignment or storyboard preparation. Your unsaved prompt and notes remain here.');
    if(state.alignmentDirty&&['alignment','reconcile','prepare'].includes(action))throw Error('Save alignment review progress before changing the saved narration timeline.');
    if(action==='prepare'){if(!workspace.querySelector('[data-manual-plan-confirm]')?.checked)throw Error('Review narration planning before preparing the storyboard.');await manualShotMutation(state,'/prepare',{confirmed:true});}
    else if(action==='identity'){
      if(!workspace.querySelector('[data-manual-identity-confirm]')?.checked)throw Error('Personally review this exact approved identity front first.');
      const selected=workspace.querySelector('[data-manual-master]').selectedOptions[0];if(!selected?.value)throw Error('Choose a genuinely approved front identity.');
      await manualShotMutation(state,'/identity-policy',{version:'manual_identity_v1',confirmed:true,masterId:selected.value,masterRevision:Number(selected.dataset.revision),frontSha256:selected.dataset.frontHash});
    }else if(action==='approve-storyboard'){
      if(state.dirty)throw Error('Save the edited shot, then review and approve the updated storyboard hash.');
      if(!workspace.querySelector('[data-manual-storyboard-confirm]')?.checked)throw Error('Review this exact storyboard inventory and timing limitations.');
      await manualShotMutation(state,'/approve-storyboard',{confirmed:true,planHash:state.detail.storyboard.planHash});
    }else if(action==='alignment'){
      if(!workspace.querySelector('[data-manual-alignment-confirm]')?.checked)throw Error('Verify the real timestamps and exact spoken text before importing alignment.');
      const value=JSON.parse(workspace.querySelector('[data-manual-alignment]').value);await manualShotMutation(state,'/alignment',{...value,confirmed:true,audioSha256:state.detail.timing.audioSha256});
    }else if(action==='reconcile'){
      if(!confirm('Reconcile the existing storyboard to current narration without deleting imported artwork? Ambiguous changes will be refused for review.'))return;
      await saveManualShotDraft(workspace,state);await manualShotMutation(state,'/reconcile',{confirmed:true});
    }else if(action==='render'){
      if(!confirm('Assemble the exact approved shot images and real narration locally with FFmpeg? Missing artwork or unverified timing will block rendering. No provider generation.'))return;
      await saveManualShotDraft(workspace,state);await manualShotMutation(state,'/render',{confirmed:true});showToast('Local assembly completed. Inspect the real video and audio before output approval.');
    }else if(action==='output-review'){
      const output=state.detail.output;
      if(!output||output.stale===true||!manualAssetURL(output.url))throw Error('Inspect a current actual local output before recording visual/audio approval. Stale or unavailable output remains blocked.');
      if(state.dirty)throw Error('Save current edits and review the current output before recording its approval.');
      const checks=Object.fromEntries(['visual','audio','coverage'].map(key=>[key,workspace.querySelector(`[data-manual-output-check="${key}"]`)?.checked===true]));
      if(!workspace.querySelector('[data-manual-output-confirm]')?.checked||Object.values(checks).some(value=>!value))throw Error('Watch and listen to the entire actual output, complete visual/audio/coverage checks and explicitly confirm your review.');
      await manualShotMutation(state,'/output-review',{confirmed:true,checks,renderSha256:output.renderSha256,planHash:output.planHash||state.detail.storyboard.planHash,narrationSha256:output.narrationSha256||state.detail.timing.audioSha256});
      showToast('Personal visual/audio review recorded for this exact render.');
    }else{
      if(!shot)throw Error('Choose a saved shot first.');await saveManualShotDraft(workspace,state);const current=manualShotCurrent(state.detail);
      if(action==='save'||action==='revise'){await api(`${manualShotBase(state.item.id)}/progress`,{method:'POST',body:JSON.stringify({shotId:current.id})});showToast(action==='revise'?'Revised prompt saved for a creator-operated retry. No generation started.':'Shot progress saved.');}
      else if(action==='approve'||action==='approve-next'||action==='reject'){
        const accepting=action!=='reject';
        const checks=Object.fromEntries(MANUAL_SHOT_CHECKS.map(key=>[key,workspace.querySelector(`[data-manual-shot-check="${key}"]`)?.checked===true]));
        if(accepting&&(!workspace.querySelector('[data-manual-visual-confirm]')?.checked||!workspace.querySelector('[data-manual-rights]')?.checked||Object.values(checks).some(value=>!value)))throw Error('Inspect the actual image, confirm rights and complete all visual checks before accepting.');
        await manualShotMutation(state,`/shots/${encodeURIComponent(current.id)}/review`,{expectedRevision:current.revision,action:accepting?'approve':'reject',confirmed:!accepting||workspace.querySelector('[data-manual-visual-confirm]').checked,rightsConfirmed:workspace.querySelector('[data-manual-rights]')?.checked===true,checks,feedback:workspace.querySelector('[data-manual-field="feedback"]')?.value||''});
        if(action==='approve-next'&&baseIndex<state.detail.total-1){await manualShotNavigate(workspace,state,{index:baseIndex+1});return;}
      }else if(action==='split'){await manualShotMutation(state,'/split',{shotId:current.id,expectedRevision:current.revision,offset:Number(workspace.querySelector('[data-manual-split]').value)});}
      else if(action==='merge'){
        const response=await api(`${manualShotBase(state.item.id)}?index=${baseIndex+1}`),next=response.result||response;
        const neighbour=manualShotCurrent(next);if(!neighbour)throw Error('No next image requirement exists.');
        await manualShotMutation(state,'/merge',{shotIds:[current.id,neighbour.id],expectedRevisions:[current.revision,neighbour.revision]});
      }else if(action==='up'||action==='down'){await manualShotMutation(state,`/shots/${encodeURIComponent(current.id)}/move`,{direction:action,expectedRevision:current.revision});}
    }
    await loadManualShotWorkspace(state.item.id,shot?{shotId:shot.id}:{});
  }catch(error){showToast(error.message,'error');}finally{state.busy=false;if(button.isConnected)button.disabled=false;}
});
