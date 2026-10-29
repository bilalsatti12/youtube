const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../extension/lib/studio');
const {create,install}=require('../extension/studio-background');

function harness(saved={},jobs=[]){
  const storage=saved,listeners=[],state={jobs};let writes=0,requests=0,actions=0,locks=0;
  const chrome={runtime:{id:'a'.repeat(32),onMessage:{addListener:listener=>listeners.push(listener)}},storage:{local:{get:async key=>({[key]:storage[key]}),set:async()=>{writes++;},remove:async()=>{writes++;}}}};
  const dependencies={chrome,studio:S,getState:()=>state,fetch:async()=>{requests++;throw Error('Diagnostics must not request the network');},assets:{put:async()=>{actions++;}},enqueueSingle:async()=>{actions++;},tick:async()=>{actions++;},locked:handler=>{locks++;return Promise.resolve().then(handler);}};
  return {bridge:create(dependencies),dependencies,storage,state,listeners,get writes(){return writes;},get requests(){return requests;},get actions(){return actions;},get locks(){return locks;}};
}

test('local diagnostics expose bounded identity prefixes and flags without secrets, network or writes',async()=>{
  const pairId='pair_original_fixture',contractHash='a'.repeat(64),extensionJobId='studio_job_original';
  const saved={[S.CONNECTION]:{pairId,token:'PRIVATE_BEARER_SECRET',tokenHash:'PRIVATE_CREDENTIAL_HASH'},[S.PENDING]:{id:'job_original',pairId,contractHash,prompt:'PRIVATE_PROMPT',references:[{url:'https://private.invalid/signed'}]},[S.JOBS]:{job_original:{pairId,contractHash,extensionJobId,attemptedAt:null,imported:false,receivedAt:123,receipt:{url:'https://private.invalid/receipt'},lastError:'PRIVATE_ERROR C:\\private\\file',cookies:'PRIVATE_COOKIES'}}};
  const h=harness(saved,[{id:extensionJobId,status:'complete'},{id:extensionJobId,status:'skipped'},{id:'unrelated',status:'running'}]),before=JSON.stringify(saved);
  const diagnostic=await h.bridge.localDiagnostics(),record=diagnostic.records[0];
  assert.equal(diagnostic.connectionStored,true);assert.equal(diagnostic.pendingJobId,'job_original');assert.equal(diagnostic.savedRecordCount,1);assert.equal(diagnostic.recordStoreValid,true);assert.equal(diagnostic.nativeQueueReadable,true);
  assert.equal(record.jobId,'job_original');assert.equal(record.pairIdPrefix,pairId.slice(0,12));assert.equal(record.contractHashPrefix,contractHash.slice(0,12));assert.equal(record.extensionJobId,extensionJobId);
  assert.equal(record.explicitAttempt,'never_attempted');assert.equal(record.imported,false);assert.equal(record.hasReceipt,true);assert.equal(record.hasError,true);assert.equal(record.matchingNativeQueueEntries,2);
  assert.equal(record.matchesConnectionPair,true);assert.equal(record.matchesPendingPair,true);assert.equal(record.matchesPendingHash,true);
  assert.doesNotMatch(JSON.stringify(diagnostic),/PRIVATE|https?:|C:\\|tokenHash|"token"/);assert.ok(!JSON.stringify(diagnostic).includes(contractHash));
  assert.equal(JSON.stringify(saved),before);assert.equal(h.writes,0);assert.equal(h.requests,0);assert.equal(h.actions,0);
});

