/* global $, ui, escapeHTML, api, showToast, refreshDashboard, renderCompetitorResearch, openApprovedResearchReference, renderStoryboardPreview */
/* exported renderIntelligence */
const intelligenceLabels = {
  METADATA_INSPECTED: 'Metadata inspected', THUMBNAIL_INSPECTED: 'Thumbnail inspected',
  FULL_VIDEO_REVIEWED: 'Full video reviewed', CREATIVE_LESSON_SAVED: 'Creative lesson saved',
  THUMBNAIL_VISUALLY_INSPECTED: 'Thumbnail visually inspected', VIDEO_VISUALLY_REVIEWED: 'Video sample visually reviewed', AUDIO_NARRATION_REVIEWED: 'Audio narration reviewed', SCRIPT_STRUCTURE_REVIEWED: 'Caption structure sample reviewed', CREATIVE_LESSON_VERIFIED: 'Observation verified against inspected material',
  direct_psychology: 'Direct psychology', human_history_evolution: 'Human history & evolution', archaeology_science: 'Archaeology / science explainer', adjacent_visual: 'Adjacent illustrated storytelling', CREATOR_NOTE: 'Creator note only'
};
const referenceCategoryOptions = selected => ['direct_psychology', 'human_history_evolution', 'archaeology_science', 'adjacent_visual'].map(value => `<option value="${value}" ${value === selected ? 'selected' : ''}>${intelligenceLabels[value]}</option>`).join('');
const intelDate = value => {
  if (!value) return 'Not retrieved';
  if (/^\d{4}$/.test(value)) return value;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid source date';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    ...(dateOnly ? { timeZone: 'UTC' } : { timeZone: ui.state?.profile?.timezone || 'UTC', hour: 'numeric', minute: '2-digit' })
  }).format(date);
};
const intelText = value => escapeHTML(value || 'Unavailable');

function renderChannelEvidence(channel = {}) {
  const videos = channel.videos || [];
  const published = videos.filter(item => item.publicationStatus === 'public_published');
  $('#refresh-channel-evidence').disabled = !channel.channelId;
  $('#channel-evidence').innerHTML = channel.channelId ? `
    <p><b>Local creator identity: ${intelText(ui.state?.profile?.channel_name)}</b> · ${intelText(ui.state?.profile?.editorialMetadata?.identityBinding?.status || 'Historical profile')}</p>
    <p>Saved public name: <b>${intelText(channel.title || 'Creator-provided historical channel')}</b> · ${channel.identityVerified ? 'Public identity verified at retrieval' : 'Historical identity awaiting verification'}</p>
    <p class="freshness"><a href="https://www.youtube.com/channel/${escapeHTML(channel.channelId)}" target="_blank" rel="noopener noreferrer">${intelText(channel.channelId)}</a> · retrieved ${intelDate(channel.retrievedAt)}</p>
    <p>${published.length} currently verified public published videos in this coverage · ${ui.state?.pipeline?.length || 0} local production record(s), counted separately.</p>
    <p class="callout">${intelText(channel.inventoryCoverage || 'Historical creator references only.')}<br>Official impressions, CTR and retention: unavailable. Public view counters below are separate from authorized Analytics measurements.</p>
    ${channel.lastError ? `<p class="inline-error">Last refresh failed; saved evidence may be stale. ${intelText(channel.lastError)}</p>` : ''}
    <div class="channel-inventory"><table><thead><tr><th>Published subject / source</th><th>Publication</th><th>Public views</th><th>Verification</th></tr></thead><tbody>${videos.map(item => `<tr><td><a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${intelText(item.title || item.videoId)}</a></td><td>${intelDate(item.publishedAt)}</td><td>${item.publicViews === null || item.publicViews === undefined ? 'Unavailable' : Number(item.publicViews).toLocaleString()}</td><td>${intelText(item.publicationStatus)}<small>Retrieved ${intelDate(item.retrievedAt)}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No public channel context saved. Creator-provided IDs must be onboarded and verified before they are treated as current published evidence.</p>';
}

