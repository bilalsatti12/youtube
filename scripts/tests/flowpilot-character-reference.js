// Isolated synthetic artwork and local HTTP fixtures only. No creator records or Flow calls.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const express=require('express');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {registerFlowPilotAPI}=require('../../utils/flowpilot-api');
const {MASTER_SLOTS,MASTER_CHECKS}=require('../../utils/visual-proof-plan');
const {SETTINGS_REVIEW_MAX_AGE}=require('../../utils/flowpilot-service');
const FlowCore=require('../../integrations/flowpilot-local/extension/lib/core');
const FlowStudio=require('../../integrations/flowpilot-local/extension/lib/studio');
const {create:createBridge}=require('../../integrations/flowpilot-local/extension/studio-background');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const all=keys=>Object.fromEntries(keys.map(key=>[key,true]));
const legacyLedger=`CREATE TABLE flowpilot_jobs (id TEXT PRIMARY KEY,production_id TEXT NOT NULL,scene_id TEXT NOT NULL,state TEXT NOT NULL,scene_revision INTEGER NOT NULL,prompt_hash TEXT NOT NULL,contract_hash TEXT NOT NULL,pair_id TEXT,contract TEXT NOT NULL,reference_files TEXT NOT NULL DEFAULT '[]',extension_job_id TEXT,receipt TEXT NOT NULL DEFAULT '{}',result TEXT NOT NULL DEFAULT '{}',last_error TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,FOREIGN KEY(production_id) REFERENCES productions(id))`;

