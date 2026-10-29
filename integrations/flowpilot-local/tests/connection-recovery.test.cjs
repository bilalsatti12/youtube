/* global structuredClone */
// Isolated connection fixtures only: no installed Chrome, real tokens, artwork or provider calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const C=require('../extension/lib/core');
const S=require('../extension/lib/studio');
const {create,install}=require('../extension/studio-background');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const projectId='bb698afe-8efc-4f71-99ff-fbb88b6b5cb5';
function fixture(fresh=false){
  const prompt='DISPOSABLE original Aru front recovery fixture',reference=Buffer.from('DISPOSABLE original parent bytes');
  const contract={version:2,id:'character_recovery_fixture',pairId:'original_pair_fixture',target:{kind:'character_reference',masterId:'aru_r2_fixture',masterRevision:2,slot:'front'},targetSnapshotHash:hash('same empty target'),revisionSource:{masterId:'aru_r1_fixture',masterRevision:1,slot:'front',sha256:hash(reference)},prompt,promptSha256:hash(prompt),mode:'Image',ratio:'16:9',outputs:1,model:'Nano Banana 2.1',downloadName:'mdus-character_recovery_fixture',fields:{label:'DISPOSABLE Aru r2'},references:[{id:'revision_source_front',label:'Original preserved r1',sha256:hash(reference),url:'/api/flowpilot/bridge/jobs/character_recovery_fixture/references/revision_source_front',type:'image/png',size:reference.length}],authorization:{generation:true,rightsConfirmed:true,requirementsApproved:true,authorizedAt:'2026-10-28T12:00:00Z',settingsReview:{confirmed:true,model:'Nano Banana 2.1',expectedCredits:0,reviewedAt:'2026-10-28T12:00:00Z'}},createdAt:'2026-10-28T11:00:00Z'};
  if(fresh)contract.authorization.settingsReview.reviewedAt=new Date().toISOString();
  contract.contractHash=hash(JSON.stringify(contract));
  return {id:contract.id,targetKind:'character_reference',target:contract.target,state:'received',contractHash:contract.contractHash,extensionJobId:`studio_${contract.id}`,contract,receipt:{},result:{},lastError:null,updatedAt:'2026-10-28T12:01:00Z'};
}
function harness(options={}){
  const original=fixture(options.fresh),record={pairId:original.contract.pairId,contractHash:original.contractHash,extensionJobId:original.extensionJobId,receivedAt:17,attemptedAt:null,imported:false},storage={[S.JOBS]:{[original.id]:record}},requests=[],listeners=[],state=C.initialState();
  let enqueues=0,ticks=0,targets=0,committed=false,targetUrl=`https://flow.google.com/project/${projectId}`;
  const token='f'.repeat(64),code='DISPOSABLE recovery code';
  const chrome={runtime:{id:'a'.repeat(32),onMessage:{addListener:handler=>listeners.push(handler)}},storage:{local:{get:async key=>({[key]:structuredClone(storage[key])}),set:async values=>{Object.assign(storage,structuredClone(values));if(options.storageAckLost&&values[S.CONNECTION]&&values[S.PENDING]&&values[S.JOBS])throw Error('DISPOSABLE committed storage acknowledgement lost');},remove:async keys=>{for(const key of Array.isArray(keys)?keys:[keys])delete storage[key];}}}};
  const json=value=>new Response(JSON.stringify({success:true,result:value}),{status:200,headers:{'Content-Type':'application/json'}});
  const fetch=async(url,init)=>{
    requests.push({url,init});assert.equal(init.method,'POST');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');assert.ok(url.startsWith(S.BASE+S.PATH));
    if(url.endsWith('/restore-preview')||url.endsWith('/restore-connection')){
      assert.equal(init.headers.Authorization,undefined);const body=JSON.parse(init.body);assert.equal(body.code,code);assert.equal(body.adapterBuild,'aru-r2-recovery-2026-10-29');
      if(url.endsWith('/restore-preview')){const value={pairId:original.contract.pairId,flowProjectId:projectId,job:structuredClone(original)};if(options.previewMutate)options.previewMutate(value);return json(value);}
      assert.equal(body.jobId,original.id);assert.equal(body.flowProjectId,projectId);assert.equal(body.contractHash,original.contractHash);assert.equal(body.extensionJobId,original.extensionJobId);assert.deepEqual(body.target,original.target);assert.equal(body.confirmUnused,true);assert.equal(body.attemptedAt,null);assert.equal(body.queueEntries,0);committed=true;
      if(options.ackLost)return new Response('DISPOSABLE response acknowledgement lost',{status:200});
      const value={pairId:original.contract.pairId,flowProjectId:projectId,token,restored:true,job:structuredClone(original)};if(options.commitMutate)options.commitMutate(value);if(options.switchProjectAfterCommit)targetUrl='https://flow.google.com/project/wrong-project';return json(value);
    }
    assert.equal(init.headers.Authorization,`Bearer ${token}`);
    if(url.endsWith('/poll'))return json({job:original.contract,jobState:'received'});
    if(url.endsWith('/status'))return json({state:'received'});
    throw Error('Unexpected offline recovery route');
  };
  const dependencies={chrome,fetch,crypto:crypto.webcrypto,assets:{put:async()=>{throw Error('Recovery must not upload references');}},core:C,studio:S,getState:()=>state,assertTarget:async()=>{targets++;if(options.noTarget)throw Error('DISPOSABLE disconnected target');return {url:targetUrl};},enqueueSingle:async()=>{enqueues++;},tick:async()=>{ticks++;},locked:handler=>Promise.resolve().then(handler)};
  return {bridge:create(dependencies),dependencies,storage,requests,listeners,state,original,record,code,token,setTarget:value=>targetUrl=value,get enqueues(){return enqueues;},get ticks(){return ticks;},get targets(){return targets;},get committed(){return committed;}};
}