function evidenceHTML(sources = []) {
  return sources.map(source => `<li>${source.url ? `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${intelText(source.title)}</a>` : intelText(source.title)}
    <small>${intelText(source.sourceType)} · ${source.revision ? `revision ${Number(source.revision)} · ` : ''}retrieved ${intelDate(source.retrievedAt)}${source.publishedAt ? ` · published ${intelDate(source.publishedAt)}` : ''}${source.basis ? ` · ${intelText(intelligenceLabels[source.basis])}` : ''}</small>
    ${source.inspectionMethod ? `<p>Inspection: ${intelText(source.inspectionMethod)}</p>` : ''}${source.boundedFinding ? `<p>Bounded finding: ${intelText(source.boundedFinding)}</p>` : ''}
    ${source.finding ? `<p>Observation: ${intelText(source.finding)}</p><p>Possible application: ${intelText(source.application)}</p>` : ''}</li>`).join('');
}

window.renderIntelligence = function renderIntelligence(data) {
  if (!data) {
    $('#home-recommendations').innerHTML = '<p class="empty">Channel intelligence unavailable. Refresh to retry.</p>';
    return;
  }
  $('#profile-revision').textContent = `Creator profile · revision ${data.profile.revision} · ${data.profile.language}. Preferences are separate from measured audience results.`;
  $('#channel-editorial-label').textContent = `${data.profile.channel_name} · EDITORIAL INTELLIGENCE`;
  $('#profile-identity-status').textContent = `${data.profile.editorialMetadata?.identityBinding?.status || 'Historical profile; identity binding unspecified'} · weekly cadence is a creator target. Historical public metadata keeps its original name and retrieval time. Learning compares matching pillar/format/era cohorts.`;
  renderChannelEvidence(data.channel);
  const snapshot = JSON.stringify(data.recommendations);
  if ($('#home-recommendations').dataset.snapshot !== snapshot) {
  $('#home-recommendations').innerHTML = data.recommendations.length ? data.recommendations.map((item, index) => `
    <article class="recommendation-card" data-recommendation-card="${escapeHTML(item.id)}">
      <div class="recommendation-number">STORY 0${index + 1} <span>${intelText(item.topic)}</span></div>
      <p class="provisional-label">${intelText(item.label)}</p>
      <p class="freshness">${(item.pillars || []).map(id => intelText(data.taxonomy?.find(pillar => pillar.id === id)?.label || id)).join(' + ')} · ${intelText(item.narrativeMode || 'fictional_everyday')}</p>
      ${item.strongestProvisional ? '<p class="editorial-pick">Provisional strongest · editorial choice, no performance forecast</p>' : ''}
      <h3>${intelText(item.title)}</h3><p class="audience-question">${intelText(item.audienceProblem)}</p>
      <div class="story-field"><b>Why it fits</b><p>${intelText(item.fit)}</p></div>
      <div class="story-field"><b>Story premise</b><p>${intelText(item.premise)}</p></div>
      <div class="story-hook"><b>Opening hook</b><p>“${intelText(item.hook)}”</p></div>
      <details><summary>Conflict, scenes & evidence</summary>
        <div class="story-field"><b>Character conflict</b><p>${intelText(item.conflict)}</p></div>
        <div class="story-field"><b>Consequence & payoff</b><p>${intelText(item.payoff)}</p></div>
        <b>Possible visual scenes</b><ol>${item.scenes.map(scene => `<li>${intelText(scene)}</li>`).join('')}</ol>
        <div class="story-field"><b>Thumbnail & title direction</b><p>${intelText(item.packaging)}</p></div>
        <b>Actual evidence</b><ul class="evidence-list">${evidenceHTML(item.evidence)}</ul>
        ${item.reconstruction ? `<b>Evidence & reconstruction boundaries</b>${Object.entries(item.reconstruction).map(([tier, entries]) => `<p><b>${intelText(tier.replaceAll('_',' '))}</b></p><ul>${entries.map(entry => `<li>${intelText(entry)}</li>`).join('')}</ul>`).join('')}` : ''}
        <b>Selection reasoning</b><ul>${(item.selectionReasons || []).map(value => `<li>${intelText(value)}</li>`).join('')}</ul>
        ${(item.exclusions || []).length ? `<p class="freshness">Excluded repeated mechanisms: ${item.exclusions.map(value => intelText(value.theme)).join(', ')}.</p>` : ''}
        <b>Missing evidence & uncertainty</b><ul>${item.uncertainty.map(value => `<li>${intelText(value)}</li>`).join('')}</ul>
      </details>
      <p class="freshness">Creator brief: ${intelDate(item.freshness.profileRecordedAt)} · ${item.learningIds.length} relevant saved lesson(s). Live demand not retrieved.</p>
      <button class="button secondary full" data-review-recommendation="${escapeHTML(item.id)}">${item.status === 'reviewed' ? 'Revisit creator review' : 'Select / Review story'} →</button>
      ${item.strongestProvisional ? `<button class="text-button full" data-planning-preview="${escapeHTML(item.id)}">Inspect opening concept & learning trace</button>` : ''}
    </article>`).join('') : '<p class="empty">No suitable story candidates for the current editorial direction and blocked topics. Update your creator profile to provide useful topic context.</p>';
  $('#home-recommendations').dataset.snapshot = snapshot;
  }
  const coverage = data.coverage;
  $('#research-coverage').innerHTML = [
    ['Active references', coverage.tracked], ['Metadata inspected', coverage.METADATA_INSPECTED],
    ['Thumbnail inspected', coverage.THUMBNAIL_INSPECTED], ['Full video reviewed', coverage.FULL_VIDEO_REVIEWED], ['Lessons saved', data.memory.length]
  ].map(([label, count]) => `<article class="coverage-stat"><strong>${count}</strong><span>${label}</span></article>`).join('');
  renderReferences(data.references);
  $('#creative-memory').innerHTML = data.memory.length ? data.memory.map(item => `
    <article class="memory-entry"><span class="provisional-label">${item.evidence.observer === 'assistant' ? 'Assistant metadata observation · creator approval pending' : 'Creator observation'} · ${intelText(intelligenceLabels[item.evidence.basis])}</span><h3>${intelText(item.title)}</h3>
    <p><b>Original application:</b> ${intelText(item.rationale)}</p><p><b>Topic:</b> ${intelText(item.evidence.topic)}</p>${item.evidence.strategyVersion ? `<p class="freshness">Editorial era: ${intelText(item.evidence.strategyVersion)} · profile revision ${Number(item.evidence.profileRevision)} · ${(item.evidence.contentPillars || []).map(intelText).join(' + ')}</p>` : ''}
    <p><b>Uncertainty:</b> ${intelText(item.evidence.uncertainty)}</p><p class="freshness"><a href="${escapeHTML(item.evidence.sourceUrl)}" target="_blank" rel="noopener noreferrer">${intelText(item.evidence.sourceTitle)}</a> · reference revision ${Number(item.evidence.referenceRevision)} · observed ${intelDate(item.evidence.observedAt)}</p></article>`).join('') : '<div class="empty">No creative lessons yet. Add a reference, inspect it honestly, then save a specific observation and an original application.</div>';
  renderCompetitorResearch(data);
};

