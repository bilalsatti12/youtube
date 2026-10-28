/* global $, ui, escapeHTML, formatDate, api, showToast, refreshDashboard */
/* exported renderIntelligence */
const intelligenceLabels = {
  METADATA_INSPECTED: 'Metadata inspected', THUMBNAIL_INSPECTED: 'Thumbnail inspected',
  FULL_VIDEO_REVIEWED: 'Full video reviewed', CREATIVE_LESSON_SAVED: 'Creative lesson saved',
  direct_psychology: 'Direct psychology', adjacent_visual: 'Adjacent visual reference', CREATOR_NOTE: 'Creator note only'
};
const intelDate = value => value ? formatDate(value) : 'Not retrieved';
const intelText = value => escapeHTML(value || 'Unavailable');

function evidenceHTML(sources = []) {
  return sources.map(source => `<li>${source.url ? `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${intelText(source.title)}</a>` : intelText(source.title)}
    <small>${intelText(source.sourceType)} · revision ${Number(source.revision || 0)} · ${intelDate(source.retrievedAt)}${source.basis ? ` · ${intelText(intelligenceLabels[source.basis])}` : ''}</small>
    ${source.finding ? `<p>Observation: ${intelText(source.finding)}</p><p>Possible application: ${intelText(source.application)}</p>` : ''}</li>`).join('');
}

window.renderIntelligence = function renderIntelligence(data) {
  if (!data) {
    $('#home-recommendations').innerHTML = '<p class="empty">Channel intelligence unavailable. Refresh to retry.</p>';
    return;
  }
  $('#profile-revision').textContent = `Creator profile · revision ${data.profile.revision} · ${data.profile.language}. Preferences are separate from measured audience results.`;
  const snapshot = JSON.stringify(data.recommendations);
  if ($('#home-recommendations').dataset.snapshot !== snapshot) {
  $('#home-recommendations').innerHTML = data.recommendations.length ? data.recommendations.map((item, index) => `
    <article class="recommendation-card" data-recommendation-card="${escapeHTML(item.id)}">
      <div class="recommendation-number">STORY 0${index + 1} <span>${intelText(item.topic)}</span></div>
      <p class="provisional-label">${intelText(item.label)}</p>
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
        <b>Missing evidence & uncertainty</b><ul>${item.uncertainty.map(value => `<li>${intelText(value)}</li>`).join('')}</ul>
      </details>
      <p class="freshness">Creator brief: ${intelDate(item.freshness.profileRecordedAt)} · ${item.learningIds.length} relevant saved lesson(s). Live demand not retrieved.</p>
      <button class="button secondary full" data-review-recommendation="${escapeHTML(item.id)}">${item.status === 'reviewed' ? 'Revisit creator review' : 'Select / Review story'} →</button>
    </article>`).join('') : '<p class="empty">No suitable story candidates for the current editorial direction and blocked topics. Update your creator profile to provide useful psychology context.</p>';
  $('#home-recommendations').dataset.snapshot = snapshot;
  }
  const coverage = data.coverage;
  $('#research-coverage').innerHTML = [
    ['Active references', coverage.tracked], ['Metadata inspected', coverage.METADATA_INSPECTED],
    ['Thumbnail inspected', coverage.THUMBNAIL_INSPECTED], ['Full video reviewed', coverage.FULL_VIDEO_REVIEWED], ['Lessons saved', data.memory.length]
  ].map(([label, count]) => `<article class="coverage-stat"><strong>${count}</strong><span>${label}</span></article>`).join('');
  renderReferences(data.references);
  $('#creative-memory').innerHTML = data.memory.length ? data.memory.map(item => `
    <article class="memory-entry"><span class="provisional-label">Creator observation · ${intelText(intelligenceLabels[item.evidence.basis])}</span><h3>${intelText(item.title)}</h3>
    <p><b>Original application:</b> ${intelText(item.rationale)}</p><p><b>Topic:</b> ${intelText(item.evidence.topic)}</p>
    <p><b>Uncertainty:</b> ${intelText(item.evidence.uncertainty)}</p><p class="freshness"><a href="${escapeHTML(item.evidence.sourceUrl)}" target="_blank" rel="noopener noreferrer">${intelText(item.evidence.sourceTitle)}</a> · reference revision ${Number(item.evidence.referenceRevision)} · observed ${intelDate(item.evidence.observedAt)}</p></article>`).join('') : '<div class="empty">No creative lessons yet. Add a reference, inspect it honestly, then save a specific observation and an original application.</div>';
};

