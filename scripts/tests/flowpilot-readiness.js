// Disposable offline fixtures only. Readiness never submits a Flow job or touches creator media.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const http=require('node:http');
const express=require('express');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {registerFlowPilotAPI}=require('../../utils/flowpilot-api');
const {MASTER_SLOTS,MASTER_CHECKS}=require('../../utils/visual-proof-plan');

async function flowpilotReadinessTests() {
  const root=path.resolve(__dirname,'../../temp');await fs.mkdir(root,{recursive:true});
  const directory=await fs.mkdtemp(path.join(root,'flowpilot-readiness-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const scenes=new SceneRepairService(db,{isUsableAudioFile:async()=>false},{dataRoot:directory});
  const visuals=scenes.proofService(),checks=[],mark=name=>checks.push(name);
  const all=keys=>Object.fromEntries(keys.map(key=>[key,true]));
  const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
  const image=async index=>sharp({create:{width:1280,height:720,channels:3,background:{r:30+index*9,g:65,b:91}}}).png().toBuffer();
  let server;
  try {
    const master=await visuals.propose({name:'DISPOSABLE readiness character',design:'Original offline silhouette',proportions:'5.5 heads',wardrobe:'Clay left shoulder wrap',palette:'Teal clay birch with left daylight',historicalVariant:'Illustrative fictional maker'});
    await visuals.importMaster(master.id,'front',{buffer:await image(0),rightsConfirmed:true});
    const proof=await visuals.createProof({id:'offline_readiness_candidate',key:'birch_problem',title:'DISPOSABLE readiness plan',profileRevision:2,generationId:'offline_readiness',learningIds:[],evidence:[]},master.id);
    const first=proof.scenes[0],originalPrompt=first.flowMetadata.flowPrompt||first.prompt;
    const now=Date.now(),pair={id:'offline_readiness_pair',origin:`chrome-extension://${'a'.repeat(32)}`,tokenHash:'offline_secret_hash_never_export',version:'1.3.1',adapterVersion:1,createdAt:new Date(now-60000).toISOString(),lastSeenAt:new Date(now-31000).toISOString(),expiresAt:new Date(now+86400000).toISOString()};
    await db.setSetting('flowpilot_pairing',JSON.stringify(pair));
    const app=express();app.use(express.json());
    const creatorKey='offline-fixture-only';
    const protect=(req,res,next)=>req.get('x-readiness-fixture')===creatorKey?next():res.status(401).json({error:'Creator authentication required'});
    const service=registerFlowPilotAPI({app,db,scenes},protect);service.clock=()=>now;await service.recovery;
    server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
    const url=`http://127.0.0.1:${server.address().port}/api/flowpilot/local/productions/${proof.id}/scenes/${first.id}/readiness`;
    const headers={'x-readiness-fixture':creatorKey};
    assert.equal((await fetch(url)).status,401);
    const wrongHost=await new Promise((resolve,reject)=>{const request=http.get(url,{headers:{...headers,Host:'unrelated.example'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);});
    assert.equal(wrongHost,403);
    mark('Readiness API keeps creator authentication and exact loopback Host protection.');

    const snapshot=async()=>JSON.stringify({jobs:await db.getAllRows('SELECT * FROM flowpilot_jobs'),pairing:await db.getSetting('flowpilot_pairing'),master:await db.getRow('SELECT * FROM character_masters WHERE id=?',[master.id]),production:await db.getRow('SELECT * FROM productions WHERE id=?',[proof.id]),scenes:await db.getAllRows('SELECT * FROM production_scenes WHERE production_id=? ORDER BY position',[proof.id])});
    const before=await snapshot(),execute=db.executeQuery,setSetting=db.setSetting;
    db.executeQuery=async()=>assert.fail('Readiness GET attempted a database write');
    db.setSetting=async()=>assert.fail('Readiness GET attempted a settings write');
    let preview;
    try {
      for(let index=0;index<3;index++) {
        const response=await fetch(url,{headers});assert.equal(response.status,200);
        preview=(await response.json()).result;
      }
    } finally {db.executeQuery=execute;db.setSetting=setSetting;}
    assert.equal(await snapshot(),before);
    assert.equal(preview.previewOnly,true);assert.equal(preview.nonSpending,true);assert.equal(preview.jobCreated,false);assert.equal(preview.generationAuthorized,false);
    assert.equal(preview.scene.prompt,originalPrompt);assert.equal(preview.scene.revision,first.revision);assert.equal(preview.scene.promptSha256,digest(originalPrompt));
    assert.deepEqual(preview.references.map(reference=>reference.slot),['front','three_quarter','curiosity']);
    assert.equal(preview.characterMaster.presentReferences,1);assert.equal(preview.characterMaster.requiredReferences,9);assert.equal(preview.characterMaster.missingSlots.length,8);
    assert.equal(preview.references[0].intact,true);assert.equal(preview.references[0].approved,false);assert.equal(preview.references[1].available,false);
    assert.equal(preview.readyForPreparation,false);assert.equal(preview.readyForLiveReview,false);assert.equal(preview.connection.paired,true);assert.equal(preview.connection.connected,false);
    assert.match(preview.blockers.join(' '),/nine references.*approval.*lock/);assert.match(preview.blockers.join(' '),/three_quarter.*curiosity/);assert.match(preview.blockers.join(' '),/heartbeat/);
    assert.equal(preview.creditEstimate.credits,null);assert.equal(preview.creditEstimate.model,null);assert.equal(preview.creditEstimate.status,'unknown');assert.match(preview.creditEstimate.message,/earlier.*zero-credit.*not an estimate/);
    assert.ok(!JSON.stringify(preview).includes(directory));assert.ok(!JSON.stringify(preview).includes(pair.tokenHash));assert.ok(!JSON.stringify(preview).includes(pair.origin));
    assert.ok(!JSON.stringify(preview).includes('data:image'));assert.ok(!JSON.stringify(preview).includes('reference_files'));
    mark('Repeated GET previews preserve exact scene prompt/revision/hash, diagnose the proposed 1/9 Master and stale heartbeat, and perform zero database/settings writes.');
    mark('Preview returns only safe reference metadata, unknown fresh credit estimate and explicit later creator actions; no credentials, paths, bytes, job or authorization.');

    const orphanId='offline_readiness_no_manifest';
    await db.saveProductionData({id:orphanId,status:'awaiting_artwork',assets:{},timeline:{},estimatedDuration:6,priority:1});
    const originalEnsure=scenes.ensureManifest;scenes.ensureManifest=async()=>assert.fail('Readiness must not generate a missing manifest');
    try {await assert.rejects(service.readiness(orphanId,'not_a_saved_scene'),/Saved scene not found/);}
    finally {scenes.ensureManifest=originalEnsure;}
    assert.equal((await db.listProductionScenes(orphanId)).length,0);
    mark('A missing saved scene is refused without invoking the manifest generator.');

    for(const [index,[slot]] of MASTER_SLOTS.entries())if(slot!=='front')await visuals.importMaster(master.id,slot,{buffer:await image(index),rightsConfirmed:true});
    const currentMaster=await visuals.master(master.id);
    const approved=await visuals.approveMaster(master.id,{confirmed:true,checks:all(MASTER_CHECKS),reviewReferenceHash:currentMaster.reviewReferenceHash});
    await db.setSetting('flowpilot_pairing',JSON.stringify({...pair,lastSeenAt:new Date(now).toISOString()}));
    const ready=await service.readiness(proof.id,first.id),requirements=await service.requirements(await db.getProductionBundle(proof.id),first,null);
    assert.equal(ready.readyForPreparation,true);assert.equal(ready.readyForLiveReview,true);assert.deepEqual(ready.blockers,[]);
    assert.equal(ready.generationAuthorized,false);assert.equal(ready.jobCreated,false);assert.equal((await db.getAllRows('SELECT * FROM flowpilot_jobs')).length,0);
    assert.deepEqual(ready.references.map(reference=>reference.sha256),requirements.references.map(reference=>reference.sha256));
    assert.ok(ready.references.every(reference=>reference.approved&&reference.intact&&reference.size>0));
    mark('An approved intact nine-reference fixture and fresh heartbeat become ready for review through the same reference plan, without creating or authorizing a job.');

    const emotionScene=proof.scenes.find(scene=>scene.flowMetadata.requirement==='emotional_reaction');
    const emotion=await service.readiness(proof.id,emotionScene.id);
    assert.deepEqual(emotion.references.map(reference=>reference.slot),['front','three_quarter','uncertainty']);
    mark('Scene-specific expression references follow the actual generation requirements rather than a separate preview mapping.');

    await scenes.updateScene(proof.id,first.id,{flowPrompt:originalPrompt+' Offline revised staging.'});
    const changed=await service.readiness(proof.id,first.id);assert.notEqual(changed.scene.revision,ready.scene.revision);assert.notEqual(changed.scene.promptSha256,ready.scene.promptSha256);assert.match(changed.scene.prompt,/Offline revised staging/);
    const frontPath=approved.assets.front.path,frontBytes=await fs.readFile(frontPath);
    try {await fs.writeFile(frontPath,await image(20));const invalid=await service.readiness(proof.id,first.id);assert.equal(invalid.readyForPreparation,false);assert.equal(invalid.references[0].intact,false);assert.match(invalid.blockers.join(' '),/front.*changed/);assert.ok(!JSON.stringify(invalid).includes(frontPath));}
    finally {await fs.writeFile(frontPath,frontBytes);}
    mark('A later preview reads the current scene revision/prompt and detects modified locked reference bytes without exposing their path.');

    await db.executeQuery("INSERT INTO flowpilot_jobs (id,production_id,scene_id,state,scene_revision,prompt_hash,contract_hash,contract,reference_files,created_at,updated_at) VALUES (?,?,?,'queued',1,?,?,'{}','[]',?,?)",['offline_active',proof.id,first.id,'0'.repeat(64),'1'.repeat(64),new Date(now).toISOString(),new Date(now).toISOString()]);
    const busy=await service.readiness(proof.id,first.id);assert.equal(busy.readyForPreparation,true);assert.equal(busy.readyForLiveReview,false);assert.equal(busy.activeJob.id,'offline_active');assert.match(busy.blockers.join(' '),/One job at a time/);
    await db.executeQuery("UPDATE productions SET status='awaiting_artwork' WHERE id=?",[proof.id]);
    await db.executeQuery('UPDATE production_scenes SET locked=1 WHERE id=?',[first.id]);
    const protectedScene=await service.readiness(proof.id,first.id);assert.equal(protectedScene.readyForPreparation,false);assert.match(protectedScene.blockers.join(' '),/artwork.*protected/);
    mark('Existing active jobs and protected artwork remain explicit blockers; readiness cannot authorize, cancel or overwrite either.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,liveGoogleFlowGeneration:false,canonicalJobsCreated:0};
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.close();assert.ok(path.resolve(directory).startsWith(root+path.sep));await fs.rm(directory,{recursive:true,force:true});
  }
}
if(require.main===module)flowpilotReadinessTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={flowpilotReadinessTests};