function renderReferences(references = ui.state?.intelligence?.references || []) {
  const filter = $('#reference-filter').value;
  const visible = references.filter(item => filter === 'all' || item.archived === (filter === 'archived'));
  $('#reference-list').innerHTML = visible.length ? visible.map(item => `
    <article class="reference-card">
      <p class="provisional-label">${intelText(intelligenceLabels[item.category])} · ${item.kind}${item.archived ? ' · archived' : ''}</p>
      ${item.kind === 'channel' ? `<p class="freshness">${item.metadata.identityVerified ? 'Public channel identity resolved' : 'Identity unresolved'} · ${item.metadata.creatorConfirmation?.confirmed ? 'Creator reference confirmed' : 'Creator confirmation pending'}</p>` : ''}
      <h3>${intelText(item.metadata.title || item.external_id)}</h3>
      <p>${intelText(item.notes || 'No notes saved.')}</p>
      <div class="inspection-badges">${Object.keys(intelligenceLabels).filter(key => item.reviewStates[key]).map(key => `<span>${intelligenceLabels[key]}</span>`).join('') || '<span>Not inspected</span>'}</div>
      <p class="freshness">Updated ${intelDate(item.updated_at)}<br>Metadata ${intelDate(item.metadata.retrievedAt)}</p>
      ${item.last_error ? `<p class="inline-error">${intelText(item.last_error)}</p>` : ''}
      <div class="form-actions"><button class="button secondary" data-open-reference="${escapeHTML(item.id)}">Inspect / Edit</button><button class="text-button" data-archive-reference="${escapeHTML(item.id)}" data-archived="${item.archived}">${item.archived ? 'Restore' : 'Archive'}</button></div>
    </article>`).join('') : `<div class="empty">No ${filter === 'archived' ? 'archived' : 'tracked'} references. Add a validated YouTube channel or video URL. Historical channel names are not added as verified competitors.</div>`;
}