async function flowpilotCharacterReferenceTests(){
  const root=path.resolve(__dirname,'../../temp');await fs.mkdir(root,{recursive:true});
  const directory=await fs.mkdtemp(path.join(root,'flowpilot-character-reference-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const checks=[],mark=name=>checks.push(name),image=index=>sharp({create:{width:1280,height:720,channels:3,background:{r:30+index*5,g:55+index,b:110}}}).png().toBuffer();
  const scenes=new SceneRepairService(db,{isUsableAudioFile:async()=>false},{dataRoot:directory}),visuals=scenes.proofService();
  let server,now=Date.now(),sceneRefreshes=0;
  try{
    // Migration preserves old scene history and its exact receipt; malformed old rows roll back.
    await db.saveProductionData({id:'offline_existing_production',status:'awaiting_artwork',assets:{},timeline:{},estimatedDuration:6,priority:1});
    await db.executeQuery('DROP TABLE flowpilot_jobs');await db.executeQuery(legacyLedger);
    const old=['offline_old_job','offline_existing_production','offline_old_scene','completed',2,'a'.repeat(64),'b'.repeat(64),'offline_old_pair','{"version":1}','[]','offline_native_job','{"downloadId":31,"filename":"kept.png","size":101}','{"approval":"pending"}','kept note','2026-10-28T12:00:00.000Z','2026-10-28T12:01:00.000Z'];
    await db.executeQuery('INSERT INTO flowpilot_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',old);
    const before=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[old[0]]);
    await db.ensureFlowpilotLedger();await db.ensureFlowpilotLedger();
    const migrated=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[old[0]]);
    for(const key of Object.keys(before))assert.deepEqual(migrated[key],before[key]);
    assert.equal(migrated.target_kind,'story_scene');assert.equal(migrated.master_id,null);
    assert.equal((await db.getAllRows('PRAGMA foreign_key_list(flowpilot_jobs)')).length,2);
    assert.ok(await db.getRow("SELECT name FROM sqlite_master WHERE type='index' AND name='flowpilot_one_active_job'"));
    await db.executeQuery("UPDATE flowpilot_jobs SET state='cancelled' WHERE id=?",[old[0]]);
    mark('Atomic ledger migration preserves every old scene field and receipt, adds explicit exclusive targets/FKs, and is idempotent.');
    const rollbackDb=new Database();rollbackDb.dbPath=path.join(directory,'migration-rollback.sqlite');await rollbackDb.initialize();
    try{
      await rollbackDb.executeQuery('DROP TABLE flowpilot_jobs');await rollbackDb.executeQuery(legacyLedger);
      const invalid=[...old];invalid[0]='offline_invalid_legacy';invalid[4]=0;
      await rollbackDb.executeQuery('INSERT INTO flowpilot_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',invalid);
      const prior=await rollbackDb.getAllRows('SELECT * FROM flowpilot_jobs');
      await assert.rejects(rollbackDb.ensureFlowpilotLedger(),/CHECK/);
      assert.deepEqual(await rollbackDb.getAllRows('SELECT * FROM flowpilot_jobs'),prior);
      assert.equal((await rollbackDb.getAllRows('PRAGMA table_info(flowpilot_jobs)')).some(column=>column.name==='target_kind'),false);
      assert.equal(await rollbackDb.getRow("SELECT name FROM sqlite_master WHERE type='table' AND name='flowpilot_jobs_migration'"),undefined);
    }finally{await rollbackDb.close();}
    mark('A migration validation failure rolls back atomically, preserving the entire old ledger and leaving no partial replacement table.');
    await db.executeQuery('PRAGMA foreign_keys=ON');
    await assert.rejects(db.executeQuery("INSERT INTO flowpilot_jobs (id,target_kind,master_id,master_revision,reference_slot,state,prompt_hash,contract_hash,contract,created_at,updated_at) VALUES ('bad_missing_revision','character_reference','missing',NULL,'front','prepared','a','b','{}','x','x')"),/CHECK|FOREIGN KEY/);
    mark('Typed ledger refuses incomplete character identity instead of accepting NULL-check loopholes or fake scene targets.');

    let parent=await visuals.propose({name:'DISPOSABLE Aru parent',design:'Original oval-face expressive stickman',proportions:'5.5 heads',wardrobe:'Clay wrap on character-left shoulder with pale waist tie',palette:'Teal clay pale birch; camera-left daylight',historicalVariant:'Fictional illustrative maker, no authenticated person'});
    const parentBytes=await image(0);parent=await visuals.importMaster(parent.id,'front',{buffer:parentBytes,rightsConfirmed:true});
    const binding={frontSha256:parent.assets.front.sha256,revision:parent.revision};
    parent=await visuals.reviewDesign(parent.id,{...binding,action:'request_revision',confirmed:true,feedback:'More expressive face and cleaner simpler stickman limbs.'});
    const master=await visuals.reviseMaster(parent.id,{...binding,confirmed:true,reason:'More expressive facial features and cleaner simpler stickman limbs, preserving Aru identity, outfit and palette.'});
    const originalParent=JSON.stringify(await visuals.master(parent.id));
    const app=express();app.use(express.json());
    const protect=(req,res,next)=>req.get('x-offline-creator')==='fixture'?next():res.status(401).json({error:'Creator authentication required'});
    const service=registerFlowPilotAPI({app,db,scenes,refreshContentReview:async()=>{sceneRefreshes++;throw Error('Character result must not refresh a story scene');}},protect);service.clock=()=>now;await service.recovery;
    server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});const base=`http://127.0.0.1:${server.address().port}`;
    const origin=`chrome-extension://${'a'.repeat(32)}`,version={version:'1.3.1',adapterVersion:1},features={...version,adapterBuild:'aru-r2-recovery-2026-10-29',supportedTargetKinds:['story_scene','character_reference']};
    const challenge=await service.pairingCode(),connection=await service.pair({...version,code:challenge.code},origin),pair=await service.authenticate(connection.token,origin);
    const route=`/api/flowpilot/local/masters/${master.id}/front`;
    assert.equal((await fetch(base+route+'/readiness')).status,401);
    const readyResponse=await fetch(base+route+'/readiness',{headers:{'x-offline-creator':'fixture'}});assert.equal(readyResponse.status,200);
    const readiness=(await readyResponse.json()).result,plan=readiness.plan;
    assert.equal(plan.ready,true);assert.equal(plan.source.sha256,digest(parentBytes));assert.equal(plan.source.approvalStatus,'unapproved_revision_reference');assert.ok(!JSON.stringify(readiness).includes(directory));
    assert.equal(readiness.readyForPreparation,true);assert.equal(readiness.readyForAuthorization,false);assert.match(readiness.blockers.join(' '),/advertised character/);
    const input={requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:plan.targetSnapshotHash,promptSha256:plan.promptSha256,sourceSha256:plan.source.sha256};
    await assert.rejects(service.prepareCharacter(master.id,{...input,promptSha256:'0'.repeat(64)}),/changed/);
    const prepared=await service.prepareCharacter(master.id,input),same=await service.prepareCharacter(master.id,input);
    assert.equal(same.id,prepared.id);assert.equal(prepared.targetKind,'character_reference');assert.equal(prepared.contract.version,2);assert.deepEqual(prepared.target,{kind:'character_reference',masterId:master.id,masterRevision:2,slot:'front'});
    assert.equal(prepared.productionId,null);assert.equal(prepared.sceneId,null);assert.equal(prepared.contract.productionId,undefined);assert.equal(prepared.contract.authorization.generation,false);assert.equal(prepared.contract.references.length,1);
    assert.equal((await db.getAllRows("SELECT * FROM flowpilot_jobs WHERE target_kind='character_reference'")).length,1);
    assert.equal((await db.getAllRows('SELECT * FROM productions')).length,1);assert.equal((await db.getAllRows('SELECT * FROM production_scenes')).length,0);
    mark('One non-spending prepared front job freezes exact r2 identity, prompt, target snapshot and actual unapproved-r1 source hash; repeated preparation reuses it without fake production/scenes.');
    const consent={confirmCredits:true,requirementsApproved:true,rightsConfirmed:true};
    await assert.rejects(service.authorize(prepared.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}}),/does not support/);
    assert.equal((await service.poll(pair,version)).job,null);
    assert.equal((await service.status()).adapterBuild,null,'Old heartbeat must not claim the updated installed build');
    await service.poll(pair,{...features,adapterBuild:'unrecognized-build'});
    assert.equal((await service.status()).adapterBuild,null);
    await service.poll(pair,features);
    assert.equal((await service.status()).adapterBuild,features.adapterBuild,'Authenticated new heartbeat identifies the actual loaded adapter');
    for(const settingsReview of [undefined,{confirmed:true,model:'',expectedCredits:0},{confirmed:true,model:'Offline model',expectedCredits:null},{confirmed:true,model:'Offline model',expectedCredits:-1},{confirmed:true,model:'Offline model',expectedCredits:0,reviewedAt:new Date(now-SETTINGS_REVIEW_MAX_AGE-1).toISOString()}])await assert.rejects(service.authorize(prepared.id,{...consent,settingsReview}),/model|credits|expired/);
    assert.equal((await service.getJob(prepared.id)).state,'prepared');
    let authorized=await service.authorize(prepared.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}});
    assert.equal(authorized.state,'queued');assert.equal(authorized.contract.model,'Offline model');assert.equal(authorized.contract.authorization.settingsReview.expectedCredits,0);assert.equal(authorized.contract.authorization.settingsReview.reviewedAt,new Date(now).toISOString());
    await assert.rejects(service.authorize(prepared.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}}),/never resubmitted/);
    const unsupported=await service.poll(pair,version);assert.equal(unsupported.job,null);assert.equal(unsupported.blocked,true);assert.equal((await service.getJob(prepared.id)).state,'queued');
    await service.poll(pair,features);
    mark('Character authorization requires an upgraded fresh client, explicit one-job credit consent and actual finite model/estimate review; old clients receive no unsupported job, and zero expected credits never means automatic authorization.');

    const second=await visuals.reviseMaster(parent.id,{...binding,confirmed:true,reason:'Separate disposable expressive-face revision fixture.'});const secondPlan=await visuals.characterFrontPlan(second.id);
    const secondJob=await service.prepareCharacter(second.id,{requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:secondPlan.targetSnapshotHash,promptSha256:secondPlan.promptSha256,sourceSha256:secondPlan.source.sha256});
    await assert.rejects(service.authorize(secondJob.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}}),/One job at a time/);
    mark('The same database one-active-job constraint applies across character references and the existing scene queue.');
    const identity=job=>({target:job.target,contractHash:job.contractHash,extensionJobId:`offline_${job.id}`});
    await assert.rejects(service.updateStatus(pair,authorized.id,{...identity(authorized),target:{...authorized.target,masterRevision:3},status:'received'}),/does not match/);
    await assert.rejects(service.updateStatus(pair,authorized.id,{...identity(authorized),productionId:'offline_existing_production',sceneId:'fake_scene',status:'received'}),/does not match/);
    const reference=await service.reference(pair,authorized.id,'revision_source_front');assert.deepEqual(reference.buffer,parentBytes);
    const referenceUrl=base+`/api/flowpilot/bridge/jobs/${authorized.id}/references/revision_source_front`;
    const referenceHeaders={Origin:origin,Authorization:`Bearer ${connection.token}`,'Content-Type':'application/json'};
    const beforeReference=JSON.stringify(await service.getJob(authorized.id));
    assert.equal((await fetch(referenceUrl,{headers:{Authorization:`Bearer ${connection.token}`}})).status,403,'Originless privileged GET must remain refused');
    assert.equal((await fetch(referenceUrl,{method:'POST',headers:{...referenceHeaders,Origin:`chrome-extension://${'b'.repeat(32)}`},body:'{}'})).status,403);
    assert.equal((await fetch(referenceUrl,{method:'POST',headers:{...referenceHeaders,Authorization:'Bearer incorrect-fixture-token'},body:'{}'})).status,401);
    const postReference=await fetch(referenceUrl,{method:'POST',headers:referenceHeaders,body:'{}'});
    assert.equal(postReference.status,200,await postReference.clone().text());assert.match(postReference.headers.get('content-type'),/^image\/png/);
    assert.deepEqual(Buffer.from(await postReference.arrayBuffer()),parentBytes);
    const getReference=await fetch(referenceUrl,{headers:referenceHeaders});assert.equal(getReference.status,200);assert.deepEqual(Buffer.from(await getReference.arrayBuffer()),parentBytes);
    const viewedMaster=await visuals.master(master.id);
    try{
      await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[JSON.stringify({...viewedMaster.spec,design:viewedMaster.spec.design+' Changed during reference transfer.'}),master.id]);
      assert.equal((await fetch(referenceUrl,{method:'POST',headers:referenceHeaders,body:'{}'})).status,409);
    }finally{await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[viewedMaster.snapshot.spec,master.id]);}
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeReference);
    mark('Reference JSON POST returns exact image bytes without state changes while strict paired Origin/token checks, legacy GET compatibility and stale-target refusal remain intact.');
    await service.updateStatus(pair,authorized.id,{...identity(authorized),status:'received'});
    now+=SETTINGS_REVIEW_MAX_AGE+1000;await service.poll(pair,features);
    const renewal={...identity(authorized),confirmUnused:true,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:'Offline model',expectedCredits:0};
    const renewalUrl=base+`/api/flowpilot/bridge/jobs/${authorized.id}/renew-authorization`;
    const beforeRenewal=JSON.stringify(await service.getJob(authorized.id));
    for(const [patch,expected]of [[{settingsReviewed:false},/Explicit/],[{confirmUnused:1},/Explicit/],[{authorizeCreditUse:false},/Explicit/],[{rightsConfirmed:false},/Explicit/],[{requirementsApproved:false},/Explicit/],[{model:'Changed model'},/changed/],[{expectedCredits:1},/changed/],[{expectedCredits:null},/credits/],[{contractHash:'0'.repeat(64)},/does not match/],[{extensionJobId:'offline_wrong_job'},/different/],[{target:{...authorized.target,masterRevision:3}},/does not match/]]){
      await assert.rejects(service.renewAuthorization(pair,authorized.id,{...renewal,...patch}),expected);
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeRenewal);
    }
    assert.equal((await fetch(renewalUrl,{method:'POST',headers:{...referenceHeaders,Origin:`chrome-extension://${'b'.repeat(32)}`},body:JSON.stringify(renewal)})).status,403);
    assert.equal((await fetch(renewalUrl,{method:'POST',headers:{...referenceHeaders,Authorization:'Bearer incorrect-fixture-token'},body:JSON.stringify(renewal)})).status,401);
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeRenewal);
    mark('Same-job renewal requires explicit unused/settings/credit/rights confirmations, exact paired target/hash/native identity and unchanged model/credits; rejected bridge authentication and inputs make no writes.');
    for(const state of ['queued','running','completed','needs_review','failed','cancelled','imported_pending_review']){
      await db.executeQuery('UPDATE flowpilot_jobs SET state=? WHERE id=?',[state,authorized.id]);
      const protectedState=JSON.stringify(await service.getJob(authorized.id));
      await assert.rejects(service.renewAuthorization(pair,authorized.id,renewal),/unused received/);
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),protectedState);
      await db.executeQuery("UPDATE flowpilot_jobs SET state='received' WHERE id=?",[authorized.id]);
    }
    for(const [column,value]of [['receipt','{"downloadId":7}'],['result','{"sha256":"already-imported"}'],['last_error','Submission acknowledgement uncertain']]){
      await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[value,authorized.id]);
      const protectedState=JSON.stringify(await service.getJob(authorized.id));
      await assert.rejects(service.renewAuthorization(pair,authorized.id,renewal),/unused received/);
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),protectedState);
      await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[column==='last_error'?null:'{}',authorized.id]);
    }
    try{
      await fs.writeFile(parent.assets.front.path,await image(19));
      await assert.rejects(service.renewAuthorization(pair,authorized.id,renewal),/reference|intact|changed/);
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeRenewal);
    }finally{await fs.writeFile(parent.assets.front.path,parentBytes);}
    mark('Renewal cannot rewind queued/attempted/completed/uncertain/imported jobs, receipts, results or errors, and changed real reference bytes block renewal without mutating the ledger.');
    const execute=db.executeQuery.bind(db);let raced=false;
    try{
      db.executeQuery=async(sql,params)=>{
        if(!raced&&sql.startsWith('UPDATE flowpilot_jobs SET contract=?,contract_hash=?')){
          raced=true;await execute("UPDATE flowpilot_jobs SET state='running' WHERE id=?",[authorized.id]);
        }
        return execute(sql,params);
      };
      await assert.rejects(service.renewAuthorization(pair,authorized.id,renewal),/changed during/);
      const racedJob=await service.getJob(authorized.id);assert.equal(racedJob.state,'running');assert.deepEqual(racedJob.contract,authorized.contract);
    }finally{db.executeQuery=execute;await execute("UPDATE flowpilot_jobs SET state='received' WHERE id=?",[authorized.id]);}
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeRenewal);
    mark('A competing state change at the renewal write fails the SQL compare-and-swap, preserving the previous authorization instead of overwriting running work.');
    const originalContract=authorized.contract,originalHash=authorized.contractHash;
    const renewalResponse=await fetch(renewalUrl,{method:'POST',headers:referenceHeaders,body:JSON.stringify(renewal)});
    assert.equal(renewalResponse.status,200,await renewalResponse.clone().text());authorized=(await renewalResponse.json()).result.job;
    const immutable=contract=>{const {authorization:_authorization,contractHash:_contractHash,...rest}=contract;return rest;};
    assert.equal(authorized.id,prepared.id);assert.equal(authorized.state,'received');assert.equal(authorized.extensionJobId,renewal.extensionJobId);assert.notEqual(authorized.contractHash,originalHash);
    assert.deepEqual(immutable(authorized.contract),immutable(originalContract));assert.equal(authorized.contract.authorization.renewalOf,originalHash);
    assert.equal(authorized.contract.authorization.settingsReview.reviewedAt,new Date(now).toISOString());assert.equal(authorized.contract.authorization.settingsReview.expectedCredits,0);
    assert.equal(authorized.contract.authorization.renewals.length,1);assert.equal(authorized.contract.authorization.renewals[0].previousContractHash,originalHash);assert.equal(authorized.contract.authorization.renewals[0].previousReviewedAt,originalContract.authorization.settingsReview.reviewedAt);assert.equal(authorized.contract.authorization.renewals[0].unusedAcknowledged,true);
    assert.equal((await db.getAllRows("SELECT * FROM flowpilot_jobs WHERE target_kind='character_reference'")).length,2,'Renewal must not insert a duplicate request');
    service.assertFreshSettings(await service.getJob(authorized.id));
    const afterRenewal=JSON.stringify(await service.getJob(authorized.id));
    const replay=await fetch(renewalUrl,{method:'POST',headers:referenceHeaders,body:JSON.stringify(renewal)});assert.equal(replay.status,403);assert.equal(JSON.stringify(await service.getJob(authorized.id)),afterRenewal);
    mark('Expired unused received character authorization renews once on the same job through authenticated HTTP, preserving every immutable contract field/native identity and a durable prior-hash audit; stale-hash replay is rejected.');

    const enqueueError='The job was reserved but preparation acknowledgement is uncertain. Inspect the existing queue; do not generate it again.';
    await service.updateStatus(pair,authorized.id,{...identity(authorized),status:'needs_review',error:enqueueError});
    const reservedAttemptAt=now;now+=SETTINGS_REVIEW_MAX_AGE+1000;await service.poll(pair,features);
    const continuation={...identity(authorized),settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:'Offline model',expectedCredits:0,preparationProof:{phase:'enqueue_ack_failed',reservedAttemptAt,flowProjectId:'11111111-2222-4333-8444-555555555555',submittedAt:null,results:0,baseline:0,queueEntries:1,preparationStarted:false}};
    const continuationUrl=base+`/api/flowpilot/bridge/jobs/${authorized.id}/continue-preparation`,beforeContinuation=JSON.stringify(await service.getJob(authorized.id));
    assert.throws(()=>service.assertFreshSettings(JSON.parse(beforeContinuation)),/expired/,'Old settings must remain expired until an explicit continuation grant');
    for(const patch of [{settingsReviewed:false},{authorizeCreditUse:1},{rightsConfirmed:false},{requirementsApproved:false},{model:'Changed model'},{expectedCredits:1},{expectedCredits:null},{contractHash:'0'.repeat(64)},{extensionJobId:'wrong_native'},{target:{...authorized.target,masterRevision:3}}]){
      await assert.rejects(service.continuePreparation(pair,authorized.id,{...continuation,...patch}));
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);
    }
    for(const proofPatch of [{phase:'prepared'},{reservedAttemptAt:0},{reservedAttemptAt:-1},{reservedAttemptAt:Infinity},{reservedAttemptAt:undefined},{reservedAttemptAt:now+60001},{reservedAttemptAt:now+0.1},{flowProjectId:''},{flowProjectId:'another-project'},{flowProjectId:undefined},{submittedAt:now},{submittedAt:undefined},{results:1},{results:'0'},{baseline:1},{queueEntries:0},{queueEntries:2},{preparationStarted:true}]){
      await assert.rejects(service.continuePreparation(pair,authorized.id,{...continuation,preparationProof:{...continuation.preparationProof,...proofPatch}}),/exact reserved job/);
      assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);
    }
    await assert.rejects(service.continuePreparation(pair,authorized.id,{...continuation,preparationProof:{...continuation.preparationProof,reservedAttemptAt:1}}),/predates/);assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);
    assert.equal((await fetch(continuationUrl,{method:'POST',headers:{...referenceHeaders,Origin:`chrome-extension://${'b'.repeat(32)}`},body:JSON.stringify(continuation)})).status,403);
    assert.equal((await fetch(continuationUrl,{method:'POST',headers:{...referenceHeaders,Authorization:'Bearer incorrect-fixture-token'},body:JSON.stringify(continuation)})).status,401);
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);
    mark('Reserved preparation continuation requires strict fresh review/rights/credit consent, unchanged model/cost and exact paired identity plus a single never-prepared/unsubmitted queue proof; rejected input/authentication makes no writes.');
    for(const state of ['queued','received','running','completed','failed','cancelled','imported_pending_review']){
      await db.executeQuery('UPDATE flowpilot_jobs SET state=? WHERE id=?',[state,authorized.id]);const protectedState=JSON.stringify(await service.getJob(authorized.id));
      await assert.rejects(service.continuePreparation(pair,authorized.id,continuation),/paused before preparation/);assert.equal(JSON.stringify(await service.getJob(authorized.id)),protectedState);
      await db.executeQuery("UPDATE flowpilot_jobs SET state='needs_review' WHERE id=?",[authorized.id]);
    }
    for(const [column,value]of [['receipt','{"downloadId":7}'],['result','{"sha256":"result-exists"}'],['last_error','Provider submission acknowledgement uncertain']]){
      await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[value,authorized.id]);const protectedState=JSON.stringify(await service.getJob(authorized.id));
      await assert.rejects(service.continuePreparation(pair,authorized.id,continuation),/paused before preparation/);assert.equal(JSON.stringify(await service.getJob(authorized.id)),protectedState);
      await db.executeQuery(`UPDATE flowpilot_jobs SET ${column}=? WHERE id=?`,[column==='last_error'?enqueueError:'{}',authorized.id]);
    }
    try{await fs.writeFile(parent.assets.front.path,await image(21));await assert.rejects(service.continuePreparation(pair,authorized.id,continuation),/reference|intact|changed/);assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);}
    finally{await fs.writeFile(parent.assets.front.path,parentBytes);}
    let continuationRaced=false;
    try{
      db.executeQuery=async(sql,params)=>{
        if(!continuationRaced&&sql.startsWith('UPDATE flowpilot_jobs SET contract=?,contract_hash=?')){continuationRaced=true;await execute("UPDATE flowpilot_jobs SET state='running' WHERE id=?",[authorized.id]);}
        return execute(sql,params);
      };
      await assert.rejects(service.continuePreparation(pair,authorized.id,continuation),/changed during preparation/);
      assert.deepEqual((await service.getJob(authorized.id)).contract,authorized.contract);
    }finally{db.executeQuery=execute;await execute("UPDATE flowpilot_jobs SET state='needs_review' WHERE id=?",[authorized.id]);}
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),beforeContinuation);
    mark('A submitted/finished/other-state job, receipt, result, non-whitelisted failure, changed reference or competing reservation write cannot gain continuation authorization.');
    const priorContinuationContract=authorized.contract,priorContinuationHash=authorized.contractHash;
    const continuedResponse=await fetch(continuationUrl,{method:'POST',headers:referenceHeaders,body:JSON.stringify(continuation)});assert.equal(continuedResponse.status,200,await continuedResponse.clone().text());authorized=(await continuedResponse.json()).result.job;
    assert.equal(authorized.id,prepared.id);assert.equal(authorized.extensionJobId,continuation.extensionJobId);assert.equal(authorized.state,'needs_review');assert.equal(authorized.lastError,enqueueError);
    assert.deepEqual(immutable(authorized.contract),immutable(priorContinuationContract));assert.notEqual(authorized.contractHash,priorContinuationHash);assert.equal(authorized.contract.authorization.preparationContinuationOf,priorContinuationHash);
    const audit=authorized.contract.authorization.preparationContinuations.at(-1);assert.equal(audit.reservedAttemptAt,reservedAttemptAt);assert.equal(audit.phase,'enqueue_ack_failed');assert.equal(audit.flowProjectId,continuation.preparationProof.flowProjectId);assert.equal(audit.previousContractHash,priorContinuationHash);assert.equal(audit.previousReviewedAt,priorContinuationContract.authorization.settingsReview.reviewedAt);
    assert.equal(authorized.contract.authorization.settingsReview.reviewedAt,new Date(now).toISOString());service.assertFreshSettings(await service.getJob(authorized.id));
    const afterContinuation=JSON.stringify(await service.getJob(authorized.id));
    assert.equal((await fetch(continuationUrl,{method:'POST',headers:referenceHeaders,body:JSON.stringify(continuation)})).status,403);
    await assert.rejects(service.continuePreparation(pair,authorized.id,{...continuation,...identity(authorized)}),/already received its one/);
    await assert.rejects(service.continuePreparation(pair,authorized.id,{...continuation,...identity(authorized),preparationProof:{...continuation.preparationProof,reservedAttemptAt:reservedAttemptAt+1}}),/already received its one/);
    assert.equal(JSON.stringify(await service.getJob(authorized.id)),afterContinuation);assert.equal((await db.getAllRows("SELECT * FROM flowpilot_jobs WHERE target_kind='character_reference'")).length,2);
    mark('Explicit HTTP continuation refreshes only authorization/hash, preserves the same paused job/error/native identity and all frozen content, audits the original reserved attempt, and refuses stale-hash or same-reservation replay without generating.');
    await service.updateStatus(pair,authorized.id,{...identity(authorized),status:'running'});
    const filename=`${authorized.contract.downloadName}.png`,buffer=await image(12);
    await assert.rejects(service.importResult(pair,authorized.id,identity(authorized),{buffer,filename,downloadId:51,contentType:'image/png'}),/completed/);
    await assert.rejects(service.updateStatus(pair,authorized.id,{...identity(authorized),status:'completed',receipt:{filename:'unrelated.png',downloadId:51,size:buffer.length}}),/exact image download receipt/);
    await service.updateStatus(pair,authorized.id,{...identity(authorized),status:'completed',receipt:{filename,downloadId:51,size:buffer.length}});
    await assert.rejects(service.importResult(pair,authorized.id,identity(authorized),{buffer,filename,downloadId:52,contentType:'image/png'}),/exact download receipt/);
    mark('Character status and reference transfer reject wrong revision/mixed target identity, while import requires actual completion and the exact native filename/download ID/size receipt.');
    now+=SETTINGS_REVIEW_MAX_AGE+1000;
    assert.ok((await service.poll(pair,features)).job,'Normal monitoring must not discard a completed paid result after settings age');
    const headers={Origin:origin,Authorization:`Bearer ${connection.token}`,'Content-Type':'image/png','x-target-kind':'character_reference','x-master-id':master.id,'x-master-revision':'2','x-reference-slot':'front','x-contract-hash':authorized.contractHash,'x-extension-job-id':identity(authorized).extensionJobId,'x-file-name':filename,'x-download-id':'51'};
    const resultResponse=await fetch(base+`/api/flowpilot/bridge/jobs/${authorized.id}/result`,{method:'PUT',headers,body:buffer});assert.equal(resultResponse.status,200,await resultResponse.clone().text());
    const imported=(await resultResponse.json()).result,target=await visuals.master(master.id);
    assert.equal(imported.state,'imported_pending_review');assert.equal(target.status,'proposed');assert.equal(target.designReview,null);assert.equal(target.assets.front.sha256,digest(buffer));assert.equal(target.assets.front.generationEvidence.provider,'flowpilot_local');assert.equal(target.assets.front.generationEvidence.creatorApproved,false);assert.equal(target.assets.front.generationEvidence.downloadId,51);assert.equal(sceneRefreshes,0);
    assert.equal(JSON.stringify(await visuals.master(parent.id)),originalParent);assert.deepEqual(await fs.readFile(parent.assets.front.path),parentBytes);
    const duplicate=await service.importResult(pair,authorized.id,identity(authorized),{buffer,filename,downloadId:51,contentType:'image/png'});assert.equal(duplicate.state,'imported_pending_review');
    await assert.rejects(service.importResult(pair,authorized.id,identity(authorized),{buffer:await image(13),filename,downloadId:51,contentType:'image/png'}),/different image/);
    await assert.rejects(visuals.importMaster(master.id,'front',{buffer:await image(14),rightsConfirmed:true}),/preserved/);
    mark('Real local raw-byte HTTP import reaches the exact empty Master slot with atomic receipt provenance, stays unapproved, preserves r1, skips scene refresh, and is idempotent only for identical bytes.');

    now-=SETTINGS_REVIEW_MAX_AGE+1000;await service.poll(pair,features);
    authorized=await service.authorize(secondJob.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}});
    now+=SETTINGS_REVIEW_MAX_AGE+1;
    const expired=await service.poll(pair,{...features,submissionJobId:authorized.id});assert.equal(expired.blocked,true);assert.equal(expired.job,null);assert.equal((await service.getJob(authorized.id)).state,'needs_review');
    await service.cancel(authorized.id,{confirmResolved:true});
    assert.equal((await fetch(base+`/api/flowpilot/bridge/jobs/${authorized.id}/references/revision_source_front`,{method:'POST',headers:referenceHeaders,body:'{}'})).status,403,'Cancelled jobs cannot transfer references');
    mark('A fresh final submission check pauses an expired model/credit review without expiring normal completed-result monitoring or automatically resubmitting.');

    // The shipped bridge talks to this isolated API; native helper spies never touch Flow.
    const continuationMaster=await visuals.reviseMaster(parent.id,{...binding,confirmed:true,reason:'DISPOSABLE existing reserved preparation continuation.'}),continuationPlan=await visuals.characterFrontPlan(continuationMaster.id);
    const fixturePrepared=await service.prepareCharacter(continuationMaster.id,{requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:continuationPlan.targetSnapshotHash,promptSha256:continuationPlan.promptSha256,sourceSha256:continuationPlan.source.sha256});
    let fixtureAuthorized=await service.authorize(fixturePrepared.id,{...consent,settingsReview:{confirmed:true,model:'Offline model',expectedCredits:0}});
    const fixtureIdentity=identity(fixtureAuthorized),fixtureReservedAt=now,fixtureProjectId='11111111-2222-4333-8444-555555555555';
    await service.updateStatus(pair,fixtureAuthorized.id,{...fixtureIdentity,status:'needs_review',error:enqueueError});
    const fixtureRecord={pairId:pair.id,contractHash:fixtureAuthorized.contractHash,extensionJobId:fixtureIdentity.extensionJobId,receivedAt:now,attemptedAt:fixtureReservedAt,imported:false,receipt:null,lastError:FlowStudio.REVIEW_ERROR,immutableContract:FlowStudio.immutableContract(fixtureAuthorized.contract)};
    const fixtureState=FlowCore.initialState(),fixtureNative=FlowCore.validateJob({prompt:fixtureAuthorized.contract.prompt,title:'DISPOSABLE existing native reservation',mode:'Image',ratio:'16:9',outputs:1,model:'Offline model',downloadName:fixtureAuthorized.contract.downloadName,assetIds:fixtureAuthorized.contract.references.map(ref=>`studio_${fixtureAuthorized.id}_${ref.id}`)});
    fixtureNative.id=fixtureIdentity.extensionJobId;fixtureNative.status='needs_review';fixtureNative.error=FlowStudio.ENQUEUE_ACK_ERROR;fixtureNative.createdAt=fixtureReservedAt;fixtureNative.studio={jobId:fixtureAuthorized.id,pairId:pair.id,...FlowStudio.identity(fixtureAuthorized.contract,fixtureNative.id),promptSha256:fixtureAuthorized.contract.promptSha256};
    fixtureState.jobs=[fixtureNative];fixtureState.mode='paused';fixtureState.runSubmissions=0;fixtureState.agentStopAfterJob=fixtureNative.id;
    const cache={[FlowStudio.CONNECTION]:{pairId:pair.id,token:connection.token},[FlowStudio.PENDING]:FlowStudio.validateContract(fixtureAuthorized.contract,pair.id),[FlowStudio.JOBS]:{[fixtureAuthorized.id]:fixtureRecord}},clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
    const chrome={storage:{local:{get:async key=>({[key]:clone(cache[key])}),set:async values=>Object.assign(cache,clone(values))}}};
    let nativePreflight=0,nativePrepareAck=0,nativeCommit=0,nativePause=0,enqueues=0,ticks=0,uploads=0;
    const originalNow=Date.now;now+=SETTINGS_REVIEW_MAX_AGE+1000;await service.poll(pair,features);
    try{
      Date.now=()=>now;
      const bridge=createBridge({chrome,crypto:crypto.webcrypto,studio:FlowStudio,core:FlowCore,getState:()=>fixtureState,assets:{put:async()=>{uploads++;}},assertTarget:async()=>({url:`https://flow.google.com/project/${fixtureProjectId}`}),
        preflight:async()=>{nativePreflight++;return {url:`https://flow.google.com/project/${fixtureProjectId}`};},
        prepareContinuation:async(contract,record)=>{nativePrepareAck++;assert.equal(FlowStudio.continuationPhase(contract,record,fixtureNative,fixtureState,true),true);return {acknowledged:true,flowProjectId:fixtureProjectId};},
        commitContinuation:async(oldContract,record,renewed,records)=>{
          nativeCommit++;assert.equal((await service.getJob(renewed.id)).state,'running','Server status acknowledgement must precede native continuation');assert.equal(record.contractHash,oldContract.contractHash);assert.equal(record.attemptedAt,fixtureReservedAt);
          record.contractHash=renewed.contractHash;record.preparationContinuationAt=Date.now();record.continuationFlowProjectId=fixtureProjectId;delete record.continuationPending;fixtureNative.studio.contractHash=renewed.contractHash;fixtureNative.status='pending';fixtureNative.error=null;
          await chrome.storage.local.set({[FlowStudio.PENDING]:renewed,[FlowStudio.JOBS]:records});fixtureState.mode='running';return {jobId:fixtureNative.id};
        },
        pauseContinuation:async()=>{nativePause++;fixtureState.mode='paused';fixtureNative.status='needs_review';},enqueueSingle:async()=>{enqueues++;},tick:async()=>{ticks++;},
        fetch:async(url,options)=>{assert.ok(url.startsWith(FlowStudio.BASE+FlowStudio.PATH));return fetch(base+new URL(url).pathname,{...options,headers:{...options.headers,Origin:origin}});}});
      assert.equal((await bridge.sync()).canContinuePreparation,true);assert.throws(()=>FlowStudio.assertFreshSettings(cache[FlowStudio.PENDING]),/Review the current Flow model/);
      const initialFixtureHash=fixtureAuthorized.contractHash,fixtureRows=(await db.getAllRows('SELECT id FROM flowpilot_jobs')).length;
      const summary=await bridge.continuePreparation({studioJobId:fixtureAuthorized.id,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:'Offline model',expectedCredits:0});
      fixtureAuthorized=service.publicJob(await service.getJob(fixtureAuthorized.id));
      assert.equal(summary.studioJobId,fixturePrepared.id);assert.equal(summary.extensionJobId,fixtureNative.id);assert.equal(fixtureAuthorized.state,'running');assert.equal(fixtureState.jobs.length,1);assert.equal(fixtureNative.status,'pending');assert.equal(fixtureNative.submittedAt,null);assert.equal(fixtureNative.results.length,0);
      assert.notEqual(fixtureAuthorized.contractHash,initialFixtureHash);assert.equal(cache[FlowStudio.JOBS][fixturePrepared.id].attemptedAt,fixtureReservedAt);assert.equal(cache[FlowStudio.JOBS][fixturePrepared.id].contractHash,fixtureAuthorized.contractHash);assert.equal(fixtureNative.studio.contractHash,fixtureAuthorized.contractHash);assert.equal((await db.getAllRows('SELECT id FROM flowpilot_jobs')).length,fixtureRows);
      assert.equal(fixtureAuthorized.contract.authorization.preparationContinuationOf,initialFixtureHash);assert.equal(fixtureAuthorized.contract.authorization.preparationContinuations.at(-1).flowProjectId,fixtureProjectId);assert.equal(await bridge.validateSubmission(fixtureNative),true);
      assert.equal(nativePreflight,1);assert.equal(nativePrepareAck,1);assert.equal(nativeCommit,1);assert.equal(nativePause,0);assert.equal(enqueues,0);assert.equal(ticks,1);assert.equal(uploads,0);assert.ok(!JSON.stringify(summary).includes(connection.token));
    }finally{Date.now=originalNow;}
    await service.cancel(fixtureAuthorized.id,{confirmResolved:true});
    mark('Shipped bridge continues the same reserved pre-submit native identity through real fixture HTTP and acknowledged helpers, preserving the attempt and frozen request with no re-enqueue/upload/provider action; final submission authorization remains bound and fresh.');
    const currentSecond=await visuals.master(second.id),savedSpec=currentSecond.snapshot.spec;
    await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[JSON.stringify({...currentSecond.spec,design:currentSecond.spec.design+' Changed after preparation.'}),second.id]);
    await assert.rejects(service.revalidate(await service.getJob(secondJob.id)),/changed/);
    await db.executeQuery('UPDATE character_masters SET spec=? WHERE id=?',[savedSpec,second.id]);
    await fs.writeFile(parent.assets.front.path,await image(20));await assert.rejects(service.revalidate(await service.getJob(secondJob.id)),/reference|intact|changed/);await fs.writeFile(parent.assets.front.path,parentBytes);
    mark('Target specification/revision snapshot changes and source-image tampering invalidate the frozen character request.');

    const proof=await visuals.createProof({id:'offline_char_canonical_gate',key:'birch_problem',title:'DISPOSABLE gate check',profileRevision:2,generationId:'offline_only',learningIds:[],evidence:[]},master.id);
    await assert.rejects(service.prepare(proof.id,proof.scenes[0].id,{requirementsApproved:true,rightsConfirmed:true}),/Approve the Character Master/);
    for(const [index,[slot]]of MASTER_SLOTS.entries())if(slot!=='front')await visuals.importMaster(master.id,slot,{buffer:await image(index+25),rightsConfirmed:true});
    const full=await visuals.master(master.id);await visuals.approveMaster(master.id,{confirmed:true,checks:all(MASTER_CHECKS),reviewReferenceHash:full.reviewReferenceHash});
    await assert.rejects(service.characterParts(master.id),/proposed|locked|preserved|front/i);
    mark('Character-reference generation never bypasses canonical nine-reference Master approval and cannot replace a populated or locked Master front.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,liveGenerations:0,creatorRecordsChanged:false};
  }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.close();assert.ok(path.resolve(directory).startsWith(root+path.sep));await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module)flowpilotCharacterReferenceTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={flowpilotCharacterReferenceTests};
