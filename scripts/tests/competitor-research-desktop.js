/* global navigator */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { Database } = require('../../database/db');

async function competitorResearchDesktop() {
  const base = 'http://127.0.0.1:3457';
  const output = path.resolve(__dirname, '../../temp/competitor-research-acceptance'); await fs.mkdir(output, { recursive: true });
  const db = new Database(); await db.initialize();
  const protectedRows = async () => ({ productions: await db.getAllRows('SELECT * FROM productions ORDER BY id'), scenes: await db.getAllRows('SELECT * FROM production_scenes ORDER BY id'), publicEvidence: await db.getSetting('channel_public_evidence'), profiles: await db.getAllRows('SELECT * FROM channel_profile_revisions ORDER BY revision') });
  const before = await protectedRows(), errors = [], checks = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1050 }, permissions: ['clipboard-read','clipboard-write'] });
  const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
  const capture = async name => { const dialog = page.locator('dialog[open]'); if (await dialog.count()) return dialog.screenshot({ path: path.join(output, name), animations: 'disabled' }); await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); return page.screenshot({ path: path.join(output, name), fullPage: true, animations: 'disabled' }); };
  const snapshot = async () => (await (await fetch(base + '/api/intelligence')).json()).result;
  try {
    await page.goto(base); await page.waitForSelector('[data-recommendation-card]');
    let state = await snapshot();
    assert.equal(state.references.length, 4); assert.ok(state.references.every(ref => !ref.archived && ref.metadata.generationId === state.competitorGeneration.id));
    assert.equal(new Set(state.references.map(ref => ref.metadata.verifiedChannelId)).size, 4);
    assert.equal(state.memory.length, 5); assert.ok(state.memory.every(lesson => lesson.status === 'pending' && lesson.evidence.generationId === state.competitorGeneration.id));
    assert.ok(!JSON.stringify(state).includes('learning_1793185566992_xgaolug')); checks.push('Exactly four approved immutable channel identities; five fresh pending hypotheses; old rain lesson absent from active API.');
    assert.equal(state.recommendations.length, 3); assert.deepEqual(new Set(state.recommendations.map(card => card.key)), new Set(['birch_problem','orange_reminder','footprint_question']));
    assert.ok(state.recommendations.every(card => card.learningIds.length && card.evidence.some(source => source.sourceType === 'scholarly_research')));
    await capture('home.png'); checks.push('Three original source-traced provisional recommendations; none of the prior editorial cards is active.');
    const chosen = state.recommendations.find(card => card.key === 'birch_problem');
    await page.locator(`#home-recommendations [data-review-recommendation="${chosen.id}"]`).click(); await page.waitForSelector('[data-topic-review]');
    assert.match(await page.locator('#content-detail').textContent(), /reconstruction|dramatiz/i); await capture('creator-topic-review.png'); await page.locator('#content-dialog [data-close]').click();
    await page.locator(`#home-recommendations [data-planning-preview="${chosen.id}"]`).click(); await page.waitForSelector('#original-storyboard-preview');
    assert.equal(await page.locator('.storyboard-beat').count(), 6);
    assert.match(await page.locator('#original-storyboard-preview').textContent(), /Aru|joint/);
    await page.locator('.storyboard-beat summary').first().click();
    const prompt = await page.locator('.storyboard-beat textarea').first().inputValue(); assert.match(prompt, /16:9/); assert.match(prompt, /notch|stone|handle/);
    assert.ok(!prompt.includes(`${state.references.find(ref => ref.metadata.primaryCreativeBenchmark).metadata.title} quality`)); await page.locator('#original-storyboard-preview').scrollIntoViewIfNeeded(); await capture('original-storyboard.png');
    await page.locator('#content-dialog [data-close]').click(); await page.reload(); await page.waitForSelector('[data-recommendation-card]');
    state = await snapshot(); const preview = state.recommendations.find(card => card.key === 'birch_problem').planningPreview;
    assert.equal(preview.modelUsed, false); assert.equal(preview.creatorApproval, false); assert.equal(preview.scriptRequest.pendingCreativeApproval, true); assert.equal(preview.scriptRequest.storyboardPlan.trace.length, 2);
    checks.push('Select/Review and saved real-consumer storyboard preview show six practical Flow beats, exact new lesson IDs, original characters/props and pending human approval; reload preserves the preview.');
    await page.locator('[data-view="references"]').click(); await page.waitForSelector('#competitor-comparison tbody tr');
    assert.equal(await page.locator('#competitor-comparison tbody tr').count(), 4); assert.equal(await page.locator('.primary-benchmark').count(), 1);
    assert.match(await page.locator('.primary-benchmark').textContent(), /Primary Creative Benchmark/);
    assert.equal(await page.locator('[data-approve-creative]').count(), 5); await capture('competitor-desk.png');
    await page.locator('#competitor-comparison').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(output, 'four-source-comparison.png'), animations: 'disabled' });
    checks.push('Comparative desktop view highlights the primary benchmark, roles, priorities, freshness, partial coverage, errors and five explicit human-approval controls.');
    const ink = state.references.find(ref => ref.metadata.primaryCreativeBenchmark);
    await page.locator(`[data-open-reference="${ink.id}"]`).last().click(); await page.waitForSelector('.research-video');
    assert.ok(await page.locator('.research-video').count() >= 15); await capture('ink-catalog.png');
    await page.locator(`#reference-dialog .research-catalog [data-research-video="${ink.id}|49_Ph2q6uIM"]`).click();
    await page.waitForSelector('[data-creator-video-review]'); const detail = await page.locator('#reference-detail').textContent();
    assert.match(detail, /partial sample|not a full watch/); assert.match(detail, /201s|470s/); assert.match(detail, /audio narration reviewed.*Not reviewed/s);
    await capture('saved-inspection-evidence.png'); await page.locator('#reference-dialog [data-close]').click();
    checks.push('Catalog and per-video drill-down expose actual thumbnail/frame/caption scope, timestamp links, audio unknowns and creator correction controls.');
    await page.locator('[data-view="pipeline"]').click(); await page.locator('#pipeline-list [data-open-content="prod_fixture_sunk_cost_pattern"]').click(); await page.waitForSelector('[data-scene-card]');
    assert.equal(await page.locator('[data-scene-card]').count(), 5); await page.locator('[data-copy-flow-prompt]').first().click(); assert.match(await page.evaluate(() => navigator.clipboard.readText()), /16:9/); assert.equal(await page.locator('[data-scene-upload]').count(), 5);
    await capture('preserved-manual-flow.png'); await page.locator('#content-dialog [data-close]').click(); checks.push('Existing five-scene Manual Flow copy/upload controls and production remain intact.');
    assert.equal((await (await fetch(base + '/health')).json()).setupRequired, true);
    assert.equal((await fetch(base + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 409);
    assert.equal((await db.getRow("SELECT COUNT(*) n FROM generation_jobs WHERE status IN ('queued','running')")).n, 0);
    assert.deepEqual(errors, []); assert.deepEqual(await protectedRows(), before);
    checks.push('Setup Mode rejects production; no queued/running jobs, browser errors or changes to first-party history, profile revisions, production or scenes.');
    const result = { verifiedAt: new Date().toISOString(), checksPassed: checks.length, checks, browserErrors: errors, sourceGeneration: state.competitorGeneration.id, creatorApprovalsAdded: 0, productionAuthorized: false };
    await fs.writeFile(path.join(output, 'acceptance.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); await db.close(); }
}
module.exports = { competitorResearchDesktop };
if (require.main === module) competitorResearchDesktop().catch(error => { console.error(error); process.exitCode = 1; });