function addReferenceDialog() {
  $('#reference-detail').innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">PUBLIC YOUTUBE REFERENCES</p><h2>Add competitor / video</h2></div><button class="close-button" data-close aria-label="Close">×</button></div>
    <form id="add-reference-form" class="settings-form"><label><span>YouTube channel URL, channel ID or video URL</span><input name="url" required maxlength="500" placeholder="https://www.youtube.com/@channel or https://youtu.be/…"></label>
    <label><span>Category</span><select name="category">${referenceCategoryOptions('direct_psychology')}</select></label>
    <label><span>Useful notes</span><textarea name="notes" maxlength="4000" rows="3" placeholder="What makes this reference useful to our channel?"></textarea></label>
    <p class="callout">Adding a URL saves a reference. Fetch public metadata separately, then record the inspection you actually performed.</p><p class="inline-error" data-form-error role="alert"></p>
    <button type="submit" class="button primary">Save reference</button></form>`;
  $('#reference-dialog').showModal();
}

async function openReference(id) {
  const result = await api('/api/intelligence');
  const item = result.result.references.find(reference => reference.id === id);
  if (!item) throw new Error('Reference not found. Refresh to reload.');
  const metadata = item.metadata;
  if (metadata.generationId) return openApprovedResearchReference(item);
  $('#reference-detail').innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">${intelText(item.kind)} REFERENCE · REVISION ${item.revision}</p><h2>${intelText(metadata.title || item.external_id)}</h2></div><button class="close-button" data-close aria-label="Close">×</button></div>
    <a href="${escapeHTML(item.canonical_url)}" target="_blank" rel="noopener noreferrer">Open original YouTube ${item.kind} ↗</a>
    <p class="freshness">Saved ${intelDate(item.created_at)} · last updated ${intelDate(item.updated_at)} · metadata retrieved ${intelDate(metadata.retrievedAt)}</p>
    ${item.last_error ? `<p class="inline-error">${intelText(item.last_error)}</p>` : ''}
    <div class="reference-metadata">${metadata.thumbnailUrl ? `<div><img class="reference-thumbnail" src="${escapeHTML(metadata.thumbnailUrl)}" referrerpolicy="no-referrer" alt="Public thumbnail for ${escapeHTML(metadata.title)}"><p class="empty hidden" data-thumbnail-unavailable>Thumbnail unavailable in this browser. Open the original YouTube page to inspect it.</p></div>` : '<p class="empty">No public thumbnail retrieved.</p>'}
      <div><h3>Available public metadata</h3><p><b>Title:</b> ${intelText(metadata.title)}</p><p><b>Creator:</b> ${intelText(metadata.author)}</p><p><b>Description:</b> ${intelText(metadata.description)}</p><p><b>Channel identity:</b> ${metadata.identityVerified ? intelText(metadata.verifiedChannelId) : 'Not independently resolved'}</p><p>Public statistics: unavailable. Private analytics: unavailable.</p>${(metadata.unavailable || []).map(value => `<p class="freshness">${intelText(value)}</p>`).join('')}</div></div>
    <button class="button secondary" data-refresh-reference="${escapeHTML(id)}" ${item.archived ? 'disabled' : ''}>Fetch public metadata</button>
    ${item.kind === 'channel' && metadata.identityVerified ? `<button class="button secondary" data-reference-feed="${escapeHTML(id)}">Refresh recent public uploads</button><details><summary>Public upload evidence · ${(metadata.recentVideos || []).length} recent entries</summary><p class="freshness">${intelText(metadata.feedCoverage)}</p><ul>${(metadata.recentVideos || []).map(video => `<li><a href="https://www.youtube.com/watch?v=${escapeHTML(video.videoId)}" target="_blank" rel="noopener noreferrer">${intelText(video.title)}</a><small> · ${intelDate(video.publishedAt)}</small></li>`).join('')}</ul></details>` : ''}
    <div class="inspection-timeline">${['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED', 'CREATIVE_LESSON_SAVED'].map(state => `<p><b>${intelligenceLabels[state]}</b><span>${item.reviewStates[state] ? intelDate(item.reviewStates[state].at) : 'Not recorded'}</span>${item.reviewStates[state]?.note ? `<small>${intelText(item.reviewStates[state].note)}</small>` : ''}</p>`).join('')}</div>
    <form class="settings-form reference-subform" data-edit-reference="${escapeHTML(id)}"><h3>Reference notes & category</h3><label><span>Category</span><select name="category">${referenceCategoryOptions(item.category)}</select></label><label><span>Notes</span><textarea name="notes" maxlength="4000" rows="3">${escapeHTML(item.notes)}</textarea></label><p data-form-error class="inline-error" role="alert"></p><button class="button secondary">Save notes & category</button></form>
    ${item.archived ? '<p class="callout">Archived reference. Restore it from the list to record new inspections or lessons.</p>' : `
    <form class="settings-form reference-subform" data-record-review="${escapeHTML(id)}"><h3>Record your actual inspection</h3>
      <label><span>Inspection</span><select name="state"><option value="THUMBNAIL_INSPECTED">Thumbnail inspected</option>${item.kind === 'video' ? '<option value="FULL_VIDEO_REVIEWED">Full video reviewed</option>' : ''}</select></label>
      <label><span>What did you inspect?</span><textarea name="note" required maxlength="4000" rows="2"></textarea></label>
      <label class="confirmation-label"><input name="confirmed" type="checkbox" required> I personally completed the selected inspection.</label><p data-form-error class="inline-error" role="alert"></p><button class="button secondary">Record inspection</button></form>
    <form class="settings-form reference-subform" data-save-lesson="${escapeHTML(id)}"><h3>Save a reusable creative lesson</h3>
      <label><span>Observation basis</span><select name="basis"><option value="CREATOR_NOTE">Creator note only</option>${['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED'].filter(key => item.reviewStates[key]).map(key => `<option value="${key}">${intelligenceLabels[key]}</option>`).join('')}</select></label>
      <label><span>Relevant topic</span><input name="topic" required maxlength="200" placeholder="e.g. Ice Age clothing, human adaptation or cognitive bias"></label>
      <label><span>Specific creative finding</span><textarea name="finding" required maxlength="2000" rows="2"></textarea></label>
      <label><span>Original application for our stories</span><textarea name="application" required maxlength="2000" rows="2"></textarea></label>
      <label><span>Uncertainty / what is still unknown</span><textarea name="uncertainty" required maxlength="1000" rows="2"></textarea></label>
      <details><summary>Optional concrete story decision</summary><p>Use a specific, original action and consequence. Metadata observations remain hypotheses, not footage or audience results.</p>
      <label><span>Target story</span><select name="targetTheme"><option value="">No structured change</option>${(ui.state?.intelligence?.storyThemes || []).map(theme => `<option value="${escapeHTML(theme.key)}">${intelText(theme.title)}</option>`).join('')}</select></label>
      ${[['openingAction','Visible opening action'],['immediateConsequence','Immediate consequence'],['hook','Opening curiosity'],['visualBeat','First visual beat'],['rationale','Why the evidence supports this proposed transfer']].map(([name,label]) => `<label><span>${label}</span><textarea name="${name}" maxlength="1000" rows="2"></textarea></label>`).join('')}</details>
      <p data-form-error class="inline-error" role="alert"></p><button class="button primary">Save creative lesson</button></form>`}`;
  if (item.kind === 'channel') {
    const label = document.createElement('label'); label.className = 'confirmation-label';
    label.innerHTML = `<input name="creatorConfirmed" type="checkbox" ${metadata.creatorConfirmation?.confirmed ? 'checked' : ''}> I confirm this is the intended creator reference (separate from watching its videos).`;
    $('#reference-detail [data-edit-reference]').insertBefore(label, $('#reference-detail [data-edit-reference] button'));
  }
  if (!$('#reference-dialog').open) $('#reference-dialog').showModal();
}

