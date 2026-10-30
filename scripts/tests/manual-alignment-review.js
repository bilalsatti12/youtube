// Isolated PCM/recognizer fixtures only; these tests never claim actual speech or creator production approval.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const express=require('express');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {ManualProductionService}=require('../../utils/manual-production-service');
const {registerManualProductionAPI}=require('../../utils/manual-production-api');
const {VISUAL_CHECKS}=require('../../utils/visual-proof-plan');
const {textHash,METHOD}=require('../../utils/narration-alignment-service');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function pcmFixture(){
  const rate=16000,samples=rate*4,bytes=Buffer.alloc(44+samples*2);
  bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples*2,40);
  for(let index=0;index<samples;index++)bytes.writeInt16LE(Math.round(Math.sin(index*2*Math.PI*220/rate)*2000),44+index*2);
  return bytes;
}

async function manualAlignmentReviewTests(){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-alignment-review-'));
  const resolved=path.resolve(directory);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');
  const results=[],mark=value=>results.push(value),voice=pcmFixture(),allChecks=Object.fromEntries(VISUAL_CHECKS.map(key=>[key,true]));
  let server,recognitions=0;
  const aligner={
    capabilities:async()=>({available:true,automaticAvailable:true,method:METHOD,localOnly:true,downloadBytes:0}),
    align:async({audio,text,segments})=>{
      recognitions++;
      assert.equal(segments.length,3);assert.equal(text.replace(/\s+/g,' ').trim(),'One. Two. Three.');
      return {audioSha256:audio.sha256,sourceTextSha256:textHash(text),method:METHOD,status:'review_required',automaticAvailable:true,
        measurement:{actualAudio:true,decodedDuration:4,method:'DISPOSABLE_mock_recognizer_control'},
        coverage:{complete:false,matchedWords:2,totalWords:3},words:[{text:'one',start:0.15,end:0.85,confidence:0.95},{text:'two',start:1.2,end:1.9,confidence:0.3}],
        segments:segments.map((segment,index)=>({...segment,start:index===2?null:index===0?0.15:1.2,end:index===2?null:index===0?0.85:1.9,confidence:index===2?null:index===0?0.95:0.3,needsReview:index!==0,reviewed:false}))};
    }
  };
  let scenes,service;
  const resetService=()=>{scenes=new SceneRepairService(db,{}, {dataRoot:directory});service=new ManualProductionService(db,scenes,{alignmentService:aligner});};
  const addProduction=async id=>{
    await db.saveProductionData({id,status:'awaiting_artwork',assets:{preservedMarker:'DISPOSABLE unchanged authority'},timeline:{},priority:1,estimatedDuration:4});
    await db.replaceProductionScenes(id,[{id:`${id}_parent`,label:'Disposable exact narration source',scriptText:'One. Two. Three.',duration:4,prompt:'Original diagram sequence',flowMetadata:{visualType:'supporting_diagram'}}]);
    await service.prepare(id,{confirmed:true});
  };
  const status=id=>service.status(id);
  const reviewInput=detail=>({confirmed:true,accept:false,audioSha256:detail.timing.audioSha256,sourceTextSha256:detail.alignmentReview.sourceTextSha256,expectedRevision:detail.alignmentReview.revision,segments:detail.alignmentReview.segments.map(segment=>({...segment}))});
  try{
    await db.initialize();resetService();
    const id='DISPOSABLE_automatic_alignment_review';await addProduction(id);
    const parentBefore=JSON.stringify(await db.listProductionScenes(id));
    let detail=await status(id);
    await service.approveStoryboard(id,{confirmed:true,planHash:detail.storyboard.planHash});
    const before=await service.shots(id),shotIds=before.map(shot=>shot.id);
    for(const [index,shot] of before.entries()){
      const buffer=await sharp({create:{width:1280,height:720,channels:3,background:{r:25+index*40,g:80+index*10,b:140-index*20}}}).png().toBuffer();
      await service.importImage(id,shot.id,{buffer,rightsConfirmed:true,expectedRevision:shot.revision});
      const current=await service.shot(id,shot.id);
      await service.review(id,shot.id,{expectedRevision:current.revision,action:'approve',confirmed:true,rightsConfirmed:true,checks:allChecks});
    }
    const approvedInventory=(await service.shots(id)).map(shot=>({id:shot.id,path:shot.asset.path,sha256:shot.asset.sha256,approval:JSON.parse(JSON.stringify(shot.approval))}));
    await assert.rejects(service.automaticAlignment(id,{confirmed:true,audioSha256:'0'.repeat(64)}),/exact imported narration/);
    await service.importNarration(id,{buffer:voice,fileName:'DISPOSABLE-tone-control.wav',rightsConfirmed:true});detail=await status(id);
    assert.ok(Math.abs(detail.timing.duration-4)<0.00001);
    await assert.rejects(service.automaticAlignment(id,{confirmed:false,audioSha256:detail.timing.audioSha256}),/Confirm alignment/);
    assert.equal(recognitions,0);
    detail=await service.automaticAlignment(id,{confirmed:true,audioSha256:detail.timing.audioSha256});
    assert.equal(recognitions,1);assert.equal(detail.alignmentReview.status,'review_required');assert.equal(detail.alignmentReview.segments.length,3);
    assert.equal(detail.timing.alignmentVerified,false);assert.equal(detail.storyboard.approved,false);assert.equal(detail.alignmentReview.words,undefined);
    assert.equal(detail.alignmentReview.segments[2].start,null);assert.equal(detail.alignmentReview.segments[2].end,null);
    assert.equal(service.state(await service.bundle(id)).narration.alignment,undefined);
    assert.deepEqual((await service.shots(id)).map(shot=>({id:shot.id,path:shot.asset.path,sha256:shot.asset.sha256,approval:shot.approval})),approvedInventory);
    mark('Real decoded four-second PCM and exact source hashes produce a clearly mocked automatic proposal with low-confidence/null phrases; no timing or artwork is automatically approved or replaced.');

    const partial=reviewInput(detail);partial.segments[1]={...partial.segments[1],start:1.25,end:1.85,reviewed:true};
    detail=await service.reviewAlignment(id,partial);assert.equal(detail.alignmentReview.revision,partial.expectedRevision+1);
    assert.equal(detail.alignmentReview.segments[1].timingSource,'creator_audio_playback_review');assert.equal(detail.alignmentReview.segments[2].start,null);
    await db.close();await db.initialize();resetService();detail=await status(id);
    assert.equal(detail.alignmentReview.segments[1].start,1.25);assert.equal(detail.alignmentReview.segments[1].reviewed,true);
    assert.equal(detail.alignmentReview.segments[2].start,null);assert.equal(detail.alignmentReview.segments[2].end,null);
    assert.equal(detail.timing.alignmentVerified,false);assert.deepEqual((await service.shots(id)).map(shot=>shot.id),shotIds);
    mark('Partial playback corrections and unassigned null boundaries survive closing/reopening SQLite with stable phrase/shot identities and no premature timing approval.');

    const fresh=reviewInput(detail);
    for(const override of [{audioSha256:'0'.repeat(64)},{sourceTextSha256:'0'.repeat(64)},{expectedRevision:fresh.expectedRevision-1}])await assert.rejects(service.reviewAlignment(id,{...fresh,...override}),/stale|changed/i);
    await assert.rejects(service.reviewAlignment(id,{...fresh,segments:fresh.segments.slice(0,2)}),/every exact spoken phrase/);
    await assert.rejects(service.reviewAlignment(id,{...fresh,segments:fresh.segments.map((segment,index)=>index===0?{...segment,text:'Changed words.'}:segment)}),/exact identity and spoken text/);
    await assert.rejects(service.reviewAlignment(id,{...fresh,segments:fresh.segments.map((segment,index)=>index===0?{...segment,end:5}:segment)}),/inside the narration/);
    assert.equal((await status(id)).alignmentReview.revision,fresh.expectedRevision);
    mark('Stale audio/script/revision bindings, omitted/reworded phrases and out-of-audio boundaries are refused without changing the saved draft.');

    const completed=fresh.segments.map((segment,index)=>index===2?{...segment,start:2.2,end:3.3,reviewed:true}:{...segment});
    await assert.rejects(service.reviewAlignment(id,{...fresh,accept:true,segments:completed.map((segment,index)=>index===1?{...segment,reviewed:false}:segment)}),/every flagged or corrected phrase/);
    await assert.rejects(service.reviewAlignment(id,{...fresh,accept:true,segments:completed.map((segment,index)=>index===0?{...segment,start:0.1,reviewed:false}:segment)}),/every flagged or corrected phrase/);
    await assert.rejects(service.reviewAlignment(id,{...fresh,accept:true}),/every flagged or corrected phrase/);
    detail=await service.reviewAlignment(id,{...fresh,accept:true,segments:completed});
    assert.equal(detail.alignmentReview.status,'accepted');assert.equal(detail.timing.alignmentVerified,false);assert.equal(detail.storyboard.approved,false);
    const installed=service.state(await service.bundle(id)).narration.alignment;
    assert.equal(installed.verified,true);assert.equal(installed.segments.length,3);assert.ok(installed.method.endsWith('+creator_review'));
    assert.equal(installed.audioSha256,detail.timing.audioSha256);assert.equal(installed.sourceTextSha256,textHash('One. Two. Three.'));
    mark('Only deliberately reviewed flagged/corrected boundaries can install complete audio alignment; acceptance remains separate from storyboard, image and final timeline approval.');

    await service.reconcile(id,{confirmed:true});detail=await status(id);assert.equal(detail.timing.alignmentVerified,true);assert.equal(detail.storyboard.approved,false);
    const reconciled=await service.shots(id);assert.deepEqual(reconciled.map(shot=>shot.id),shotIds);
    for(const [index,shot] of reconciled.entries()){
      assert.equal(shot.asset.path,approvedInventory[index].path);assert.equal(shot.asset.sha256,approvedInventory[index].sha256);
      assert.equal(hash(await fs.readFile(shot.asset.path)),approvedInventory[index].sha256);
      assert.equal(shot.approval.status,'approved');assert.equal(shot.approval.assetSha256,approvedInventory[index].sha256);assert.equal(shot.approval.shotRevision,shot.revision);
    }
    assert.equal(reconciled[0].narrationStart,0);assert.equal(reconciled.at(-1).narrationEnd,4);
    assert.equal(JSON.stringify(await db.listProductionScenes(id)),parentBefore);
    const changedDraft=reviewInput(detail);changedDraft.segments[1]={...changedDraft.segments[1],end:1.8,reviewed:false};
    detail=await service.reviewAlignment(id,changedDraft);
    assert.equal(detail.timing.alignmentVerified,false);assert.equal(detail.alignmentReview.status,'review_required');
    await assert.rejects(service.reconcile(id,{confirmed:true}),/pending|review|accept/i);
    await service.approveStoryboard(id,{confirmed:true,planHash:detail.storyboard.planHash});
    await assert.rejects(service.render(id,{confirmed:true}),/pending|review|accept/i);
    const acceptedAgain=reviewInput(detail);acceptedAgain.accept=true;acceptedAgain.segments[1]={...acceptedAgain.segments[1],reviewed:true};
    await service.reviewAlignment(id,acceptedAgain);await service.reconcile(id,{confirmed:true});detail=await status(id);
    assert.equal(detail.timing.alignmentVerified,true);
    assert.deepEqual((await service.shots(id)).map(shot=>({id:shot.id,path:shot.asset.path,sha256:shot.asset.sha256})),approvedInventory.map(({id,path,sha256})=>({id,path,sha256})));
    mark('Reconciliation retains exact artwork/IDs/parent coverage, and a later partial correction cannot reactivate or render old accepted timings until the new review is explicitly accepted.');

    const staleId='DISPOSABLE_script_change_alignment';await addProduction(staleId);await service.importNarration(staleId,{buffer:voice,fileName:'DISPOSABLE-tone.wav',rightsConfirmed:true});
    let stale=await status(staleId);stale=await service.automaticAlignment(staleId,{confirmed:true,audioSha256:stale.timing.audioSha256},true);
    assert.ok(stale.alignmentReview.segments.every(segment=>segment.start===null&&segment.end===null&&segment.needsReview));
    const missing=reviewInput(stale);await assert.rejects(service.reviewAlignment(staleId,{...missing,accept:true,segments:missing.segments.map(segment=>({...segment,reviewed:true}))}),/every flagged or corrected phrase/);
    assert.ok((await service.shots(staleId)).every(shot=>shot.approval.status==='pending'&&!shot.asset));
    await db.updateProductionScene(staleId,`${staleId}_parent`,{scriptText:'Different approved spoken source.'});
    await assert.rejects(service.reviewAlignment(staleId,missing),/source changed|directions changed|stale/i);
    mark('The no-recognizer playback draft starts entirely unassigned, cannot accept empty boundaries, never approves missing artwork and refuses review after parent script changes.');

    const app=express();app.use(express.json());
    const protect=(req,res,next)=>req.get('x-fixture-write')==='creator-reviewed'?next():res.status(403).json({error:'Disposable write protection'});
    const exposed=registerManualProductionAPI({app,db,scenes},protect);exposed.aligner=aligner;
    server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});
    const base=`http://127.0.0.1:${server.address().port}/api/content/${id}/manual-flow`,headers={'content-type':'application/json','x-fixture-write':'creator-reviewed'};
    const beforeDenied=recognitions;
    let response=await fetch(base+'/alignment/automatic',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirmed:true,audioSha256:detail.timing.audioSha256})});
    assert.equal(response.status,403);assert.equal(recognitions,beforeDenied);
    response=await fetch(base+'/alignment/draft',{method:'POST',headers,body:JSON.stringify({confirmed:true,audioSha256:detail.timing.audioSha256})});
    assert.equal(response.status,200);let wire=(await response.json()).result;assert.equal(wire.alignmentReview.method,'manual_audio_boundary_review_v1');assert.equal(recognitions,beforeDenied);
    response=await fetch(base+'/alignment/automatic',{method:'POST',headers,body:JSON.stringify({confirmed:true,audioSha256:detail.timing.audioSha256})});
    assert.equal(response.status,200);wire=(await response.json()).result;assert.equal(recognitions,beforeDenied+1);assert.equal(wire.alignmentReview.words,undefined);
    response=await fetch(base+'/alignment/review',{method:'POST',headers,body:JSON.stringify(reviewInput(wire))});assert.equal(response.status,200);
    const saved=(await response.json()).result;assert.equal(saved.alignmentReview.revision,wire.alignmentReview.revision+1);assert.equal(saved.alignmentReview.segments[2].end,null);
    mark('Real isolated HTTP automatic/draft/review routes enforce existing write protection, preserve null review progress and expose no raw word stream; no browser or provider operation is involved.');
    return {passed:results.length,checks:results,syntheticFixturesOnly:true,recognizerMocked:true,actualSpeechAlignmentVerified:false,providerCalls:0,canonicalRecordsChanged:false};
  }finally{
    if(server)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    if(db.db)await db.close();await fs.rm(resolved,{recursive:true,force:true});
  }
}
if(require.main===module)manualAlignmentReviewTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={manualAlignmentReviewTests};
