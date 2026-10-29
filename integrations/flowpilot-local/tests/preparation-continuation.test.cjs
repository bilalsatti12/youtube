/* global structuredClone */
// Isolated reserved-job fixtures only. No installed Chrome, Google access or real media.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const C=require('../extension/lib/core');
const S=require('../extension/lib/studio');
const {create}=require('../extension/studio-background');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const projectId='bb698afe-8efc-4f71-99ff-fbb88b6b5cb5';
function rehash(value){delete value.contractHash;value.contractHash=digest(JSON.stringify(value));return value;}
function rawContract(){
  const prompt='DISPOSABLE reserved original front: one expressive stickman, same r1 wrap.',now=Date.now();
  return rehash({version:2,id:'continued_front_fixture',pairId:'original_pair_fixture',target:{kind:'character_reference',masterId:'aru_r2_fixture',masterRevision:2,slot:'front'},targetSnapshotHash:digest('empty target'),revisionSource:{masterId:'aru_r1_fixture',masterRevision:1,slot:'front',sha256:digest('r1')},prompt,promptSha256:digest(prompt),mode:'Image',ratio:'16:9',outputs:1,model:'Nano Banana 2.1',downloadName:'mdus-continued_front_fixture',fields:{label:'DISPOSABLE reserved Aru front'},references:[{id:'revision_source_front',label:'Original r1',sha256:digest('r1'),type:'image/png',size:2,url:'/api/flowpilot/bridge/jobs/continued_front_fixture/references/revision_source_front'}],authorization:{generation:true,rightsConfirmed:true,requirementsApproved:true,authorizedAt:new Date(now-25*60000).toISOString(),settingsReview:{confirmed:true,model:'Nano Banana 2.1',expectedCredits:0,reviewedAt:new Date(now-25*60000).toISOString()}},createdAt:new Date(now-30*60000).toISOString()});
}
function harness(options={}){
  const raw=rawContract(),contract=S.validateContract(raw,raw.pairId),attemptedAt=Date.now()-20*60000,extensionJobId=`studio_${raw.id}`;
  const record={pairId:raw.pairId,contractHash:raw.contractHash,extensionJobId,receivedAt:attemptedAt-1000,attemptedAt,imported:false,receipt:null,lastError:S.REVIEW_ERROR,immutableContract:S.immutableContract(raw)};
  const native=C.validateJob({prompt:raw.prompt,title:'DISPOSABLE reserved front',mode:'Image',ratio:'16:9',outputs:1,model:raw.model,downloadName:raw.downloadName,assetIds:raw.references.map(ref=>`studio_${raw.id}_${ref.id}`),references:[],flowAgent:false,keepReferences:false});
  native.id=extensionJobId;native.studio={jobId:raw.id,pairId:raw.pairId,...S.identity(raw,extensionJobId),promptSha256:raw.promptSha256};native.status='needs_review';native.error=S.ENQUEUE_ACK_ERROR;
  const state=C.initialState();Object.assign(state,{mode:'paused',runSubmissions:0,agentStopAfterJob:extensionJobId,jobs:[native],bound:{url:`https://flow.google.com/project/${projectId}`}});
  const storage={[S.CONNECTION]:{pairId:raw.pairId,token:'DISPOSABLE local token'},[S.PENDING]:contract,[S.JOBS]:{[raw.id]:record}},requests=[],trace=[];
  let current=structuredClone(raw),serverState='needs_review',serverError=S.REVIEW_ERROR,enqueues=0,ticks=0,commits=0,preflights=0,preparationAcks=0,markerFailure=false;
  const publicJob=()=>({id:current.id,targetKind:'character_reference',target:current.target,state:serverState,extensionJobId,contractHash:current.contractHash,contract:structuredClone(current),receipt:{},result:{},lastError:serverError});
  const json=value=>new Response(JSON.stringify({success:true,result:value}),{status:200,headers:{'Content-Type':'application/json'}});
  const chrome={storage:{local:{get:async key=>({[key]:structuredClone(storage[key])}),set:async values=>{Object.assign(storage,structuredClone(values));if(options.finalStorageAckLost&&values[S.JOBS]&&values[S.PENDING]){markerFailure=true;throw Error('DISPOSABLE final cache acknowledgement lost');}if(options.markerSaveFails&&markerFailure&&values[S.JOBS]&&!values[S.PENDING])throw Error('DISPOSABLE marker acknowledgement lost');}}}};
  const dependencies={chrome,core:C,studio:S,crypto:crypto.webcrypto,getState:()=>state,assertTarget:async()=>({url:state.bound.url}),preflight:async()=>{preflights++;trace.push('PING');return {url:state.bound.url};},prepareContinuation:async(old,reserved)=>{preparationAcks++;assert.equal(S.continuationPhase(old,reserved,native,state,true),true);trace.push('RESET_INTERRUPT');if(options.resetAckLost)throw Error('DISPOSABLE RESET acknowledgement lost');return {acknowledged:true,flowProjectId:projectId};},commitContinuation:async(old,reserved,renewed,records)=>{
    commits++;assert.equal(serverState,'running');assert.equal(S.continuationPhase(old,reserved,native,state,true),true);trace.push('commit');
    reserved.preparationContinuationAudit={originalNativeError:native.error,reservedAttemptAt:reserved.attemptedAt};reserved.contractHash=renewed.contractHash;reserved.preparationContinuationAt=Date.now();reserved.continuationFlowProjectId=projectId;delete reserved.continuationPending;reserved.lastError=null;
    native.studio.contractHash=renewed.contractHash;native.status='pending';native.error=null;
    assert.equal(state.mode,'paused');await chrome.storage.local.set({[S.JOBS]:records,[S.PENDING]:renewed});state.mode='running';
  },pauseContinuation:async()=>{trace.push('pause');state.mode='paused';native.status='needs_review';native.error='Continuation acknowledgement uncertain';},enqueueSingle:async()=>{enqueues++;},tick:async()=>{ticks++;},assets:{put:async()=>{throw Error('Continuation must not upload/enqueue another reference');}},fetch:async(url,init)=>{
    requests.push({url,init});const body=JSON.parse(init.body);assert.equal(init.method,'POST');
    if(url.endsWith('/continue-preparation')){
      trace.push('grant');assert.equal(body.contractHash,raw.contractHash);assert.equal(body.preparationProof.reservedAttemptAt,attemptedAt);assert.equal(body.preparationProof.flowProjectId,projectId);assert.equal(body.preparationProof.preparationStarted,false);assert.equal(body.preparationProof.queueEntries,1);
      const at=new Date().toISOString(),old=current.contractHash;current=rehash({...current,authorization:{...current.authorization,authorizedAt:at,settingsReview:{...current.authorization.settingsReview,reviewedAt:at},preparationContinuationOf:old,preparationContinuations:[{continuedAt:at,previousContractHash:old,reservedAttemptAt:attemptedAt,phase:'enqueue_ack_failed',flowProjectId:projectId}]}});
      if(options.mutateReply){options.mutateReply(current);rehash(current);}if(options.grantAckLost)return new Response('DISPOSABLE lost grant acknowledgement',{status:200});return json({job:publicJob()});
    }
    if(url.endsWith('/status')){trace.push(`status:${body.status}`);serverState=body.status;serverError=body.error||null;if(options.runningAckLost&&body.status==='running')return new Response('DISPOSABLE lost running acknowledgement',{status:200});return json(publicJob());}
    if(url.endsWith('/poll'))return json({job:current,jobState:serverState});
    throw Error('Unexpected continuation fixture request');
  }};
  return {bridge:create(dependencies),storage,state,native,raw,record,requests,trace,publicJob,message:{studioJobId:raw.id,model:raw.model,expectedCredits:0,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true},get enqueues(){return enqueues;},get ticks(){return ticks;},get commits(){return commits;},get preflights(){return preflights;},get preparationAcks(){return preparationAcks;},get serverState(){return serverState;}};
}

