// Actual content-script VM lifecycle; no browser, account, provider or network calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {setImmediate}=require('node:timers');
const C=require('../extension/lib/core');
const script=fs.readFileSync(path.join(__dirname,'../extension/content.js'),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function environment(shared={},options={}){
  const listeners=new Set(),intervals=new Map(),cleared=[],events=new Map(),sent=[];
  const runtimeState={id:'a'.repeat(32),version:'1.3.1',invalid:false,sendInvalid:false};let nextInterval=0;
  const runtime={get id(){if(runtimeState.invalid)throw Error('Extension context invalidated');return runtimeState.id;},getManifest(){if(runtimeState.invalid)throw Error('Extension context invalidated');return {version:runtimeState.version};},onMessage:{addListener:listener=>listeners.add(listener),removeListener:listener=>listeners.delete(listener)},sendMessage:async message=>{sent.push(message);if(runtimeState.sendInvalid)throw Error('Extension context invalidated');return {ok:true};}};
  const document={addEventListener:(type,listener)=>{if(!events.has(type))events.set(type,new Set());events.get(type).add(listener);},removeEventListener:(type,listener)=>events.get(type)?.delete(listener)};
  const context=vm.createContext({globalThis:shared,chrome:{runtime},FlowCore:C,document,location:{href:'https://flow.google.com/project/11111111-2222-4333-8444-555555555555'},setInterval:callback=>{const id=++nextInterval;intervals.set(id,callback);return id;},clearInterval:id=>{cleared.push(id);intervals.delete(id);},setTimeout,clearTimeout,...options.globals});
  const run=()=>vm.runInContext(script,context,{filename:'content.js'});
  const ping=async()=>{const responses=[];for(const listener of [...listeners])listener({channel:'FLOWPILOT',command:'PING'},{},value=>responses.push(value));await flush();return responses;};
  run();return {shared,runtimeState,listeners,intervals,cleared,events,sent,run,ping};
}

test('healthy duplicate injection keeps one live message listener and heartbeat',async()=>{
  const h=environment(),marker=h.shared.__flowpilotInstalled;h.run();h.run();
  assert.equal(h.shared.__flowpilotInstalled,marker);assert.equal(marker.isAlive(),true);assert.equal(h.listeners.size,1);assert.equal(h.intervals.size,1);assert.equal(h.cleared.length,0);assert.equal(h.events.get('click').size,1);assert.equal(h.events.get('input').size,1);
  const response=await h.ping();assert.equal(response.length,1);assert.equal(response[0].ok,true);assert.equal(response[0].data.release,'1.3.1');
});

test('same-ID invalid old context is disposed before the fresh helper is installed',async()=>{
  const shared={},old=environment(shared),oldMarker=shared.__flowpilotInstalled,oldListener=[...old.listeners][0];old.runtimeState.invalid=true;
  const fresh=environment(shared);assert.notEqual(shared.__flowpilotInstalled,oldMarker);assert.equal(old.listeners.size,0);assert.equal(old.intervals.size,0);assert.equal(old.cleared.length,1);assert.equal(old.events.get('click').size,0);assert.equal(old.events.get('input').size,0);assert.equal(fresh.listeners.size,1);
  const newMarker=shared.__flowpilotInstalled,responses=[];oldListener({channel:'FLOWPILOT',command:'PING'},{},value=>responses.push(value));await flush();assert.equal(responses.length,0);assert.equal(shared.__flowpilotInstalled,newMarker);assert.equal((await fresh.ping())[0].data.release,'1.3.1');
});

test('legacy, unhealthy and throwing probes cannot strand a stale installed marker',async()=>{
  for(const probe of [undefined,()=>false,()=>{throw Error('old invalid context');}]){
    let disposed=0;const previous={release:'1.3.1',runtimeId:'a'.repeat(32),dispose:()=>{disposed++;},...(probe?{isAlive:probe}:{})},shared={__flowpilotInstalled:previous},h=environment(shared);
    assert.equal(disposed,1);assert.notEqual(shared.__flowpilotInstalled,previous);assert.equal(h.listeners.size,1);assert.equal(h.intervals.size,1);assert.equal((await h.ping()).length,1);
  }
  const legacy=environment({__flowpilotInstalled:true});assert.equal(legacy.listeners.size,1);assert.equal((await legacy.ping()).length,1);
});

test('manifest, runtime ID and invalidated context checks deactivate stale commands and heartbeats',async()=>{
  for(const invalidate of [state=>state.version='1.3.2',state=>state.id='b'.repeat(32),state=>state.invalid=true]){
    const h=environment(),heartbeat=[...h.intervals.values()][0];invalidate(h.runtimeState);heartbeat();await flush();
    assert.equal(h.sent.length,0);assert.equal(h.listeners.size,0);assert.equal(h.intervals.size,0);assert.equal(h.cleared.length,1);assert.equal(h.shared.__flowpilotInstalled,undefined);assert.equal(h.events.get('click').size,0);assert.equal(h.events.get('input').size,0);
  }
});

test('runtime rejection after a healthy probe also stops the old helper without repeated messages',async()=>{
  const h=environment(),heartbeat=[...h.intervals.values()][0];h.runtimeState.sendInvalid=true;heartbeat();await flush();assert.equal(h.sent.length,1);assert.equal(h.listeners.size,0);assert.equal(h.intervals.size,0);assert.equal(h.shared.__flowpilotInstalled,undefined);
  heartbeat();await flush();assert.equal(h.sent.length,1);
});