async function openRecommendation(id) {
  const { result: item } = await api(`/api/recommendations/${encodeURIComponent(id)}/review`);
  $('#content-detail').innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">CREATOR REVIEW · TOPIC PLANNING</p><h2>${intelText(item.title)}</h2></div><button class="close-button" data-close aria-label="Close">×</button></div>
    <p class="callout">${intelText(item.label)}. This review saves planning context only. Production and publication remain unauthorized.</p>
    <div class="topic-review-grid"><div><h3>Story & viewer</h3><p>${intelText(item.audienceProblem)}</p><p>${intelText(item.fit)}</p><h3>Premise</h3><p>${intelText(item.premise)}</p><h3>Opening hook</h3><p>${intelText(item.hook)}</p><h3>Conflict → consequence → payoff</h3><p>${intelText(item.conflict)}</p><p>${intelText(item.payoff)}</p></div>
    <div><h3>Possible visual scenes</h3><ol>${item.scenes.map(scene => `<li>${intelText(scene)}</li>`).join('')}</ol><h3>Thumbnail & title direction</h3><p>${intelText(item.packaging)}</p></div></div>
    <h3>Evidence & provenance</h3><ul class="evidence-list">${evidenceHTML(item.evidence)}</ul><p class="freshness">Profile revision ${item.profileRevision} · creator brief ${intelDate(item.freshness.profileRecordedAt)}</p>
    <h3>Missing evidence & uncertainty</h3><ul>${item.uncertainty.map(value => `<li>${intelText(value)}</li>`).join('')}</ul>
    <h3>Why this story was selected</h3><ul>${(item.selectionReasons || []).map(value => `<li>${intelText(value)}</li>`).join('')}</ul>
    ${item.storyDecision?.appliedLessons?.length ? `<h3>Concrete learning change</h3><p><b>Before:</b> ${intelText(item.storyDecision.before.openingAction)}</p><p><b>Proposed opening action:</b> ${intelText(item.storyDecision.openingAction)}</p><p><b>Consequence:</b> ${intelText(item.storyDecision.immediateConsequence)}</p><button class="button secondary" data-planning-preview="${escapeHTML(id)}">Inspect saved script-request preview</button>` : ''}
    <h3>Narrative mode & evidence boundaries</h3><p>${intelText(item.narrativeMode)} · original stickman visual direction. The 80–90% main-story screen-time goal is flexible, not an image quota.</p>${item.reconstruction ? Object.entries(item.reconstruction).map(([tier, entries]) => `<h4>${intelText(tier.replaceAll('_',' '))}</h4><ul>${entries.map(entry => `<li>${intelText(entry)}</li>`).join('')}</ul>`).join('') : '<p>The characters and everyday situation are fictional illustrations; factual explanations still need research.</p>'}
    <form class="settings-form reference-subform" data-topic-review="${escapeHTML(id)}"><label><span>Creator feedback</span><select name="decision"><option value="explore">Explore this story</option><option value="defer">Defer for now</option><option value="too_similar">Too similar to covered subjects</option><option value="reject">Reject this mechanism</option></select></label><label><span>Creator review notes / changes for script planning</span><textarea name="note" maxlength="4000" rows="3">${escapeHTML(item.creatorReview?.note || '')}</textarea></label><p class="inline-error" data-form-error role="alert"></p><button class="button primary">Save planning review</button></form>`;
  if (item.creatorReview?.decision) $('#content-detail [name="decision"]').value = item.creatorReview.decision;
  if (!$('#content-dialog').open) $('#content-dialog').showModal();
}

async function openPlanningPreview(id) {
  const { result: preview } = await api(`/api/recommendations/${encodeURIComponent(id)}/planning-preview`, { method: 'POST', body: '{}' });
  const plan = preview.scriptRequest.storyPlan;
  $('#content-detail').innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">SAVED PLANNING PREVIEW · NO MODEL CALL</p><h2>Opening concept for creator review</h2></div><button class="close-button" data-close aria-label="Close">×</button></div><p class="callout">No script, narration or video was generated. Creator approval and production authorization remain false.</p><h3>${intelText(preview.scriptRequest.topic)}</h3><p class="opening-concept">${intelText(preview.openingConcept)}</p><h3>Opening curiosity</h3><p>${intelText(plan.openingHook)}</p><h3>${preview.scriptRequest.sourceTrace.length ? 'Exact change in the real script-request consumer' : 'Proposed structured opening · no applied learning lesson'}</h3><p><b>Before:</b> ${intelText(plan.beforeLearning.openingAction)}</p><p><b>After:</b> ${intelText(plan.openingAction)}</p><p><b>Consequence:</b> ${intelText(plan.immediateConsequence)}</p><h3>First visual beat</h3><p>${intelText(plan.visualBeats[0])}</p><h3>Saved source trace</h3><ul>${preview.scriptRequest.sourceTrace.map(item => `<li><a href="${escapeHTML(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${intelText(item.sourceUrl)}</a><p>${intelText(item.inspectionMethod)} · ${intelText(item.rationale)}</p></li>`).join('')}</ul><h3>Unknowns</h3><ul>${preview.scriptRequest.missingEvidence.map(value => `<li>${intelText(value)}</li>`).join('')}</ul>`;
  const boundaries = document.createElement('section');
  boundaries.innerHTML = `<h3>Narrative mode & evidence classes</h3><p>${intelText(preview.scriptRequest.narrativeMode)} · ${(preview.scriptRequest.contentPillars || []).map(intelText).join(' + ')}</p>${Object.entries(preview.scriptRequest.evidenceClasses || {}).map(([tier, entries]) => `<h4>${intelText(tier.replaceAll('_',' '))}</h4><ul>${entries.map(entry => `<li>${intelText(entry)}</li>`).join('')}</ul>`).join('')}<h3>Scholarly sources supplied to planning</h3><ul class="evidence-list">${evidenceHTML(preview.scriptRequest.researchSources || [])}</ul><p class="callout">The main-story illustration target concerns screen time and remains flexible. This is not an image quota. Approved character references remain authoritative.</p>`;
  $('#content-detail').appendChild(boundaries);
  renderStoryboardPreview(preview);
  if (!$('#content-dialog').open) $('#content-dialog').showModal();
}

