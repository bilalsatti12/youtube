// Isolated local HTTP, database and synthetic artwork only; never creator browser state.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const express=require('express');
const sharp=require('sharp');
const crypto=require('node:crypto');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {registerFlowPilotAPI}=require('../../utils/flowpilot-api');
const C=require('../../integrations/flowpilot-local/extension/lib/core');
const S=require('../../integrations/flowpilot-local/extension/lib/studio');
const {create}=require('../../integrations/flowpilot-local/extension/studio-background');

async function flowpilotConnectionRecoveryTests(){
  const root=path.resolve(__dirname,'../../temp');await fs.mkdir(root,{recursive:true});
  const directory=await fs.mkdtemp(path.join(root,'flowpilot-connection-recovery-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const checks=[],mark=label=>checks.push(label),scenes=new SceneRepairService(db,{isUsableAudioFile:async()=>false},{dataRoot:directory}),visuals=scenes.proofService();
  let server,now=Date.now();
  try{
    const bytes=await sharp({create:{width:1280,height:720,channels:3,background:'#294D51'}}).png().toBuffer();
    let parent=await visuals.propose({name:'DISPOSABLE recovery parent',design:'Original oval-face maker',proportions:'5.5 heads',wardrobe:'Clay wrap on character left',palette:'Teal clay pale birch',historicalVariant:'Fictional illustrative maker'});
    parent=await visuals.importMaster(parent.id,'front',{buffer:bytes,rightsConfirmed:true});
    const binding={frontSha256:parent.assets.front.sha256,revision:parent.revision};
    await visuals.reviewDesign(parent.id,{...binding,action:'request_revision',confirmed:true,feedback:'Expressive face and simpler stickman limbs'});
    const master=await visuals.reviseMaster(parent.id,{...binding,confirmed:true,reason:'Expressive face and simpler original stickman limbs'});
    const app=express();app.use(express.json());
    const protect=(req,res,next)=>req.get('x-offline-creator')==='fixture'?next():res.status(401).json({error:'Creator authentication required'});
    const service=registerFlowPilotAPI({app,db,scenes},protect);service.clock=()=>now;await service.recovery;
    server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
    const base=`http://127.0.0.1:${server.address().port}`,origin=`chrome-extension://${'a'.repeat(32)}`,otherOrigin=`chrome-extension://${'b'.repeat(32)}`;
    const features={version:'1.3.1',adapterVersion:1,adapterBuild:'aru-r2-recovery-2026-10-29',supportedTargetKinds:['story_scene','character_reference']};
    const flowProjectId='bb698afe-8efc-4f71-99ff-fbb88b6b5cb5',creator={confirmRestore:true,flowProjectId};
    const initialCode=await service.pairingCode(),credentials=await service.pair({...features,code:initialCode.code},origin),pair=await service.authenticate(credentials.token,origin);
    await service.poll(pair,features);
    const plan=await visuals.characterFrontPlan(master.id),prepared=await service.prepareCharacter(master.id,{requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:plan.targetSnapshotHash,promptSha256:plan.promptSha256,sourceSha256:plan.source.sha256});
    const authorized=await service.authorize(prepared.id,{confirmCredits:true,requirementsApproved:true,rightsConfirmed:true,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}});
    const identity={target:authorized.target,contractHash:authorized.contractHash,extensionJobId:'offline_native_existing'};
    await service.updateStatus(pair,authorized.id,{...identity,status:'received'});
    const jobId=authorized.id,local=`${base}/api/flowpilot/local/jobs/${jobId}/connection-recovery-code`,bridge=base+'/api/flowpilot/bridge';
    const request=(route,body,requestOrigin=origin)=>fetch(bridge+route,{method:'POST',headers:{Origin:requestOrigin,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const snapshot=async()=>({pair:await db.getSetting('flowpilot_pairing'),job:JSON.stringify(await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[jobId]))});
    const freshSnapshot=await snapshot();
    await assert.rejects(service.connectionRecoveryCode(jobId,creator),/stale heartbeat/);
    assert.deepEqual(await snapshot(),freshSnapshot);
    now+=31001;
    const original=await snapshot(),originalPair=await service.pairing(),originalJob=await service.getJob(jobId);
    assert.equal((await fetch(local,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(creator)})).status,401);
    for(const invalid of [{},{confirmRestore:true},{...creator,confirmRestore:1},{...creator,flowProjectId:'https://wrong.invalid/project'}])await assert.rejects(service.connectionRecoveryCode(jobId,invalid),/Explicitly confirm/);
    const issuedResponse=await fetch(local,{method:'POST',headers:{'Content-Type':'application/json','x-offline-creator':'fixture'},body:JSON.stringify(creator)});
    assert.equal(issuedResponse.status,200);let issued=(await issuedResponse.json()).result;
    assert.equal(issued.jobId,jobId);assert.equal(issued.extensionOrigin,origin);assert.equal(issued.flowProjectId,flowProjectId);assert.equal(Date.parse(issued.expiresAt),now+300000);
    assert.equal(issued.token,undefined);assert.equal(issued.pairId,undefined);assert.deepEqual(await snapshot(),original);
    mark('Only protected explicit creator control issues a five-minute code for the stale existing pair and exact authorized project, without exposing a token or changing the job.');

    const previewBody=()=>({...features,code:issued.code});
    assert.equal((await request('/restore-preview',previewBody(),otherOrigin)).status,403);
    assert.equal((await request('/restore-preview',{...previewBody(),code:'wrong-code'})).status,403);
    assert.equal((await request('/restore-preview',{...previewBody(),adapterBuild:'old-client'})).status,400);
    await assert.rejects(service.pair({...features,code:issued.code},origin),/invalid|expired/);
    const ordinary=await service.pairingCode();await assert.rejects(service.pair({...features,code:ordinary.code},origin),/active job/);
    const preview=await (await request('/restore-preview',previewBody())).json();assert.equal(preview.result.pairId,pair.id);assert.equal(preview.result.flowProjectId,flowProjectId);assert.deepEqual(preview.result.job,service.publicJob(originalJob));
    assert.equal(preview.result.token,undefined);assert.equal(preview.result.tokenHash,undefined);assert.deepEqual(await snapshot(),original);
    mark('Recovery preview is read-only, exact-origin and code protected; generic Pair cannot replace an active job binding or consume a recovery code.');

    const commitBody=()=>({...previewBody(),...identity,jobId,flowProjectId,confirmUnused:true,attemptedAt:null,queueEntries:0});
    for(const invalid of [{confirmUnused:1},{attemptedAt:0},{attemptedAt:undefined},{queueEntries:'0'},{queueEntries:1},{jobId:'different_job'},{flowProjectId:'ef7d2ffd-63ea-465f-a6c2-8e7dc1e3ad78'},{contractHash:'0'.repeat(64)},{extensionJobId:'wrong_native'}]){
      issued=await service.connectionRecoveryCode(jobId,creator);
      const response=await request('/restore-connection',{...commitBody(),...invalid});assert.ok([400,403].includes(response.status));assert.deepEqual(await snapshot(),original);
    }
    mark('Commit requires strict preserved unused-attempt acknowledgement, zero matching queue entries, the same target/hash/native identity and authorized project.');

    for(const [column,value] of [['state','running'],['state','completed'],['state','needs_review'],['state','cancelled'],['receipt','{"downloadId":5}'],['result','{"sha256":"already-result"}'],['last_error','Submission acknowledgement uncertain']]){
      issued=await service.connectionRecoveryCode(jobId,creator);
      const old=(await db.getRow(`SELECT ${column} FROM flowpilot_jobs WHERE id=?`,[jobId]))[column];
      try{await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[value,jobId]);const changed=await snapshot();assert.equal((await request('/restore-preview',previewBody())).status,409);assert.deepEqual(await snapshot(),changed);}
      finally{await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[old,jobId]);}
    }
    issued=await service.connectionRecoveryCode(jobId,creator);
    try{await fs.writeFile(parent.assets.front.path,await sharp(bytes).negate().png().toBuffer());assert.equal((await request('/restore-preview',previewBody())).status,409);assert.deepEqual(await snapshot(),original);}
    finally{await fs.writeFile(parent.assets.front.path,bytes);}
    for(const badExpiry of ['invalid',new Date(now-1).toISOString()]){
      await db.setSetting('flowpilot_pairing',JSON.stringify({...originalPair,expiresAt:badExpiry}));const changed=await snapshot();await assert.rejects(service.connectionRecoveryCode(jobId,creator),/nonexpired/);assert.deepEqual(await snapshot(),changed);await db.setSetting('flowpilot_pairing',original.pair);
    }
    issued=await service.connectionRecoveryCode(jobId,creator);now+=300000;assert.equal((await request('/restore-preview',previewBody())).status,403);assert.deepEqual(await snapshot(),original);now-=300000;
    mark('Changed state, uncertain work, receipts/results, original-reference tampering, corrupt/expired pairing or expired recovery code fail closed without modifying existing records.');

    issued=await service.connectionRecoveryCode(jobId,creator);
    const execute=db.executeQuery.bind(db);let raced=false;
    try{
      db.executeQuery=async(sql,params)=>{
        if(!raced&&sql.includes('AND EXISTS (SELECT 1 FROM flowpilot_jobs')){raced=true;await execute("UPDATE flowpilot_jobs SET state='running' WHERE id=?",[jobId]);}
        return execute(sql,params);
      };
      const response=await request('/restore-connection',commitBody());assert.equal(response.status,409);assert.equal(await db.getSetting('flowpilot_pairing'),original.pair);
      assert.equal((await request('/restore-connection',commitBody())).status,403,'CAS failure consumes the code; no automatic credential retry');
    }finally{db.executeQuery=execute;await execute("UPDATE flowpilot_jobs SET state='received' WHERE id=?",[jobId]);}
    assert.deepEqual(await snapshot(),original);
    mark('A competing job write fails token-rotation CAS and consumes the one-use recovery code, preserving credentials instead of overwriting running work.');

    issued=await service.connectionRecoveryCode(jobId,creator);
    const restoredResponse=await request('/restore-connection',commitBody());assert.equal(restoredResponse.status,200,await restoredResponse.clone().text());
    const restored=(await restoredResponse.json()).result,newPair=await service.authenticate(restored.token,origin);
    assert.equal(restored.restored,true);assert.equal(restored.pairId,pair.id);assert.equal(restored.flowProjectId,flowProjectId);assert.notEqual(restored.token,credentials.token);assert.deepEqual(restored.job,service.publicJob(originalJob));
    for(const field of ['id','origin','createdAt','expiresAt','version','adapterVersion'])assert.equal(newPair[field],originalPair[field]);
    assert.equal(newPair.connectionRecoveries.length,1);assert.equal(newPair.connectionRecoveries[0].jobId,jobId);assert.equal(newPair.connectionRecoveries[0].flowProjectId,flowProjectId);assert.equal(newPair.connectionRecoveries[0].contractHash,originalJob.contract_hash);
    assert.equal(JSON.stringify(await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[jobId])),original.job);assert.equal((await db.getAllRows('SELECT id FROM flowpilot_jobs')).length,1);
    await assert.rejects(service.authenticate(credentials.token,origin),/authentication/);
    assert.equal((await request('/restore-connection',commitBody())).status,403);assert.equal((await request('/restore-preview',previewBody())).status,403);
    mark('Successful recovery rotates only the dedicated bearer, keeps pair identity/origin/lifetime and every job field/hash unchanged, records an audit and rejects old-token authentication and code replay.');

    const restoredSnapshot=await snapshot();
    await assert.rejects(service.poll(pair,features),/credential changed/);
    await assert.rejects(service.updateStatus(pair,jobId,{...identity,status:'running'}),/connection changed/);
    await assert.rejects(service.renewAuthorization(pair,jobId,{...identity,confirmUnused:true,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:'Offline model',expectedCredits:0}),/connection changed/);
    await assert.rejects(service.reference(pair,jobId,'revision_source_front'),/connection changed/);
    await assert.rejects(service.importResult(pair,jobId,identity,{buffer:bytes}),/connection changed/);
    assert.deepEqual(await snapshot(),restoredSnapshot);
    // Simulate a poll that captured valid auth/raw settings before a concurrent rotation.
    const capturedRaw=await db.getSetting('flowpilot_pairing');let heartbeatRaced=false;
    try{
      db.executeQuery=async(sql,params)=>{
        if(!heartbeatRaced&&sql.startsWith('UPDATE settings SET value=')&&!sql.includes('AND EXISTS')){
          heartbeatRaced=true;const rotated={...newPair,tokenHash:'f'.repeat(64)};await execute("UPDATE settings SET value=? WHERE key='flowpilot_pairing'",[JSON.stringify(rotated)]);
        }
        return execute(sql,params);
      };
      await assert.rejects(service.poll(newPair,features),/changed during heartbeat/);
      assert.equal((await service.pairing()).tokenHash,'f'.repeat(64));
    }finally{db.executeQuery=execute;await db.setSetting('flowpilot_pairing',capturedRaw);}
    assert.equal((await service.poll(newPair,features)).job.id,jobId);
    const status=await service.status();assert.equal(status.adapterBuild,features.adapterBuild);assert.ok(!JSON.stringify(status).includes(restored.token));assert.ok(!JSON.stringify(status).includes(newPair.tokenHash));
    mark('In-flight revoked credentials cannot mutate status/authorization/import or read references; heartbeat CAS cannot resurrect an older bearer after rotation.');

    // Connect the shipped extension adapter to this real isolated API, never port 3457.
    const originalNow=Date.now;now+=16*60000;
    try{
      Date.now=()=>now;
      const code=await service.connectionRecoveryCode(jobId,creator),cache={[S.JOBS]:{[jobId]:{pairId:pair.id,contractHash:originalJob.contract_hash,extensionJobId:identity.extensionJobId,receivedAt:now-20*60000,attemptedAt:null,imported:false}}};
      const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value)),state=C.initialState();
      let enqueues=0,ticks=0,assets=0;
      const chrome={runtime:{id:'a'.repeat(32)},storage:{local:{get:async key=>({[key]:clone(cache[key])}),set:async values=>Object.assign(cache,clone(values))}}};
      const bridge=create({chrome,crypto:crypto.webcrypto,studio:S,core:C,getState:()=>state,assertTarget:async()=>({url:`https://flow.google.com/project/${flowProjectId}`}),assets:{put:async()=>{assets++;}},enqueueSingle:async()=>{enqueues++;},tick:async()=>{ticks++;},fetch:async(url,options)=>{
        assert.ok(url.startsWith(S.BASE+S.PATH));
        return fetch(base+new URL(url).pathname,{...options,headers:{...options.headers,Origin:origin}});
      }});
      const beforeClient=await snapshot(),summary=await bridge.restoreConnection(code.code);
      assert.equal(summary.connected,true);assert.equal(summary.studioJobId,jobId);assert.equal(summary.authorizationHash,originalJob.contract_hash);assert.equal(summary.canGenerate,false);assert.equal(summary.canRenew,true);
      assert.equal((await snapshot()).job,beforeClient.job,'Recovery must preserve the entire real ledger row');
      const localRecord=cache[S.JOBS][jobId];assert.equal(localRecord.attemptedAt,null);assert.equal(localRecord.extensionJobId,identity.extensionJobId);assert.equal(localRecord.contractHash,originalJob.contract_hash);assert.equal(localRecord.recoveryFlowProjectId,flowProjectId);
      assert.equal(cache[S.PENDING].authorization.settingsReview.reviewedAt,originalJob.contract.authorization.settingsReview.reviewedAt);assert.throws(()=>S.assertFreshSettings(cache[S.PENDING]),/Review the current Flow model/);
      const newCredential=cache[S.CONNECTION].token;assert.equal((await service.authenticate(newCredential,origin)).id,pair.id);
      const received=await bridge.poll();assert.equal(received.connected,true);assert.equal(received.studioJobId,jobId);assert.equal(received.status,'received');assert.equal(received.canGenerate,false);
      assert.equal(enqueues,0);assert.equal(ticks,0);assert.equal(assets,0);assert.equal(state.jobs.length,0);assert.equal((await service.getJob(jobId)).contract_hash,originalJob.contract_hash);
      for(const safe of [summary,received])assert.ok(!JSON.stringify(safe).includes(newCredential));
    }finally{Date.now=originalNow;}
    mark('Shipped extension restores a preserved auth-missing cache against the real fixture HTTP API, then authenticates/polls the same job without upload, enqueue, tick, hash edits, exposed tokens or renewed generation settings.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,liveGenerations:0,creatorRecordsChanged:false};
  }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.close();assert.ok(path.resolve(directory).startsWith(root+path.sep));await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module)flowpilotConnectionRecoveryTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={flowpilotConnectionRecoveryTests};
