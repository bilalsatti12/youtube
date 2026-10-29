// Isolated technical images only. No creator records, generation or visual approval are used.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const express=require('express');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {VisualProductionService}=require('../../utils/visual-production-service');
const {registerVisualProductionAPI}=require('../../utils/visual-production-api');
const {MASTER_CHECKS,masterPrompt,proofPlan}=require('../../utils/visual-proof-plan');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');

async function characterFrontPlanTests() {
  const tempRoot=path.resolve(__dirname,'../../temp');await fs.mkdir(tempRoot,{recursive:true});
  const directory=await fs.mkdtemp(path.join(tempRoot,'character-front-plan-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const service=new VisualProductionService(db,null,{dataRoot:path.join(directory,'media')});
  const checks=[],mark=name=>checks.push(name),image=async index=>sharp({create:{width:1280,height:720,channels:3,background:{r:30+index*7,g:68,b:95}}}).png().toBuffer();
  let server;
  try {
    let parent=await service.propose({name:'Aru disposable reference fixture',design:'Original expressive oval face stickman',proportions:'5.5 heads',wardrobe:'Clay wrap on character left with pale waist tie',palette:'Teal clay birch under camera-left daylight',historicalVariant:'Fictional illustrative maker only'});
    parent=await service.importMaster(parent.id,'front',{buffer:await image(0),rightsConfirmed:true});
    parent.assets.front.generationEvidence={provider:'DISPOSABLE_TEST_ONLY',creatorApproved:false,outputsRequested:1};
    await db.executeQuery('UPDATE character_masters SET assets=? WHERE id=?',[JSON.stringify(parent.assets),parent.id]);parent=await service.master(parent.id);
    const parentRow=await db.getRow('SELECT * FROM character_masters WHERE id=?',[parent.id]),sourceBytes=await fs.readFile(parent.assets.front.path);
    const revise=()=>service.reviseMaster(parent.id,{confirmed:true,revision:parent.revision,frontSha256:parent.assets.front.sha256,reason:'Expressive face and simpler limbs while preserving original identity.'});
    const target=await revise(),initialTarget=await db.getRow('SELECT * FROM character_masters WHERE id=?',[target.id]);
    const plan=await service.characterFrontPlan(target.id);
    assert.equal(plan.ready,true);assert.equal(plan.kind,'character_reference');assert.equal(plan.masterId,target.id);assert.equal(plan.revision,2);assert.equal(plan.slot,'front');
    assert.equal(plan.source.masterId,parent.id);assert.equal(plan.source.sha256,parent.assets.front.sha256);assert.equal(plan.source.size,sourceBytes.length);assert.equal(plan.source.approvalStatus,'unapproved_revision_reference');assert.equal(plan.source.canonicalForTarget,false);
    assert.equal(plan.source.previewUrl,`/api/visual-production/masters/${encodeURIComponent(parent.id)}/assets/front?v=${plan.source.sha256}`);
    assert.equal(plan.source.url,`/api/visual-production/masters/${encodeURIComponent(target.id)}/revision-reference`);
    assert.equal(plan.source.path,await fs.realpath(parent.assets.front.path));assert.equal(Object.keys(plan.source).includes('path'),false);assert.ok(!JSON.stringify(plan).includes(directory));
    assert.equal(plan.promptSha256,digest(plan.prompt));assert.equal(plan.liveGenerationAuthorized,false);assert.equal(plan.canonicalMasterApproved,false);
    mark('The front plan binds an empty proposed revision to exact preserved parent bytes without exposing its filesystem path or implying approval.');

    for(const fragment of ['UNAPPROVED historical revision reference',parent.id,parent.assets.front.sha256,"CHARACTER'S LEFT shoulder","VIEWER'S RIGHT",'one clean simple mineral-teal stick line','independent brows','kneecaps','No live generation'])assert.ok(plan.prompt.includes(fragment),fragment);
    assert.equal(plan.prompt,masterPrompt(target,'front'));assert.ok(plan.prompt.length<6000);
    const manual=await service.referencePlan(target.id,'front');assert.equal(manual.source.sha256,plan.source.sha256);assert.equal(await service.revisionReference(target.id),plan.source.path);
    mark('Aru revision prompt and manual attachment instructions identify the actual r1 hash and explicit expression, limb, outfit and orientation refinements.');

    const app=express();app.use(express.json());
    const protect=(req,res,next)=>req.get('x-character-fixture')==='isolated-fixture'?next():res.status(401).json({error:'Fixture creator authentication required'});
    registerVisualProductionAPI({app,scenes:{proofService:()=>service}},protect);
    server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
    const base=`http://127.0.0.1:${server.address().port}/api/visual-production/masters/${target.id}`,headers={'x-character-fixture':'isolated-fixture'};
    assert.equal((await fetch(base+'/front-plan')).status,401);assert.equal((await fetch(base+'/revision-reference')).status,401);
    const beforePlan=JSON.stringify(await db.getAllRows('SELECT * FROM character_masters ORDER BY created_at'));
    const execute=db.executeQuery,setSetting=db.setSetting;db.executeQuery=async()=>assert.fail('Read-only front plan attempted a write');db.setSetting=async()=>assert.fail('Read-only front plan attempted settings write');
    try {
      for(let index=0;index<2;index++){const response=await fetch(base+'/front-plan',{headers});assert.equal(response.status,200);const body=await response.json();assert.equal(body.result.source.sha256,plan.source.sha256);assert.ok(!JSON.stringify(body).includes(directory));}
      const response=await fetch(base+'/revision-reference',{headers});assert.equal(response.status,200);assert.equal(digest(Buffer.from(await response.arrayBuffer())),plan.source.sha256);
    } finally {db.executeQuery=execute;db.setSetting=setSetting;}
    assert.equal(JSON.stringify(await db.getAllRows('SELECT * FROM character_masters ORDER BY created_at')),beforePlan);
    mark('Protected front-plan and exact-image download APIs perform no database/settings writes and deliver the real source bytes.');

    const changedSpec={...target.spec,lineage:{...target.lineage,parentRevision:99}};
    await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[JSON.stringify(changedSpec),target.id]);assert.equal((await service.characterFrontPlan(target.id)).ready,false);
    changedSpec.lineage={...target.lineage,parentFrontSha256:'0'.repeat(64)};
    await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[JSON.stringify(changedSpec),target.id]);assert.equal((await service.characterFrontPlan(target.id)).ready,false);
    await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[initialTarget.spec,target.id]);
    await fs.writeFile(parent.assets.front.path,await image(1));assert.equal((await service.characterFrontPlan(target.id)).ready,false);await assert.rejects(service.revisionReference(target.id),/unavailable/);await fs.writeFile(parent.assets.front.path,sourceBytes);
    mark('Wrong parent revision/hash and changed parent bytes block reference preparation and download.');

    const outside=path.join(directory,'outside-reference.png');await fs.writeFile(outside,sourceBytes);
    const externalAssets={...parent.assets,front:{...parent.assets.front,path:outside}};
    await db.executeQuery('UPDATE character_masters SET assets=? WHERE id=?',[JSON.stringify(externalAssets),parent.id]);assert.equal((await service.characterFrontPlan(target.id)).ready,false);
    externalAssets.front={...parent.assets.front,rightsConfirmed:false};
    await db.executeQuery('UPDATE character_masters SET assets=? WHERE id=?',[JSON.stringify(externalAssets),parent.id]);assert.equal((await service.characterFrontPlan(target.id)).ready,false);
    await db.executeQuery('UPDATE character_masters SET assets=? WHERE id=?',[parentRow.assets,parent.id]);
    mark('An out-of-root or rights-unconfirmed parent image cannot be attached through the revision plan.');

    const bytes=await image(2),evidence={provider:'flowpilot_local',jobId:'isolated_job',extensionJobId:'isolated_extension_job',contractHash:'c'.repeat(64),downloadId:4,sha256:digest(bytes),referenceHashes:[plan.source.sha256],transfer:'creator_selected_native_download',creatorApproved:true};
    const options={expectedSnapshotHash:plan.targetSnapshotHash,generationEvidence:evidence};
    await db.executeQuery('UPDATE character_masters SET approval=? WHERE id=?',[JSON.stringify({planningNote:'Changed after preparation'}),target.id]);
    await assert.rejects(service.importMaster(target.id,'front',{buffer:bytes,rightsConfirmed:true},options),/changed since job preparation/);
    await db.executeQuery('UPDATE character_masters SET approval=? WHERE id=?',[initialTarget.approval,target.id]);
    await assert.rejects(service.importMaster(target.id,'front',{buffer:bytes,rightsConfirmed:true},{...options,generationEvidence:{...evidence,referenceHashes:['0'.repeat(64)]}}),/exact parent reference/);
    await assert.rejects(service.importMaster(target.id,'front',{buffer:bytes,rightsConfirmed:true},{...options,generationEvidence:{...evidence,sha256:'0'.repeat(64)}}),/result hash/);
    mark('Stale target snapshots and mismatched result or source hashes are rejected before a job import.');

    const imported=await service.importMaster(target.id,'front',{buffer:bytes,rightsConfirmed:true},options);
    assert.equal(imported.status,'proposed');assert.equal(imported.designReview,null);assert.equal(imported.assets.front.sha256,digest(bytes));assert.equal(imported.assets.front.generationEvidence.jobId,evidence.jobId);
    assert.equal(imported.assets.front.generationEvidence.sourceFrontSha256,plan.source.sha256);assert.equal(imported.assets.front.generationEvidence.masterRevision,2);assert.equal(imported.assets.front.generationEvidence.creatorApproved,false);
    assert.equal((await service.characterFrontPlan(target.id)).ready,false);await assert.rejects(service.importMaster(target.id,'front',{buffer:await image(3),rightsConfirmed:true},options),/preserved/);
    await assert.rejects(service.approveMaster(target.id,{confirmed:true,checks:Object.fromEntries(MASTER_CHECKS.map(key=>[key,true])),reviewReferenceHash:imported.reviewReferenceHash}),/Missing/);
    mark('Job provenance and image metadata commit atomically; import stays proposed, cannot replace itself, and does not bypass nine-reference approval.');

    const manualTarget=await revise();
    const manualImport=await service.importMaster(manualTarget.id,'front',{buffer:await image(4),rightsConfirmed:true,generationEvidence:evidence,expectedSnapshotHash:'untrusted-file-property'});
    assert.equal(manualImport.assets.front.generationEvidence,undefined);
    mark('Public file properties cannot inject server-only job provenance or snapshot options.');

    const raceTarget=await revise(),racePlan=await service.characterFrontPlan(raceTarget.id),originalStore=service.storeImage;let rejectedPath;
    service.storeImage=async(...args)=>{const output=await originalStore.apply(service,args);rejectedPath=output;await db.executeQuery('UPDATE character_masters SET approval=? WHERE id=?',[JSON.stringify({planningNote:'Concurrent change'}),raceTarget.id]);return output;};
    try {await assert.rejects(service.importMaster(raceTarget.id,'front',{buffer:await image(5),rightsConfirmed:true},{expectedSnapshotHash:racePlan.targetSnapshotHash,generationEvidence:{...evidence,sha256:undefined}}),/changed during import/);}
    finally {service.storeImage=originalStore;}
    await assert.rejects(fs.stat(rejectedPath),{code:'ENOENT'});assert.deepEqual((await service.master(raceTarget.id)).assets,{});
    mark('A revision changed during asynchronous import loses no data or provenance and its rejected new file is cleaned up.');

    await db.executeQuery("UPDATE character_masters SET status='approved',approval=? WHERE id=?",[JSON.stringify({locked:true}),raceTarget.id]);assert.equal((await service.characterFrontPlan(raceTarget.id)).ready,false);
    await assert.rejects(service.importMaster(raceTarget.id,'front',{buffer:await image(6),rightsConfirmed:true},{expectedSnapshotHash:racePlan.targetSnapshotHash,generationEvidence:evidence}),/locked/);
    assert.deepEqual(await db.getRow('SELECT * FROM character_masters WHERE id=?',[parent.id]),parentRow);assert.deepEqual(await fs.readFile(parent.assets.front.path),sourceBytes);
    mark('Locked targets remain protected and every plan/import test preserves the original parent record, file and provenance.');

    const story=proofPlan({title:'DISPOSABLE story plan',evidence:[]},target);assert.equal(story.scenes.length,7);assert.equal(story.totalDuration,54);assert.deepEqual(story.scenes.slice(0,2).map(scene=>scene.duration),[6,8]);
    assert.ok(story.scenes.slice(0,2).every(scene=>scene.flowMetadata.action.startsWith('ONE still moment:')));assert.notEqual(story.scenes[0].flowMetadata.cameraFraming,story.scenes[1].flowMetadata.cameraFraming);
    for(const scene of story.scenes.slice(0,2)){assert.equal(scene.flowMetadata.evidenceTier,'dramatized_illustration');assert.match(scene.flowMetadata.reconstructionNote,/not a recovered historical episode/);assert.equal(scene.assetType,'missing');}
    mark('The same seven-beat54s plan starts with two distinct single-action illustrated scenes, not invented images or historical claims.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,canonicalRecordsChanged:false,liveGenerations:0};
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.close();assert.ok(path.resolve(directory).startsWith(tempRoot+path.sep));await fs.rm(directory,{recursive:true,force:true});
  }
}
if(require.main===module)characterFrontPlanTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={characterFrontPlanTests};
