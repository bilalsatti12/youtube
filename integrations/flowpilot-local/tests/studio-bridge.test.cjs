/* global structuredClone */
// Offline fixtures only. No Chrome installation, Google access or paid generation.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const C=require('../extension/lib/core');
const S=require('../extension/lib/studio');
const {create,install}=require('../extension/studio-background');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const reference=Buffer.from('DISPOSABLE reference fixture bytes');
const result=Buffer.from('DISPOSABLE generated-image fixture bytes');
function contract(){return {id:'job_fixture_1',productionId:'production_fixture',sceneId:'scene_fixture',sceneRevision:2,pairId:'pair_fixture',prompt:'Original technical fixture: same fictional maker, same stone geometry, 16:9.',promptSha256:hash('Original technical fixture: same fictional maker, same stone geometry, 16:9.'),contractHash:hash('immutable-contract-fixture'),mode:'Image',ratio:'16:9',outputs:1,downloadName:'studio_job_fixture_1',fields:{sceneLabel:'Technical scene',setting:'Illustrative woodland',action:'Hold the same prop',evidenceTier:'dramatized_illustration'},references:[{id:'front',label:'Approved front fixture',sha256:hash(reference),url:'/api/flowpilot/bridge/jobs/job_fixture_1/references/front',type:'image/png',size:reference.length}],authorization:{generation:true,rightsConfirmed:true}};}
async function harness(options={}){
  const storage={},assetRows=[],requests=[],listeners=[],state=C.initialState(),downloads=[];let enqueues=0,ticks=0,current=contract(),blocked=null,serverImported=false;
  const chrome={runtime:{id:'a'.repeat(32),onMessage:{addListener:listener=>listeners.push(listener)}},storage:{local:{get:async key=>({[key]:structuredClone(storage[key])}),set:async value=>Object.assign(storage,structuredClone(value)),remove:async keys=>{for(const key of Array.isArray(keys)?keys:[keys])delete storage[key];}}},downloads:{search:async query=>downloads.filter(item=>item.id===query.id)}};
  const json=value=>new Response(JSON.stringify({success:true,result:value}),{status:200,headers:{'Content-Type':'application/json'}});
  const fetch=async(url,init)=>{
    requests.push({url,init});
    assert.ok(url.startsWith('http://127.0.0.1:3457/api/flowpilot/bridge/'));assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
    if(url.endsWith('/pair'))return json({pairId:'pair_fixture',token:'offline-fixture-pairing-value'});
    assert.equal(init.headers.Authorization,'Bearer offline-fixture-pairing-value');
    if(url.endsWith('/poll'))return json({job:current,jobState:current?'running':null,...(blocked?{blocked:true,message:blocked}:{})});
    if(url.includes('/references/'))return new Response(options.badReference?Buffer.from('changed'):reference,{status:200,headers:{'Content-Length':String(reference.length)}});
    if(url.endsWith('/status'))return json(serverImported?{state:'imported_pending_review'}:{saved:true});
    if(url.endsWith('/result')){serverImported=true;return options.importAckLost?new Response('Lost JSON acknowledgement',{status:200}):json({sceneId:'scene_fixture',approved:false});}
    throw Error('Unknown offline route');
  };
  const dependencies={chrome,fetch,crypto:crypto.webcrypto,assets:{put:async asset=>assetRows.push(asset)},core:C,studio:S,getState:()=>state,assertTarget:async()=>{if(options.noTarget)throw Error('Connect a Flow project first.');},preflight:async()=>{},enqueueSingle:async job=>{enqueues++;if(options.failEnqueue)throw Error('Uncertain queue acknowledgement');state.jobs.unshift(job);state.agentStopAfterJob=job.id;return {jobId:job.id};},tick:async()=>{ticks++;},locked:handler=>Promise.resolve().then(handler)};
  const bridge=create(dependencies);await bridge.pair('fixture-code');
  return {bridge,dependencies,storage,requests,assetRows,state,downloads,listeners,get enqueues(){return enqueues;},get ticks(){return ticks;},setContract:value=>current=value,setBlocked:message=>{current=null;blocked=message;}};
}
test('pair and receive use only the narrow loopback contract and never spend or expose credentials',async()=>{
  const h=await harness();const status=await h.bridge.poll();assert.equal(status.connected,true);assert.equal(status.status,'received');assert.equal(status.canGenerate,true);assert.equal(h.enqueues,0);assert.equal(h.ticks,0);assert.ok(h.storage[S.JOBS].job_fixture_1.extensionJobId);assert.doesNotMatch(JSON.stringify(status),/offline-fixture-pairing-value|Authorization|cookies/);const payload=JSON.parse(h.requests.find(row=>row.url.endsWith('/status')).init.body);assert.equal(payload.status,'received');assert.equal(payload.sceneId,'scene_fixture');
});
test('explicit generation hashes exact references and reuses one immutable original FlowPilot job',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');assert.equal(h.enqueues,1);assert.equal(h.assetRows.length,1);assert.equal(await S.sha256(await h.assetRows[0].blob.arrayBuffer(),crypto.webcrypto),hash(reference));const job=h.state.jobs[0];assert.equal(job.mode,'Image');assert.equal(job.ratio,'16:9');assert.equal(job.outputs,1);assert.equal(job.studio.jobId,'job_fixture_1');assert.equal(job.studio.sceneId,'scene_fixture');assert.equal(job.assetIds[0],h.assetRows[0].id);await h.bridge.generate('job_fixture_1');assert.equal(h.enqueues,1);assert.ok(h.storage[S.JOBS].job_fixture_1.attemptedAt);
});
test('uncertain generation acknowledgement is durable and never repeated',async()=>{
  const h=await harness({failEnqueue:true});await h.bridge.poll();await assert.rejects(h.bridge.generate('job_fixture_1'),/uncertain/);assert.equal(h.enqueues,1);await h.bridge.generate('job_fixture_1');assert.equal(h.enqueues,1);assert.equal((await h.bridge.sync()).status,'needs_review');
});
test('reference changes, busy jobs and expired authorization stop before enqueue',async()=>{
  const bad=await harness({badReference:true});await bad.bridge.poll();await assert.rejects(bad.bridge.generate('job_fixture_1'),/reference changed/);assert.equal(bad.enqueues,0);
  const busy=await harness();await busy.bridge.poll();busy.state.jobs.push({...C.validateJob({prompt:'Other work'}),status:'needs_review'});await assert.rejects(busy.bridge.generate('job_fixture_1'),/active FlowPilot/);assert.equal(busy.enqueues,0);
  const revoked=await harness();await revoked.bridge.poll();revoked.setContract(null);await assert.rejects(revoked.bridge.generate('job_fixture_1'),/authorization changed/);assert.equal(revoked.enqueues,0);
});
test('a contract cannot redirect reference access or expand generation quantity',async()=>{
  const initial=contract();assert.throws(()=>S.validateContract({...initial,references:[{...initial.references[0],url:'https://example.invalid/private'}]},'pair_fixture'),/paired Studio/);assert.throws(()=>S.validateContract({...initial,outputs:2},'pair_fixture'),/one 16:9/);assert.throws(()=>S.validateContract({...initial,pairId:'different'},'pair_fixture'),/identity/);assert.throws(()=>S.validateContract({...initial,references:[{...initial.references[0],size:8*1024*1024+1}]},'pair_fixture'),/8 MB/);
});
test('result import requires exact native download receipt and preserves pending creator approval',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');const job=h.state.jobs[0];job.status='complete';job.results=[{downloadId:91,downloadState:'complete',savedFilename:'studio_job_fixture_1.png'}];h.downloads.push({id:91,state:'complete',filename:'C:\\Downloads\\FlowPilot\\studio_job_fixture_1.png',fileSize:result.length,url:'https://example.invalid/signed?token=DO_NOT_SEND',referrer:'https://flow.google.com/project/private'});
  const status=await h.bridge.sync();assert.equal(status.canImport,true);assert.deepEqual(status.receipt,{downloadId:91,filename:'studio_job_fixture_1.png',size:result.length});
  const message={studioJobId:'job_fixture_1',filename:'wrong.png',type:'image/png',size:result.length,base64:result.toString('base64')};await assert.rejects(h.bridge.importResult(message),/exact downloaded/);
  const imported=await h.bridge.importResult({...message,filename:'studio_job_fixture_1.png'});assert.equal(imported.pendingReview,true);assert.equal((await h.bridge.sync()).status,'imported_pending_review');const sent=h.requests.find(row=>row.url.endsWith('/result'));assert.equal(sent.init.headers['x-scene-id'],'scene_fixture');assert.equal(sent.init.headers['x-download-id'],'91');assert.equal(sent.init.headers['x-extension-job-id'],job.id);assert.equal(await sent.init.body.text(),result.toString());assert.doesNotMatch(JSON.stringify(h.requests.map(row=>({url:row.url,body:typeof row.init.body==='string'?row.init.body:''}))),/DO_NOT_SEND|project\/private|C:\\\\Downloads/);await h.bridge.importResult({...message,filename:'studio_job_fixture_1.png'});assert.equal(h.requests.filter(row=>row.url.endsWith('/result')).length,1);
});
test('disconnect removes credentials but keeps immutable attempted-job history',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');await h.bridge.disconnect();assert.equal(h.storage[S.CONNECTION],undefined);assert.equal(h.storage[S.PENDING],undefined);assert.ok(h.storage[S.JOBS].job_fixture_1.attemptedAt);assert.equal((await h.bridge.poll()).connected,false);
});
test('installed bridge listener rejects websites and accepts only its own panel',async()=>{
  const h=await harness();install(h.dependencies);const listener=h.listeners[0];let answer;listener({type:'STUDIO_STATUS'},{id:'a'.repeat(32),url:'https://flow.google.com/project/not-panel',tab:{id:3}},response=>answer=response);assert.equal(answer.ok,false);
  const result=await new Promise(resolve=>listener({type:'STUDIO_STATUS'},{id:'a'.repeat(32),url:`chrome-extension://${'a'.repeat(32)}/panel.html`},resolve));assert.equal(result.ok,true);assert.equal(result.data.connected,true);
});
test('Chrome uniquified receipt names remain anchored to the same Studio job',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');const job=h.state.jobs[0];job.status='complete';job.results=[{downloadId:92,downloadState:'complete',savedFilename:'studio_job_fixture_1 (2).jpeg'}];h.downloads.push({id:92,state:'complete',filename:'C:\\Downloads\\FlowPilot\\studio_job_fixture_1 (2).jpeg',fileSize:result.length});assert.equal((await h.bridge.sync()).receipt.filename,'studio_job_fixture_1 (2).jpeg');
  job.results[0].savedFilename='studio_job_fixture_1-OTHER.jpeg';h.downloads[0].filename='C:\\Downloads\\FlowPilot\\studio_job_fixture_1-OTHER.jpeg';await assert.rejects(h.bridge.sync(),/exact Studio download/);
});
test('blocked poll disables stale generation without deleting durable identity',async()=>{
  const h=await harness();await h.bridge.poll();const previous=h.storage[S.JOBS].job_fixture_1.extensionJobId;h.setBlocked('Character Master changed; review this scene again.');const state=await h.bridge.poll();assert.equal(state.canGenerate,false);assert.equal(state.status,'needs_review');assert.match(state.lastError,/Character Master/);assert.equal(h.storage[S.JOBS].job_fixture_1.extensionJobId,previous);await assert.rejects(h.bridge.generate('job_fixture_1'),/requirements need review/);assert.equal(h.enqueues,0);
});
test('a lost result acknowledgement recovers imported-pending-review from server status',async()=>{
  const h=await harness({importAckLost:true});await h.bridge.poll();await h.bridge.generate('job_fixture_1');const job=h.state.jobs[0];job.status='complete';job.results=[{downloadId:93,downloadState:'complete',savedFilename:'studio_job_fixture_1.png'}];h.downloads.push({id:93,state:'complete',filename:'C:\\Downloads\\studio_job_fixture_1.png',fileSize:result.length});
  await assert.rejects(h.bridge.importResult({studioJobId:'job_fixture_1',filename:'studio_job_fixture_1.png',type:'image/png',size:result.length,base64:result.toString('base64')}),/invalid bridge response/);const recovered=await h.bridge.sync();assert.equal(recovered.status,'imported_pending_review');assert.equal(recovered.canImport,false);assert.equal(h.requests.filter(row=>row.url.endsWith('/result')).length,1);
});
test('pre-submission guard revalidates an already queued job and blocks cancellation without replay',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');const job=h.state.jobs[0];assert.equal(await h.bridge.validateSubmission(job),true);h.setContract(null);await assert.rejects(h.bridge.validateSubmission(job),/revalidated immediately before/);assert.equal(h.storage[S.JOBS].job_fixture_1.blocked,true);assert.equal(h.enqueues,1);await assert.rejects(h.bridge.generate('job_fixture_1'),/requirements need review/);assert.equal(h.enqueues,1);
});

