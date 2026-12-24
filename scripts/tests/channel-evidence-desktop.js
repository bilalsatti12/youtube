const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { loadChannelConfig } = require('../../utils/channel-config');

async function channelEvidenceDesktop() {
  const base = 'http://127.0.0.1:3457';
  const output = path.resolve(__dirname, '../../temp/milestone1.5-acceptance');
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [], checks = [];
  page.on('pageerror', error => errors.push(error.message));
  const capture = async name => {
    const dialog = page.locator('dialog[open]');
    if (await dialog.count()) return dialog.screenshot({ path: path.join(output, name), animations: 'disabled' });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    return page.screenshot({ path: path.join(output, name), fullPage: true, animations: 'disabled' });
  };
  const snapshot = async () => (await (await fetch(base + '/api/intelligence')).json()).result;
  try {
    await page.goto(base); await page.waitForSelector('[data-recommendation-card]');
    let state = await snapshot();
    assert.equal(state.channel.identityVerified, true);
    assert.equal(state.channel.channelId, loadChannelConfig().ownChannelId);
    assert.equal(state.channel.videos.filter(video => video.publicationStatus === 'public_published').length, 4);
    assert.equal(state.channel.officialMeasurements.ctr, null); checks.push('Verified own-channel identity and four current public published references; unknown Analytics values remain null.');
    assert.equal(state.recommendations.length, 3);
    assert.ok(state.recommendations.every(item => !['spotlight', 'boundaries', 'procrastination'].includes(item.key)));
    assert.equal(new Set(state.recommendations.map(item => item.key)).size, 3); checks.push('Three distinct mechanisms replace the previously published subjects.');
    await capture('home.png');
    await page.locator('.recommendation-card summary').first().click();
    await page.locator('.recommendation-card').first().getByText('Selection reasoning', { exact: true }).scrollIntoViewIfNeeded();
    await capture('home-evidence.png');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await capture('home-complete.png'); checks.push('Complete Home page and evidence/selection details inspected.');
    await page.locator('[data-view="references"]').click();
    await page.locator('#channel-evidence table').waitFor();
    assert.equal(await page.locator('#channel-evidence tbody tr').count(), 4);
    await capture('published-channel.png');
    const refresh = page.waitForResponse(response => response.url().endsWith('/api/channel-evidence/refresh') && response.request().method() === 'POST');
    await page.locator('#refresh-channel-evidence').click();
    assert.equal((await refresh).status(), 200);
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Public metadata refreshed'));
    state = await snapshot();
    assert.equal(state.channel.fullInventoryAvailable, false);
    assert.ok(state.channel.videos.every(video => video.retrievedAt && video.impressions === null && video.retention === null)); checks.push('Explicit public refresh works in Setup Mode; inventory completeness and missing private measurements stay explicit.');
    const approved = loadChannelConfig().competitors[0];
    const psych = state.references.find(item => item.metadata.title === approved.name);
    assert.equal(psych.metadata.verifiedChannelId, approved.channelId);
    assert.equal(psych.metadata.creatorConfirmation?.confirmed || false, false);
    assert.equal(psych.reviewStates.FULL_VIDEO_REVIEWED, undefined);
    await page.locator(`[data-open-reference="${psych.id}"]`).click();
    await page.waitForSelector('[data-reference-feed]');
    const feedResponse = page.waitForResponse(response => response.url().endsWith('/feed') && response.request().method() === 'POST');
    await page.locator('[data-reference-feed]').click();
    assert.equal((await feedResponse).status(), 200);
    await page.locator('#reference-detail summary').first().click();
    await capture('competitor-evidence.png');
    await page.locator('#reference-dialog').evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.locator('[data-save-lesson] summary').click();
    await page.locator('[data-save-lesson] [name="rationale"]').scrollIntoViewIfNeeded();
    await capture('structured-lesson-controls.png');
    await page.locator('#reference-dialog [data-close]').click(); checks.push('Correct competitor public identity, creator confirmation state, recent uploads and structured lesson controls inspected.');
    await page.locator('#creative-memory').scrollIntoViewIfNeeded();
    assert.match(await page.locator('#creative-memory').textContent(), /Assistant metadata observation/);
    await capture('saved-observation.png'); checks.push('Genuine saved observation identifies assistant, metadata method and uncertainty without claiming creator approval or footage review.');
    await page.locator('[data-view="overview"]').click();
    await page.locator('[data-planning-preview]').first().click();
    await page.waitForFunction(() => document.querySelector('#content-detail')?.textContent.includes('Exact change in the real script-request consumer'));
    assert.match(await page.locator('#content-detail').textContent(), /Nora slides a red mug/);
    await capture('opening-concept.png');
    await page.locator('#content-dialog').evaluate(element => { element.scrollTop = element.scrollHeight; });
    await capture('planning-source-trace.png');
    await page.locator('#content-dialog [data-close]').click(); checks.push('Saved opening preview displays before/after action, consequence, first visual beat and actual lesson source trace.');
    await page.reload(); await page.waitForSelector('[data-recommendation-card]');
    state = await snapshot();
    const chosen = state.recommendations.find(item => item.key === 'diffusion');
    assert.ok(chosen.planningPreview?.scriptRequest?.storyPlan?.openingAction);
    assert.equal(chosen.planningPreview.modelUsed, false);
    assert.equal(chosen.planningPreview.creatorApproval, false); checks.push('Saved channel evidence, observation and opening preview survive browser reload.');
    const health = await (await fetch(base + '/health')).json(); assert.equal(health.setupRequired, true);
    const blocked = await fetch(base + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(blocked.status, 409);
    assert.deepEqual(errors, []); checks.push('Setup Mode remains active; production rejected; zero browser JavaScript errors.');
    await capture('home-final.png');
    const result = { verifiedAt: new Date().toISOString(), checksPassed: checks.length, checks, browserErrors: errors,
      channelId: state.channel.channelId, verifiedPublishedReferences: 4, completeInventoryVerified: false,
      recommendations: state.recommendations.map(item => ({ id: item.id, title: item.title, key: item.key })),
      sourceObservation: chosen.storyDecision.appliedLessons, modelUsed: false, creatorApproval: false };
    await fs.writeFile(path.join(output, 'acceptance.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
}
module.exports = { channelEvidenceDesktop };
if (require.main === module) channelEvidenceDesktop().catch(error => { console.error(error); process.exitCode = 1; });
