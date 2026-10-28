/* global navigator */
// Read-only acceptance against the creator's running Studio. No image import or Flow generation.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

async function flowpilotDesktop(options = {}) {
  const base = options.base || 'http://127.0.0.1:3457';
  const directory = path.resolve(__dirname, '../../temp/flowpilot-desktop-acceptance');
  await fs.mkdir(directory, { recursive: true });
  const read = async route => {
    const response = await fetch(base + route);
    const data = await response.json();
    assert.equal(response.ok, true, `${route}: ${data.error || response.status}`);
    return data.result || data;
  };
  const protectedState = async () => {
    const intelligence = await read('/api/intelligence');
    return {
      profile: intelligence.profile,
      channel: intelligence.channel,
      references: intelligence.references,
      memory: intelligence.memory,
      recommendationIds: intelligence.recommendations.map(item => item.id),
      visuals: await read('/api/visual-production'),
      legacyProduction: await read('/api/content/prod_fixture_sunk_cost_pattern')
    };
  };
  const before = await protectedState();
  const proof = before.visuals.proofs.find(item => item.scenes.length === 7);
  assert.ok(proof, 'Saved seven-scene provisional proof exists');
  const checks = [], errors = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1050 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(base + '/#overview');
    await page.waitForSelector('[data-recommendation-card]');
    assert.equal(await page.locator('[data-recommendation-card]').count(), 3);
    assert.equal(before.references.length, 4);
    assert.equal(new Set(before.references.map(ref => ref.metadata.verifiedChannelId)).size, 4);
    checks.push('Four approved competitor identities and three Home recommendations remain available.');

    await page.locator('[data-view="visuals"]').click();
    await page.waitForSelector('[data-master]');
    assert.equal(await page.locator('.master-reference-grid details').count(), before.visuals.masters.length * 9);
    await page.locator(`#visual-production-workspace [data-open-content="${proof.id}"]`).click();
    await page.waitForSelector('[data-scene-card]');
    assert.equal(await page.locator('[data-scene-card]').count(), 7);
    assert.equal(await page.locator('[data-scene-upload]').count(), 7);
    assert.equal(await page.locator('[data-copy-flow-prompt]').count(), 7);
    assert.equal(await page.locator('[data-scene-field="sceneApproved"]').count(), 7);
    checks.push('The saved Character Master and seven-scene Copy/Upload/Preview/Approve/Next wizard remain intact.');

    await page.waitForSelector('[data-flowpilot-panel]');
    const panelText = await page.locator('[data-flowpilot-panel]').first().textContent();
    assert.match(panelText, /FlowPilot/i);
    assert.match(panelText, /connected|disconnected|pair/i);
    await page.locator('[data-flowpilot-panel]').first().screenshot({ path: path.join(directory, 'flowpilot-status.png'), animations: 'disabled' });
    const liveButtons = page.getByRole('button', { name: /generate via flowpilot/i });
    // Unpaired/offline browsers must never expose an enabled live generation action.
    if (/disconnected|not paired|unpaired/i.test(panelText)) {
      for (const button of await liveButtons.all()) assert.equal(await button.isDisabled(), true);
      checks.push('Disconnected FlowPilot leaves live generation unavailable and preserves manual artwork upload.');
    } else {
      checks.push('The real saved FlowPilot status is visible; this read-only check did not authorize any live generation.');
    }

    await page.locator('[data-copy-flow-prompt]').first().click();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /16:9/);
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /IMAGE REFERENCES|Character Master/);
    await page.locator('[data-scene-nav="next"]').first().click();
    checks.push('Manual prompt copy and Next navigation work without invoking the extension.');
    await page.locator('#content-dialog [data-close]').click();

    await page.locator('[data-view="pipeline"]').click();
    await page.locator('#pipeline-list [data-open-content="prod_fixture_sunk_cost_pattern"]').click();
    await page.waitForSelector('[data-scene-card]');
    assert.equal(await page.locator('[data-scene-card]').count(), 5);
    assert.equal(await page.locator('[data-scene-upload]').count(), 5);
    assert.equal(await page.locator('[data-copy-flow-prompt]').count(), 5);
    await page.locator('#content-dialog').screenshot({ path: path.join(directory, 'legacy-manual-fallback.png'), animations: 'disabled' });
    checks.push('The earlier five-scene production retains its artwork and manual Flow controls.');
    assert.deepEqual(errors, []);
    assert.deepEqual(await protectedState(), before);
    checks.push('Browser acceptance changed no project art, source observations, approvals, profile or published history.');
    const result = { verifiedAt: new Date().toISOString(), passed: checks.length, checks, browserErrors: errors, offlineOnly: true, liveGoogleFlowGeneration: false, canonicalAssetsImported: 0, creatorApprovalsAdded: 0 };
    await fs.writeFile(path.join(directory, 'acceptance.json'), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result, null, 2));
    return result;
  } finally { await browser.close(); }
}

if (require.main === module) flowpilotDesktop().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { flowpilotDesktop };
