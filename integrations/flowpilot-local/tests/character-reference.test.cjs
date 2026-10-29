/* global structuredClone */
// Disposable offline byte fixtures. No Chrome installation, real artwork, Google access or generation.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const C=require('../extension/lib/core');
const S=require('../extension/lib/studio');
const {create}=require('../extension/studio-background');

const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const reference=Buffer.from('DISPOSABLE preserved r1 revision-reference bytes, not approved character artwork');
const result=Buffer.from('DISPOSABLE r2 candidate result bytes, not real generated artwork');
const target={kind:'character_reference',masterId:'character_r2_fixture',masterRevision:2,slot:'front'};
function characterContract(){
  const prompt='DISPOSABLE Aru r2 front revision fixture: expressive brows, simple stick limbs, same left shoulder clay wrap; one original 16:9 full-body image.';
  const model='Nano Banana 2.1';
  return {version:2,id:'character_job_fixture',target:{...target},pairId:'pair_fixture',targetSnapshotHash:hash('unchanged empty r2 fixture'),
    revisionSource:{masterId:'character_r1_fixture',masterRevision:1,slot:'front',sha256:hash(reference)},
    prompt,promptSha256:hash(prompt),contractHash:hash('frozen-character-fixture-contract'),mode:'Image',ratio:'16:9',outputs:1,model,downloadName:'mdus-character_job_fixture',
    fields:{label:'Aru r2 front revision',characterRef:'Preserved r1 reference; revision requested, not canonical approved design',action:'One neutral front-facing full body',evidenceTier:'original_character_proposal'},
    references:[{id:'revision_source_front',label:'Preserved r1 revision source (not approved canonical design)',sha256:hash(reference),url:'/api/flowpilot/bridge/jobs/character_job_fixture/references/revision_source_front',type:'image/png',size:reference.length}],
    authorization:{generation:true,rightsConfirmed:true,requirementsApproved:true,authorizedAt:new Date().toISOString(),settingsReview:{model,expectedCredits:0,confirmed:true,reviewedAt:new Date().toISOString()}}};
}
async function harness(options={}){
  const storage={},assetRows=[],requests=[],state=C.initialState(),downloads=[];
  let enqueues=0,ticks=0,current=characterContract(),jobState='running',blocked=false,offline=false,serverImported=false;
  const chrome={runtime:{id:'a'.repeat(32)},storage:{local:{get:async key=>({[key]:structuredClone(storage[key])}),set:async value=>Object.assign(storage,structuredClone(value)),remove:async keys=>{for(const key of Array.isArray(keys)?keys:[keys])delete storage[key];}}},downloads:{search:async query=>downloads.filter(item=>item.id===query.id)}};
  const json=value=>new Response(JSON.stringify({success:true,result:value}),{status:200,headers:{'Content-Type':'application/json'}});
  const fetch=async(url,init)=>{
    requests.push({url,init});
    assert.ok(url.startsWith('http://127.0.0.1:3457/api/flowpilot/bridge/'));
    assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
    if(url.endsWith('/pair'))return json({pairId:'pair_fixture',token:'disposable-pairing-value'});
    assert.equal(init.headers.Authorization,'Bearer disposable-pairing-value');
    if(url.endsWith('/poll')){if(offline)throw Error('DISPOSABLE server unavailable');return json({job:current,jobState:current?jobState:null,...(blocked?{blocked:true,message:'Revision source changed; creator review required.'}:{})});}
    if(url.includes('/references/')){
      assert.equal(init.method,'POST');assert.equal(init.headers['Content-Type'],'application/json');assert.deepEqual(JSON.parse(init.body),{});
      if(options.referenceDenied)return new Response(JSON.stringify({error:'Only the paired Chrome extension may use the bridge'}),{status:403,headers:{'Content-Type':'application/json'}});
      return new Response(options.badReference?Buffer.from('changed fixture'):reference,{status:200,headers:{'Content-Length':String(reference.length)}});
    }
    if(url.endsWith('/status'))return json(serverImported?{state:'imported_pending_review'}:{saved:true});
    if(url.endsWith('/result')){serverImported=true;return options.importAckLost?new Response('DISPOSABLE lost JSON acknowledgement',{status:200}):json({masterId:target.masterId,revision:2,slot:'front',approved:false,state:'imported_pending_review'});}
    throw Error('Unknown offline bridge route');
  };
  const bridge=create({chrome,fetch,crypto:crypto.webcrypto,assets:{put:async asset=>assetRows.push(asset)},core:C,studio:S,getState:()=>state,
    assertTarget:async()=>{},enqueueSingle:async job=>{enqueues++;if(options.failEnqueue)throw Error('DISPOSABLE uncertain queue acknowledgement');state.jobs.unshift(job);return {jobId:job.id};},tick:async()=>{ticks++;}});
  await bridge.pair('disposable-code');
  return {bridge,storage,requests,assetRows,state,downloads,get enqueues(){return enqueues;},get ticks(){return ticks;},
    setContract:value=>current=value,setJobState:value=>jobState=value,setBlocked:()=>{current=null;blocked=true;},setOffline:()=>offline=true};
}
async function receiveAndGenerate(options={}){
  const h=await harness(options);await h.bridge.poll();await h.bridge.generate('character_job_fixture');return h;
}
function finishDownload(h,downloadId=41){
  const job=h.state.jobs[0];job.status='complete';job.results=[{downloadId,downloadState:'complete',savedFilename:'mdus-character_job_fixture.png'}];
  h.downloads.push({id:downloadId,state:'complete',filename:'C:\\Downloads\\FlowPilot\\mdus-character_job_fixture.png',fileSize:result.length,url:'https://example.invalid/signed?token=DO_NOT_TRANSFER',referrer:'https://flow.google.com/project/PRIVATE_FIXTURE'});
  return {studioJobId:'character_job_fixture',filename:'mdus-character_job_fixture.png',type:'image/png',size:result.length,base64:result.toString('base64')};
}

