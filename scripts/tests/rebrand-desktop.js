/* global navigator */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const { Database } = require('../../database/db');
const { CHANNEL_DESCRIPTION, CONTENT_PILLARS, EVIDENCE_TIERS } = require('../../utils/channel-editorial-context');
const { loadChannelConfig } = require('../../utils/channel-config');

// Explicit local desktop acceptance, separate from unit tests. Creates one labelled
// disposable reference and removes that exact row in finally; no public refresh or model call.
async function rebrandDesktop() {
  const base = process.env.STUDIO_ACCEPTANCE_URL || 'http://127.0.0.1:3457';
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
  const output = path.resolve(__dirname, '../../temp/rebrand-acceptance');
  await fs.mkdir(output, { recursive: true });
  const db = new Database(); await db.initialize();
  const history = async () => ({
    productions: await db.getAllRows('SELECT * FROM productions ORDER BY id'),
    scenes: await db.getAllRows('SELECT * FROM production_scenes ORDER BY id'),
    publications: await db.getSetting('channel_public_evidence'),
    references: await db.getAllRows('SELECT * FROM channel_references ORDER BY id'),
    lessons: await db.getAllRows('SELECT * FROM learning_recommendations ORDER BY id'),
    profiles: await db.getAllRows('SELECT * FROM channel_profile_revisions ORDER BY revision')
  });
  const before = await history();
  const snapshot = async () => (await (await fetch(base + '/api/intelligence')).json()).result;
  const errors = [], checks = [], fixtures = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const capture = async name => {
    const dialog = page.locator('dialog[open]');
    if (await dialog.count()) return dialog.screenshot({ path: path.join(output, name), animations: 'disabled' });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    return page.screenshot({ path: path.join(output, name), fullPage: true, animations: 'disabled' });
  };
  let state;
  try {
    await page.goto(base); await page.waitForSelector('[data-recommendation-card]');
    state = await snapshot();
    assert.equal(state.profile.channel_name, 'Mind Decode US');
    assert.equal(state.profile.editorialMetadata.description, CHANNEL_DESCRIPTION);
    assert.equal(state.profile.editorialMetadata.identityBinding.status, 'creator_confirmed_rebrand');
    assert.equal(state.profile.editorialMetadata.identityBinding.channelId, loadChannelConfig().ownChannelId);
    assert.deepEqual(state.profile.editorialMetadata.contentPillars, CONTENT_PILLARS.map(pillar => pillar.id));
    assert.equal(state.profile.editorialMetadata.cadenceTargetPerWeek, 1);
    assert.equal(state.profile.editorialMetadata.cadenceIsCreatorTarget, true);
    assert.equal(await page.locator('#brand-name').textContent(), 'Mind Decode US');
    assert.match(await page.title(), /Mind Decode US/);
    checks.push('Canonical versioned profile, exact description, confirmed existing-channel rebrand, three pillars and weekly creator target display correctly.');
    assert.deepEqual(state.recommendations.map(item => item.key), ['paleolithic_sewing', 'altitude_adaptation', 'attribution_context']);
    assert.equal(new Set(state.recommendations.flatMap(item => item.pillars)).size, 3);
    assert.equal(new Set(state.recommendations.map(item => item.narrativeMode)).size, 3);
    for (const item of state.recommendations) {
      for (const field of ['title', 'audienceProblem', 'fit', 'premise', 'hook', 'conflict', 'packaging']) assert.ok(item[field]);
      assert.ok(item.evidence.length && item.scenes.length && item.uncertainty.length);
      assert.match(item.label, /Provisional/);
    }
    await capture('home.png');
    await page.locator('.recommendation-card summary').first().click();
    await page.locator('.recommendation-card').first().getByText('Evidence & reconstruction boundaries', { exact: true }).scrollIntoViewIfNeeded();
    await capture('home-evidence.png');
    checks.push('Three distinct provisional cards contain fit, curiosity, story, visuals, sources, freshness and uncertainty; interdisciplinary recommendations remain multi-tagged.');
    await page.locator('[data-planning-preview]').first().click();
    await page.waitForFunction(() => document.querySelector('#content-detail')?.textContent.includes('Narrative mode & evidence classes'));
    const previewText = await page.locator('#content-detail').textContent();
    for (const tier of EVIDENCE_TIERS) assert.ok(previewText.includes(tier.replaceAll('_', ' ')));
    assert.match(previewText, /Paleolithic eyed needles/);
    assert.match(previewText, /2024/);
    assert.match(previewText, /Abstract and indexed primary-source passages/);
    assert.match(previewText, /not an image quota/);
    await page.locator('#content-dialog').evaluate(element => { element.scrollTop = element.scrollHeight; });
    await capture('reconstruction-planning.png');
    await page.locator('#content-dialog [data-close]').click();
    await page.reload(); await page.waitForSelector('[data-recommendation-card]');
    state = await snapshot();
    const preview = state.recommendations[0].planningPreview;
    assert.equal(preview.modelUsed, false); assert.equal(preview.creatorApproval, false); assert.equal(preview.productionAuthorized, false);
    assert.equal(preview.scriptRequest.narrativeMode, 'evidence_grounded_reconstruction');
    checks.push('Real script-request preview displays four evidence classes and scholarly sources; saved planning survives reload without model use, approval or production.');
    await page.locator('[data-view="settings"]').click();
    assert.equal(await page.locator('[name="channelDescription"]').inputValue(), CHANNEL_DESCRIPTION);
    assert.equal(await page.locator('[name="contentPillars"]:checked').count(), 3);
    assert.equal(await page.locator('[name="cadenceTargetPerWeek"]').inputValue(), '1');
    await capture('channel-profile.png');
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Operator settings saved.');
    await page.reload(); await page.waitForSelector('#profile-revision');
    assert.equal((await snapshot()).profile.revision, state.profile.revision);
    assert.equal(await page.locator('[name="channelDescription"]').inputValue(), CHANNEL_DESCRIPTION);
    checks.push('Full profile form saves unchanged and reloads without creating a spurious revision or losing the identity binding.');
    await page.locator('[data-view="references"]').click();
    assert.equal(await page.locator('#channel-evidence tbody tr').count(), 4);
    assert.match(await page.locator('#channel-evidence').textContent(), /Saved public name: Inside the Pattern/);
    assert.match(await page.locator('#creative-memory').textContent(), /Assistant metadata observation/);
    await capture('preserved-channel-history.png');
    await page.locator('#add-reference-button').click();
    const categories = await page.locator('#add-reference-form [name="category"] option').evaluateAll(options => options.map(option => option.value));
    assert.deepEqual(categories, ['direct_psychology', 'human_history_evolution', 'archaeology_science', 'adjacent_visual']);
    const videoId = crypto.randomBytes(9).toString('base64url').slice(0, 11);
    await page.locator('#add-reference-form [name="url"]').fill(`https://www.youtube.com/watch?v=${videoId}`);
    await page.locator('#add-reference-form [name="category"]').selectOption('human_history_evolution');
    await page.locator('#add-reference-form [name="notes"]').fill('LOCAL REBRAND ACCEPTANCE FIXTURE — not inspected, not a verified reference; removed after this check.');
    const creation = page.waitForResponse(response => response.url() === base + '/api/references' && response.request().method() === 'POST');
    await page.locator('#add-reference-form button').click();
    const created = (await (await creation).json()).result; fixtures.push(created.id);
    await page.waitForSelector('[data-edit-reference]');
    assert.equal(await page.locator('[data-edit-reference] [name="category"]').inputValue(), 'human_history_evolution');
    assert.ok(await page.locator('[name="targetTheme"] option[value="paleolithic_sewing"]').count());
    await page.locator('[data-edit-reference] [name="category"]').selectOption('archaeology_science');
    const update = page.waitForResponse(response => response.url().endsWith(`/api/references/${created.id}`) && response.request().method() === 'PATCH');
    await page.locator('[data-edit-reference] button').click(); assert.equal((await update).status(), 200);
    await page.locator('#reference-dialog [data-close]').click();
    await page.reload(); await page.waitForSelector(`[data-open-reference="${created.id}"]`);
    await page.locator(`[data-open-reference="${created.id}"]`).click(); await page.waitForSelector('[data-edit-reference]');
    assert.equal(await page.locator('[data-edit-reference] [name="category"]').inputValue(), 'archaeology_science');
    await capture('reference-category-controls.png');
    await page.locator('#reference-dialog [data-close]').click();
    checks.push('Four reference categories and new-era Creative Memory story targets work; one disposable reference changes category and survives reload without implying inspection.');
    await page.locator('[data-view="pipeline"]').click();
    await page.locator('#pipeline-list [data-open-content="prod_fixture_sunk_cost_pattern"]').click();
    await page.waitForSelector('[data-scene-card]');
    assert.equal(await page.locator('[data-scene-card]').count(), 5);
    assert.equal(await page.locator('[data-scene-upload]').count(), 5);
    await page.locator('[data-copy-flow-prompt]').first().click();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /16:9/);
    await page.locator('[data-scene-nav="next"]').first().click();
    assert.ok(await page.locator('#content-dialog video source').first().getAttribute('src'));
    await capture('preserved-manual-flow.png'); await page.locator('#content-dialog [data-close]').click();
    checks.push('Existing five-scene Manual Flow production retains copy prompt, scene navigation, upload controls and video source.');
    assert.equal((await (await fetch(base + '/health')).json()).setupRequired, true);
    assert.equal((await fetch(base + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 409);
    assert.equal((await db.getRow("SELECT COUNT(*) count FROM generation_jobs WHERE status IN ('queued', 'running')")).count, 0);
    assert.deepEqual(errors, []);
    checks.push('Setup Mode remains active, production returns 409, no running generation jobs and no browser JavaScript errors.');
  } finally {
    for (const id of fixtures) await db.executeQuery('DELETE FROM channel_references WHERE id = ?', [id]);
    const after = await history();
    await db.close(); await browser.close();
    assert.deepEqual(after, before, 'Desktop checks must preserve creator history and every original reference/profile revision.');
  }
  checks.push('Full-row comparison confirms productions, scenes, public evidence, original references, lessons and profile revisions unchanged after fixture cleanup.');
  const result = { verifiedAt: new Date().toISOString(), checksPassed: checks.length, checks, browserErrors: errors,
    profileRevision: state.profile.revision, recommendations: state.recommendations.map(item => ({ title: item.title, pillars: item.pillars, mode: item.narrativeMode })),
    modelUsed: false, productionAuthorized: false, historicalRecordsPreserved: true, fixtureRowsRemoved: fixtures.length };
  await fs.writeFile(path.join(output, 'acceptance.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
module.exports = { rebrandDesktop };
if (require.main === module) rebrandDesktop().catch(error => { console.error(error); process.exitCode = 1; });
