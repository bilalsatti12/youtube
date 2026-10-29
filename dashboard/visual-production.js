/* global api, $, ui, escapeHTML, showToast, openContent, refreshContentDialog, navigator, renderFlowpilotQC, renderCharacterReferencePanel */
const visualLabel = key => key.replaceAll('_',' ');
const visualChecks = (keys,group) => `<fieldset class="source-checklist"><legend>Personal creator review</legend>${keys.map(key=>`<label><input type="checkbox" data-${group}="${escapeHTML(key)}"> ${escapeHTML(visualLabel(key))}</label>`).join('')}</fieldset>`;
const checkedVisual = (element,group) => Object.fromEntries([...element.querySelectorAll(`[data-${group}]`)].map(input=>[input.getAttribute(`data-${group}`),input.checked]));
let visualStudioState;
let visualStudioRenderVersion=0;
const frontDecisionLabel = master => frontDesignApproved(master) ? 'front design approved' : master.designReview?.status === 'revision_requested' ? 'revision requested' : master.assets.front ? 'front review pending' : 'front image not imported';
const frontDesignApproved = master => Boolean(master.assets.front && ((master.status==='approved'&&master.approval?.locked===true)||(master.designReview?.status==='approved'&&master.designReview.frontSha256===master.assets.front.sha256&&master.designReview.revision===master.revision)));
function masterLockReady(card) {
  const button=card.querySelector('[data-review-master]');
  return Boolean(button?.dataset.lockReady==='true'&&card.querySelector('[data-master-confirmed]').checked&&[...card.querySelectorAll('[data-master-check]')].every(check=>check.checked));
}
function blockDerivedReferenceControls(card,message) {
  for(const control of card.querySelectorAll('[data-master-reference]:not([data-master-reference="front"]),[data-reference-plan]')) {control.disabled=true;control.dataset.referenceBlocked='true';}
  for(const status of card.querySelectorAll('[data-reference-plan-status]')) status.textContent=message;
}
function masterAssetUrl(master,slot='front') {
  return `/api/visual-production/masters/${encodeURIComponent(master.id)}/assets/${encodeURIComponent(slot)}?v=${encodeURIComponent(master.assets[slot]?.sha256||'')}`;
}
function renderMasterComparison(master,masters) {
  const root=master.lineage?.rootId||master.id;
  const family=masters.filter(item=>item.id===root||item.lineage?.rootId===root).sort((a,b)=>a.revision-b.revision||a.created_at.localeCompare(b.created_at));
  return `<details class="master-comparison"><summary>Compare revisions (${family.length})</summary><p>Each revision is a separate proposal. Creating a revision preserves its parent image, metadata and approval record. An empty proposal has no replacement image yet.</p><div class="master-comparison-grid">${family.map(item=>`<figure><figcaption><b>${escapeHTML(item.spec.name)} · r${item.revision}</b><br>${item.id===master.id?'Current card · ':''}${escapeHTML(item.status)} · ${escapeHTML(frontDecisionLabel(item))}</figcaption>${item.assets.front?`<a href="${escapeHTML(masterAssetUrl(item))}" target="_blank" rel="noopener noreferrer"><img src="${escapeHTML(masterAssetUrl(item))}" alt="Preserved front design revision ${item.revision}"></a><p class="master-hash">SHA-256 ${escapeHTML(item.assets.front.sha256)}</p>`:'<p class="preview-placeholder">No front image imported in this revision.</p>'}${item.lineage?`<p>Reason: ${escapeHTML(item.lineage.reason)}</p>`:'<p>Original proposal</p>'}</figure>`).join('')}</div></details>`;
}
function renderMasterFrontReview(master) {
  const front=master.assets.front,approved=frontDesignApproved(master),evidence=front?.generationEvidence;
  if(!front) return `<section class="master-front-review"><h4>Front design review</h4><p>Import an original front proposal below before reviewing its identity.${master.lineage?' This revision is empty; parent artwork is preserved in Compare revisions.':''}</p></section>`;
  return `<section class="master-front-review" aria-label="Front design review"><h4>Front design review · ${approved?'approved for reference continuity':master.designReview?.status==='revision_requested'?'revision requested':'creator approval pending'}</h4>
    <div class="master-front-inspection"><a class="master-front-original" href="${escapeHTML(masterAssetUrl(master))}" target="_blank" rel="noopener noreferrer" aria-label="Open original front image at full size"><img src="${escapeHTML(masterAssetUrl(master))}" alt="Actual original front proposal for ${escapeHTML(master.spec.name)}"></a><figure class="master-small-review"><img src="${escapeHTML(masterAssetUrl(master))}" width="160" alt="Actual front design at 160 pixels wide"><figcaption>Actual 160px preview<br>Inspect face, silhouette and body language.</figcaption></figure></div>
    <p><a href="${escapeHTML(masterAssetUrl(master))}" download>Save original front reference</a> · ${front.width} × ${front.height} · ${escapeHTML(front.format)} · imported ${escapeHTML(front.importedAt)}</p><p class="master-hash">Original SHA-256 <code>${escapeHTML(front.sha256)}</code></p>
    ${evidence?`<details><summary>Original generation provenance</summary><dl class="master-provenance"><dt>Provider and model</dt><dd>${escapeHTML(evidence.provider||'Not recorded')} · ${escapeHTML(evidence.modelDisplayed||'Not recorded')}</dd><dt>Generation path</dt><dd>${escapeHTML(evidence.generationPath||'Not recorded')}</dd><dt>Results</dt><dd>${escapeHTML(String(evidence.outputsRequested??'unknown'))} requested · ${escapeHTML(String(evidence.outputsObserved??'unknown'))} observed</dd><dt>Credits</dt><dd>Displayed expected ${escapeHTML(String(evidence.displayedExpectedCredits??'unknown'))} · billed ${escapeHTML(String(evidence.billedCredits??'unknown'))}</dd><dt>Original download</dt><dd>${escapeHTML(evidence.originalDownloadedFilename||'Not recorded')}</dd><dt>Source media</dt><dd>${escapeHTML(evidence.sourceMediaId||'Not recorded')}</dd></dl><p>Direct visible Flow UI generation does not prove a FlowPilot job. Generation evidence is preserved; current creator review is shown separately.</p></details>`:'<p>No generation provenance was recorded for this imported file.</p>'}
    <p>Preferred direction: original, expressive, charming stickman illustration with a readable face, simple limbs, clear silhouette and distinctive consistent clothing. Review this actual proposal against that direction.</p>
    ${master.status==='approved'?'<p>The full Character Master is locked. Its original review and image remain preserved; further feedback cannot unlock or replace it.</p>':''}<label for="front-feedback-${escapeHTML(master.id)}">Creator feedback<textarea id="front-feedback-${escapeHTML(master.id)}" data-front-feedback rows="3" minlength="10" maxlength="3000" placeholder="Face expression, limb simplicity, body language, small-size silhouette, wrap and clothing continuity"></textarea></label><label><input type="checkbox" data-front-confirmed>I personally inspected this exact front image and confirm my review or feedback. This does not ${master.status==='approved'?'change the existing Master lock':'lock the nine-reference Master'}.</label><div class="master-review-actions">${master.status!=='approved'?'<button type="button" class="button primary" data-front-action="approve">Approve existing design</button><button type="button" class="button secondary" data-front-action="request_revision">Request revision</button>':''}<button type="button" class="button secondary" data-front-action="feedback">Record creator feedback</button></div>
    ${master.designReview?`<p class="master-review-status" role="status">Front decision: ${escapeHTML(visualLabel(master.designReview.status))} · ${escapeHTML(master.designReview.at)}${master.designReview.feedback?`<br>${escapeHTML(master.designReview.feedback)}`:''}</p>`:`<p class="master-review-status" role="status">${approved?'Front design is covered by the existing full Character Master approval.':'No creator front-design decision recorded.'}</p>`}
    <details><summary>Creator feedback history (${master.reviewHistory?.length||0})</summary>${master.reviewHistory?.length?`<ol>${master.reviewHistory.map(entry=>`<li><b>${escapeHTML(visualLabel(entry.action))}</b> · r${entry.revision} · ${escapeHTML(entry.at)}<p>${escapeHTML(entry.feedback||'Explicit front-design approval recorded.')}</p><small class="master-hash">Front SHA-256 ${escapeHTML(entry.frontSha256)}</small></li>`).join('')}</ol>`:'<p>No feedback recorded.</p>'}</details>
  </section>`;
}
function renderMasterSlot(master,slot) {
  const approved=frontDesignApproved(master),isFront=slot.key==='front',front=master.assets.front,canCopy=isFront||approved;
  return `<details><summary>${escapeHTML(slot.label)} · ${slot.asset?'imported':'artwork required'}</summary>${slot.asset?`<a href="${escapeHTML(masterAssetUrl(master,slot.key))}" target="_blank" rel="noopener noreferrer"><img class="master-preview" src="${escapeHTML(masterAssetUrl(master,slot.key))}" alt="${escapeHTML(slot.label)}"></a><a href="${escapeHTML(masterAssetUrl(master,slot.key))}" download>Save reference to attach in Flow</a>`:''}${!isFront?`<p>${approved?'Use the approved front file as the identity reference.':'Front design approval is required before preparing a derived reference prompt.'} Keep the same face, silhouette, body proportions, outfit, shoulder-wrap orientation, colors, lighting and distinctive styling; change only this view or expression.</p>${front?`<a href="${escapeHTML(masterAssetUrl(master))}" download>Save ${approved?'approved':'proposed'} front reference</a>`:''}`:''}<textarea readonly rows="5" aria-label="${escapeHTML(slot.label)} reference prompt">${escapeHTML(slot.prompt)}</textarea><button type="button" class="button secondary small" data-copy-visual data-master-reference="${slot.key}" ${canCopy?'':'disabled'}>Copy reference prompt</button>${!isFront?`<button type="button" class="button secondary small" data-reference-plan="${slot.key}" ${approved?'':'disabled'}>Prepare front reference instructions</button><p data-reference-plan-status role="status">${approved?'Manual reference generation only. This does not create a FlowPilot scene job.':'Awaiting explicit front design approval.'}</p>`:''}${master.status!=='approved'&&!(isFront&&front)?`<label class="upload-button">Import ${escapeHTML(slot.label)}<input type="file" accept="image/png,image/jpeg,image/webp" data-master-upload="${slot.key}"></label>`:isFront&&front&&master.status!=='approved'?'<p>Original front is preserved. Create a revision proposal before importing a changed design.</p>':'<p>Locked approved reference</p>'}</details>`;
}
function renderMasterCard(master,data) {
  const imported=master.slots.filter(slot=>slot.asset).length,canLock=imported===9;
  return `<article class="panel" data-master="${escapeHTML(master.id)}"><h3 tabindex="-1">${escapeHTML(master.spec.name)} · ${escapeHTML(master.status)} · r${master.revision}</h3><p class="freshness">${escapeHTML(master.id)} · ${imported}/9 imported references · ${master.status==='approved'?'Master locked':'Master not locked'}</p>
    ${master.lineage?`<p>Revision of r${master.lineage.parentRevision} · original proposal and image preserved. Reason: ${escapeHTML(master.lineage.reason)}</p>`:''}${renderMasterFrontReview(master)}${master.lineage?renderCharacterReferencePanel(master):''}
    <details><summary>Character identity and continuity specification</summary><p>${escapeHTML(master.spec.design)}</p><p>Proportions: ${escapeHTML(master.spec.proportions)}<br>Wardrobe/features: ${escapeHTML(master.spec.wardrobe)}<br>Palette/light: ${escapeHTML(master.spec.palette)}<br>Historical variant: ${escapeHTML(master.spec.historicalVariant)}</p></details>
    ${renderMasterComparison(master,data.masters)}
    <details class="master-revision-proposal"><summary>Create revision proposal</summary><p>This creates an empty new revision. It keeps this exact original image, revision, provenance and feedback in place. No image is regenerated and the current video proof keeps its existing Master.</p><label>Revision reason<textarea data-revision-reason rows="2" minlength="10" maxlength="1500" placeholder="Describe the specific design changes to explore"></textarea></label><label><input type="checkbox" data-revision-confirmed>I want a separate revision proposal and will review its new image before approval.</label><button type="button" class="button secondary" data-create-master-revision ${master.assets.front?'':'disabled'}>Create new revision without overwriting original</button></details>
    <h4>Nine required reference slots</h4><p>Approve the front identity first, then use that exact file for the other eight views and expressions. Reference imports stay draft until the full personal review. No live generation starts from these controls.</p><div class="master-reference-grid">${master.slots.map(slot=>renderMasterSlot(master,slot)).join('')}</div>
    ${master.status!=='approved'?`<section class="master-lock-review"><h4>Full Character Master approval and lock</h4><p data-master-lock-status>${canLock?'All nine references are imported. Personally review every image and all six checks before approving and locking this exact design.':`Lock unavailable: ${9-imported} reference${9-imported===1?'':'s'} missing.`}</p>${visualChecks(data.checklists.master,'master-check')}<label><input type="checkbox" data-master-confirmed>I personally inspected all nine references and approve and lock this exact Character Master.</label><button type="button" class="button primary" data-review-master data-lock-ready="${canLock}" disabled>Approve & lock Character Master</button></section>`:'<p>Approved and immutable. Use these exact reference images in Flow scene generation.</p>'}
  </article>`;
}
async function refreshReviewedMaster(id,message) {
  await renderVisualStudio(true);
  const card=[...document.querySelectorAll('[data-master]')].find(item=>item.dataset.master===id);
  card?.querySelector('h3')?.focus({preventScroll:true});
  if(card) card.scrollIntoView({block:'start',behavior:'smooth'});
  showToast(message);
}
function visualStudioHasActiveControl(target) {
  const active=document.activeElement;
  return Boolean(active&&target.contains(active)&&active.matches('input,textarea,select,button,summary,a'));
}
async function renderVisualStudio(force=false) {
  const target=$('#visual-production-workspace'); if (!target) return;
  if(!force&&visualStudioHasActiveControl(target))return;
  const renderVersion=++visualStudioRenderVersion;
  try {
    const data=(await api('/api/visual-production')).result;
    await Promise.all(data.masters.filter(master=>master.lineage).map(async master=>{
      try {master.characterFlowpilot=(await api(`/api/flowpilot/local/masters/${encodeURIComponent(master.id)}/front/readiness`)).result;}
      catch(error){master.characterFlowpilot={error:error.message};}
    }));
    if(renderVersion!==visualStudioRenderVersion||(!force&&visualStudioHasActiveControl(target)))return;
    visualStudioState=data;
    target.innerHTML=`<article class="panel"><p class="callout">Review the actual front design first. Front approval records its identity for continuity; the full Character Master stays proposed until nine imported references and all personal checks are approved. Changed front designs use a separate revision. Reference preparation does not generate an image or spend credits.</p>
      <details><summary>New original Character Master proposal</summary><form data-new-character class="settings-form"><label>Name<input name="name" required maxlength="100"></label>${['design','proportions','wardrobe','palette','historicalVariant'].map(key=>`<label>${visualLabel(key)}<textarea name="${key}" required maxlength="1500"></textarea></label>`).join('')}<button type="submit" class="button secondary">Save proposal</button></form></details></article>
      ${data.masters.map(master=>renderMasterCard(master,data)).join('')}
      <article class="panel"><h3>45–60 second visual proof</h3><p>The current birch-connection topic and title are provisional. Preparing a proof does not approve an episode or consume provider credits.</p><label>Character Master<select id="proof-master">${data.masters.map(m=>`<option value="${m.id}">${escapeHTML(m.spec.name)} · ${m.status}</option>`).join('')}</select></label><button type="button" class="button secondary" data-create-visual-proof>Prepare current topic in the existing scene wizard</button>
      ${data.proofs.map(proof=>`<article class="memory-entry"><h3>${escapeHTML(proof.script.title)}</h3><p>${proof.scenes.length} distinct beats · ${Math.round(proof.scenes.reduce((sum,s)=>sum+s.duration,0))}s · ${proof.scenes.filter(s=>s.flowMetadata.sceneApproved).length} approved images</p><p>${escapeHTML(proof.proofBlockers[0]||'Ready for local assembly')}</p><button type="button" class="button primary" data-open-content="${proof.id}">Open Flow wizard, thumbnails & trace →</button></article>`).join('')}</article>`;
  } catch(error) {if(renderVersion===visualStudioRenderVersion&&(force||!visualStudioHasActiveControl(target)))target.textContent=error.message;}
}
// Called by the existing scene editor in app.js.
// eslint-disable-next-line no-unused-vars
function renderVisualProofExtras(item) {
  const proof=item.assets?.visualProof; if(!proof) return '';
  const checklists=item.checklists;
  return `<section class="panel visual-proof-extras" data-proof-id="${item.id}"><h3>Original visual proof · provisional topic</h3><p>Character Master: <a href="#visuals" data-go="visuals">${escapeHTML(item.master?.spec.name||proof.characterMasterId)} · ${escapeHTML(item.master?.status||'missing')}</a>. Attach its approved front, three-quarter and relevant expression references in Google Flow for each story image.</p>
    <p>${escapeHTML(proof.continuity)}</p><details><summary>Assembly blockers (${item.proofBlockers?.length||0})</summary><ul>${(item.proofBlockers||[]).map(b=>`<li>${escapeHTML(b)}</li>`).join('')}</ul></details>
    <details><summary>Topic, source and narration review</summary><p>No final episode/title approval is assumed. Write the exact spoken narration in every scene, then import its recording. Timing follows the actual recording plus a quarter-second tail; the sum must remain 45–60 seconds.</p>${proof.sourceUrls.map(url=>`<p><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Primary research ↗</a></p>`).join('')}<p>The maker, clothing and repair sequence are illustrative. The source compares two Königsaue tar artifacts with experimental references; its production-process interpretation does not identify a maker or a first discovery.</p>${visualChecks(checklists.editorial,'editorial-check')}<label><input type="checkbox" data-editorial-confirmed>I personally reviewed these exact narration beats, source boundaries and proposed topic.</label><button type="button" class="button secondary" data-proof-editorial>Record editorial approval</button><p>${proof.editorialApproval?'Reviewed '+escapeHTML(proof.editorialApproval.at):'Editorial approval pending'}</p></details>
    <details><summary>Approved observation → original decision → output trace</summary><p>Only inspected, creator-approved observations can enter this proof. Pending hypotheses have not been applied successfully. No image or rendered-frame claim exists until that actual stage.</p><div>${(item.candidateObservations||[]).map(observation=>`<article class="memory-entry"><label><input type="checkbox" data-proof-lesson="${escapeHTML(observation.id)}" ${proof.approvedLessonIds.includes(observation.id)?'checked':''} ${observation.status!=='approved'?'disabled':''}>${escapeHTML(observation.observation)} · ${escapeHTML(observation.status)}</label><p>Proposed principle: ${escapeHTML(observation.principle)}</p><p>Original proposal: ${escapeHTML(observation.originalDecision)}</p><a href="${escapeHTML(observation.sourceUrl)}" target="_blank" rel="noopener noreferrer">Inspected original source ↗</a><ul>${observation.moments.map(moment=>`<li><a href="${escapeHTML(observation.sourceUrl)}&t=${Math.floor(moment.seconds)}s" target="_blank" rel="noopener noreferrer">${moment.seconds}s</a> ${escapeHTML(moment.observation)}</li>`).join('')}</ul><p>${observation.status==='approved'?'Eligible to attach to the proposed physical-action / prop / return beats.':'Requires creator approval in Competitor desk. This is a pending hypothesis, not an applied output finding.'}</p></article>`).join('')}</div><button type="button" class="button secondary" data-proof-attach-lessons>Attach approved observations before artwork approval</button>${item.creativeTrace?.length?item.creativeTrace.map(trace=>`<article class="memory-entry"><a href="${escapeHTML(trace.sourceUrl)}" target="_blank">Inspected source ↗</a><p>${escapeHTML(trace.observation)}</p><p>Principle: ${escapeHTML(trace.principle)}</p><p>Original decision: ${escapeHTML(trace.originalDecision)}</p>${trace.scenes.map(scene=>`<details><summary>${escapeHTML(scene.sceneId)} · ${scene.approvedImage?'approved image':'stops before approved image'} · ${scene.renderedFrames.length} actual decoded frames</summary><p>${escapeHTML(scene.prompt)}</p></details>`).join('')}</article>`).join(''):'<p>No approved competitor observation is attached. Current storyboard choices are original editorial proposals; research approval remains pending.</p>'}</details>
    <details><summary>Three original thumbnail briefs & actual 160px previews</summary><div class="thumbnail-proof-grid">${proof.thumbnails.map(brief=>`<article class="memory-entry" data-thumbnail-brief="${brief.id}"><h4>${escapeHTML(brief.label)}</h4>${['question','composition','characterProps','contrast','background','palette','text','complementarity'].map(key=>`<p><b>${visualLabel(key)}:</b> ${escapeHTML(brief[key])}</p>`).join('')}<textarea readonly rows="4">${escapeHTML(brief.flowPrompt)}</textarea><button type="button" class="button secondary small" data-copy-visual>Copy thumbnail prompt</button><label class="upload-button">Import original thumbnail<input type="file" accept="image/png,image/jpeg,image/webp" data-thumbnail-upload></label>${brief.asset?`<img class="thumbnail-160" width="160" height="90" src="/api/visual-production/proofs/${item.id}/thumbnails/${brief.id}?v=${brief.asset.sha256}" alt="Actual 160px thumbnail preview"><p>Actual 160 × 90 preview · ${escapeHTML(brief.status)}</p>${visualChecks(checklists.thumbnail,'thumbnail-check')}<label><input type="checkbox" data-thumbnail-confirmed>I inspected the actual preview at 160px.</label><button type="button" class="button secondary" data-select-proof-thumbnail>Select reviewed thumbnail</button>`:'<p>Artwork required. No 160px visual result has been inspected.</p>'}</article>`).join('')}</div></details>
    ${proof.outputQC?`<details><summary>Actual decoded output · manual quality review required</summary><p>${proof.outputQC.width} × ${proof.outputQC.height} · ${proof.outputQC.fps}fps · ${proof.outputQC.duration}s · peak ${proof.outputQC.peakDb}dB · ${proof.outputQC.technicalOnly?'TECHNICAL ONLY offline voice':'creator narration'} · ${proof.outputQC.clippingRisk?'clipping risk flagged':'no peak-level clipping flag; listening still required'}</p><div class="decoded-proof-frames">${proof.outputQC.frames.map((frame,index)=>`<figure><img src="/api/visual-production/proofs/${item.id}/frames/${index}" alt="Decoded actual output at ${frame.seconds.toFixed(2)}s"><figcaption>${frame.seconds.toFixed(2)}s</figcaption></figure>`).join('')}</div>${visualChecks(checklists.output,'output-check')}<label><input type="checkbox" data-output-confirmed>I watched/listened to the whole actual render and inspected these decoded timeline frames.</label><button type="button" class="button secondary" data-proof-output-review>Record final visual/audio review</button></details>`:'<p>Actual MP4 and decoded output QC are awaiting approved artwork and narration. No canonical video quality has been claimed.</p>'}</section>`;
}
// eslint-disable-next-line no-unused-vars
function renderProofSceneQC(item,scene) {
  if(!item.assets?.visualProof) return renderFlowpilotQC(scene);
  return `<div class="proof-scene-qc"><p><b>Visual requirement:</b> ${escapeHTML(visualLabel(scene.flowMetadata.requirement))} · motion ${escapeHTML(visualLabel(scene.flowMetadata.motion))}</p><p><b>Evidence boundary:</b> ${escapeHTML(scene.flowMetadata.reconstructionNote)}</p>${scene.flowMetadata.duplicateFlags?.length?'<p class="danger-text">Similarity/duplicate flag: compare this scene with the other imported images. Exact duplicates cannot be approved.</p>':''}${visualChecks(item.checklists.visual,'visual-check')}<label>Continuity / similarity review note<textarea data-continuity-note maxlength="1500">${escapeHTML(scene.flowMetadata.visualQC?.continuityNote||'')}</textarea></label><label><input type="checkbox" data-visual-confirmed>I personally inspected this exact image against all 14 checks and the approved Character Master.</label><label class="upload-button">Import exact spoken narration for this scene<input type="file" data-proof-audio accept="audio/*"></label><p>No paid narration call is needed. Imported narration resets scene QC because the actual cut duration changes.</p></div>`;
}
async function uploadVisual(url,file,technicalOnly=false) {
  if(!confirm('Confirm you own or have permission to use this original asset.')) return false;
  await api(url,{method:'PUT',body:file,headers:{'Content-Type':file.type||'application/octet-stream','x-rights-confirmed':'true','x-technical-only':String(technicalOnly)}}); return true;
}
document.addEventListener('submit',async event=>{
  if(!event.target.matches('[data-new-character]')) return; event.preventDefault();
  try {await api('/api/visual-production/masters',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(event.target)))}); await renderVisualStudio(true);} catch(error){showToast(error.message,'error');}
});
document.addEventListener('click',async event=>{
  if (event.target.closest('.visual-proof-extras [data-go="visuals"]')) $('#content-dialog').close();
  const button=event.target.closest('[data-copy-visual],[data-review-master],[data-front-action],[data-create-master-revision],[data-reference-plan],[data-create-visual-proof],[data-proof-editorial],[data-proof-attach-lessons],[data-select-proof-thumbnail],[data-proof-output-review]'); if(!button) return;
  button.disabled=true;
  try {
    if(button.hasAttribute('data-copy-visual')) {
      let text=button.parentElement.querySelector('textarea').value;
      if(button.dataset.masterReference && button.dataset.masterReference!=='front') {
        const card=button.closest('[data-master]'),plan=(await api(`/api/visual-production/masters/${encodeURIComponent(card.dataset.master)}/reference-plan/${encodeURIComponent(button.dataset.masterReference)}`)).result;
        if(!plan.ready) {blockDerivedReferenceControls(card,plan.blockedReasons.join(' '));throw new Error(plan.blockedReasons.join(' '));}
        text=plan.prompt;
      }
      await navigator.clipboard.writeText(text); showToast('Prompt copied. Attach the required actual reference images in Flow.');return;
    }
    if(button.hasAttribute('data-front-action')||button.hasAttribute('data-create-master-revision')||button.hasAttribute('data-reference-plan')) {
      const card=button.closest('[data-master]'),master=visualStudioState.masters.find(item=>item.id===card.dataset.master),base=`/api/visual-production/masters/${encodeURIComponent(master.id)}`;
      if(button.hasAttribute('data-reference-plan')) {
        const plan=(await api(`${base}/reference-plan/${encodeURIComponent(button.dataset.referencePlan)}`)).result,status=button.parentElement.querySelector('[data-reference-plan-status]');
        status.textContent=plan.ready?`Approved front reference ready: ${plan.reference.width} × ${plan.reference.height}. Attach the saved exact front file in Flow; change only this pose. SHA-256 ${plan.reference.sha256}. No job created or submitted.`:plan.blockedReasons.join(' ');
        if(!plan.ready) blockDerivedReferenceControls(card,plan.blockedReasons.join(' '));
        return;
      }
      const bound={frontSha256:master.assets.front?.sha256,revision:master.revision};
      if(button.hasAttribute('data-create-master-revision')) {
        const reason=card.querySelector('[data-revision-reason]').value.trim(),confirmed=card.querySelector('[data-revision-confirmed]').checked;
        if(reason.length<10) throw new Error('Describe the specific revision in at least 10 characters.');
        if(!confirmed) throw new Error('Confirm that you want a separate proposal preserving this original.');
        const result=(await api(`${base}/revisions`,{method:'POST',body:JSON.stringify({...bound,reason,confirmed})})).result;
        await refreshReviewedMaster(result.id,'New empty revision created. Original image and review preserved; no generation started.');return;
      }
      const action=button.dataset.frontAction,feedback=card.querySelector('[data-front-feedback]').value.trim(),confirmed=card.querySelector('[data-front-confirmed]').checked;
      if(!confirmed) throw new Error('Personally inspect the front image and confirm your review or feedback first.');
      if(action==='request_revision'&&feedback.length<10) throw new Error('Describe the requested revision in at least 10 characters.');
      if(action==='feedback'&&feedback.length<10) throw new Error('Write your creator feedback in at least 10 characters before saving.');
      await api(`${base}/design-review`,{method:'POST',body:JSON.stringify({...bound,action,feedback,confirmed})});
      await refreshReviewedMaster(master.id,action==='approve'?'Front design approved for continuity. Full Master remains proposed until all nine references are reviewed.':action==='request_revision'?'Revision requested and feedback saved. The original image is preserved.':'Creator feedback recorded; approval status unchanged.');return;
    }
    if(button.hasAttribute('data-review-master')) {const card=button.closest('[data-master]'),master=visualStudioState.masters.find(item=>item.id===card.dataset.master);await api(`/api/visual-production/masters/${card.dataset.master}/review`,{method:'POST',body:JSON.stringify({checks:checkedVisual(card,'master-check'),confirmed:card.querySelector('[data-master-confirmed]').checked,reviewReferenceHash:master.reviewReferenceHash})});await renderVisualStudio(true);return;}
    if(button.hasAttribute('data-create-visual-proof')) {const candidate=ui.state.intelligence.recommendations.find(item=>item.key==='birch_problem');const result=(await api('/api/visual-production/proofs',{method:'POST',body:JSON.stringify({candidateId:candidate?.id,masterId:$('#proof-master').value})})).result;await renderVisualStudio(true);await openContent(result.id);return;}
    const panel=button.closest('[data-proof-id]'), id=panel.dataset.proofId, base=`/api/visual-production/proofs/${id}`; let endpoint,body;
    if(button.hasAttribute('data-proof-editorial')) {endpoint='/editorial-review';body={checks:checkedVisual(panel,'editorial-check'),confirmed:panel.querySelector('[data-editorial-confirmed]').checked};}
    if(button.hasAttribute('data-proof-attach-lessons')) {endpoint='/lessons';body={lessonIds:[...panel.querySelectorAll('[data-proof-lesson]:checked')].map(input=>input.dataset.proofLesson)};}
    if(button.hasAttribute('data-select-proof-thumbnail')) {const card=button.closest('[data-thumbnail-brief]');endpoint=`/thumbnails/${card.dataset.thumbnailBrief}/select`;body={checks:checkedVisual(card,'thumbnail-check'),confirmed:card.querySelector('[data-thumbnail-confirmed]').checked};}
    if(button.hasAttribute('data-proof-output-review')) {endpoint='/output-review';body={checks:checkedVisual(panel,'output-check'),confirmed:panel.querySelector('[data-output-confirmed]').checked};}
    await api(base+endpoint,{method:'POST',body:JSON.stringify(body)});await refreshContentDialog(id,'Creator review saved.');
  } catch(error){
    const card=button.closest('[data-master]');
    if(card&&button.hasAttribute('data-review-master')) {button.dataset.lockReady='false';card.querySelector('[data-master-lock-status]').textContent='Approval was refused. Refresh and review the current intact references before trying again.';}
    if(card&&(button.hasAttribute('data-reference-plan')||(button.dataset.masterReference&&button.dataset.masterReference!=='front'))) blockDerivedReferenceControls(card,'Reference preparation was refused. Refresh and review the current front approval and file.');
    showToast(error.message,'error');
  } finally {if(button.isConnected) button.disabled=button.dataset.referenceBlocked==='true'||(button.hasAttribute('data-review-master')&&!masterLockReady(button.closest('[data-master]')));}
});
document.addEventListener('change',async event=>{
  const input=event.target;
  if(input.matches('[data-master-check],[data-master-confirmed]')) {
    const card=input.closest('[data-master]'),button=card.querySelector('[data-review-master]');
    if(button) button.disabled=!masterLockReady(card);
  }
  const file=input.files?.[0]; if(!file || !input.matches('[data-master-upload],[data-thumbnail-upload],[data-proof-audio]')) return;
  try {
    if(input.hasAttribute('data-master-upload')) {const card=input.closest('[data-master]');if(await uploadVisual(`/api/visual-production/masters/${card.dataset.master}/assets/${input.dataset.masterUpload}`,file)) await renderVisualStudio(true);return;}
    const id=$('#content-review-form').dataset.productionId;
    if(input.hasAttribute('data-thumbnail-upload')) {const card=input.closest('[data-thumbnail-brief]');if(await uploadVisual(`/api/visual-production/proofs/${id}/thumbnails/${card.dataset.thumbnailBrief}`,file)) await refreshContentDialog(id,'Thumbnail imported. Inspect the actual 160px preview before selecting.');}
    if(input.hasAttribute('data-proof-audio')) {const card=input.closest('[data-scene-card]'), technical=confirm('Is this an offline technical-test voice? OK labels it TECHNICAL ONLY; Cancel means a creator-approved recording.');if(await uploadVisual(`/api/visual-production/proofs/${id}/scenes/${card.dataset.sceneCard}/audio-import`,file,technical)) await refreshContentDialog(id,'Narration decoded; scene duration aligned. Review artwork again at the new cut length.');}
  } catch(error){showToast(error.message,'error');}
});
