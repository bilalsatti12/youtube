// Pure offline dashboard tests. No browser, provider, real artwork or creator records are accessed.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const vm=require('node:vm');

const NOW=Date.parse('2026-10-29T00:00:00.000Z');
class FixtureDate extends Date {
  constructor(...args){super(...(args.length?args:[NOW]));}
  static now(){return NOW;}
}
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const digest=character=>character.repeat(64);
function masterFixture(){
  return {id:'character_r2_offline_fixture',revision:2,status:'proposed',characterFlowpilot:{
    readyForPreparation:true,readyForAuthorization:true,blockers:[],
    connection:{connected:true,supportedTargetKinds:['story_scene','character_reference']},
    plan:{prompt:'OFFLINE original Aru revision </textarea><script>not executable</script> & expressive brows; simple limbs.',promptSha256:digest('a'),targetSnapshotHash:digest('b'),
      source:{revision:1,approvalStatus:'revision requested <not approved>',sha256:digest('c'),size:12345,previewUrl:'/api/visual-production/masters/r1_fixture/assets/front?v=fixture'}},
    jobs:[{id:'character_job_offline_fixture',state:'prepared',contractHash:digest('d')}]
  }};
}
function control(attribute,values={}){
  return {attribute,value:'',checked:false,dataset:{},disabled:false,isConnected:true,...values,
    matches(selector){return selector.split(',').some(part=>part.trim()===`[${attribute}]`);},
    hasAttribute(name){return name===attribute;},
    closest(selector){if(selector==='[data-character-reference]')return this.panel;if(this.matches(selector))return this;return null;}};
}
function panelFixture(master){
  const panel={dataset:{characterReference:master.id,characterJob:master.characterFlowpilot.jobs[0]?.id||'',characterReady:String(master.characterFlowpilot.readyForAuthorization)},nodes:{},
    querySelector(selector){return this.nodes[selector]||null;}};
  const entries={
    'data-character-model':{value:'Nano Banana 2.1'},'data-character-credits':{value:'0'},
    'data-character-requirements':{checked:true},'data-character-settings-reviewed':{checked:true,dataset:{reviewedAt:new FixtureDate().toISOString()}},
    'data-character-credit-consent':{checked:true},'data-character-authorize':{},'data-character-prepare':{},'data-character-copy':{},'data-character-refresh':{}
  };
  for(const [attribute,values]of Object.entries(entries)){const node=control(attribute,values);node.panel=panel;panel.nodes[`[${attribute}]`]=node;}
  return panel;
}
async function harness(source,master=masterFixture(),options={}){
  const listeners={},requests=[],toasts=[],confirmations=[],clipboard=[];let renders=0;
  const sandbox={Date:FixtureDate,console,
    document:{addEventListener:(name,handler)=>{(listeners[name]??=[]).push(handler);},querySelectorAll:selector=>options.nodes?.[selector]||[]},
    $:()=>null,escapeHTML,showToast:(message,kind)=>toasts.push({message,kind}),
    api:async(route,request={})=>{requests.push({route,method:request.method||'GET',body:request.body?JSON.parse(request.body):null});return {result:options.status||{connected:true,jobs:[]}};},
    confirm:message=>{confirmations.push(message);return options.confirm!==false;},
    navigator:{clipboard:{writeText:async value=>clipboard.push(value)}},
    renderVisualStudio:async()=>{renders++;},refreshContentDialog:async()=>{},visualChecks:()=>'',
    visualStudioState:{masters:[master]},setInterval:()=>0
  };
  vm.createContext(sandbox);vm.runInContext(source,sandbox,{filename:'dashboard/flowpilot.js'});
  const panel=panelFixture(master);
  return {sandbox,panel,master,requests,toasts,confirmations,clipboard,get renders(){return renders;},
    dispatch:async(type,node)=>{for(const listener of listeners[type]||[])await listener({target:node});}};
}
const node=(h,name)=>h.panel.querySelector(`[data-character-${name}]`);
const inputTag=(markup,attribute)=>markup.match(new RegExp(`<input\\b[^>]*\\b${attribute}(?:\\s|=|>)[^>]*>`))?.[0];
const buttonTag=(markup,attribute)=>markup.match(new RegExp(`<button\\b[^>]*\\b${attribute}(?:\\s|=|>)[^>]*>`))?.[0];
function nativeDiagnosticFixture(){
  return {version:1,error:{present:true,code:'generation_monitor_timeout',message:'Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.',redacted:false},
    stage:'needs_review',lastKnownStage:'submitted',submittedAt:Date.parse('2026-10-29T09:22:09.192Z'),completedAt:null,lastEventAt:Date.parse('2026-10-29T09:42:09.276Z'),observedAt:NOW,
    submissionOutcome:'unconfirmed',resultCount:0,nativeDownloadArmed:false,downloadStatus:'not_started',receiptAvailable:false};
}
function deferred(){let resolve,reject;const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});return {promise,resolve,reject};}
function visualData(marker){
  return {marker,checklists:{master:[]},proofs:[],masters:[{id:`character_${marker}`,revision:2,status:'proposed',created_at:'2026-10-29T00:00:00.000Z',assets:{},approval:{},slots:[],
    spec:{name:`OFFLINE Aru ${marker}`,design:'Original fixture',proportions:'Fixture proportions',wardrobe:'Fixture wrap',palette:'Fixture palette',historicalVariant:'Fictional fixture'},
    lineage:{rootId:'character_parent_fixture',parentRevision:1,reason:'OFFLINE revision fixture'},
    characterFlowpilot:{plan:{targetSnapshotHash:`${marker}_source_hash`}}}]};
}
function visualRefreshHarness(source){
  const initial=visualData('original'),requests=[],responses=[];
  const target={writes:0,errorWrites:0,_html:'Unsent feedback / reviewed model / credit estimate / original_source_hash',draft:{feedback:'Keep these unsent original notes.',model:'Reviewed original model',credits:'2'},
    contains(active){return active?.inside===true;},
    get innerHTML(){return this._html;},set innerHTML(value){this._html=value;this.writes++;this.draft=null;},
    set textContent(value){this._html=value;this.errorWrites++;this.draft=null;}};
  const document={activeElement:null,addEventListener:()=>{},querySelectorAll:()=>[]};
  const sandbox={document,console,Date:FixtureDate,escapeHTML,$:selector=>selector==='#visual-production-workspace'?target:null,
    api:async route=>{
      requests.push(route);
      if(route==='/api/visual-production'){const response=responses.shift();assert.ok(response,'Each refresh must have an explicitly controlled offline response');return response.promise;}
      const masterId=decodeURIComponent(route.match(/\/masters\/([^/]+)\//)?.[1]||'');
      return {result:{plan:{targetSnapshotHash:`${masterId.replace('character_','')}_source_hash`}}};
    },
    renderCharacterReferencePanel:master=>`<aside>${escapeHTML(master.characterFlowpilot.plan.targetSnapshotHash)}</aside>`,
    renderFlowpilotQC:()=>'',showToast:()=>{},openContent:async()=>{},refreshContentDialog:async()=>{},navigator:{clipboard:{writeText:async()=>{}}},ui:{state:{intelligence:{recommendations:[]}}}
  };
  vm.createContext(sandbox);vm.runInContext(source,sandbox,{filename:'dashboard/visual-production.js'});
  sandbox.initialFixture=initial;vm.runInContext('visualStudioState=initialFixture',sandbox);
  return {sandbox,target,initial,requests,responses,
    focus:(tag,inside=true)=>{document.activeElement={inside,matches:selector=>selector.split(',').includes(tag)};},
    state:()=>vm.runInContext('visualStudioState',sandbox),
    queue:()=>{const response=deferred();responses.push(response);return response;}};
}

async function characterReferenceUITests(){
  const source=await fs.readFile(path.resolve(__dirname,'../../dashboard/flowpilot.js'),'utf8');
  const visualSource=await fs.readFile(path.resolve(__dirname,'../../dashboard/visual-production.js'),'utf8');
  const checks=[],mark=name=>checks.push(name);

  {
    const h=await harness(source),markup=h.sandbox.renderCharacterReferencePanel(h.master);
    assert.ok(markup.includes(escapeHTML(h.master.characterFlowpilot.plan.prompt)));
    assert.ok(!markup.includes('</textarea><script>not executable</script>'));
    assert.ok(markup.includes('revision requested &lt;not approved&gt;'));
    assert.match(markup,/It is not the approved r2 design/);assert.match(markup,/Actual preserved parent front/);
    assert.ok(markup.includes(digest('a'))&&markup.includes(digest('c'))&&markup.includes(digest('d')));
    assert.match(markup,/Not authorized; nothing sent to Flow/);
    const credits=inputTag(markup,'data-character-credits');assert.ok(credits);assert.match(credits,/Unknown until inspected/);assert.doesNotMatch(credits,/\bvalue\s*=/);
    assert.match(buttonTag(markup,'data-character-authorize'),/\bdisabled\b/);
    const error=masterFixture();error.characterFlowpilot={error:'<img src=x onerror=bad>'};
    assert.ok(h.sandbox.renderCharacterReferencePanel(error).includes('&lt;img src=x onerror=bad&gt;'));
    mark('Exact prompt/source labels are escaped; historical r1 stays unapproved, prepared means non-authorized, and unknown credits are not filled as zero.');
  }

  {
    const master=masterFixture(),job=master.characterFlowpilot.jobs[0];
    Object.assign(job,{state:'needs_review',lastError:'Generic native review message',nativeDiagnostic:nativeDiagnosticFixture()});
    const before=JSON.stringify(job),h=await harness(source,master),markup=h.sandbox.renderCharacterReferencePanel(master);
    assert.match(markup,/generation_monitor_timeout/);assert.match(markup,/Generation monitoring timed out/);
    assert.doesNotMatch(markup,/Generic native review message/);
    assert.match(markup,/<dt>Last known native stage<\/dt><dd>submitted<\/dd>/);
    assert.match(markup,/<dt>Native queue status<\/dt><dd>needs_review<\/dd>/);
    assert.match(markup,/Unconfirmed; a submission action does not prove acceptance or rejection/);
    assert.match(markup,/<dt>Detected result count<\/dt><dd>0<\/dd>/);
    assert.match(markup,/No receipt reported/);assert.match(markup,/No imported image recorded for this job/);
    assert.match(markup,/2026-10-29T09:22:09.192Z/);assert.match(markup,/2026-10-29T09:42:09.276Z/);
    assert.match(markup,/<dt>Native completion \(UTC\)<\/dt><dd>Not recorded<\/dd>/);
    assert.match(markup,/Save exact r1 reference for manual Flow attachment/);assert.match(markup,/Copy exact r2 front prompt/);
    const detail=h.sandbox.renderFlowpilotNativeDiagnostic(job);assert.doesNotMatch(detail,/<(?:button|input|a)\b/);
    assert.doesNotMatch(markup,/data-character-authorize/);assert.equal(JSON.stringify(job),before);assert.equal(h.requests.length,0);
    mark('Unresolved character jobs display the original native timeout, stage, UTC timestamps and zero observed results without claiming provider acceptance, receipt or import; manual reference/prompt access and job identity remain intact.');
  }

  {
    const h=await harness(source),job={id:'offline_diagnostic',state:'needs_review',lastError:'Saved & <legacy> message'};
    assert.match(h.sandbox.renderFlowpilotNativeDiagnostic(job),/Saved &amp; &lt;legacy&gt; message/);
    job.nativeDiagnostic={...nativeDiagnosticFixture(),error:{present:true,code:'<img src=x onerror=bad>',message:'<script>not executable</script> & reason',redacted:true},
      resultCount:null,nativeDownloadArmed:null,receiptAvailable:null,lastKnownStage:'<svg onload=bad>',downloadStatus:'<b>unknown</b>',rawCookie:'private browser state',signedUrl:'https://example.invalid/?token=private'};
    const markup=h.sandbox.renderFlowpilotNativeDiagnostic(job);
    for(const raw of ['<img src=x onerror=bad>','<script>not executable</script>','<svg onload=bad>','<b>unknown</b>','private browser state','https://example.invalid'])assert.ok(!markup.includes(raw));
    assert.match(markup,/&lt;script&gt;not executable&lt;\/script&gt; &amp; reason/);assert.match(markup,/Free text was redacted for privacy/);
    assert.match(markup,/<dt>Detected result count<\/dt><dd>Unknown<\/dd>/);assert.match(markup,/<dt>Download armed<\/dt><dd>Unknown<\/dd>/);
    for(const invalid of [null,undefined,-1,NaN,Number.MAX_SAFE_INTEGER,'2026-10-29T09:22:09.192Z'])assert.equal(h.sandbox.flowpilotDiagnosticTime(invalid),'Not recorded');
    assert.equal(h.sandbox.renderFlowpilotNativeDiagnostic(null),'');assert.equal(h.requests.length,0);
    mark('Diagnostic text is escaped, only the documented public fields render, redacted text is identified, and missing native evidence remains unknown rather than zero or successful.');
  }

  {
    const master=masterFixture(),job={...master.characterFlowpilot.jobs[0],state:'needs_review',nativeDiagnostic:nativeDiagnosticFixture()};
    const scene={id:'scene_diagnostic_fixture',flowMetadata:{},locked:false},item={id:'production_diagnostic_fixture',scenes:[scene],flowpilot:{jobs:[{...job,productionId:'production_diagnostic_fixture',sceneId:scene.id,contract:{prompt:'Original prompt',references:[],fields:{reconstructionNote:'Original note'}}}]}};
    const h=await harness(source),markup=h.sandbox.renderFlowpilotScene(item,scene,0);
    assert.match(markup,/generation_monitor_timeout/);assert.match(markup,/data-flowpilot-native-diagnostic/);
    assert.match(markup,/Copy \/ Upload \/ Preview \/ Approve \/ Next remain available/);
    const stateNode={textContent:''},detailNode={innerHTML:''},card={dataset:{characterJob:job.id},querySelector:selector=>({'[data-character-job-state]':stateNode,'[data-flowpilot-native-diagnostic]':detailNode}[selector]||null)};
    const sceneNodes={'[data-flowpilot-job-status]':{textContent:''},'[data-flowpilot-native-diagnostic]':{innerHTML:''},'[data-flowpilot-preview]':{hidden:false},'[data-flowpilot-authorize]':{disabled:false},'[data-flowpilot-requirements]':{disabled:false}};
    const sceneCard={dataset:{productionId:item.id,flowpilotScene:scene.id,flowpilotImported:''},querySelector:selector=>sceneNodes[selector]||null},sceneJob=item.flowpilot.jobs[0];
    const original=JSON.stringify(job),refresh=await harness(source,master,{status:{connected:true,jobs:[job,sceneJob]},nodes:{'[data-character-reference]':[card],'[data-flowpilot-scene]':[sceneCard]}});
    await refresh.sandbox.refreshFlowpilotConnection();
    assert.equal(stateNode.textContent,'needs_review');assert.match(detailNode.innerHTML,/generation_monitor_timeout/);
    assert.equal(sceneNodes['[data-flowpilot-job-status]'].textContent,'needs_review');assert.match(sceneNodes['[data-flowpilot-native-diagnostic]'].innerHTML,/generation_monitor_timeout/);
    assert.equal(sceneNodes['[data-flowpilot-preview]'].hidden,true);assert.equal(sceneNodes['[data-flowpilot-authorize]'].disabled,true);assert.equal(sceneCard.dataset.flowpilotJob,sceneJob.id);
    assert.deepEqual(refresh.requests,[{route:'/api/flowpilot/local/status',method:'GET',body:null}]);assert.equal(JSON.stringify(job),original);
    assert.equal(card.dataset.characterJob,job.id);assert.equal(refresh.renders,0);
    mark('Story-scene panels reuse the visible native details; a read-only status refresh updates the exact character job diagnostic without replacing the reviewed prompt controls, changing identity or making a mutation request.');
  }

  {
    const h=await harness(source);node(h,'requirements').checked=false;
    await h.dispatch('click',node(h,'prepare'));assert.equal(h.requests.length,0);assert.match(h.toasts.at(-1).message,/rights before preparing/);
    node(h,'requirements').checked=true;await h.dispatch('click',node(h,'prepare'));
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].route,`/api/flowpilot/local/masters/${h.master.id}/front/prepare`);
    assert.deepEqual(h.requests[0].body,{requirementsApproved:true,rightsConfirmed:true,targetSnapshotHash:digest('b'),promptSha256:digest('a'),sourceSha256:digest('c')});
    assert.equal(h.requests[0].method,'POST');assert.equal(h.confirmations.length,0);assert.equal(h.renders,1);
    assert.doesNotMatch(JSON.stringify(h.requests),/confirmCredits|settingsReview|authorization|productionId|sceneId/);
    mark('Non-spending preparation requires rights review and sends the exact target snapshot, prompt hash and parent hash without credit authorization or fake scene identity.');
  }

  {
    const cases=[
      h=>{node(h,'model').value='   ';},h=>{node(h,'credits').value='';},h=>{node(h,'credits').value='unknown';},h=>{node(h,'credits').value='Infinity';},h=>{node(h,'credits').value='-1';},
      h=>{node(h,'requirements').checked=false;},h=>{node(h,'settings-reviewed').checked=false;},h=>{node(h,'credit-consent').checked=false;},
      h=>{h.panel.dataset.characterReady='false';},h=>{delete node(h,'settings-reviewed').dataset.reviewedAt;},
      h=>{node(h,'settings-reviewed').dataset.reviewedAt='not a timestamp';},
      h=>{node(h,'settings-reviewed').dataset.reviewedAt=new FixtureDate(NOW-15*60000-1).toISOString();},
      h=>{node(h,'settings-reviewed').dataset.reviewedAt=new FixtureDate(NOW+60001).toISOString();}
    ];
    for(const invalidate of cases){
      const h=await harness(source);invalidate(h);assert.equal(h.sandbox.characterAuthorizationReady(h.panel),false);
      await h.dispatch('click',node(h,'authorize'));assert.equal(h.requests.length,0);assert.equal(h.confirmations.length,0);assert.equal(node(h,'authorize').disabled,true);
    }
    mark('Missing model, unknown/invalid credits, absent rights/settings/specific consent, unsupported readiness and missing or stale settings timestamps cannot reach authorization API.');
  }

  {
    const declined=await harness(source,masterFixture(),{confirm:false});await declined.dispatch('click',node(declined,'authorize'));
    assert.equal(declined.requests.length,0);assert.equal(declined.renders,0);
    const h=await harness(source);node(h,'model').value='  Nano Banana 2.1  ';node(h,'credits').value='1.5';
    assert.equal(h.sandbox.characterAuthorizationReady(h.panel),true);await h.dispatch('click',node(h,'authorize'));
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].route,'/api/flowpilot/local/jobs/character_job_offline_fixture/authorize');
    assert.deepEqual(h.requests[0].body,{confirmCredits:true,requirementsApproved:true,rightsConfirmed:true,settingsReview:{model:'Nano Banana 2.1',expectedCredits:1.5,confirmed:true,reviewedAt:new FixtureDate().toISOString()}});
    assert.match(h.confirmations[0],/character_job_offline_fixture.*r2 front.*Nano Banana 2\.1.*16:9.*x1.*1\.5 credits/);
    assert.equal(h.renders,1);assert.ok(!JSON.stringify(h.requests).includes('flow.google.com'));
    mark('Authorization requires a final specific-job confirmation and sends the reviewed model, explicit estimate and timestamp only to that prepared Studio job.');
  }

  {
    for(const edited of ['model','credits']){
      const h=await harness(source);assert.equal(h.sandbox.characterAuthorizationReady(h.panel),true);
      node(h,edited).value=edited==='model'?'A newly selected model':'2';await h.dispatch('input',node(h,edited));
      assert.equal(node(h,'settings-reviewed').checked,false);assert.equal(node(h,'credit-consent').checked,false);
      assert.equal(node(h,'settings-reviewed').dataset.reviewedAt,undefined);assert.equal(node(h,'authorize').disabled,true);
      await h.dispatch('click',node(h,'authorize'));assert.equal(h.requests.length,0);
      node(h,'settings-reviewed').checked=true;await h.dispatch('change',node(h,'settings-reviewed'));
      assert.equal(node(h,'settings-reviewed').dataset.reviewedAt,new FixtureDate().toISOString());assert.equal(node(h,'authorize').disabled,true);
      node(h,'credit-consent').checked=true;await h.dispatch('change',node(h,'credit-consent'));assert.equal(node(h,'authorize').disabled,false);
    }
    mark('Editing either model or cost invalidates both settings review and credit consent; a new settings check alone cannot restore authorization.');
  }

  {
    for(const connection of [{connected:false,supportedTargetKinds:['story_scene','character_reference']},{connected:true,supportedTargetKinds:['story_scene']}]){
      const master=masterFixture();master.characterFlowpilot.connection=connection;master.characterFlowpilot.readyForAuthorization=false;
      const h=await harness(source,master),markup=h.sandbox.renderCharacterReferencePanel(master);
      assert.match(markup,/data-character-ready="false"/);assert.match(buttonTag(markup,'data-character-authorize'),/\bdisabled\b/);
      assert.match(markup,connection.connected?/updated extension reload and refresh required/:/Extension heartbeat not current/);
      assert.equal(h.sandbox.characterAuthorizationReady(h.panel),false);await h.dispatch('click',node(h,'authorize'));assert.equal(h.requests.length,0);
    }
    const noJob=masterFixture();noJob.characterFlowpilot.jobs=[];const h=await harness(source,noJob);
    assert.equal(buttonTag(h.sandbox.renderCharacterReferencePanel(noJob),'data-character-authorize'),undefined);
    mark('Disconnected or older unsupported extension readiness cannot authorize; a target without a prepared job has no live-authorization control.');
  }

  {
    const h=await harness(source);await h.dispatch('click',node(h,'copy'));
    assert.deepEqual(h.clipboard,[h.master.characterFlowpilot.plan.prompt]);assert.equal(h.requests.length,0);assert.equal(h.confirmations.length,0);assert.equal(h.renders,0);
    assert.match(h.toasts[0].message,/no generation authorized/);
    mark('Copying the exact literal prompt preserves text and remains local and non-spending.');
  }

  {
    const h=await harness(source),scene={id:'scene_offline_fixture',position:0,revision:1,label:'Original story action',locked:true,flowMetadata:{visualType:'story_scene',sceneApproved:true}},item={id:'production_offline_fixture',scenes:[scene],flowpilot:{connected:true}};
    const markup=h.sandbox.renderFlowpilotScene(item,scene,0);
    assert.match(markup,/data-production-id="production_offline_fixture"/);assert.match(markup,/data-flowpilot-scene="scene_offline_fixture"/);
    assert.match(buttonTag(markup,'data-flowpilot-prepare'),/\bdisabled\b/);assert.match(buttonTag(markup,'data-flowpilot-authorize'),/\bdisabled\b/);
    assert.doesNotMatch(markup,/data-character-(?:prepare|authorize)/);assert.match(markup,/Copy \/ Upload \/ Preview \/ Approve \/ Next remain available/);
    assert.match(h.sandbox.renderFlowpilotPanel(item),/Check first scene readiness/);
    assert.equal(h.requests.length,0);
    mark('Canonical scene identity, protected-art controls and Manual Flow fallback remain separate from character-reference preparation.');
  }

  {
    const h=visualRefreshHarness(visualSource),markup=h.target.innerHTML,draft=h.target.draft;
    for(const tag of ['input','textarea','select','button','summary','a']){
      h.focus(tag);await h.sandbox.renderVisualStudio();
      assert.equal(h.requests.length,0);assert.equal(h.target.innerHTML,markup);assert.equal(h.target.draft,draft);
      assert.equal(h.state(),h.initial);assert.equal(h.state().masters[0].characterFlowpilot.plan.targetSnapshotHash,'original_source_hash');
    }
    h.focus('div');assert.equal(h.sandbox.visualStudioHasActiveControl(h.target),false);
    h.focus('input',false);assert.equal(h.sandbox.visualStudioHasActiveControl(h.target),false);
    assert.equal(h.target.writes,0);assert.equal(h.target.errorWrites,0);
    mark('Automatic dashboard refresh preserves focused feedback, model, credit, selection and comparison controls together with their original displayed source bindings.');
  }

  {
    for(const fail of [false,true]){
      const h=visualRefreshHarness(visualSource),response=h.queue(),markup=h.target.innerHTML,draft=h.target.draft;
      const refresh=h.sandbox.renderVisualStudio();assert.equal(h.requests[0],'/api/visual-production');
      h.focus('textarea');
      if(fail)response.reject(new Error('OFFLINE delayed refresh error'));else response.resolve({result:visualData('later')});
      await refresh;
      assert.equal(h.target.innerHTML,markup);assert.equal(h.target.draft,draft);assert.equal(h.target.writes,0);assert.equal(h.target.errorWrites,0);
      assert.equal(h.state(),h.initial);assert.equal(h.state().masters[0].characterFlowpilot.plan.targetSnapshotHash,'original_source_hash');
    }
    mark('Focus arriving during an awaited refresh prevents both successful data and network-error responses from replacing edited controls or changing displayed review bindings.');
  }

  {
    for(const staleFailure of [false,true]){
      const h=visualRefreshHarness(visualSource),oldResponse=h.queue(),newResponse=h.queue();
      const oldRefresh=h.sandbox.renderVisualStudio();h.focus('input');
      const forcedRefresh=h.sandbox.renderVisualStudio(true);
      assert.equal(h.target.writes,0);assert.equal(h.state(),h.initial);
      const newest=visualData('newest');newResponse.resolve({result:newest});await forcedRefresh;
      assert.equal(h.state(),newest);assert.equal(h.target.writes,1);assert.match(h.target.innerHTML,/newest_source_hash/);
      assert.equal(h.state().masters[0].characterFlowpilot.plan.targetSnapshotHash,'newest_source_hash');
      const committedMarkup=h.target.innerHTML;
      if(staleFailure)oldResponse.reject(new Error('OFFLINE older failed refresh'));else oldResponse.resolve({result:visualData('older')});
      await oldRefresh;
      assert.equal(h.state(),newest);assert.equal(h.target.innerHTML,committedMarkup);assert.equal(h.target.writes,1);assert.equal(h.target.errorWrites,0);
    }
    mark('Explicit forced refresh commits fresh markup and matching source state; an older in-flight success or failure cannot revert or erase that newer review.');
  }
  return {passed:checks.length,checks,offlineOnly:true,browserUsed:false,liveGeneration:false,canonicalRecordsChanged:false};
}
if(require.main===module)characterReferenceUITests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={characterReferenceUITests};