document.addEventListener('error', event => {
  if (event.target.matches?.('.reference-thumbnail')) {
    event.target.classList.add('hidden');
    event.target.parentElement.querySelector('[data-thumbnail-unavailable]').classList.remove('hidden');
  }
}, true);

document.addEventListener('change', event => {
  if (event.target.id === 'reference-filter') renderReferences();
});
document.addEventListener('click', async event => {
  const add = event.target.closest('#add-reference-button');
  if (add) return addReferenceDialog();
  const button = event.target.closest('[data-open-reference], [data-refresh-reference], [data-archive-reference], [data-review-recommendation], [data-planning-preview], [data-reference-feed], #refresh-channel-evidence');
  if (!button) return;
  button.disabled = true;
  try {
    if (button.dataset.openReference) await openReference(button.dataset.openReference);
    if (button.dataset.reviewRecommendation) await openRecommendation(button.dataset.reviewRecommendation);
    if (button.dataset.planningPreview) await openPlanningPreview(button.dataset.planningPreview);
    if (button.id === 'refresh-channel-evidence') {
      await api('/api/channel-evidence/refresh', { method: 'POST', body: '{}' });
      await refreshDashboard(true); showToast('Public metadata refreshed. Analytics authorization remains separate.');
    }
    if (button.dataset.referenceFeed) {
      await api(`/api/references/${encodeURIComponent(button.dataset.referenceFeed)}/feed`, { method: 'POST', body: '{}' });
      await refreshDashboard(true); await openReference(button.dataset.referenceFeed);
    }
    if (button.dataset.refreshReference) {
      await api(`/api/references/${encodeURIComponent(button.dataset.refreshReference)}/metadata`, { method: 'POST', body: '{}' });
      await refreshDashboard(true); await openReference(button.dataset.refreshReference);
      showToast('Public metadata saved. Full-video review remains separate.');
    }
    if (button.dataset.archiveReference) {
      await api(`/api/references/${encodeURIComponent(button.dataset.archiveReference)}`, { method: 'PATCH', body: JSON.stringify({ archived: button.dataset.archived !== 'true' }) });
      await refreshDashboard(true); showToast('Reference updated.');
    }
  } catch (error) {
    showToast(error.message, 'error');
    if (button.dataset.refreshReference) { await refreshDashboard(true); await openReference(button.dataset.refreshReference); }
  } finally { button.disabled = false; }
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form.id === 'add-reference-form' || form.matches('[data-edit-reference], [data-record-review], [data-save-lesson], [data-topic-review]'))) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const button = form.querySelector('button[type="submit"], button');
  button.disabled = true; form.querySelector('[data-form-error]').textContent = '';
  try {
    let url = '/api/references', method = 'POST';
    const referenceId = form.dataset.editReference || form.dataset.recordReview || form.dataset.saveLesson;
    if (referenceId) url += `/${encodeURIComponent(referenceId)}`;
    if (form.dataset.editReference) { method = 'PATCH'; if (form.elements.creatorConfirmed) values.creatorConfirmed = form.elements.creatorConfirmed.checked; }
    if (form.dataset.recordReview) { url += '/review'; values.confirmed = form.elements.confirmed.checked; }
    if (form.dataset.saveLesson) {
      url += '/lessons';
      if (values.targetTheme) values.creativeDecision = Object.fromEntries(['targetTheme','openingAction','immediateConsequence','hook','visualBeat','rationale'].map(key => [key, values[key]]));
    }
    if (form.dataset.topicReview) url = `/api/recommendations/${encodeURIComponent(form.dataset.topicReview)}/review`;
    const result = await api(url, { method, body: JSON.stringify(values) });
    await refreshDashboard(true);
    if (form.id === 'add-reference-form') { $('#reference-dialog').close(); await openReference(result.result.id); }
    else if (referenceId) await openReference(referenceId);
    else if (form.dataset.topicReview) {
      if (['reject', 'too_similar'].includes(values.decision)) $('#content-dialog').close();
      else await openRecommendation(form.dataset.topicReview);
    }
    showToast(form.dataset.topicReview ? 'Planning review saved. No production started.' : 'Saved to channel intelligence.');
  } catch (error) { form.querySelector('[data-form-error]').textContent = error.message; }
  finally { button.disabled = false; }
});