test('creator recovery restores only the same saved unused job and pair; stale credit review stays stale',async()=>{
  const h=harness(),before=structuredClone(h.record),summary=await h.bridge.restoreConnection(h.code),saved=h.storage[S.JOBS][h.original.id];
  assert.equal(summary.connected,true);assert.equal(summary.studioJobId,h.original.id);assert.equal(summary.authorizationHash,h.original.contractHash);assert.equal(summary.status,'received');assert.equal(summary.canGenerate,false);assert.equal(summary.canRenew,true);
  assert.deepEqual(h.storage[S.CONNECTION],{pairId:h.original.contract.pairId,token:h.token});assert.equal(h.storage[S.PENDING].authorization.settingsReview.reviewedAt,h.original.contract.authorization.settingsReview.reviewedAt);
  for(const key of ['pairId','contractHash','extensionJobId','receivedAt','attemptedAt','imported'])assert.deepEqual(saved[key],before[key]);
  assert.equal(saved.recoveryPending,undefined);assert.equal(saved.recoveryFlowProjectId,projectId);assert.equal(saved.immutableContract,S.immutableContract(h.original.contract));assert.ok(saved.connectionRestoredAt);
  assert.equal(h.enqueues,0);assert.equal(h.ticks,0);assert.equal(h.targets,2);assert.doesNotMatch(JSON.stringify(summary),new RegExp(h.token));
  await assert.rejects(h.bridge.restoreConnection(h.code),/saved Studio connection already exists/);assert.equal(h.requests.filter(row=>row.url.endsWith('/restore-connection')).length,1);
});