test('sync forwards the exact safe native timeout instead of generic review without replaying the attempt',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');
  const job=h.state.jobs[0],reason='Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.';
  job.status='needs_review';job.error=reason;job.submittedAt=2000;job.results=[];
  h.state.logs=[{jobId:job.id,at:2001,message:`Submitted ${job.title}; monitoring the new result.`},{jobId:job.id,at:1202084,message:reason}];
  const before=JSON.stringify(job),attempted=h.storage[S.JOBS].job_fixture_1.attemptedAt;
  const summary=await h.bridge.sync(),payload=JSON.parse(h.requests.at(-1).init.body);
  assert.equal(summary.lastError,reason);assert.equal(payload.error,reason);assert.equal(payload.nativeDiagnostic.error.code,'generation_monitor_timeout');
  assert.equal(payload.nativeDiagnostic.lastKnownStage,'monitoring_completion');assert.equal(payload.nativeDiagnostic.resultCount,0);
  assert.equal(payload.nativeDiagnostic.receiptAvailable,false);assert.equal(payload.nativeDiagnostic.submissionOutcome,'unconfirmed');
  assert.equal(JSON.stringify(job),before);assert.equal(h.storage[S.JOBS].job_fixture_1.attemptedAt,attempted);
  assert.equal(h.enqueues,1);assert.equal(h.ticks,1);assert.equal(summary.canGenerate,false);assert.equal(summary.canImport,false);
  await h.bridge.sync();assert.equal(h.enqueues,1);assert.equal(h.ticks,1);
});

test('sync redacts unknown native free text and distinguishes cached from current verified receipt',async()=>{
  const h=await harness();await h.bridge.poll();await h.bridge.generate('job_fixture_1');
  const job=h.state.jobs[0];job.status='needs_review';job.error='Cookie: short-secret; https://private.invalid/?sig=secret';job.results=[];
  h.storage[S.JOBS].job_fixture_1.receipt={downloadId:10,filename:'studio_job_fixture_1.png'};
  await h.bridge.sync();const payload=JSON.parse(h.requests.at(-1).init.body);
  assert.equal(payload.nativeDiagnostic.error.code,'unrecognized_native_error');assert.equal(payload.nativeDiagnostic.receiptAvailable,false);assert.equal(payload.nativeDiagnostic.cachedReceiptPresent,true);
  assert.doesNotMatch(JSON.stringify(payload),/short-secret|private.invalid|Cookie/);assert.equal(job.status,'needs_review');
});