test('reference binary transport uses authenticated JSON POST and a denial never enqueues or retries generation',async()=>{
  const h=await harness({referenceDenied:true});await h.bridge.poll();
  await assert.rejects(h.bridge.generate('character_job_fixture'),/HTTP 403; extension origin was not accepted/);
  assert.equal(h.enqueues,0);assert.equal(h.ticks,0);assert.equal(h.assetRows.length,0);
  assert.equal(h.requests.filter(request=>request.url.includes('/references/')).length,1);
  const current=await h.bridge.current();assert.equal(current.record.attemptedAt,null);assert.equal(current.record.pairId,'pair_fixture');
});

test('v2 character identity stays distinct from canonical scenes and rejects unsupported targets',()=>{
  const raw=characterContract(),validated=S.validateContract(raw,'pair_fixture');
  assert.equal(validated.version,2);assert.deepEqual(validated.target,target);
  assert.equal(validated.productionId,undefined);assert.equal(validated.sceneId,undefined);assert.equal(validated.sceneRevision,undefined);
  assert.deepEqual(S.targetIdentity(validated),target);assert.equal(S.sameTarget(validated,raw),true);
  for(const change of [
    {version:1},{target:{...target,kind:'unsupported_reference'}},{target:{...target,slot:'side'}},
    {target:{...target,masterRevision:0}},{target:{...target,masterRevision:'2'}},{target:{...target,masterId:''}}
  ])assert.throws(()=>S.validateContract({...raw,...change},'pair_fixture'));
  assert.equal(S.sameTarget(raw,{...raw,target:{...target,masterRevision:3}}),false);
});