test('missing cache, malformed attempt/import flags, blocked records and existing connection forbid recovery',async()=>{
  for(const mutate of [
    h=>delete h.storage[S.JOBS][h.original.id],h=>delete h.storage[S.JOBS][h.original.id].attemptedAt,h=>h.storage[S.JOBS][h.original.id].attemptedAt=0,h=>h.storage[S.JOBS][h.original.id].attemptedAt=99,
    h=>delete h.storage[S.JOBS][h.original.id].imported,h=>h.storage[S.JOBS][h.original.id].imported=true,h=>h.storage[S.JOBS][h.original.id].blocked=true,h=>h.storage[S.JOBS][h.original.id].receipt={},h=>h.storage[S.JOBS][h.original.id].lastError='uncertain',h=>h.storage[S.JOBS][h.original.id].renewalPending={},h=>h.storage[S.JOBS][h.original.id].pairId='different_pair',h=>h.storage[S.JOBS][h.original.id].contractHash='0'.repeat(64),h=>h.storage[S.JOBS][h.original.id].extensionJobId='different_native_id',h=>h.storage[S.CONNECTION]=null,h=>h.storage[S.CONNECTION]={pairId:'another_pair',token:'fixture'}
  ]){
    const h=harness();mutate(h);const before=JSON.stringify(h.storage);await assert.rejects(h.bridge.restoreConnection(h.code));assert.equal(h.committed,false);assert.equal(JSON.stringify(h.storage),before);assert.equal(h.enqueues,0);
  }
});

test('any matching native queue entry and changed or other pending request block recovery',async()=>{
  for(const status of ['pending','running','needs_review','complete','generated','skipped']){
    const h=harness();h.state.jobs.push({id:h.original.extensionJobId,status});await assert.rejects(h.bridge.restoreConnection(h.code),/native queue entry/);assert.equal(h.committed,false);
  }
  for(const mutate of [
    h=>{h.storage[S.PENDING]={id:'different_job'};},h=>{h.storage[S.PENDING]=S.validateContract(h.original.contract,h.original.contract.pairId);h.storage[S.PENDING].fields.label='Changed cached direction';},h=>{h.storage[S.JOBS][h.original.id].immutableContract='changed frozen metadata';}
  ]){const h=harness();mutate(h);await assert.rejects(h.bridge.restoreConnection(h.code));assert.equal(h.committed,false);}
  const h=harness({noTarget:true});await assert.rejects(h.bridge.restoreConnection(h.code),/disconnected target/);assert.equal(h.committed,false);assert.equal(h.storage[S.JOBS][h.original.id].recoveryPending,undefined);
});

test('same-hash legacy pending metadata can hydrate without changing frozen content or attempt history',async()=>{
  const h=harness();h.storage[S.PENDING]=S.validateContract(h.original.contract,h.original.contract.pairId);delete h.storage[S.PENDING].createdAt;
  await h.bridge.restoreConnection(h.code);assert.equal(h.storage[S.PENDING].createdAt,h.original.contract.createdAt);assert.equal(h.storage[S.JOBS][h.original.id].attemptedAt,null);assert.equal(h.enqueues,0);
});

test('invalid preview integrity or target state refuses credential rotation',async()=>{
  for(const previewMutate of [value=>value.job.contract.prompt+=' changed',value=>value.pairId='different_pair',value=>value.job.state='running',value=>value.job.receipt={downloadId:1},value=>value.job.result={sha256:'fixture'},value=>value.job.lastError='uncertain',value=>value.job.contractHash='0'.repeat(64),value=>value.job.target.masterRevision=3,value=>delete value.flowProjectId]){
    const h=harness({previewMutate});await assert.rejects(h.bridge.restoreConnection(h.code));assert.equal(h.committed,false);assert.equal(h.storage[S.CONNECTION],undefined);assert.equal(h.storage[S.JOBS][h.original.id].recoveryPending,undefined);
  }
});

test('changed commit response and lost HTTP acknowledgement leave a durable blocker without retry',async()=>{
  for(const options of [{ackLost:true},{commitMutate:value=>value.job.contract.prompt+=' changed'},{commitMutate:value=>value.token='invalid token'},{commitMutate:value=>value.pairId='different_pair'},{commitMutate:value=>value.flowProjectId='wrong-project'},{switchProjectAfterCommit:true}]){
    const h=harness(options);await assert.rejects(h.bridge.restoreConnection(h.code),/acknowledgement is uncertain/);assert.ok(h.storage[S.JOBS][h.original.id].recoveryPending);assert.equal(h.storage[S.CONNECTION],undefined);
    const summary=await h.bridge.poll();assert.equal(summary.status,'needs_review');assert.equal(summary.canGenerate,false);
    await assert.rejects(h.bridge.restoreConnection(h.code),/earlier connection recovery is uncertain/);await assert.rejects(h.bridge.pair('fixture-code'),/uncertain existing connection recovery/);
    assert.equal(h.requests.filter(row=>row.url.endsWith('/restore-connection')).length,1);assert.equal(h.enqueues,0);
  }
});

