/* global navigator */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const { Database } = require('../../database/db');

// Runs against the real local desktop. Only explicitly labelled disposable references/lessons
// are created. Exact fixture IDs and prior review state are restored in finally.
async function desktopAcceptance() {
  const base = process.env.STUDIO_ACCEPTANCE_URL || 'http://127.0.0.1:3457';
  assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
  const output = path.resolve(__dirname, '../../temp/milestone1-acceptance');
  await fs.mkdir(output, { recursive: true });
  const db = new Database(); await db.initialize();
  const previousFeedback = await db.getSetting('channel_editorial_feedback');
  const references = [], lessons = [], restoredIdeas = new Map(), errors = [], checks = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const capture = filename => page.screenshot({ path: path.join(output, filename), fullPage: true });
  const closeDialog = async selector => page.locator(`${selector} [data-close]`).click();
  const scrollAll = async selector => {
    const target = page.locator(selector);
    await target.evaluate(element => { element.scrollTop = 0; });
    const height = await target.evaluate(element => element.scrollHeight);
    for (let top = 0; top < height; top += 650) await target.evaluate((element, value) => { element.scrollTop = value; }, top);
  };
  try {
    await page.goto(base); await page.waitForSelector('[data-recommendation-card]');
    assert.equal(await page.locator('[data-recommendation-card]').count(), 3);
    assert.equal(new Set(await page.locator('[data-recommendation-card] h3').allTextContents()).size, 3);
    await capture('home.png'); checks.push('Three distinct provisional Home cards; no browser errors.');
    await page.locator('.recommendation-card summary').first().click();
    await page.locator('.recommendation-card').first().getByText('Actual evidence', { exact: true }).scrollIntoViewIfNeeded();
    await capture('home-evidence.png');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await capture('home-complete.png'); checks.push('Home scrolled through the complete page and evidence details.');

    const candidateId = await page.locator('[data-review-recommendation]').first().getAttribute('data-review-recommendation');
    restoredIdeas.set(candidateId, await db.getRow('SELECT * FROM content_ideas WHERE id = ?', [candidateId]));
    await page.locator(`[data-review-recommendation="${candidateId}"]`).first().click();
    await page.waitForSelector('[data-topic-review]');
    await page.locator('[data-topic-review] textarea').fill('LOCAL ACCEPTANCE CHECK: planning review only; no production authorized.');
    await page.locator('[data-topic-review] button').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Planning review saved'));
    await scrollAll('#content-dialog'); await capture('topic-review.png');
    await closeDialog('#content-dialog');
    assert.equal((await db.getRow('SELECT COUNT(*) count FROM generation_jobs WHERE status IN (\'queued\', \'running\')')).count, 0);
    checks.push('Select / Review opens the existing review dialog and saves planning without starting a job.');

    await page.locator('[data-view="references"]').click();
    await page.locator('#add-reference-button').click();
    await page.locator('#add-reference-form [name="url"]').fill('https://youtube.com.evil.test/watch?v=abcdefghijk');
    await page.locator('#add-reference-form button').click();
    await page.waitForFunction(() => Boolean(document.querySelector('#add-reference-form [data-form-error]')?.textContent));
    await capture('reference-invalid-url.png');
    checks.push('Unsafe external hostname rejected with a visible form error.');
    const videoId = crypto.randomBytes(9).toString('base64url').slice(0, 11);
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    await page.locator('#add-reference-form [name="url"]').fill(url);
    await page.locator('#add-reference-form [name="notes"]').fill('LOCAL ACCEPTANCE FIXTURE — syntactically valid URL, not a verified competitor or reviewed video.');
    const createResponse = page.waitForResponse(response => response.url() === base + '/api/references' && response.request().method() === 'POST');
    await page.locator('#add-reference-form button').click();
    const created = (await (await createResponse).json()).result; references.push(created.id);
    await page.waitForSelector('[data-edit-reference]');
    await page.locator('[data-edit-reference] [name="category"]').selectOption('adjacent_visual');
    await page.locator('[data-edit-reference] button').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Saved to channel intelligence.');
    await closeDialog('#reference-dialog');
    await page.reload(); await page.waitForSelector(`[data-open-reference="${created.id}"]`);
    await page.locator(`[data-open-reference="${created.id}"]`).click();
    await page.waitForSelector('[data-edit-reference]');
    assert.equal(await page.locator('[data-edit-reference] [name="category"]').inputValue(), 'adjacent_visual');
    checks.push('Video reference, notes and changed category persisted through browser reload.');
    await page.locator('[data-refresh-reference]').click();
    await page.waitForFunction(() => !document.querySelector('[data-refresh-reference]')?.disabled, { timeout: 20000 });
    const reference = await db.getRow('SELECT * FROM channel_references WHERE id = ?', [created.id]);
    assert.equal(JSON.parse(reference.review_states).FULL_VIDEO_REVIEWED, undefined);
    await capture('reference-details.png');
    checks.push('Public metadata retrieval/error state retained the reference and did not imply full-video review.');
    const lessonForm = page.locator('[data-save-lesson]');
    await lessonForm.locator('[name="topic"]').fill('spotlight effect');
    await lessonForm.locator('[name="finding"]').fill('LOCAL ACCEPTANCE FIXTURE: contrasting imagined attention with an ordinary office is a possible visual motif.');
    await lessonForm.locator('[name="application"]').fill('Test persistence only. Create a new original scene; this is not competitor evidence.');
    await lessonForm.locator('[name="uncertainty"]').fill('LOCAL TEST ONLY. No video, thumbnail or competitor identity was verified.');
    const lessonResponse = page.waitForResponse(response => response.url().endsWith('/lessons') && response.request().method() === 'POST');
    await lessonForm.locator('button').click();
    const lesson = (await (await lessonResponse).json()).result; lessons.push(lesson.id);
    await closeDialog('#reference-dialog');
    await page.locator('#creative-memory').scrollIntoViewIfNeeded();
    await capture('creative-memory-fixture.png'); checks.push('Explicitly labelled creator-note lesson saved and displayed without a false inspection claim.');
    await page.locator(`[data-archive-reference="${created.id}"]`).click();
    await page.locator('#reference-filter').selectOption('archived');
    await page.waitForSelector(`[data-open-reference="${created.id}"]`);
    await page.locator(`[data-archive-reference="${created.id}"]`).click();
    await page.locator('#reference-filter').selectOption('active');
    await page.waitForSelector(`[data-open-reference="${created.id}"]`);
    checks.push('Archive, archived filtering and restore controls work.');
    await page.locator('#add-reference-button').click();
    const channelId = 'UC' + crypto.randomBytes(18).toString('base64url').slice(0, 22);
    await page.locator('#add-reference-form [name="url"]').fill(channelId);
    await page.locator('#add-reference-form [name="notes"]').fill('LOCAL ACCEPTANCE CHANNEL ID FIXTURE — not a verified current competitor.');
    const channelResponse = page.waitForResponse(response => response.url() === base + '/api/references' && response.request().method() === 'POST');
    await page.locator('#add-reference-form button').click();
    references.push((await (await channelResponse).json()).result.id);
    await page.waitForSelector('[data-edit-reference]'); await closeDialog('#reference-dialog');
    checks.push('Channel ID accepted through the same desktop reference workflow.');
    if (process.env.STUDIO_ACCEPTANCE_PUBLIC_METADATA === 'true') {
      const existingPublicReference = await db.getRow('SELECT id FROM channel_references WHERE channel_id = ? AND canonical_url = ?', ['default', 'https://www.youtube.com/@YouTube']);
      assert.ok(!existingPublicReference, 'Optional public fixture already exists. Leave the creator reference untouched and run without STUDIO_ACCEPTANCE_PUBLIC_METADATA.');
      await page.locator('#add-reference-button').click();
      await page.locator('#add-reference-form [name="url"]').fill('https://www.youtube.com/@YouTube');
      await page.locator('#add-reference-form [name="category"]').selectOption('adjacent_visual');
      await page.locator('#add-reference-form [name="notes"]').fill('LOCAL PUBLIC METADATA CHECK — official YouTube channel, not designated as our competitor; removed after acceptance.');
      const publicCreate = page.waitForResponse(response => response.url() === base + '/api/references' && response.request().method() === 'POST');
      await page.locator('#add-reference-form button').click();
      const publicReference = (await (await publicCreate).json()).result;
      assert.ok(!references.includes(publicReference.id)); references.push(publicReference.id);
      await page.waitForSelector('[data-refresh-reference]');
      const publicMetadata = page.waitForResponse(response => response.url().endsWith('/metadata') && response.request().method() === 'POST');
      await page.locator('[data-refresh-reference]').click();
      const metadataResponse = await publicMetadata;
      assert.equal(metadataResponse.status(), 200);
      const publicData = (await metadataResponse.json()).result;
      assert.ok(publicData.metadata.title && publicData.metadata.description && publicData.metadata.retrievedAt);
      assert.ok(publicData.metadata.thumbnailUrl);
      assert.ok(publicData.reviewStates.METADATA_INSPECTED);
      assert.equal(publicData.reviewStates.FULL_VIDEO_REVIEWED, undefined);
      await page.waitForFunction(() => document.querySelector('#reference-detail')?.textContent.includes('YouTube'));
      await page.waitForFunction(() => document.querySelector('.reference-thumbnail')?.complete);
      await capture('public-metadata-live.png'); await closeDialog('#reference-dialog');
      checks.push('Live official YouTube channel title, description, thumbnail and source time retrieved; no full-video review implied.');
    }

    await page.locator('[data-view="settings"]').click();
    assert.equal(await page.locator('#profile-form [name="language"]').inputValue(), 'English');
    await page.locator('#profile-form [name="creativePreferences"]').scrollIntoViewIfNeeded();
    await capture('channel-profile.png');
    await page.locator('#profile-form button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Operator settings saved.');
    await page.reload(); await page.waitForSelector('#profile-revision');
    assert.match(await page.locator('#profile-form [name="editorialDirection"]').inputValue(), /Psychology/);
    checks.push('Versioned channel profile loads, saves and survives reload.');
    const health = await (await fetch(base + '/health')).json(); assert.equal(health.setupRequired, true);
    const blocked = await fetch(base + '/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(blocked.status, 409); checks.push('Live desktop remains in Setup Mode and rejects production.');

    await page.locator('[data-view="pipeline"]').click();
    await page.locator('#pipeline-list [data-open-content="prod_fixture_sunk_cost_pattern"]').click();
    await page.waitForSelector('[data-scene-card]');
    assert.equal(await page.locator('[data-scene-card]').count(), 5);
    assert.equal(await page.locator('[data-scene-upload]').count(), 5);
    await page.locator('[data-copy-flow-prompt]').first().click();
    const copied = await page.evaluate(() => navigator.clipboard.readText()); assert.match(copied, /16:9/);
    await page.locator('[data-scene-nav="next"]').first().click();
    await capture('flow-prerender.png');
    await scrollAll('#content-dialog'); await capture('flow-complete.png');
    const assetUrl = await page.locator('#content-dialog video source').first().getAttribute('src');
    assert.ok(assetUrl);
    checks.push('Existing five-scene manual Flow studio, copy prompt, scene navigation, upload controls and video source remain available.');
    await closeDialog('#content-dialog');
    assert.deepEqual(errors, []);
  } finally {
    if (previousFeedback) await db.setSetting('channel_editorial_feedback', previousFeedback);
    else await db.executeQuery("DELETE FROM settings WHERE key = 'channel_editorial_feedback'");
    for (const id of lessons) {
      await db.executeQuery('DELETE FROM content_ideas WHERE recommendation_key IS NOT NULL AND planning_context LIKE ?', [`%${id}%`]);
      await db.executeQuery('DELETE FROM learning_recommendations WHERE id = ?', [id]);
    }
    for (const id of references) await db.executeQuery('DELETE FROM channel_references WHERE id = ?', [id]);
    for (const [id, prior] of restoredIdeas) await db.executeQuery('UPDATE content_ideas SET planning_context = ?, status = ?, updated_at = ? WHERE id = ?', [prior.planning_context, prior.status, prior.updated_at, id]);
    await db.close();
    await page.goto(base); await page.waitForSelector('[data-recommendation-card]');
    await capture('home-final.png');
    await page.locator('[data-view="references"]').click(); await capture('competitor-desk-final.png');
    await browser.close();
  }
  const result = { passed: checks.length, checks, browserErrors: errors, screenshots: output, fixturePolicy: 'Disposable browser fixtures removed; creator-note fixture was never a verified competitor lesson.' };
  await fs.writeFile(path.join(output, 'acceptance.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) desktopAcceptance().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { desktopAcceptance };