test('character validation requires a reviewed exact model, finite credit estimate and one bound revision source',()=>{
  const raw=characterContract();
  for(const settingsReview of [undefined,{...raw.authorization.settingsReview,confirmed:false},{...raw.authorization.settingsReview,model:'Different model'},
    {...raw.authorization.settingsReview,expectedCredits:-1},{...raw.authorization.settingsReview,expectedCredits:Infinity},{...raw.authorization.settingsReview,expectedCredits:'0'},
    {...raw.authorization.settingsReview,reviewedAt:'not a timestamp'}])assert.throws(()=>S.validateContract({...raw,authorization:{...raw.authorization,settingsReview}},'pair_fixture'));
  for(const change of [{model:''},{outputs:2},{references:[]},{references:[raw.references[0],{...raw.references[0],id:'another'}]},
    {revisionSource:{...raw.revisionSource,sha256:hash('different parent')}},
    {references:[{...raw.references[0],url:'https://example.invalid/private-source'}]}])assert.throws(()=>S.validateContract({...raw,...change},'pair_fixture'));
  const expected=S.resultHeaders(raw);
  assert.equal(expected['x-target-kind'],'character_reference');assert.equal(expected['x-master-id'],target.masterId);
  assert.equal(String(expected['x-master-revision']),'2');assert.equal(expected['x-reference-slot'],'front');
  assert.equal(expected['x-production-id'],undefined);assert.equal(expected['x-scene-id'],undefined);
});

test('character receive advertises support and stays non-spending with narrow safe status',async()=>{
  const h=await harness(),summary=await h.bridge.poll();
  assert.equal(h.enqueues,0);assert.equal(h.ticks,0);assert.equal(summary.status,'received');assert.equal(summary.canGenerate,true);
  assert.match(summary.scene.label,/Aru r2 front revision/);assert.equal(summary.scene.prompt,characterContract().prompt);
  for(const request of h.requests.filter(row=>/\/(pair|poll)$/.test(row.url))){
    const advertised=JSON.parse(request.init.body).supportedTargetKinds;
    assert.ok(advertised.includes('story_scene'));assert.ok(advertised.includes('character_reference'));
  }
  const status=JSON.parse(h.requests.find(row=>row.url.endsWith('/status')).init.body);
  assert.deepEqual(status.target,target);assert.equal(status.productionId,undefined);assert.equal(status.sceneId,undefined);
  assert.doesNotMatch(JSON.stringify(summary),/disposable-pairing-value|Authorization|cookies/);
});

test('explicit character generation transfers exact parent bytes and reserves the original queue once',async()=>{
  const h=await receiveAndGenerate(),job=h.state.jobs[0];
  assert.equal(h.enqueues,1);assert.equal(h.assetRows.length,1);
  assert.equal(await S.sha256(await h.assetRows[0].blob.arrayBuffer(),crypto.webcrypto),hash(reference));
  assert.equal(h.assetRows[0].studioReference.referenceId,'revision_source_front');
  assert.equal(job.assetIds[0],h.assetRows[0].id);assert.equal(job.assetIds.length,1);
  assert.equal(job.mode,'Image');assert.equal(job.ratio,'16:9');assert.equal(job.outputs,1);assert.equal(job.model,'Nano Banana 2.1');
  assert.deepEqual(job.studio.target,target);assert.equal(job.studio.productionId,undefined);assert.equal(job.studio.sceneId,undefined);
  await h.bridge.generate('character_job_fixture');assert.equal(h.enqueues,1);
  assert.ok(h.storage[S.JOBS].character_job_fixture.attemptedAt);
});

test('changed parent bytes and unrelated active queue work stop character jobs before enqueue',async()=>{
  const bad=await harness({badReference:true});await bad.bridge.poll();await assert.rejects(bad.bridge.generate('character_job_fixture'),/reference changed/i);assert.equal(bad.enqueues,0);
  const busy=await harness();await busy.bridge.poll();busy.state.jobs.push({...C.validateJob({prompt:'DISPOSABLE unrelated work'}),status:'needs_review'});
  await assert.rejects(busy.bridge.generate('character_job_fixture'),/active FlowPilot/i);assert.equal(busy.enqueues,0);
  for(const change of ['target','model']){
    const h=await harness();await h.bridge.poll();const fresh=characterContract();
    if(change==='target')fresh.target={...target,masterRevision:3};
    else {fresh.model='Different model';fresh.authorization.settingsReview.model=fresh.model;}
    h.setContract(fresh);await assert.rejects(h.bridge.generate('character_job_fixture'),/target or reviewed model changed/i);assert.equal(h.enqueues,0);
  }
});

