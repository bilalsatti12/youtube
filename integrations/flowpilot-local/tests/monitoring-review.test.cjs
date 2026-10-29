/* global structuredClone, TextEncoder, Blob */
// Persisted monitor fixtures only. No installed browser, provider or live job calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../extension/lib/core');
const S=require('../extension/lib/studio');
const root=path.join(__dirname,'../extension');
const timeout='Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.';

async function monitorFixture(){
  let clock=Date.UTC(2026,9,29,9,22,9,192);
  class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  const baseline=[{key:'original::r1',mediaId:'r1-original',label:'Original r1',type:'image',ready:true},{key:'uploaded::r1',mediaId:'r1-uploaded',label:'Uploaded r1',type:'image',ready:true}];
  const job=C.validateJob({prompt:'Disposable original front reference',title:'Disposable front',mode:'Image',outputs:1});
  job.id='studio_flowpilot_monitor_fixture';job.status='submitted';job.submittedAt=clock;job.createdAt=clock-3700000;job.baseline=structuredClone(baseline);
  job.studio={jobId:'flowpilot_monitor_fixture',contractHash:'f'.repeat(64),promptSha256:'a'.repeat(64)};
  const saved=C.initialState();saved.bound={tabId:1,url:'https://flow.google.com/project/monitor-fixture'};saved.mode='running';saved.runSubmissions=1;saved.settings.autoDownload=false;saved.jobs=[job];saved.agentStopAfterJob=job.id;
  const record={extensionJobId:job.id,contractHash:job.studio.contractHash,attemptedAt:job.createdAt,imported:false};
  const storage={flowpilot:structuredClone(saved),[S.JOBS]:{[job.studio.jobId]:structuredClone(record)}};
  const listeners=[],commands=[],page={cards:structuredClone(baseline),promptFound:true,prompt:'',busy:false,blocker:null};
  const event={addListener(){}};
  const chrome={runtime:{id:'monitor-fixture',onMessage:{addListener:listener=>listeners.push(listener)},onStartup:event},
    storage:{local:{get:async()=>structuredClone(storage),set:async value=>Object.assign(storage,structuredClone(value))}},
    alarms:{create:async()=>{},onAlarm:event},sidePanel:{setPanelBehavior:async()=>{}},downloads:{onDeterminingFilename:event},
    tabs:{get:async()=>({id:1,url:saved.bound.url}),sendMessage:async(_id,message)=>{commands.push(message.command);assert.equal(message.command,'OBSERVE','Monitoring cannot prepare, submit or download a provider job');return {ok:true,data:structuredClone(page)};}},
    scripting:{executeScript:async()=>{throw Error('Monitoring fixture must not inject or replay page actions');}}};
  const context=vm.createContext({chrome,Date:Clock,console,URL,Math,Set,Map,Promise,structuredClone,crypto:crypto.webcrypto,TextEncoder,Blob,setTimeout,clearTimeout,AbortSignal,fetch:async()=>{throw Error('Monitoring fixture must not make network requests');}});
  context.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file}));
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),context,{filename:'background.js'});
  const ask=type=>new Promise((resolve,reject)=>{for(const listener of listeners)listener({type},{id:'monitor-fixture'},answer=>answer.ok?resolve(answer.data):reject(Error(answer.error)));});
  await ask('GET_STATE');
  return {job,record,page,commands,advance:ms=>{clock+=ms;},snapshot:()=>ask('GET_STATE'),tick:async()=>{await ask('TICK');return ask('GET_STATE');},savedRecord:()=>structuredClone(storage[S.JOBS][job.studio.jobId])};
}

test('baseline-only monitoring reaches its existing deadline and cannot replay or invent a download',async()=>{
  const h=await monitorFixture();h.advance(20*60000);
  let state=await h.tick();assert.equal(state.jobs[0].status,'submitted');
  h.advance(1);state=await h.tick();const job=state.jobs[0];
  assert.equal(state.mode,'paused');assert.equal(job.status,'needs_review');assert.equal(job.error,timeout);
  assert.equal(job.id,h.job.id);assert.equal(job.submittedAt,h.job.submittedAt);assert.equal(job.studio.contractHash,h.job.studio.contractHash);assert.equal(job.studio.promptSha256,h.job.studio.promptSha256);
  assert.equal(state.jobs.length,1);assert.equal(state.runSubmissions,1);assert.equal(state.nativeDownload,null);assert.deepEqual(job.results,[]);
  assert.deepEqual(h.savedRecord(),h.record);
  const observed=h.commands.length;for(let i=0;i<3;i++)await h.tick();assert.equal(h.commands.length,observed,'Review state stops automatic monitoring and spending');
  assert.ok(h.commands.every(command=>command==='OBSERVE'));
});

test('a genuinely fresh stable image is detected while both pre-submission r1 cards stay excluded',async()=>{
  const h=await monitorFixture();h.advance(30000);
  const fresh={key:'new-front::r2',mediaId:'new-front-r2',label:'New front',type:'image',ready:true};
  h.page.cards=[...h.page.cards.map(card=>({...card,key:card.key+'-remounted'})),fresh];
  let state=await h.tick();assert.equal(state.jobs[0].status,'submitted');
  state=await h.tick();const job=state.jobs[0];
  assert.equal(job.status,'generated');assert.equal(job.results.length,1);assert.equal(job.results[0].mediaId,fresh.mediaId);
  assert.equal(state.runSubmissions,1);assert.equal(state.nativeDownload,null);assert.deepEqual(h.savedRecord(),h.record);
  assert.ok(h.commands.every(command=>command==='OBSERVE'));
});

test('changed page or explicit service blocker goes to review without a false completion or another submission',async()=>{
  for(const input of [{promptFound:false},{blocker:'Flow needs attention: could not connect to the reCAPTCHA service. Inspect Flow; no automatic resubmission is allowed.'}]){
    const h=await monitorFixture();Object.assign(h.page,input);h.advance(1000);const state=await h.tick();
    assert.equal(state.jobs[0].status,'needs_review');assert.notEqual(state.jobs[0].error,timeout);
    assert.equal(state.runSubmissions,1);assert.equal(state.nativeDownload,null);assert.deepEqual(state.jobs[0].results,[]);assert.deepEqual(h.savedRecord(),h.record);
    assert.ok(h.commands.every(command=>command==='OBSERVE'));
  }
});