test('explicit continuation refreshes authorization and continues only the same reserved attempt',async()=>{
  const h=harness(),attempt=h.record.attemptedAt,id=h.native.id;assert.equal(S.continuationPhase(h.storage[S.PENDING],h.record,h.native,h.state),true);assert.throws(()=>S.assertFreshSettings(h.storage[S.PENDING]),/Review the current/);
  const summary=await h.bridge.continuePreparation(h.message),saved=h.storage[S.JOBS][h.raw.id];
  assert.equal(h.state.jobs.length,1);assert.equal(h.native.id,id);assert.equal(saved.attemptedAt,attempt);assert.equal(saved.extensionJobId,id);assert.notEqual(saved.contractHash,h.raw.contractHash);assert.equal(h.native.studio.contractHash,saved.contractHash);assert.equal(saved.continuationFlowProjectId,projectId);assert.equal(saved.preparationContinuationAudit.originalNativeError,S.ENQUEUE_ACK_ERROR);
  assert.equal(h.native.status,'pending');assert.equal(h.native.submittedAt,null);assert.equal(h.state.mode,'running');assert.equal(summary.canGenerate,false);assert.equal(summary.canContinuePreparation,false);assert.equal(h.enqueues,0);assert.equal(h.ticks,1);assert.ok(h.trace.indexOf('RESET_INTERRUPT')<h.trace.indexOf('grant'));assert.ok(h.trace.indexOf('status:running')<h.trace.indexOf('commit'));
  assert.equal(await h.bridge.validateSubmission(h.native),true);await assert.rejects(h.bridge.continuePreparation(h.message),/lacks proof/);assert.equal(h.requests.filter(row=>row.url.endsWith('/continue-preparation')).length,1);
});