test('final character submission guard rejects changed target, model, prompt and removed settings consent',async()=>{
  for(const mutate of [
    job=>job.studio.target.masterId='character_other',job=>job.studio.target.masterRevision=3,
    job=>job.studio.target.slot='side',job=>job.model='Different model',job=>job.prompt+=' Unexpected redesign.'
  ]){
    const h=await receiveAndGenerate(),job=h.state.jobs[0];assert.equal(await h.bridge.validateSubmission(job),true);
    mutate(job);await assert.rejects(h.bridge.validateSubmission(job),/revalidated immediately before/i);
    assert.equal(h.enqueues,1);assert.equal(h.storage[S.JOBS].character_job_fixture.blocked,true);
  }
  const h=await receiveAndGenerate(),fresh=characterContract();fresh.authorization.settingsReview.confirmed=false;h.setContract(fresh);
  await assert.rejects(h.bridge.validateSubmission(h.state.jobs[0]),/revalidated immediately before/i);assert.equal(h.enqueues,1);
});

test('server-side target change, stale state, cancellation and unreachable server pause without retry',async()=>{
  for(const state of ['prepared','completed','needs_review','cancelled',null]){
    const h=await receiveAndGenerate();h.setJobState(state);
    await assert.rejects(h.bridge.validateSubmission(h.state.jobs[0]),/revalidated immediately before/i);
    await assert.rejects(h.bridge.generate('character_job_fixture'),/requirements need review/i);assert.equal(h.enqueues,1);
  }
  const changed=await receiveAndGenerate(),foreign=characterContract();foreign.target={...target,masterId:'character_other'};changed.setContract(foreign);
  await assert.rejects(changed.bridge.validateSubmission(changed.state.jobs[0]),/revalidated immediately before/i);
  const cancelled=await receiveAndGenerate();cancelled.setContract(null);await assert.rejects(cancelled.bridge.validateSubmission(cancelled.state.jobs[0]),/revalidated immediately before/i);
  const offline=await receiveAndGenerate();offline.setOffline();await assert.rejects(offline.bridge.validateSubmission(offline.state.jobs[0]),/revalidated immediately before/i);assert.equal(offline.enqueues,1);
});

test('only the exact native character download imports with explicit Master target headers and pending review',async()=>{
  const h=await receiveAndGenerate(),message=finishDownload(h),status=await h.bridge.sync();
  assert.equal(status.canImport,true);assert.deepEqual(status.receipt,{downloadId:41,filename:message.filename,size:result.length});
  for(const change of [{filename:'unrelated.png'},{size:result.length+1},{type:'text/plain'}])await assert.rejects(h.bridge.importResult({...message,...change}),/exact downloaded/i);
  assert.equal(h.requests.filter(row=>row.url.endsWith('/result')).length,0);
  const imported=await h.bridge.importResult(message);assert.equal(imported.pendingReview,true);
  const sent=h.requests.find(row=>row.url.endsWith('/result'));
  assert.equal(sent.init.headers['x-target-kind'],'character_reference');assert.equal(sent.init.headers['x-master-id'],target.masterId);
  assert.equal(String(sent.init.headers['x-master-revision']),'2');assert.equal(sent.init.headers['x-reference-slot'],'front');
  assert.equal(sent.init.headers['x-production-id'],undefined);assert.equal(sent.init.headers['x-scene-id'],undefined);
  assert.equal(sent.init.headers['x-extension-job-id'],h.state.jobs[0].id);assert.equal(sent.init.headers['x-download-id'],'41');
  assert.equal(await sent.init.body.text(),result.toString());assert.equal((await h.bridge.sync()).status,'imported_pending_review');
  assert.doesNotMatch(JSON.stringify(h.requests.map(row=>({url:row.url,body:typeof row.init.body==='string'?row.init.body:''}))),/DO_NOT_TRANSFER|PRIVATE_FIXTURE|C:\\\\Downloads/);
  await h.bridge.importResult(message);assert.equal(h.requests.filter(row=>row.url.endsWith('/result')).length,1);
});

