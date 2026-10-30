// Isolated synthetic fixtures only. No creator database, provider, browser or paid generation is used.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const express=require('express');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {ManualProductionService,POLICY}=require('../../utils/manual-production-service');
const {registerManualProductionAPI}=require('../../utils/manual-production-api');
const {VISUAL_CHECKS,MASTER_CHECKS}=require('../../utils/visual-proof-plan');
const {runFFmpeg}=require('../../utils/ffmpeg');
const {AIVideoGenerator}=require('../../utils/ai-video-generator');
const {OperatorService}=require('../../utils/operator-service');
const {normalized}=require('../../utils/narration-shot-planner');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const checks=Object.fromEntries(VISUAL_CHECKS.map(key=>[key,true]));
const image=(index,width=1280,height=720)=>sharp({create:{width,height,channels:3,background:{r:20+index*7,g:70+index,b:130-index}}}).png().toBuffer();

async function manualProductionServiceTests(){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-manual-service-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');
  let server;
  const results=[],mark=value=>results.push(value);
  try{
    await db.initialize();
    const scenes=new SceneRepairService(db,{}, {dataRoot:directory}),proof=scenes.proofService();
    let service=new ManualProductionService(db,scenes);
    const addProduction=async(id,parents)=>{
      await db.saveProductionData({id,status:'awaiting_artwork',assets:{preservedAuditMarker:'DO_NOT_REPLACE'},timeline:{},priority:1,estimatedDuration:parents.reduce((sum,s)=>sum+s.duration,0)});
      await db.replaceProductionScenes(id,parents);
      return db.listProductionScenes(id);
    };
    const approvePlan=async id=>{const status=await service.status(id);return service.approveStoryboard(id,{confirmed:true,planHash:status.storyboard.planHash});};
    const current=async(id,shotId)=>(await service.status(id,{shotId})).shots[0];
    const approveImage=async(id,shotId)=>{const shot=await current(id,shotId);return service.review(id,shotId,{expectedRevision:shot.revision,confirmed:true,action:'approve',rightsConfirmed:true,checks});};
    let master=await proof.propose({name:'DISPOSABLE manual-only identity',design:'Original expressive oval head and simple stick limbs',proportions:'Original five-head-unit silhouette',wardrobe:'Clay wrap on character left shoulder',palette:'Birch, teal and clay',historicalVariant:'Fictional maker used only in technical tests'});
    master=await proof.importMaster(master.id,'front',{buffer:await image(1,320,240),rightsConfirmed:true});
    const masterBinding={masterId:master.id,masterRevision:master.revision,frontSha256:master.assets.front.sha256,version:POLICY,confirmed:true};
    const historyId='flowpilot_215e330b-15bd-41d7-9369-45b59bf45e1d';
    await db.executeQuery('INSERT INTO flowpilot_jobs(id,target_kind,master_id,master_revision,reference_slot,state,prompt_hash,contract_hash,contract,reference_files,result,last_error,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[historyId,'character_reference',master.id,master.revision,'front','needs_review','synthetic-prompt-hash','synthetic-contract-hash','{"fixture":true}','[]','{"attemptCount":1,"submissionOutcome":"unconfirmed"}','generation_monitor_timeout','2026-10-29T00:00:00.000Z','2026-10-29T00:20:00.000Z']);
    const historyBefore=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[historyId]);
    const productionId='DISPOSABLE_seven_parent_proof';
    const parents=await addProduction(productionId,Array.from({length:7},(_,index)=>({id:`original_parent_${index}`,label:`Original chapter ${index+1}`,scriptText:`The maker enters the woodland ${index+1}. He inspects the joint ${index+1} and then drops the tool ${index+1}. He feels frustrated ${index+1}.`,prompt:`Original parent prompt ${index+1}`,duration:54/7,status:'missing_asset',flowMetadata:{characterMasterId:master.id,setting:'Original woodland work area',visualIdentity:'Original birch, teal and clay'}})));
    const parentBefore=JSON.stringify(parents);
    await assert.rejects(service.prepare(productionId,{}),/Confirm preparation/);
    let status=await service.prepare(productionId,{confirmed:true}),shots=await service.shots(productionId);
    assert.equal(status.total,28);assert.equal(status.shots.length,1);assert.equal(status.sceneSummaries.length,7);
    assert.ok(status.sceneSummaries.every(scene=>scene.shotCount===4));assert.equal(new Set(shots.map(s=>s.prompt)).size,28);
    assert.equal(normalized(shots.map(s=>s.spokenText).join(' ')),normalized(parents.map(s=>s.scriptText).join(' ')));
    assert.equal(shots[0].narrationStart,0);assert.ok(Math.abs(shots.at(-1).narrationEnd-54)<0.000001);
    const ids=shots.map(s=>s.id);await service.progress(productionId,{shotId:ids[5]});
    service=new ManualProductionService(db,scenes);
    assert.equal((await service.status(productionId)).shots[0].id,ids[5]);
    await service.prepare(productionId,{confirmed:true});assert.deepEqual((await service.shots(productionId)).map(s=>s.id),ids);
    assert.equal(JSON.stringify(await db.listProductionScenes(productionId)),parentBefore);
    assert.equal((await db.getProductionBundle(productionId)).assets.preservedAuditMarker,'DO_NOT_REPLACE');
    mark('Seven unchanged logical parents expand to 28 distinct full-text shots with complete 54-second estimated coverage, stable IDs, idempotent preparation and durable service recreation/resume.');

    const first=shots[0],second=shots[1],bytes=await image(2);
    await assert.rejects(service.importImage(productionId,first.id,{buffer:bytes,rightsConfirmed:true,expectedRevision:first.revision}),/Approve the current storyboard/);
    await approvePlan(productionId);
    await assert.rejects(service.identityPolicy(productionId,masterBinding),/approve the actual front design/);
    master=await proof.reviewDesign(master.id,{revision:master.revision,frontSha256:master.assets.front.sha256,action:'approve',confirmed:true});
    await service.identityPolicy(productionId,masterBinding);
    assert.equal(master.status,'proposed');assert.equal(Object.keys(master.assets).length,1);
    await assert.rejects(proof.approveMaster(master.id,{confirmed:true,checks:Object.fromEntries(MASTER_CHECKS.map(key=>[key,true]))}),/Missing/);
    await assert.rejects(service.importImage(productionId,first.id,{buffer:await image(3,640,480),rightsConfirmed:true,expectedRevision:first.revision}),/16:9/);
    await assert.rejects(service.importImage(productionId,first.id,{buffer:bytes,rightsConfirmed:true,expectedRevision:99}),/Current shot revision/);
    await service.importImage(productionId,first.id,{buffer:bytes,rightsConfirmed:true,expectedRevision:first.revision});
    let imported=await current(productionId,first.id);assert.equal(imported.approval.status,'pending');assert.equal(imported.asset.sha256,hash(bytes));assert.equal(imported.asset.path,undefined);
    assert.equal(imported.referenceRequirements.filter(ref=>ref.required).length,1);assert.equal(imported.referenceRequirements[0].slot,'front');assert.equal(imported.referenceRequirements[0].ready,true);
    await assert.rejects(service.review(productionId,first.id,{expectedRevision:imported.revision,confirmed:true,action:'approve',rightsConfirmed:true,checks:{}}),/14 visual checks/);
    await approveImage(productionId,first.id);
    let approved=await current(productionId,first.id);assert.equal(approved.approval.status,'approved');
    assert.equal((await proof.master(master.id)).status,'proposed');assert.equal((await proof.master(master.id)).approval.locked,undefined);
    await assert.rejects(service.importImage(productionId,first.id,{buffer:await image(4),rightsConfirmed:true,expectedRevision:approved.revision}),/Approved artwork is preserved/);
    await assert.rejects(service.importImage(productionId,second.id,{buffer:bytes,rightsConfirmed:true,expectedRevision:second.revision}),/already belongs to another shot/);
    mark('Plan approval, exact revision, decoded 16:9 media and complete visual QC guard imports; explicit front-only manual identity approval works without weakening the legacy nine-reference Master lock.');

    const beforeNotes=approved;
    await service.update(productionId,first.id,{expectedRevision:approved.revision,notes:'Creator notes retained without changing the visual specification.'});
    approved=await current(productionId,first.id);
    assert.equal(approved.approval.status,'approved');assert.equal(approved.approval.assetSha256,beforeNotes.asset.sha256);assert.equal(approved.approval.shotRevision,approved.revision);
    assert.equal((await service.status(productionId)).storyboard.approved,true);
    await assert.rejects(service.update(productionId,first.id,{expectedRevision:beforeNotes.revision,notes:'Stale competing edit'}),/current shot revision/);
    await service.update(productionId,first.id,{expectedRevision:approved.revision,prompt:approved.prompt+' Revised original hand position.'});
    const stale=await current(productionId,first.id);assert.equal(stale.visualStale,true);assert.equal(stale.approval.status,'pending');assert.equal(stale.asset.sha256,hash(bytes));assert.equal((await service.status(productionId)).storyboard.approved,false);
    await approvePlan(productionId);await assert.rejects(approveImage(productionId,first.id),/matching this shot prompt/);
    mark('Notes-only edits preserve exact artwork approval while updating its revision binding; stale revisions fail, and visual edits preserve image bytes but revoke review and mark the artwork stale.');

    const editId='DISPOSABLE_split_merge_move';
    const editParents=await addProduction(editId,[{id:'editable_parent',label:'Original editable parent',scriptText:'The maker holds the original tool. He inspects its joint.',prompt:'Original direction',duration:4,flowMetadata:{visualType:'supporting_diagram'}}]);
    await service.prepare(editId,{confirmed:true});let editShots=await service.shots(editId);const initialText=normalized(editShots.map(s=>s.spokenText).join(' '));
    const originalFirst=editShots[0],offset=originalFirst.spokenText.indexOf('holds');
    await service.restructure(editId,{shotId:originalFirst.id,expectedRevision:originalFirst.revision,offset},'split');
    editShots=await service.shots(editId);assert.equal(editShots.length,3);assert.equal(editShots[0].id,originalFirst.id);
    assert.equal(editShots[0].spokenText+editShots[1].spokenText,originalFirst.spokenText);
    assert.equal(editShots[0].sourceEnd,originalFirst.sourceStart+offset);assert.equal(editShots[1].sourceStart,originalFirst.sourceStart+offset);
    await service.restructure(editId,{shotIds:[editShots[0].id,editShots[1].id],expectedRevisions:[editShots[0].revision,editShots[1].revision]},'merge');
    editShots=await service.shots(editId);assert.equal(editShots.length,2);assert.equal(normalized(editShots.map(s=>s.spokenText).join(' ')),initialText);
    assert.equal(editShots[0].sourceEnd,originalFirst.sourceEnd);
    const retained=await db.getRow('SELECT active,data FROM production_shots WHERE production_id=? AND active=0',[editId]);assert.equal(retained.active,0);assert.equal(JSON.parse(retained.data).mergedInto,originalFirst.id);
    await service.restructure(editId,{shotId:editShots[0].id,expectedRevision:editShots[0].revision,direction:'down'},'move');
    const moved=await service.shots(editId);assert.deepEqual(moved.map(s=>s.id),editShots.map(s=>s.id).reverse());assert.equal(moved[1].narrationStart,moved[0].narrationEnd);
    await service.restructure(editId,{shotId:moved[1].id,expectedRevision:moved[1].revision,direction:'up'},'move');
    assert.equal(JSON.stringify(await db.listProductionScenes(editId)),JSON.stringify(editParents));
    mark('Explicit unillustrated split/merge/reorder preserves parent text and exact source ranges, retains merged-row history and recalculates contiguous provisional timing.');

    const manyId='DISPOSABLE_over_100';
    const manyParents=await addProduction(manyId,Array.from({length:137},(_,index)=>({id:`many_parent_${index}`,label:`Original moment ${index}`,scriptText:`Original visible action ${index}. Its consequence changes the location ${index}.`,duration:1,flowMetadata:{visualType:'supporting_diagram'}})));
    await service.prepare(manyId,{confirmed:true});const many=await service.shots(manyId);
    assert.equal(many.length,274);assert.equal((await service.status(manyId,{index:273})).shots[0].id,many[273].id);
    assert.equal(normalized(many.map(s=>s.spokenText).join(' ')),normalized(manyParents.map(s=>s.scriptText).join(' ')));
    mark('137 persisted parents and 274 requirements retain their final narration and individual navigation without a 24/50/100 creative cap.');

    const partialId='DISPOSABLE_interrupted_plan';
    await addProduction(partialId,[{id:'partial_parent',label:'Disposable partial plan',scriptText:'One original moment remains. A second distinct consequence follows.',prompt:'Original source to preserve',duration:2,flowMetadata:{visualType:'supporting_diagram'}}]);
    const insert=service.insert.bind(service);let insertCount=0;
    service.insert=async(...args)=>{if(insertCount++===1)throw Error('DISPOSABLE interruption after one persisted row');return insert(...args);};
    try{await assert.rejects(service.prepare(partialId,{confirmed:true}),/DISPOSABLE interruption/);}finally{service.insert=insert;}
    const partialRows=JSON.stringify(await service.shots(partialId));assert.equal(JSON.parse(partialRows).length,1);assert.equal((await service.status(partialId)).prepared,false);
    await db.updateProductionScene(partialId,'partial_parent',{scriptText:'Changed narration is deliberately incompatible. Another different consequence follows.'});
    await assert.rejects(service.prepare(partialId,{confirmed:true}),/partial plan belongs to different narration or alignment/);
    assert.equal(JSON.stringify(await service.shots(partialId)),partialRows);assert.equal((await service.status(partialId)).prepared,false);
    mark('An interrupted preparation retains its exact first row and refuses to mix that inventory with changed parent narration.');

    const beforeLocked=JSON.stringify(await service.shots(editId)),lockedShot=(await service.shots(editId))[0];
    await db.executeQuery('INSERT INTO content_reviews(production_id,status) VALUES (?,?)',[editId,'approved']);
    await assert.rejects(service.update(editId,lockedShot.id,{expectedRevision:lockedShot.revision,notes:'Forbidden edit after review'}),/locked after content is approved or scheduled/);
    assert.equal(JSON.stringify(await service.shots(editId)),beforeLocked);
    await db.executeQuery('DELETE FROM content_reviews WHERE production_id=?',[editId]);
    await db.saveScheduleEntry({productionId:editId,title:'DISPOSABLE locked schedule fixture',publishTime:'2099-01-01T00:00:00.000Z',status:'scheduled',priority:1,metadata:{syntheticFixture:true}});
    await assert.rejects(service.restructure(editId,{shotId:lockedShot.id,expectedRevision:lockedShot.revision,direction:'down'},'move'),/locked after content is approved or scheduled/);
    assert.equal(JSON.stringify(await service.shots(editId)),beforeLocked);
    mark('Existing production approval and scheduling locks refuse shot mutations without changing any image requirements or revisions.');

    const audioId='DISPOSABLE_audio_alignment';
    await addProduction(audioId,[{id:'audio_parent',label:'Technical alignment input',scriptText:'One original technical moment. Another distinct technical consequence.',duration:2,flowMetadata:{visualType:'supporting_diagram'}}]);
    await service.prepare(audioId,{confirmed:true});const audioShots=await service.shots(audioId),audioIds=audioShots.map(s=>s.id);
    const tone=path.join(directory,'DISPOSABLE-tone.wav');await runFFmpeg(['-y','-f','lavfi','-i','sine=frequency=330:duration=2','-c:a','pcm_s16le',tone]);
    await service.importNarration(audioId,{buffer:await fs.readFile(tone),rightsConfirmed:true});
    const audioStatus=await service.status(audioId);assert.equal(audioStatus.timing.alignmentVerified,false);assert.equal(audioStatus.timing.status,'alignment_required');assert.ok(Math.abs(audioStatus.timing.duration-2)<0.01);
    await service.reconcile(audioId,{confirmed:true});assert.equal((await service.status(audioId)).timing.alignmentVerified,false);
    await assert.rejects(service.alignment(audioId,{confirmed:true,audioSha256:audioStatus.timing.audioSha256,method:'word_count_estimate',segments:[]}),/not word-count estimates/);
    await assert.rejects(service.alignment(audioId,{confirmed:true,audioSha256:audioStatus.timing.audioSha256,method:'creator_reviewed_technical_fixture',segments:[{text:'Missing spoken text',start:0,end:2}]}),/exactly cover/);
    // Timestamps here are synthetic test input; this is a decoder/control-path proof, not a real speech-alignment claim.
    await service.alignment(audioId,{confirmed:true,audioSha256:audioStatus.timing.audioSha256,method:'creator_reviewed_technical_fixture',segments:audioShots.map((s,index)=>({text:s.spokenText,start:index,end:index+1}))});
    assert.equal((await service.status(audioId)).timing.alignmentVerified,false);
    await service.reconcile(audioId,{confirmed:true});const aligned=await service.status(audioId);assert.equal(aligned.timing.alignmentVerified,true);assert.equal(aligned.timing.status,'verified_alignment');
    assert.deepEqual((await service.shots(audioId)).map(s=>s.id),audioIds);assert.equal(aligned.storyboard.approved,false);
    mark('Actual decoded synthetic WAV duration alone stays unaligned; exact reviewed fixture segments are required before reconciliation marks cuts verified, retaining every shot ID.');

    await approvePlan(audioId);
    for(const [index,shot] of (await service.shots(audioId)).entries()){
      await service.importImage(audioId,shot.id,{buffer:await image(index+10),rightsConfirmed:true,expectedRevision:shot.revision});
      await approveImage(audioId,shot.id);
    }
    // Reuse the real existing FFmpeg timeline implementation without constructing provider clients.
    scenes.videoGenerator={renderMediaTimeline:AIVideoGenerator.prototype.renderMediaTimeline};
    const operator=new OperatorService(db,{dataRoot:directory,manualProofService:proof});
    const rendered=await service.render(audioId,{confirmed:true});
    assert.equal(rendered.output.technicalQC.decode,true);assert.equal(rendered.output.technicalQC.audioPresent,true);assert.equal(rendered.output.technicalQC.manualReview,null);assert.equal(rendered.output.creatorVisualAudioReview,null);
    assert.ok((await operator.manualFlowBlockers(await db.getProductionBundle(audioId))).some(text=>/review|quality checks/.test(text)));
    const renderState=service.state(await service.bundle(audioId));
    const exactReview={confirmed:true,checks:{visual:true,audio:true,coverage:true},renderSha256:renderState.output.renderSha256,planHash:renderState.output.planHash,narrationSha256:renderState.output.narrationSha256};
    await assert.rejects(service.outputReview(audioId,{...exactReview,renderSha256:'0'.repeat(64)}),/Watch and listen/);
    await assert.rejects(service.outputReview(audioId,{...exactReview,checks:{visual:true,audio:false,coverage:true}}),/Watch and listen/);
    // This models explicit review only in a disposable fixture; it is not creator approval of any actual episode.
    const reviewed=await service.outputReview(audioId,exactReview);
    assert.equal(reviewed.output.creatorVisualAudioReview.confirmed,true);assert.equal(reviewed.output.technicalQC.technicalOnly,false);assert.equal(reviewed.output.technicalQC.manualReview.confirmed,true);
    const reviewedBundle=await db.getProductionBundle(audioId);assert.equal(reviewedBundle.assets.finalVideo.creatorReviewRequired,false);assert.equal(reviewedBundle.assets.finalVideo.technicalQC.technicalOnly,false);
    assert.deepEqual(await operator.manualFlowBlockers(reviewedBundle),[]);
    assert.equal(await db.getRow('SELECT * FROM publish_schedule WHERE production_id=?',[audioId]),undefined);
    assert.equal(reviewedBundle.review_status,null);assert.equal(reviewedBundle.status,'needs_review');
    mark('Two distinct reviewed diagram images render through real FFmpeg with decoded audio; the operator gate blocks until a separate exact-hash visual/audio/coverage review, then passes without approving publication or creating a schedule.');

    const app=express();app.use(express.json());
    const protect=(req,res,next)=>req.get('x-fixture-write')==='creator-authorized'?next():res.status(403).json({error:'Fixture write protection'});
    registerManualProductionAPI({db,scenes,app},protect);
    server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});
    const base=`http://127.0.0.1:${server.address().port}/api/content/${manyId}/manual-flow`;
    const response=await fetch(base+'?index=273'),one=await response.json();assert.equal(response.status,200);assert.equal(one.result.shots.length,1);assert.equal(one.result.total,274);
    const manifest=await (await fetch(base+'/manifest')).json();assert.equal(manifest.result.shots.length,274);assert.ok(manifest.result.shots.every(s=>!s.assetHistory));
    const denied=await fetch(base+'/shots/'+many[0].id+'/asset',{method:'PUT',headers:{'content-type':'image/png'},body:bytes});assert.equal(denied.status,403);assert.equal((await service.shot(manyId,many[0].id)).asset,null);
    const saved=await fetch(base+'/progress',{method:'POST',headers:{'content-type':'application/json','x-fixture-write':'creator-authorized'},body:JSON.stringify({shotId:many[273].id})});assert.equal(saved.status,200);assert.equal((await service.status(manyId)).shots[0].id,many[273].id);
    mark('Real isolated HTTP routes return one current card, export all 274 manifest rows, enforce write protection before image upload and persist creator progress.');

    assert.deepEqual(await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[historyId]),historyBefore);
    assert.equal(JSON.stringify(await db.listProductionScenes(productionId)),parentBefore);
    mark('The synthetic historical unresolved FlowPilot attempt and all seven original parent scene records remain byte-for-byte unchanged.');
    const savedShotInventory=JSON.stringify(await service.shots(audioId));
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));server=null;
    await db.close();await db.initialize();
    const reopened=new ManualProductionService(db,new SceneRepairService(db,{}, {dataRoot:directory}));
    assert.equal(JSON.stringify(await reopened.shots(audioId)),savedShotInventory);
    assert.equal((await reopened.status(manyId)).shots[0].id,many[273].id);
    const reopenedAudio=await reopened.status(audioId);
    assert.equal(reopenedAudio.output.creatorVisualAudioReview.renderSha256,renderState.output.renderSha256);
    assert.equal(reopenedAudio.timing.alignmentVerified,true);
    assert.deepEqual(await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[historyId]),historyBefore);
    mark('Closing and reopening the actual isolated SQLite file preserves every exact shot/image/approval binding, aligned narration, final review, resume position and historical attempt.');
    return {passed:results.length,checks:results,syntheticFixturesOnly:true,providerCalls:0,canonicalAssetsCreated:false};
  }finally{
    if(server)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    if(db.db)await db.close();
    const resolved=path.resolve(directory);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true});
  }
}
if(require.main===module)manualProductionServiceTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={manualProductionServiceTests};
