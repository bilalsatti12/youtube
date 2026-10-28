// Disposable isolated artwork only. These tests never approve or alter creator records.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {VisualProductionService}=require('../../utils/visual-production-service');
const {MASTER_SLOTS,MASTER_CHECKS}=require('../../utils/visual-proof-plan');

async function characterMasterReviewTests() {
  const directory=await fs.mkdtemp(path.resolve(__dirname,'../../temp/character-review-test-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const service=new VisualProductionService(db,null,{dataRoot:directory});
  const checks=[],mark=name=>checks.push(name),all=Object.fromEntries(MASTER_CHECKS.map(key=>[key,true]));
  const image=index=>sharp({create:{width:320,height:240,channels:3,background:{r:20+(index%25)*8,g:50+Math.floor(index/25)*30,b:140}}}).png().toBuffer();
  const spec={name:'DISPOSABLE Aru review fixture',design:'Original expressive oval-face stickman',proportions:'5.5 head units',wardrobe:'Clay wrap on character left shoulder and pale waist tie',palette:'Teal outline, clay, pale birch; soft daylight from camera left',historicalVariant:'Illustrative maker, no authenticated person or outfit'};
  try {
    let master=await service.propose(spec);
    assert.equal(master.slots.length,9);assert.deepEqual(master.reviewHistory,[]);assert.equal(master.designReview,null);
    await assert.rejects(service.approveMaster(master.id,{confirmed:true,checks:all}),/Missing/);mark('Nine-reference and all-six-check lock requirements stay intact');
    master=await service.importMaster(master.id,'front',{buffer:await image(1),rightsConfirmed:true});
    const frontBytes=await fs.readFile(master.assets.front.path);
    const provenance={provider:'DISPOSABLE_TEST_ONLY',outputsRequested:1,creatorApproved:false};
    master.assets.front.generationEvidence=provenance;
    await db.executeQuery('UPDATE character_masters SET assets=? WHERE id=?',[JSON.stringify(master.assets),master.id]);
    master=await service.master(master.id);
    const original=JSON.parse(JSON.stringify({id:master.id,revision:master.revision,front:master.assets.front,spec:master.spec}));
    const binding={frontSha256:master.assets.front.sha256,revision:master.revision};
    await assert.rejects(service.importMaster(master.id,'front',{buffer:await image(2),rightsConfirmed:true}),/preserved/);
    assert.deepEqual((await service.master(master.id)).assets.front,original.front);assert.deepEqual(await fs.readFile(original.front.path),frontBytes);mark('Existing front file, hash, revision and generation provenance cannot be overwritten');
    const pending=await service.referencePlan(master.id,'side');assert.equal(pending.ready,false);assert.equal(pending.reference,null);assert.match(pending.blockedReasons.join(' '),/Creator approval/);
    assert.equal(pending.liveGenerationAuthorized,false);assert.equal(pending.submissionSupported,false);mark('Derived preparation is blocked before front design approval and never authorizes submission');
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'approve',confirmed:'true'}),/Explicit/);
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'approve',confirmed:true,revision:2}),/current front/);
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'approve',confirmed:true,frontSha256:'0'.repeat(64)}),/current front/);
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'request_revision',confirmed:true,feedback:'short'}),/10 to 3000/);
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'feedback',confirmed:true,feedback:{text:'bad type'}}),/text/);mark('Creator confirmation, exact hash/revision and feedback validation reject ambiguous or stale reviews');
    master=await service.importMaster(master.id,'side',{buffer:await image(3),rightsConfirmed:true});assert.equal(master.status,'proposed');
    master=await service.reviewDesign(master.id,{...binding,action:'approve',confirmed:true,feedback:'Keep the distinctive left shoulder fold.'});
    assert.equal(master.designReview.status,'approved');assert.equal(master.status,'proposed');assert.equal(master.approval.locked,undefined);assert.equal(master.slots.length,9);mark('Front approval is separate from the full Character Master lock and preserves draft imports');
    master=await service.reviewDesign(master.id,{...binding,action:'feedback',confirmed:true,feedback:'Keep hands simple and the facial expression readable.'});
    assert.equal(master.designReview.status,'approved');assert.equal(master.reviewHistory.length,2);mark('Feedback is recorded with exact image identity without silently changing approval');
    const prepared=await service.referencePlan(master.id,'curiosity');
    assert.equal(prepared.ready,true);assert.equal(prepared.reference.sha256,binding.frontSha256);assert.equal(prepared.reference.byteLength,frontBytes.length);assert.equal(prepared.reference.contentType,'image/png');
    assert.equal(prepared.reference.path,undefined);assert.equal(prepared.liveGenerationAuthorized,false);assert.equal(prepared.submissionSupported,false);
    assert.equal(prepared.reference.url,`/api/visual-production/masters/${master.id}/assets/front`);mark('Prepared reference is a safe byte-size/hash/download contract for the intact approved front');
    for (const [slot] of MASTER_SLOTS.filter(([key])=>key!=='front')) {
      const plan=await service.referencePlan(master.id,slot);
      for (const requirement of ['Face identity:','Silhouette:','Body proportions:','Outfit:','Shoulder-wrap orientation:','Colors:','Lighting conventions:','Distinctive styling:']) assert.ok(plan.prompt.includes(requirement),`${slot}: ${requirement}`);
      assert.ok(plan.prompt.includes(binding.frontSha256));assert.match(plan.prompt,/never mirror or swap shoulders/);assert.match(plan.prompt,/No live generation is authorized/);
    }mark('Every derived prompt explicitly preserves face, silhouette, proportions, outfit, shoulder orientation, colors, lighting and styling');
    const oldSnapshot=await service.master(master.id);
    master=await service.reviewDesign(master.id,{...binding,action:'request_revision',confirmed:true,feedback:'Simplify limb anatomy and make the face more expressive.'});
    assert.equal(master.designReview.status,'revision_requested');assert.equal((await service.referencePlan(master.id,'effort')).ready,false);
    await assert.rejects(service.updateMasterSnapshot(oldSnapshot,{approval:oldSnapshot.approval}),/changed during review/);mark('Revision requests revoke early design readiness and stale concurrent writes cannot erase newer review history');
    await assert.rejects(service.reviseMaster(master.id,{...binding,confirmed:false,reason:'Simplify the anatomy and expression.'}),/Confirm/);
    await assert.rejects(service.reviseMaster(master.id,{...binding,confirmed:true,reason:'bad'}),/10 to 3000/);
    await assert.rejects(service.reviseMaster(master.id,{...binding,confirmed:true,reason:'Simplify the anatomy and expression.',spec:{lineage:{}}}),/Unknown/);
    const parentBefore=await service.master(master.id);
    const revision=await service.reviseMaster(master.id,{...binding,confirmed:true,reason:'Simplify the anatomy and expression.',spec:{design:'Original expressive stickman with cleaner simpler limbs'}});
    assert.notEqual(revision.id,master.id);assert.equal(revision.revision,2);assert.equal(revision.status,'proposed');assert.deepEqual(revision.assets,{});assert.deepEqual(revision.approval,{});
    assert.equal(revision.lineage.parentId,master.id);assert.equal(revision.lineage.rootId,master.id);assert.equal(revision.lineage.parentFrontSha256,binding.frontSha256);
    assert.deepEqual(await service.master(master.id),parentBefore);assert.deepEqual(await fs.readFile(original.front.path),frontBytes);mark('Explicit revision creates a separate blank proposal with lineage while preserving the complete original record and file');
    master=await service.reviewDesign(master.id,{...binding,action:'approve',confirmed:true});
    for (const [index,[slot]] of MASTER_SLOTS.entries()) if (!master.assets[slot]) master=await service.importMaster(master.id,slot,{buffer:await image(index+5),rightsConfirmed:true});
    assert.equal(master.reviewHistory.length,4);assert.equal(master.designReview.status,'approved');assert.deepEqual(master.assets.front,original.front);mark('Derived imports preserve front provenance and creator review history');
    await assert.rejects(service.approveMaster(master.id,{confirmed:true,checks:{}}),/all Character Master checks/);
    const displayedInventoryHash=master.reviewReferenceHash;
    master=await service.importMaster(master.id,'side',{buffer:await image(28),rightsConfirmed:true});
    assert.notEqual(master.reviewReferenceHash,displayedInventoryHash);
    await assert.rejects(service.approveMaster(master.id,{confirmed:true,checks:all,reviewReferenceHash:displayedInventoryHash}),/inventory changed/);
    await assert.rejects(service.approveMaster(master.id,{confirmed:true,checks:all}),/inventory changed/);
    assert.equal((await service.master(master.id)).status,'proposed');mark('A replaced proposed reference invalidates the displayed nine-image review and cannot be locked with a stale or missing inventory hash');
    master=await service.approveMaster(master.id,{confirmed:true,checks:all,reviewReferenceHash:master.reviewReferenceHash});assert.equal(master.status,'approved');assert.equal(master.approval.locked,true);assert.equal(master.reviewHistory.at(-1).action,'full_master_approval');
    const referenceHash=master.approval.referenceHash;
    master=await service.reviewDesign(master.id,{...binding,action:'feedback',confirmed:true,feedback:'Keep this approved character as the continuity reference.'});
    assert.equal(master.approval.referenceHash,referenceHash);assert.equal(master.status,'approved');
    await assert.rejects(service.reviewDesign(master.id,{...binding,action:'request_revision',confirmed:true,feedback:'Try a new version with simpler hands.'}),/locked/);
    await assert.rejects(service.importMaster(master.id,'side',{buffer:await image(30),rightsConfirmed:true}),/locked/);mark('Full explicit nine-reference approval locks artwork; later feedback cannot unlock it or replace references');
    let legacy=await service.propose({...spec,name:'DISPOSABLE existing manual workflow'});
    for (const [index,[slot]] of MASTER_SLOTS.entries()) legacy=await service.importMaster(legacy.id,slot,{buffer:await image(index+31),rightsConfirmed:true});
    legacy=await service.approveMaster(legacy.id,{confirmed:true,checks:all,reviewReferenceHash:legacy.reviewReferenceHash});assert.equal(legacy.status,'approved');assert.equal(legacy.designReview.status,'approved');mark('Existing explicit full-nine and six-check manual lock remains valid without a new mandatory early-review step');
    let tampered=await service.propose({...spec,name:'DISPOSABLE tamper guard'});
    tampered=await service.importMaster(tampered.id,'front',{buffer:await image(50),rightsConfirmed:true});
    await fs.writeFile(tampered.assets.front.path,await image(51));
    assert.equal((await service.referencePlan(tampered.id,'side')).ready,false);
    await assert.rejects(service.reviewDesign(tampered.id,{action:'approve',confirmed:true,revision:1,frontSha256:tampered.assets.front.sha256}),/intact/);
    await assert.rejects(service.importMaster(tampered.id,'side',{buffer:await image(52),rightsConfirmed:true}),/missing or changed/);mark('Tampered front bytes block approval, derived preparation and dependent imports');
    let racing=await service.propose({...spec,name:'DISPOSABLE concurrent import fixture'});
    racing=await service.importMaster(racing.id,'front',{buffer:await image(60),rightsConfirmed:true});
    const originalImage=service.image.bind(service);let arrived=0,release;
    const barrier=new Promise(resolve=>{release=resolve;});
    service.image=async(...args)=>{const info=await originalImage(...args);arrived++;if(arrived===2) release();await barrier;return info;};
    let outcomes;
    try { outcomes=await Promise.allSettled([
      service.importMaster(racing.id,'side',{buffer:await image(61),rightsConfirmed:true}),
      service.importMaster(racing.id,'curiosity',{buffer:await image(62),rightsConfirmed:true})
    ]); } finally {service.image=originalImage;}
    assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);assert.equal(outcomes.filter(result=>result.status==='rejected').length,1);
    assert.equal(Object.keys((await service.master(racing.id)).assets).length,2);
    assert.equal((await fs.readdir(path.join(directory,'character-masters',racing.id))).length,2);mark('Concurrent imports cannot lose another accepted asset and remove the rejected write file');
    const serial=JSON.stringify(await service.master(master.id));assert.ok(!serial.includes('snapshot'));assert.equal(crypto.createHash('sha256').update(frontBytes).digest('hex'),binding.frontSha256);mark('Internal compare-and-swap snapshots are not exposed by safe summary serialization');
    return {passed:checks.length,checks,canonicalRecordsChanged:false,liveGenerations:0};
  } finally {await db.close();await fs.rm(directory,{recursive:true,force:true});}
}
if (require.main===module) characterMasterReviewTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={characterMasterReviewTests};
