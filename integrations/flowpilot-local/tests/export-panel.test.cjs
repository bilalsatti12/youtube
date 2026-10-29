/* global Blob */
// Offline UI fixtures only: no installed Chrome, provider, pairing or generation.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {setImmediate}=require('node:timers');
const S=require('../extension/lib/studio');
const D=require('../extension/lib/diagnostic-export');

const root=path.join(__dirname,'../extension');
const jobId='flowpilot_215e330b-15bd-41d7-9369-45b59bf45e1d';
const nativeId=`studio_${jobId}`;
const hash='f'.repeat(64);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}

async function harness(options={}){
  const elements=new Map(),calls=[],reads=[],writes=[],notices=[],builds=[],downloads=[],blobs=new Map(),revoked=[];
  function element(){return {disabled:false,textContent:'',hidden:false,dataset:{},listeners:{},classList:{add(){},remove(){},toggle(){}},setAttribute(name,value){this[name]=value;},addEventListener(type,listener){this.listeners[type]=listener;}};}
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const state=freeze({mode:'paused',bound:{url:'https://flow.google.com/project/private?token=state-secret'},jobs:[{id:nativeId,title:'Aru r2 front revision',status:'needs_review',prompt:'PRIVATE_PROMPT_CANARY',submittedAt:1793261982319,results:[],studio:{jobId,contractHash:hash,pairId:'PRIVATE_PAIR_CANARY'}}],logs:[{jobId:nativeId,at:1793261982319,level:'warn',message:'Generation monitoring timed out.'}],settings:{apiKey:'PRIVATE_SETTING_CANARY'}});
  const pending=freeze({id:jobId,contractHash:hash,prompt:'PRIVATE_PENDING_PROMPT_CANARY'});
  const record=freeze({extensionJobId:nativeId,contractHash:hash,attemptedAt:1793261982319,receipt:null,lastError:'Inspect the queue.',token:'PRIVATE_RECORD_TOKEN_CANARY'});
  const storage=freeze({[S.PENDING]:pending,[S.JOBS]:{[jobId]:record},[S.CONNECTION]:{token:'PRIVATE_CONNECTION_TOKEN_CANARY'}});
  const before=JSON.stringify({state,storage});let release;
  const gate=options.gated?new Promise(resolve=>{release=resolve;}):null;
  const api=async type=>{calls.push(type);assert.equal(type,'GET_STATE','Export must only read native queue state');if(options.apiError)throw Error('Read unavailable');if(gate)await gate;return state;};
  const builders={};
  for(const kind of ['queue','activity'])builders[kind]=async(snapshot,context={})=>{
    builds.push({kind,state:snapshot,context});
    if(options.builderError)throw Error('Export sanitizer unavailable');
    if(options.realHelper)return D[kind](snapshot,context,1793261983319);
    return {schema:'flowpilot-local-diagnostics',kind,jobId,nativeJobId:snapshot.jobs[0].id,status:snapshot.jobs[0].status,contractHash:context.pending?.contractHash||snapshot.jobs[0].studio.contractHash};
  };
  const document={getElementById:get,querySelector:selector=>selector.startsWith('#')?get(selector.slice(1)):null,createElement:tag=>{const el=element();el.tagName=tag.toUpperCase();el.click=()=>{downloads.push({filename:el.download,blob:blobs.get(el.href)});};el.remove=()=>{};return el;},body:{append(){},appendChild(){}}};
  const context={document,Blob,URL:{createObjectURL:blob=>{const key=`blob:fixture-${blobs.size}`;blobs.set(key,blob);return key;},revokeObjectURL:key=>revoked.push(key)},FlowPilotPanel:{api,notice:(message,error)=>notices.push({message,error})},FlowDiagnosticExport:builders,FlowStudio:S,setTimeout:callback=>{callback();return 1;},clearTimeout(){}};
  if(!options.demo)context.chrome={runtime:{id:'offline-export-fixture',getManifest:()=>({version:'1.3.1',version_name:'1.3.1 fixture'})},storage:{local:{get:async keys=>{reads.push(keys);if(options.storageError)throw Error('Storage unavailable');const values={};for(const key of Array.isArray(keys)?keys:[keys])values[key]=storage[key];return values;},set:async value=>{writes.push(value);throw Error('Export cannot write storage');},remove:async value=>{writes.push(value);throw Error('Export cannot clear storage');}}},permissions:{request:async()=>{throw Error('Export cannot request permissions');}}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'exports-panel.js'),'utf8'),context,{filename:'exports-panel.js'});
  const click=async id=>{const listener=get(id).listeners.click;assert.equal(typeof listener,'function');await listener({preventDefault(){}});await flush();};
  await flush();
  return {get,calls,reads,writes,notices,builds,downloads,revoked,state,storage,before,click,release:()=>release?.(),unchanged:()=>assert.equal(JSON.stringify({state,storage}),before)};
}