function renderReferences(references = ui.state?.intelligence?.references || []) {
  const filter = $('#reference-filter').value;
  const visible = references.filter(item => filter === 'all' || item.archived === (filter === 'archived'));
  $('#reference-list').innerHTML = visible.length ? visible.map(item => `
    <article class="reference-card">
      <p class="provisional-label">${intelText(intelligenceLabels[item.category])} · ${item.kind}${item.archived ? ' · archived' : ''}</p>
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
    <label><span>Category</span><select name="category"><option value="direct_psychology">Direct psychology competitor</option><option value="adjacent_visual">Adjacent visual reference</option></select></label>
    <label><span>Useful notes</span><textarea name="notes" maxlength="4000" rows="3" placeholder="What makes this reference useful to Inside the Pattern?"></textarea></label>
    <p class="callout">Adding a URL saves a reference. Fetch public metadata separately, then record the inspection you actually performed.</p><p class="inline-error" data-form-error role="alert"></p>
    <button type="submit" class="button primary">Save reference</button></form>`;
  $('#reference-dialog').showModal();
}

async function openReference(id) {
  const result = await api('/api/intelligence');
  const item = result.result.references.find(reference => reference.id === id);
  if (!item) throw new Error('Reference not found. Refresh to reload.');
  const metadata = item.metadata;
  $('#reference-detail').innerHTML = `<div class="dialog-heading"><div><p class="eyebrow">${intelText(item.kind)} REFERENCE · REVISION ${item.revision}</p><h2>${intelText(metadata.title || item.external_id)}</h2></div><button class="close-button" data-close aria-label="Close">×</button></div>
    <a href="${escapeHTML(item.canonical_url)}" target="_blank" rel="noopener noreferrer">Open original YouTube ${item.kind} ↗</a>
    <p class="freshness">Saved ${intelDate(item.created_at)} · last updated ${intelDate(item.updated_at)} · metadata retrieved ${intelDate(metadata.retrievedAt)}</p>
    ${item.last_error ? `<p class="inline-error">${intelText(item.last_error)}</p>` : ''}
    <div class="reference-metadata">${metadata.thumbnailUrl ? `<div><img class="reference-thumbnail" src="${escapeHTML(metadata.thumbnailUrl)}" referrerpolicy="no-referrer" alt="Public thumbnail for ${escapeHTML(metadata.title)}"><p class="empty hidden" data-thumbnail-unavailable>Thumbnail unavailable in this browser. Open the original YouTube page to inspect it.</p></div>` : '<p class="empty">No public thumbnail retrieved.</p>'}
      <div><h3>Available public metadata</h3><p><b>Title:</b> ${intelText(metadata.title)}</p><p><b>Creator:</b> ${intelText(metadata.author)}</p><p><b>Description:</b> ${intelText(metadata.description)}</p><p><b>Channel identity:</b> ${metadata.identityVerified ? intelText(metadata.verifiedChannelId) : 'Not independently resolved'}</p><p>Public statistics: unavailable. Private analytics: unavailable.</p>${(metadata.unavailable || []).map(value => `<p class="freshness">${intelText(value)}</p>`).join('')}</div></div>
    <button class="button secondary" data-refresh-reference="${escapeHTML(id)}" ${item.archived ? 'disabled' : ''}>Fetch public metadata</button>
    <div class="inspection-timeline">${['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED', 'CREATIVE_LESSON_SAVED'].map(state => `<p><b>${intelligenceLabels[state]}</b><span>${item.reviewStates[state] ? intelDate(item.reviewStates[state].at) : 'Not recorded'}</span>${item.reviewStates[state]?.note ? `<small>${intelText(item.reviewStates[state].note)}</small>` : ''}</p>`).join('')}</div>
    <form class="settings-form reference-subform" data-edit-reference="${escapeHTML(id)}"><h3>Reference notes & category</h3><label><span>Category</span><select name="category"><option value="direct_psychology" ${item.category === 'direct_psychology' ? 'selected' : ''}>Direct psychology</option><option value="adjacent_visual" ${item.category === 'adjacent_visual' ? 'selected' : ''}>Adjacent visual reference</option></select></label><label><span>Notes</span><textarea name="notes" maxlength="4000" rows="3">${escapeHTML(item.notes)}</textarea></label><p data-form-error class="inline-error" role="alert"></p><button class="button secondary">Save notes & category</button></form>
    ${item.archived ? '<p class="callout">Archived reference. Restore it from the list to record new inspections or lessons.</p>' : `
    <form class="settings-form reference-subform" data-record-review="${escapeHTML(id)}"><h3>Record your actual inspection</h3>
      <label><span>Inspection</span><select name="state"><option value="THUMBNAIL_INSPECTED">Thumbnail inspected</option>${item.kind === 'video' ? '<option value="FULL_VIDEO_REVIEWED">Full video reviewed</option>' : ''}</select></label>
      <label><span>What did you inspect?</span><textarea name="note" required maxlength="4000" rows="2"></textarea></label>
      <label class="confirmation-label"><input name="confirmed" type="checkbox" required> I personally completed the selected inspection.</label><p data-form-error class="inline-error" role="alert"></p><button class="button secondary">Record inspection</button></form>
    <form class="settings-form reference-subform" data-save-lesson="${escapeHTML(id)}"><h3>Save a reusable creative lesson</h3>
      <label><span>Observation basis</span><select name="basis"><option value="CREATOR_NOTE">Creator note only</option>${['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED'].filter(key => item.reviewStates[key]).map(key => `<option value="${key}">${intelligenceLabels[key]}</option>`).join('')}</select></label>
      <label><span>Relevant psychology topic</span><input name="topic" required maxlength="200" placeholder="e.g. spotlight effect"></label>
      <label><span>Specific creative finding</span><textarea name="finding" required maxlength="2000" rows="2"></textarea></label>
      <label><span>Original application for our stories</span><textarea name="application" required maxlength="2000" rows="2"></textarea></label>
      <label><span>Uncertainty / what is still unknown</span><textarea name="uncertainty" required maxlength="1000" rows="2"></textarea></label><p data-form-error class="inline-error" role="alert"></p><button class="button primary">Save creative lesson</button></form>`}`;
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
    <form class="settings-form reference-subform" data-topic-review="${escapeHTML(id)}"><label><span>Creator review notes / changes for script planning</span><textarea name="note" maxlength="4000" rows="3">${escapeHTML(item.creatorReview?.note || '')}</textarea></label><p class="inline-error" data-form-error role="alert"></p><button class="button primary">Save planning review</button></form>`;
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
  const button = event.target.closest('[data-open-reference], [data-refresh-reference], [data-archive-reference], [data-review-recommendation]');
  if (!button) return;
  button.disabled = true;
  try {
    if (button.dataset.openReference) await openReference(button.dataset.openReference);
    if (button.dataset.reviewRecommendation) await openRecommendation(button.dataset.reviewRecommendation);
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
    if (form.dataset.editReference) method = 'PATCH';
    if (form.dataset.recordReview) { url += '/review'; values.confirmed = form.elements.confirmed.checked; }
    if (form.dataset.saveLesson) url += '/lessons';
    if (form.dataset.topicReview) url = `/api/recommendations/${encodeURIComponent(form.dataset.topicReview)}/review`;
    const result = await api(url, { method, body: JSON.stringify(values) });
    await refreshDashboard(true);
    if (form.id === 'add-reference-form') { $('#reference-dialog').close(); await openReference(result.result.id); }
    else if (referenceId) await openReference(referenceId);
    else if (form.dataset.topicReview) await openRecommendation(form.dataset.topicReview);
    showToast(form.dataset.topicReview ? 'Planning review saved. No production started.' : 'Saved to channel intelligence.');
  } catch (error) { form.querySelector('[data-form-error]').textContent = error.message; }
  finally { button.disabled = false; }
});