test('recovery and all later authorization/submission actions stay bound to the original reviewed Flow project',async()=>{
  const wrong=harness();wrong.setTarget('https://flow.google.com/project/new-unapproved-project');await assert.rejects(wrong.bridge.restoreConnection(wrong.code),/original creator-authorized Flow project/);assert.equal(wrong.committed,false);assert.equal(wrong.storage[S.JOBS][wrong.original.id].recoveryPending,undefined);
  const h=harness({fresh:true});await h.bridge.restoreConnection(h.code);h.setTarget('https://flow.google.com/project/new-unapproved-project');
  await assert.rejects(h.bridge.renewAuthorization({studioJobId:h.original.id,confirmUnused:true,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:'Nano Banana 2.1',expectedCredits:0}),/original creator-authorized Flow project/);
  await assert.rejects(h.bridge.generate(h.original.id),/original creator-authorized Flow project/);assert.equal(h.enqueues,0);
  h.storage[S.JOBS][h.original.id].attemptedAt=Date.now();
  const fakeJob={id:h.original.extensionJobId,studio:{jobId:h.original.id,...S.identity(h.original.contract,h.original.extensionJobId)},mode:'Image',ratio:'16:9',outputs:1,model:'Nano Banana 2.1',prompt:h.original.contract.prompt};
  await assert.rejects(h.bridge.validateSubmission(fakeJob),/could not be revalidated/);assert.equal(h.storage[S.JOBS][h.original.id].blocked,true);assert.equal(h.enqueues,0);
});

test('a final storage write committed before acknowledgement loss still blocks poll, renewal and generation',async()=>{
  const h=harness({storageAckLost:true});await assert.rejects(h.bridge.restoreConnection(h.code),/acknowledgement is uncertain/);
  assert.ok(h.storage[S.CONNECTION]);assert.ok(h.storage[S.PENDING]);assert.ok(h.storage[S.JOBS][h.original.id].recoveryPending);
  const summary=await h.bridge.poll();assert.equal(summary.status,'needs_review');assert.equal(summary.canRenew,false);assert.equal(summary.canGenerate,false);
  await assert.rejects(h.bridge.generate(h.original.id),/requirements need review/);await assert.rejects(h.bridge.renewAuthorization({studioJobId:h.original.id}),/uncertain state/);await assert.rejects(h.bridge.restoreConnection(h.code),/saved Studio connection already exists/);
  assert.equal(h.enqueues,0);assert.equal(h.ticks,0);assert.equal(h.requests.filter(row=>row.url.endsWith('/restore-connection')).length,1);
});

test('connection recovery handler accepts only the actual extension panel and remains under its lock',async()=>{
  const h=harness();let locks=0;install({...h.dependencies,locked:handler=>{locks++;return Promise.resolve().then(handler);}});
  const listener=h.listeners[0],message={type:'STUDIO_RESTORE_CONNECTION',code:h.code};
  for(const sender of [{},{id:'a'.repeat(32),url:`chrome-extension://${'a'.repeat(32)}/panel.html`,tab:{id:1}},{id:'a'.repeat(32),url:'https://example.invalid/panel.html'}]){
    let response;listener(message,sender,value=>response=value);assert.equal(response.ok,false);assert.equal(h.requests.length,0);
  }
  const response=await new Promise(resolve=>listener(message,{id:'a'.repeat(32),url:`chrome-extension://${'a'.repeat(32)}/panel.html`},resolve));assert.equal(response.ok,true);assert.equal(locks,1);assert.doesNotMatch(JSON.stringify(response),new RegExp(h.token));
});