test('missing and malformed local stores remain distinguishable without fabricating attempt history',async()=>{
  for(const value of [undefined,null,[],42,'invalid store']){
    const saved=value===undefined?{}:{[S.JOBS]:value},h=harness(saved),before=JSON.stringify(saved),diagnostic=await h.bridge.localDiagnostics();
    assert.equal(diagnostic.recordStorePresent,value!==undefined);assert.equal(diagnostic.recordStoreValid,false);assert.equal(diagnostic.savedRecordCount,0);assert.deepEqual(diagnostic.records,[]);assert.equal(diagnostic.connectionStored,false);assert.equal(diagnostic.pendingJobId,null);
    assert.equal(JSON.stringify(saved),before);assert.equal(h.writes,0);assert.equal(h.requests,0);assert.equal(h.actions,0);
  }
  const h=harness({[S.JOBS]:{malformed:null,missing:{},zero:{attemptedAt:0},string:{attemptedAt:'yesterday'},attempted:{attemptedAt:100,imported:true},never:{attemptedAt:null,imported:false}}});
  const records=Object.fromEntries((await h.bridge.localDiagnostics()).records.map(record=>[record.jobId,record]));
  for(const key of ['malformed','missing','zero','string'])assert.equal(records[key].explicitAttempt,'missing_or_invalid');
  assert.equal(records.malformed.recordValid,false);assert.equal(records.missing.imported,null);assert.equal(records.attempted.explicitAttempt,'attempted');assert.equal(records.attempted.imported,true);assert.equal(records.never.explicitAttempt,'never_attempted');
  assert.equal(h.writes,0);assert.equal(h.requests,0);assert.equal(h.actions,0);
});

test('identity mismatches, uncertainty markers and unavailable native queue are reported without mutation',async()=>{
  const saved={[S.CONNECTION]:{pairId:'connection_other'},[S.PENDING]:{id:'job_original',pairId:'pending_other',contractHash:'b'.repeat(64)},[S.JOBS]:{job_original:{pairId:'saved_original',contractHash:'a'.repeat(64),extensionJobId:'studio_job_original',attemptedAt:null,blocked:true,renewalPending:null,recoveryPending:{secret:'PRIVATE_UNCERTAINTY'}},'https://private.invalid':{pairId:'invalid private value',contractHash:'PRIVATE_HASH',extensionJobId:'Bearer PRIVATE_NATIVE'}}};
  const h=harness(saved,null),before=JSON.stringify(saved),diagnostic=await h.bridge.localDiagnostics(),record=diagnostic.records.find(entry=>entry.jobId==='job_original');
  assert.equal(diagnostic.nativeQueueReadable,false);assert.equal(record.matchingNativeQueueEntries,null);assert.equal(record.matchesConnectionPair,false);assert.equal(record.matchesPendingPair,false);assert.equal(record.matchesPendingHash,false);assert.equal(record.blocked,true);assert.equal(record.renewalUncertain,true);assert.equal(record.recoveryUncertain,true);
  const invalid=diagnostic.records.find(entry=>entry.jobId===null);assert.equal(invalid.pairIdPrefix,null);assert.equal(invalid.contractHashPrefix,null);assert.equal(invalid.extensionJobId,null);
  assert.doesNotMatch(JSON.stringify(diagnostic),/PRIVATE|https?:|Bearer/);assert.equal(JSON.stringify(saved),before);assert.equal(h.writes,0);assert.equal(h.requests,0);assert.equal(h.actions,0);
  const many=harness({[S.JOBS]:Object.fromEntries(Array.from({length:12},(_,index)=>['job_'+index,{receivedAt:index,attemptedAt:null,imported:false}]))}),manyBefore=JSON.stringify(many.storage),bounded=await many.bridge.localDiagnostics();
  assert.equal(bounded.savedRecordCount,12);assert.equal(bounded.records.length,10);assert.equal(bounded.truncated,true);assert.equal(bounded.records[0].jobId,'job_11');assert.equal(JSON.stringify(many.storage),manyBefore);
});

test('local diagnostic messages retain the existing own-panel sender and serialized lock boundary',async()=>{
  const h=harness();install(h.dependencies);const listener=h.listeners[0];
  const message={type:'STUDIO_LOCAL_DIAGNOSTICS'},sender={id:'a'.repeat(32),url:`chrome-extension://${'a'.repeat(32)}/panel.html`};
  const accepted=await new Promise(resolve=>listener(message,sender,resolve));assert.equal(accepted.ok,true);assert.equal(accepted.data.savedRecordCount,0);assert.equal(h.locks,1);
  for(const rejected of [{...sender,tab:{id:1}},{...sender,id:'b'.repeat(32)},{...sender,url:`chrome-extension://${'a'.repeat(32)}/unrelated.html`}]){
    const response=await new Promise(resolve=>listener(message,rejected,resolve));assert.equal(response.ok,false);
  }
  assert.equal(h.locks,1);assert.equal(h.writes,0);assert.equal(h.requests,0);assert.equal(h.actions,0);
});
