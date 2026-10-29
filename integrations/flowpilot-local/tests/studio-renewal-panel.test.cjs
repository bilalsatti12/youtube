const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {setImmediate}=require('node:timers');

async function harness(options={}){
  const elements=new Map(),calls=[],notices=[];
  function element(){return {value:'',checked:false,disabled:false,hidden:false,listeners:{},parentElement:{classList:{add(){}}},setAttribute(){},after(){},replaceWith(){},prepend(){},replaceChildren(){},append(){},addEventListener(type,handler){this.listeners[type]=handler;}};}
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  let value={connected:true,status:'received',studioJobId:'front_existing',canGenerate:false,canRenew:true,scene:{kind:'character_reference',label:'Aru r2',revision:2,prompt:'Frozen front prompt',model:'Nano Banana 2.1',fields:{},references:[{label:'Preserved r1',size:161122,sha256:'a'.repeat(64)}],settingsReview:{expectedCredits:0,reviewedAt:'2026-10-29T05:42:39Z'}}};
  let interval;
  async function api(type,data){
    calls.push({type,data});
    if(type==='STUDIO_LOCAL_DIAGNOSTICS')return {connectionStored:false,savedRecordCount:0,records:[]};
    if(type==='STUDIO_RENEW_AUTHORIZATION')value={...value,canGenerate:true,scene:{...value.scene,settingsReview:{...value.scene.settingsReview,reviewedAt:'2026-10-29T06:30:00Z'}}};
    if(type==='STUDIO_RESTORE_CONNECTION')value={...value,connected:true};
    if(type==='STUDIO_CONTINUE_PREPARATION')value={...value,canContinuePreparation:false,authorizationHash:'continued_fixture_hash',scene:{...value.scene,settingsReview:{...value.scene.settingsReview,reviewedAt:'2026-10-29T08:40:00Z'}}};
    return JSON.parse(JSON.stringify(value));
  }
  const context={document:{createElement:element,getElementById:get,querySelector:()=>element()},chrome:{runtime:options.demo?{}:{id:'fixture'},permissions:{contains:async()=>true,request:async()=>true}},window:{addEventListener(){}},setInterval:callback=>{interval=callback;return 1;},clearInterval(){},FlowPilotPanel:{api,notice:(message,error)=>notices.push({message,error}),refresh:async()=>{}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../extension/studio-panel.js'),'utf8'),context);
  await new Promise(resolve=>setImmediate(resolve));
  return {get,calls,notices,refresh:async()=>{await interval();},change:async(id,event='input')=>get(id).listeners[event](),click:async id=>get(id).listeners.click(),setValue:next=>{value=next;},get value(){return value;}};
}

test('renewal panel refuses unknown credits and unchecked fresh review',async()=>{
  const h=await harness();h.get('studioRenewModel').value='Nano Banana 2.1';h.get('studioRenewConsent').checked=true;
  await h.change('studioRenewConsent','change');assert.equal(h.get('studioRenewAuthorization').disabled,true);
  await h.click('studioRenewAuthorization');assert.equal(h.calls.filter(row=>row.type==='STUDIO_RENEW_AUTHORIZATION').length,0);
  h.get('studioRenewCredits').value='0';h.get('studioRenewConsent').checked=false;await h.change('studioRenewConsent','change');assert.equal(h.get('studioRenewAuthorization').disabled,true);
});

test('explicit zero-credit renewal preserves job identity and never generates',async()=>{
  const h=await harness();h.get('studioRenewModel').value='Nano Banana 2.1';h.get('studioRenewCredits').value='0';h.get('studioRenewConsent').checked=true;await h.change('studioRenewConsent','change');
  assert.equal(h.get('studioRenewAuthorization').disabled,false);await h.click('studioRenewAuthorization');
  const call=h.calls.find(row=>row.type==='STUDIO_RENEW_AUTHORIZATION');assert.equal(call.data.studioJobId,'front_existing');assert.equal(call.data.expectedCredits,0);
  for(const field of ['confirmUnused','settingsReviewed','authorizeCreditUse','rightsConfirmed','requirementsApproved'])assert.equal(call.data[field],true);
  assert.equal(h.calls.some(row=>row.type==='STUDIO_GENERATE'),false);assert.equal(h.get('studioGenerationConsent').checked,false);assert.equal(h.get('studioGenerateOnce').disabled,true);assert.equal(h.get('studioRenewConsent').checked,false);
});

test('model or credit edits clear renewal consent; ordinary refresh preserves entered review',async()=>{
  const h=await harness();h.get('studioRenewModel').value='Nano Banana 2.1';h.get('studioRenewCredits').value='0';h.get('studioRenewConsent').checked=true;
  await h.refresh();assert.equal(h.get('studioRenewModel').value,'Nano Banana 2.1');assert.equal(h.get('studioRenewConsent').checked,true);
  await h.change('studioRenewCredits');assert.equal(h.get('studioRenewConsent').checked,false);assert.equal(h.get('studioRenewAuthorization').disabled,true);
  h.get('studioRenewConsent').checked=true;await h.change('studioRenewModel');assert.equal(h.get('studioRenewConsent').checked,false);
});

test('new review or job clears generation and renewal consent',async()=>{
  const h=await harness();h.get('studioGenerationConsent').checked=true;h.get('studioRenewConsent').checked=true;h.get('studioRenewCredits').value='0';
  h.setValue({...h.value,scene:{...h.value.scene,settingsReview:{expectedCredits:0,reviewedAt:'2026-10-29T06:31:00Z'}}});await h.refresh();
  assert.equal(h.get('studioGenerationConsent').checked,false);assert.equal(h.get('studioRenewConsent').checked,false);assert.equal(h.get('studioRenewCredits').value,'');
});

test('connection restore is explicit, uses its dedicated message and starts no generation or pairing',async()=>{
  const h=await harness();h.setValue({...h.value,connected:false});await h.refresh();
  assert.equal(h.get('studioRestoreConnection').hidden,false);assert.equal(h.get('studioDisconnect').disabled,true);
  assert.match(h.get('studioBridgeStatus').textContent,/No saved Studio connection/);
  await h.click('studioRestoreConnection');assert.equal(h.calls.some(row=>row.type==='STUDIO_RESTORE_CONNECTION'),false);
  h.get('studioPairCode').value='disposable-recovery-code';h.get('studioGenerationConsent').checked=true;await h.click('studioRestoreConnection');
  assert.equal(h.calls.filter(row=>row.type==='STUDIO_RESTORE_CONNECTION').length,1);assert.equal(h.calls.find(row=>row.type==='STUDIO_RESTORE_CONNECTION').data.code,'disposable-recovery-code');
  assert.equal(h.calls.some(row=>['STUDIO_PAIR','STUDIO_GENERATE','STUDIO_RENEW_AUTHORIZATION'].includes(row.type)),false);
  assert.equal(h.get('studioPairCode').value,'');assert.equal(h.get('studioGenerationConsent').checked,false);assert.equal(h.get('studioRestoreConnection').hidden,true);
});

test('demo preview explicitly identifies itself and does not silently claim a disconnected installed panel',async()=>{
  const h=await harness({demo:true});assert.match(h.get('studioBridgeStatus').textContent,/Extension preview only/);
  for(const id of ['studioPair','studioRestoreConnection','studioRefresh'])assert.equal(h.get(id).disabled,true);
  assert.equal(h.calls.length,0);
});

test('saved-record inspection is read-only and preserves entered code and generation consent',async()=>{
  const h=await harness();assert.equal(h.calls.filter(row=>row.type==='STUDIO_LOCAL_DIAGNOSTICS').length,1);
  assert.deepEqual(JSON.parse(h.get('studioLocalRecordOutput').textContent),{connectionStored:false,savedRecordCount:0,records:[]});
  h.get('studioPairCode').value='disposable-entered-code';h.get('studioGenerationConsent').checked=true;await h.click('studioInspectLocal');
  assert.equal(h.calls.filter(row=>row.type==='STUDIO_LOCAL_DIAGNOSTICS').length,2);assert.equal(h.get('studioPairCode').value,'disposable-entered-code');assert.equal(h.get('studioGenerationConsent').checked,true);
  assert.equal(h.calls.some(row=>['STUDIO_PAIR','STUDIO_RESTORE_CONNECTION','STUDIO_RENEW_AUTHORIZATION','STUDIO_GENERATE'].includes(row.type)),false);
});

test('existing preparation continuation requires its own fresh consent and never invokes Generate',async()=>{
  const h=await harness();h.setValue({...h.value,status:'needs_review',canContinuePreparation:true});await h.refresh();
  h.get('studioGenerationConsent').checked=true;await h.change('studioGenerationConsent','change');
  assert.equal(h.get('studioContinuePreparation').disabled,true);await h.click('studioContinuePreparation');assert.equal(h.calls.some(row=>row.type==='STUDIO_CONTINUE_PREPARATION'),false);
  h.get('studioContinueConsent').checked=true;await h.change('studioContinueConsent','change');assert.equal(h.get('studioContinuePreparation').disabled,false);await h.click('studioContinuePreparation');
  const call=h.calls.find(row=>row.type==='STUDIO_CONTINUE_PREPARATION');assert.equal(call.data.studioJobId,'front_existing');assert.equal(call.data.model,'Nano Banana 2.1');assert.equal(call.data.expectedCredits,0);
  for(const field of ['settingsReviewed','authorizeCreditUse','rightsConfirmed','requirementsApproved'])assert.equal(call.data[field],true);
  assert.equal(h.calls.some(row=>['STUDIO_GENERATE','STUDIO_PAIR','STUDIO_RESTORE_CONNECTION','STUDIO_RENEW_AUTHORIZATION'].includes(row.type)),false);
  assert.equal(h.get('studioContinueConsent').checked,false);assert.equal(h.get('studioGenerationConsent').checked,false);assert.equal(h.get('studioContinuePreparation').disabled,true);
});

test('unknown continuation credit cost is never treated as zero',async()=>{
  const h=await harness();h.setValue({...h.value,canContinuePreparation:true,scene:{...h.value.scene,settingsReview:{...h.value.scene.settingsReview,expectedCredits:null}}});await h.refresh();
  h.get('studioContinueConsent').checked=true;await h.click('studioContinuePreparation');assert.equal(h.calls.some(row=>row.type==='STUDIO_CONTINUE_PREPARATION'),false);
});