test('lost import acknowledgement recovers pending character review without result replay',async()=>{
  const h=await receiveAndGenerate({importAckLost:true}),message=finishDownload(h,42);
  await assert.rejects(h.bridge.importResult(message),/invalid bridge response/i);
  const recovered=await h.bridge.sync();assert.equal(recovered.status,'imported_pending_review');assert.equal(recovered.canImport,false);
  assert.equal(h.requests.filter(row=>row.url.endsWith('/result')).length,1);assert.equal(h.enqueues,1);
});

test('uncertain enqueue and disconnect retain durable character attempt identity without resubmission',async()=>{
  const h=await harness({failEnqueue:true});await h.bridge.poll();await assert.rejects(h.bridge.generate('character_job_fixture'),/uncertain/i);
  const identity=h.storage[S.JOBS].character_job_fixture.extensionJobId;
  await h.bridge.generate('character_job_fixture');assert.equal(h.enqueues,1);
  await h.bridge.disconnect();assert.equal(h.storage[S.CONNECTION],undefined);assert.equal(h.storage[S.PENDING],undefined);
  assert.equal(h.storage[S.JOBS].character_job_fixture.extensionJobId,identity);assert.ok(h.storage[S.JOBS].character_job_fixture.attemptedAt);
  assert.equal((await h.bridge.poll()).connected,false);
});

test('expired reviewed settings block new submission but preserve completed-job monitoring and import',async()=>{
  const unattempted=await harness();await unattempted.bridge.poll();
  const pending=await receiveAndGenerate(),completed=await receiveAndGenerate();
  const originalNow=Date.now;
  try {
    // Advance the local submission clock without changing any frozen contract or artwork identity.
    Date.now=()=>originalNow()+16*60000;
    assert.doesNotThrow(()=>S.validateContract(completed.storage[S.PENDING],'pair_fixture'));
    assert.throws(()=>S.assertFreshSettings(completed.storage[S.PENDING]),/Review the current Flow model and credit estimate again/i);
    await assert.rejects(unattempted.bridge.generate('character_job_fixture'),/Review the current Flow model and credit estimate again/i);
    assert.equal(unattempted.enqueues,0);
    await assert.rejects(pending.bridge.validateSubmission(pending.state.jobs[0]),/revalidated immediately before/i);assert.equal(pending.enqueues,1);
    const message=finishDownload(completed,43);
    assert.equal((await completed.bridge.sync()).canImport,true);
    assert.equal((await completed.bridge.importResult(message)).pendingReview,true);
    assert.equal(completed.enqueues,1);assert.equal(completed.requests.filter(row=>row.url.endsWith('/result')).length,1);
  } finally {Date.now=originalNow;}
});

test('legacy scene helpers preserve original scene identity and never acquire a Character Master target',()=>{
  const legacy={id:'legacy_job',productionId:'production_fixture',sceneId:'scene_fixture',sceneRevision:1};
  const identity=S.identity(legacy,'extension_legacy');
  assert.equal(identity.productionId,legacy.productionId);assert.equal(identity.sceneId,legacy.sceneId);assert.equal(identity.target,undefined);
  const headers=S.resultHeaders(legacy);assert.equal(headers['x-production-id'],legacy.productionId);assert.equal(headers['x-scene-id'],legacy.sceneId);
  assert.notEqual(headers['x-target-kind'],'character_reference');assert.equal(headers['x-master-id'],undefined);
});