test('all preparation, submission, queue, uncertainty and identity ambiguities reject before any grant',async()=>{
  for(const mutate of [h=>h.native.submittedAt=1,h=>h.native.results.push({}),h=>h.native.baseline.push({}),h=>h.native.projectURL=undefined,h=>h.native.appliedSettings=null,h=>h.native.namingIndex=0,h=>h.native.error='Different error',h=>h.native.status='prepared',h=>h.native.studio.contractHash='0'.repeat(64),h=>h.record.attemptedAt=null,h=>h.record.blocked=true,h=>h.record.renewalPending=null,h=>h.record.recoveryPending=null,h=>h.state.jobs.push({...h.native}),h=>h.state.jobs.push({id:'other',status:'pending'}),h=>h.state.nativeDownload={},h=>h.state.agentBoundary={},h=>h.state.agentRunning=true,h=>h.state.newProjectCreating={}]){
    const h=harness();mutate(h);h.storage[S.JOBS][h.raw.id]=structuredClone(h.record);
    await assert.rejects(h.bridge.continuePreparation(h.message),/lacks proof/);assert.equal(h.requests.length,0);assert.equal(h.preflights,0);assert.equal(h.commits,0);assert.equal(h.enqueues,0);
  }
});

test('fresh specific review and unchanged known model/credits are mandatory',async()=>{
  for(const patch of [{settingsReviewed:false},{authorizeCreditUse:false},{rightsConfirmed:false},{requirementsApproved:false},{model:'Different model'},{expectedCredits:null},{expectedCredits:1}]){
    const h=harness();await assert.rejects(h.bridge.continuePreparation({...h.message,...patch}),/Freshly review/);assert.equal(h.requests.length,0);assert.equal(h.preflights,0);
  }
});

test('lost native RESET acknowledgement never requests a grant or provider preparation',async()=>{
  const h=harness({resetAckLost:true});await assert.rejects(h.bridge.continuePreparation(h.message),/acknowledgement is uncertain/);
  assert.equal(h.requests.length,0);assert.equal(h.state.mode,'paused');assert.ok(h.storage[S.JOBS][h.raw.id].continuationPending);assert.equal(h.enqueues,0);assert.equal(h.ticks,0);
});

test('changed immutable fields, continuation linkage or reserved proof fail closed',async()=>{
  for(const mutateReply of [raw=>raw.fields.label='Changed frozen label',raw=>raw.futureFrozenField='Unexpected field',raw=>raw.authorization.preparationContinuationOf='0'.repeat(64),raw=>raw.authorization.preparationContinuations[0].reservedAttemptAt++,raw=>raw.authorization.preparationContinuations[0].flowProjectId='wrong-project']){
    const h=harness({mutateReply});await assert.rejects(h.bridge.continuePreparation(h.message),/acknowledgement is uncertain/);assert.equal(h.state.mode,'paused');assert.ok(h.storage[S.JOBS][h.raw.id].continuationPending);assert.equal(h.commits,0);assert.equal(h.enqueues,0);assert.equal(h.ticks,0);
  }
});

test('lost HTTP or cache acknowledgement preserves marker and native/server pause barriers',async()=>{
  for(const options of [{grantAckLost:true},{runningAckLost:true},{finalStorageAckLost:true},{finalStorageAckLost:true,markerSaveFails:true}]){
    const h=harness(options),attempt=h.record.attemptedAt;await assert.rejects(h.bridge.continuePreparation(h.message),/acknowledgement is uncertain/);
    assert.equal(h.state.mode,'paused');assert.equal(h.serverState,'needs_review');assert.equal(h.storage[S.JOBS][h.raw.id].attemptedAt,attempt);assert.ok(h.storage[S.JOBS][h.raw.id].continuationPending);assert.equal(h.enqueues,0);assert.equal(h.ticks,0);
    if(options.finalStorageAckLost||options.runningAckLost)assert.ok(h.trace.includes('status:needs_review'));
    await assert.rejects(h.bridge.continuePreparation(h.message),/lacks proof/);assert.equal(h.requests.filter(row=>row.url.endsWith('/continue-preparation')).length,1);
    await assert.rejects(h.bridge.generate(h.raw.id),/requirements need review/);
  }
});

test('a continued native job remains bound to the original reviewed Flow project',async()=>{
  const h=harness();await h.bridge.continuePreparation(h.message);h.state.bound.url='https://flow.google.com/project/wrong-project';await assert.rejects(h.bridge.validateSubmission(h.native),/revalidated immediately/);assert.equal(h.enqueues,0);assert.equal(h.ticks,1);
});