test('top export controls exist once outside workspace views and Studio insertion',()=>{
  const html=fs.readFileSync(path.join(root,'panel.html'),'utf8'),css=fs.readFileSync(path.join(root,'panel.css'),'utf8');
  for(const id of ['exportQueue','exportLog','diagnosticExportBar','exportUiBuild'])assert.equal((html.match(new RegExp(`id=["']${id}["']`,'g'))||[]).length,1,`${id} must be unique`);
  const barAt=html.indexOf('id="diagnosticExportBar"'),headerEnd=html.indexOf('</header>'),statusAt=html.indexOf('id="studioBuildLabel"'),mainAt=html.indexOf('<main');
  assert.ok(headerEnd<barAt&&barAt<statusAt&&statusAt<mainAt,'Exports belong immediately below the logo and above the long Studio card');
  const start=html.lastIndexOf('<section',barAt),end=html.indexOf('</section>',barAt),bar=html.slice(start,end);
  assert.doesNotMatch(bar,/class=["'][^"']*\bview\b|\bhidden(?:[\s=>])/);
  assert.match(bar,/Export queue \+ results/);assert.match(bar,/Export activity log/);
  assert.match(bar,/class=["'][^"']*\bdiagnostic-export-bar\b/);
  assert.ok(/\.diagnostic-export-bar[^}]*position\s*:\s*sticky/.test(css),'Global export bar stays visible while scrolling');
  assert.ok(/\.diagnostic-export-bar[^}]*top\s*:\s*0/.test(css),'Sticky export bar has a top anchor');
  assert.ok(/\.diagnostic-export-buttons\s+button[^}]*width\s*:\s*100%/.test(css),'Export buttons use the available narrow-panel width');
  assert.ok(html.indexOf('lib/diagnostic-export.js')<html.indexOf('exports-panel.js'));
  const panel=fs.readFileSync(path.join(root,'panel.js'),'utf8');
  assert.doesNotMatch(panel,/action\(["']exportQueue|action\(["']exportLog/,'Old unsafe export listeners must not duplicate sanitized downloads');
});

test('queue and activity clicks export one sanitized current-job file with only read calls',async()=>{
  for(const [id,kind,filename] of [['exportQueue','queue','flowpilot-queue.json'],['exportLog','activity','flowpilot-activity.json']]){
    const h=await harness();assert.deepEqual(h.calls,[]);assert.deepEqual(h.downloads,[]);
    await h.click(id);assert.deepEqual(h.calls,['GET_STATE']);assert.equal(h.builds.length,1);assert.equal(h.builds[0].kind,kind);
    assert.equal(h.downloads.length,1);assert.equal(h.downloads[0].filename,filename);
    const raw=await h.downloads[0].blob.text(),data=JSON.parse(raw);
    assert.equal(data.jobId,jobId);assert.equal(data.nativeJobId,nativeId);assert.equal(data.status,'needs_review');assert.equal(data.contractHash,hash);
    assert.doesNotMatch(raw,/PRIVATE_|state-secret|https?:\/\//);
    assert.equal(h.reads.length,1);assert.deepEqual(Array.from(h.reads[0]).sort(),[S.PENDING,S.JOBS].sort());
    assert.equal(h.builds[0].context.pending.id,jobId);assert.equal(h.builds[0].context.record.extensionJobId,nativeId);
    assert.equal(h.writes.length,0);h.unchanged();
    assert.equal(h.get('exportQueue').disabled,false);assert.equal(h.get('exportLog').disabled,false);
  }
});

test('rapid clicks across both buttons stay bounded to one read and one download',async()=>{
  const h=await harness({gated:true});const first=h.click('exportQueue');await flush();const second=h.click('exportLog');await flush();
  assert.deepEqual(h.calls,['GET_STATE']);assert.equal(h.get('exportQueue').disabled,true);assert.equal(h.get('exportLog').disabled,true);
  h.release();await Promise.all([first,second]);assert.equal(h.downloads.length,1);assert.equal(h.builds.length,1);h.unchanged();
});

test('shipped handler and real sanitizer export both current-job JSON files without private fixture data or mutations',async()=>{
  const h=await harness({realHelper:true});
  await h.click('exportQueue');await h.click('exportLog');
  assert.deepEqual(h.calls,['GET_STATE','GET_STATE']);assert.equal(h.reads.length,2);assert.equal(h.downloads.length,2);
  assert.deepEqual(h.downloads.map(file=>file.filename),['flowpilot-queue.json','flowpilot-activity.json']);
  const payloads=[];
  for(const file of h.downloads){
    const raw=await file.blob.text(),payload=JSON.parse(raw);payloads.push(payload);
    assert.equal(payload.format,'flowpilot-local-diagnostics');assert.equal(payload.diagnosticOnly,true);assert.equal(payload.restorablePlan,false);
    assert.equal(payload.source,'local_extension_snapshot');assert.equal(payload.preview,false);assert.equal(payload.extensionVersion,'1.3.1');
    assert.equal(payload.scope.studioJobId,jobId);assert.equal(payload.scope.nativeJobId,nativeId);assert.equal(payload.scope.ambiguous,false);
    assert.doesNotMatch(raw,/PRIVATE_|state-secret|https?:\/\/|"settings"\s*:|"prompt"\s*:|"connection"\s*:|"token"\s*:|"pairId"\s*:/);
  }
  const [queue,activity]=payloads;
  assert.equal(queue.jobs.length,1);assert.equal(queue.jobs[0].id,nativeId);assert.equal(queue.jobs[0].status,'needs_review');assert.equal(queue.jobs[0].studio.contractHash,hash);
  assert.equal(queue.record.extensionJobId,nativeId);assert.equal(queue.record.attemptedAt,1793261982319);assert.equal(queue.pending.contractHash,hash);
  assert.equal(activity.logs.length,1);assert.equal(activity.logs[0].jobId,nativeId);assert.equal(activity.exportKind,'activity');
  for(const keys of h.reads)assert.deepEqual(Array.from(keys).sort(),[S.PENDING,S.JOBS].sort());
  assert.equal(h.writes.length,0);h.unchanged();
});

test('read or sanitizer failure reports an error without partial export or job changes',async()=>{
  for(const options of [{apiError:true},{storageError:true},{builderError:true}]){
    const h=await harness(options);await h.click('exportQueue');assert.equal(h.downloads.length,0);assert.ok(h.notices.some(entry=>entry.error));
    assert.equal(h.writes.length,0);assert.equal(h.get('exportQueue').disabled,false);assert.equal(h.get('exportLog').disabled,false);h.unchanged();
  }
});

test('synthetic preview reads no Chrome storage and never claims installed data',async()=>{
  const h=await harness({demo:true});await h.click('exportLog');assert.deepEqual(h.calls,['GET_STATE']);assert.equal(h.reads.length,0);assert.equal(h.writes.length,0);h.unchanged();
  const exported=h.builds[0]?.context;
  assert.equal(exported?.preview,true);
});
