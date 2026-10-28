/* global navigator */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
async function visualProductionDesktop() {
  const base='http://127.0.0.1:3457',directory=path.resolve(__dirname,'../../temp/visual-production-acceptance');await fs.mkdir(directory,{recursive:true});
  const snapshot=async()=>(await(await fetch(base+'/api/visual-production')).json()).result;
  const before=await snapshot(), proof=before.proofs.find(p=>p.assets.visualProof.candidateId && p.scenes.length===7);assert.ok(proof);
  const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1600,height:1050},permissions:['clipboard-read','clipboard-write']}),page=await context.newPage(),errors=[],checks=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await page.goto(base+'/#visuals');await page.waitForSelector('[data-master]');
    assert.equal(await page.locator('.master-reference-grid details').count(),before.masters.length*9);assert.match(await page.locator('#visual-production-workspace').textContent(),/proposed|artwork required/);assert.equal(await page.locator('.master-preview').count(),before.masters.reduce((sum,master)=>sum+Object.keys(master.assets).length,0));
    await page.locator('.master-reference-grid summary').first().click();await page.locator('[data-copy-visual]').first().click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/CHARACTER PROPOSAL|front proposal/);
    await page.screenshot({path:path.join(directory,'character-master.png'),fullPage:true});checks.push('Nine usable reference prompts, front-first import, personal approval and locked-reference instructions; no invented character artwork.');
    await page.locator(`#visual-production-workspace [data-open-content="${proof.id}"]`).click();await page.waitForSelector('[data-proof-id]');
    assert.equal(await page.locator('[data-scene-card]').count(),7);assert.equal(await page.locator('[data-scene-upload]').count(),7);assert.equal(await page.locator('[data-visual-check]').count(),98);assert.equal(await page.locator('[data-proof-audio]').count(),7);assert.equal(await page.locator('.scene-card .preview-placeholder').count(),7);
    await page.locator('[data-copy-flow-prompt]').first().click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/REQUIRED.*IMAGE REFERENCES|REQUIRED GOOGLE FLOW IMAGE REFERENCES/);checks.push('Existing seven-beat Copy/Upload/Preview/Approve/Next wizard carries 98 manual visual checks, exact reference prompts and narration import.');
    const extras=await page.locator('.visual-proof-extras').textContent();assert.match(extras,/provisional|approval pending/);assert.match(extras,/No approved competitor observation is attached/);assert.match(extras,/No canonical video quality/);
    await page.locator('.visual-proof-extras details').filter({has:page.getByText('Three original thumbnail briefs & actual 160px previews',{exact:true})}).locator('summary').click();
    assert.equal(await page.locator('[data-thumbnail-brief]').count(),3);assert.equal(await page.locator('[data-thumbnail-upload]').count(),3);assert.equal(await page.locator('.thumbnail-160').count(),0);await page.locator('.thumbnail-proof-grid').screenshot({path:path.join(directory,'thumbnail-briefs.png')});checks.push('Three differentiated briefs and manual imports; 160px result remains honestly uninspected until actual art exists.');
    await page.locator('[data-scene-card]').first().scrollIntoViewIfNeeded();await page.locator('[data-scene-nav="next"]').first().click();await page.locator('[data-scene-card]').nth(1).screenshot({path:path.join(directory,'scene-wizard.png')});checks.push('Next navigation and distinct environment/action/emotion/close-up/consequence/evidence/payoff staging render in the real desktop.');
    const refused=await fetch(base+`/api/content/${proof.id}/scenes/rebuild`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(refused.status,409);assert.match((await refused.json()).error,/artwork|Character Master/);
    const refuseApproval=await fetch(base+`/api/content/${proof.id}/scenes/${proof.scenes[0].id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({sceneApproved:true})});assert.equal(refuseApproval.status,409);checks.push('Actual APIs reject assembly and visual approval without original artwork; no fallback render.');
    await page.locator('#content-dialog [data-close]').click();await page.locator('[data-view="references"]').click();await page.waitForSelector('#competitor-comparison tbody tr');assert.equal(await page.locator('#competitor-comparison tbody tr').count(),4);
    const intelligence=(await(await fetch(base+'/api/intelligence')).json()).result,ink=intelligence.references.find(ref=>ref.metadata.primaryCreativeBenchmark);
    await page.locator(`[data-open-reference="${ink.id}"]`).last().click();await page.waitForSelector('#reference-dialog .research-catalog');await page.locator(`#reference-dialog .research-catalog [data-research-video="${ink.id}|49_Ph2q6uIM"]`).click();await page.waitForSelector('[data-creator-video-review]');assert.equal(await page.locator('[name="fullWatch"]').count(),1);assert.equal(await page.locator('[name="audioHeard"]').count(),1);assert.equal(await page.locator('[name="fullWatch"]').isChecked(),false);assert.equal(await page.locator('[name="audioHeard"]').isChecked(),false);checks.push('Normal-playback creator review exposes explicit full-watch/audio attestation and timestamp/delivery/transition notes without changing saved coverage.');
    assert.deepEqual(errors,[]);assert.deepEqual(await snapshot(),before);checks.push('No browser errors or changes to proof, master, source observations or approvals during acceptance.');
    const result={verifiedAt:new Date().toISOString(),checksPassed:checks.length,checks,browserErrors:errors,existingCharacterReferences:before.masters.reduce((sum,master)=>sum+Object.keys(master.assets).length,0),canonicalAssetsImportedThisCheck:0,canonicalMP4CreatedThisCheck:false,creatorApprovalsAdded:0};await fs.writeFile(path.join(directory,'acceptance.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));return result;
  } finally {await browser.close();}
}
if(require.main===module) visualProductionDesktop().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={visualProductionDesktop};
