// Offline single-shot Manual Flow UI regression tests. No browser or provider calls.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const vm=require('node:vm');
const {URLSearchParams}=require('node:url');
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const clone=value=>JSON.parse(JSON.stringify(value));
const CHECKS=['action_readable','expression_readable','character_consistent','prop_geometry','historical_setting','composition','environment_relevant','scale_legible','no_unexpected_text','distinct_scene','anatomy_objects','no_logo_or_copied_art','framing_16_9','evidence_boundary'];
function fixture(){return {
  productionId:'offline_production',version:1,prepared:true,currentIndex:0,total:237,
  counts:{totalImages:235,completed:4,missing:231,rejected:1,approved:3},
  timing:{status:'estimated',duration:640.25,alignmentVerified:false,method:'text_weighted_estimate',warnings:['OFFLINE estimated test only'],audioSha256:'audio_original_hash'},
  policy:{version:'manual_identity_v1',creatorApproved:false},storyboard:{approved:false,planHash:'exact_plan_hash'},
  sceneSummaries:[{id:'scene_original',label:'Original chapter',shotCount:40},{id:'scene_next',label:'Next chapter',shotCount:197}],
  masters:[{id:'master_original',name:'Original Aru',revision:2,frontApproved:true,frontSha256:'front_identity_hash',frontUrl:'/api/visual-production/masters/master_original/assets/front'}],
  previousApprovedShot:{id:'shot_previous',revision:3,asset:{url:'/api/content/offline_production/manual-flow/shots/shot_previous/asset',sha256:'previous_original_hash'}},
  shots:[{id:'shot_original',parentSceneId:'scene_original',revision:7,position:0,spokenText:'Aru checks the stone, then notices a loose edge.',narrationStart:0,narrationEnd:3.5,duration:3.5,
    prompt:'One original 16:9 image. Aru inspects the stone. </textarea><script>OFFLINE</script>',action:'Inspect a loose stone',cameraFraming:'close-up',setting:'Original workshop',lighting:'Soft daylight',propsContinuity:'One chipped tool',visualType:'story_scene',
    referenceRequirements:[{slot:'front',required:true,label:'Approved front',url:'/api/visual-production/masters/master_original/assets/front',sha256:'front_identity_hash'}, {slot:'prop',required:false,label:'Optional tool reference',url:null}],
    asset:null,approval:{status:'pending'},notes:'Keep the tool to the right.',feedback:''}]
};}
function control(attribute,workspace,values={}){
  return {attribute,panel:workspace,dataset:{},value:'',checked:false,disabled:false,isConnected:true,...values,
    matches(selector){return selector.split(',').some(part=>part.trim()===`[${attribute}]`);},
    closest(selector){if(selector==='[data-manual-production]')return workspace;if(selector==='[data-manual-action]'&&attribute==='data-manual-action')return this;return null;}};
}
function harness(source,initial=fixture(),options={}){
  const listeners={},requests=[],toasts=[],clipboard=[],body={innerHTML:''},nodes={};let current=clone(initial);
  const workspace={dataset:{manualProduction:initial.productionId},querySelector:selector=>nodes[selector]||null};
  nodes['[data-manual-workspace-body]']=body;
  for(const key of ['prompt','notes','feedback','action','cameraFraming'])nodes[`[data-manual-field="${key}"]`]=control('data-manual-field',workspace,{value:initial.shots[0]?.[key]||''});
  for(const key of ['rights','visual-confirm','audio-rights','alignment-confirm','storyboard-confirm','plan-confirm','identity-confirm','output-confirm'])nodes[`[data-manual-${key}]`]=control(`data-manual-${key}`,workspace);
  for(const key of CHECKS)nodes[`[data-manual-shot-check="${key}"]`]=control('data-manual-shot-check',workspace);
  for(const key of ['visual','audio','coverage'])nodes[`[data-manual-output-check="${key}"]`]=control('data-manual-output-check',workspace);
  nodes['[data-manual-alignment]']=control('data-manual-alignment',workspace);
  nodes['[data-manual-jump]']=control('data-manual-jump',workspace,{value:'1'});
  nodes['[data-manual-identity-preview]']={innerHTML:''};
  const sandbox={console,URLSearchParams,escapeHTML,confirm:()=>true,
    document:{addEventListener:(type,handler)=>{(listeners[type]??=[]).push(handler);},querySelector:()=>workspace},
    navigator:{clipboard:{writeText:async text=>clipboard.push(text)}},showToast:(message,kind)=>toasts.push({message,kind}),
    api:async(route,request={})=>{
      const entry={route,method:request.method||'GET',headers:request.headers,body:typeof request.body==='string'?JSON.parse(request.body):request.body};requests.push(entry);
      if(options.api)return options.api(entry,current);
      if(entry.method==='PATCH'){current.shots[0]={...current.shots[0],...entry.body,revision:current.shots[0].revision+1};current.storyboard.planHash='updated_plan_hash';}
      if(entry.method==='GET'){
        const query=new URL(route,'http://offline.invalid').searchParams;
        if(query.has('index')){current.currentIndex=Number(query.get('index'));current.shots[0]={...current.shots[0],id:`shot_index_${current.currentIndex}`};}
      }
      return {success:true,result:clone(current)};
    }};
  vm.createContext(sandbox);vm.runInContext(source,sandbox,{filename:'dashboard/manual-shots.js'});
  sandbox.renderManualShotWorkspace({id:initial.productionId},options.canReview!==false);
  sandbox.initialDetail=clone(initial);vm.runInContext(`manualShotWorkspaces.get(${JSON.stringify(initial.productionId)}).detail=initialDetail`,sandbox);
  const state=vm.runInContext(`manualShotWorkspaces.get(${JSON.stringify(initial.productionId)})`,sandbox);
  return {sandbox,workspace,nodes,state,requests,toasts,clipboard,body,
    async click(action){const button=control('data-manual-action',workspace,{dataset:{manualAction:action}});for(const listener of listeners.click||[])await listener({target:button,preventDefault:()=>{}});return button;},
    async change(node){for(const listener of listeners.change||[])await listener({target:node});},
    control:(attribute,values)=>control(attribute,workspace,values),
    render:detail=>sandbox.renderManualShotBody(detail||initial,options.canReview!==false)};
}
async function manualShotsUITests(){
  const source=await fs.readFile(path.join(__dirname,'../../dashboard/manual-shots.js'),'utf8'),app=await fs.readFile(path.join(__dirname,'../../dashboard/app.js'),'utf8');
  const checks=[],mark=message=>checks.push(message);
  {
    const h=harness(source),html=h.render();
    assert.equal((html.match(/<article class="manual-shot-card"/g)||[]).length,1);assert.match(html,/235 planned images/);assert.match(html,/237 timeline requirements/);assert.match(html,/197 requirements/);
    assert.match(html,/Exact spoken text covered/);assert.match(html,/0\.00s → 3\.50s/);assert.match(html,/Provisional text estimates · not measured word timings/);
    assert.ok(!html.includes('<script>OFFLINE</script>'));assert.match(html,/&lt;\/textarea&gt;&lt;script&gt;OFFLINE&lt;\/script&gt;/);assert.equal(h.requests.length,0);
    mark('One current card renders from a 237-requirement storyboard with uncapped totals, exact narration, honest estimated timestamps and escaped editable text.');
  }
  {
    const detail=fixture();detail.timing={...detail.timing,status:'estimated_within_alignment',alignmentVerified:true};const h=harness(source,detail);
    assert.match(h.render(),/Real audio aligned · image cuts still estimated/);assert.ok(!h.render().includes('<strong>Verified imported alignment</strong>'));
    detail.timing.status='verified_alignment';assert.match(h.render(detail),/Verified imported alignment/);
    mark('Aligned real narration and still-estimated cuts remain visibly distinct from verified shot alignment.');
  }
  {
    const detail=fixture();detail.shots[0].asset={url:'https://example.invalid/private?token=secret',sha256:'not_allowed'};detail.shots[0].referenceRequirements[0].url='javascript:alert(1)';
    const h=harness(source,detail),html=h.render();assert.ok(!html.includes('example.invalid'));assert.ok(!html.includes('javascript:'));assert.match(html,/Reference image unavailable/);
    mark('Only existing same-origin media endpoints become preview/original links; arbitrary external or script URLs are not emitted.');
  }
  {
    const h=harness(source);await h.sandbox.loadManualShotWorkspace('offline_production');
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].method,'GET');assert.equal(h.requests[0].route,'/api/content/offline_production/manual-flow');assert.match(h.body.innerHTML,/manual-shot-card/);
    assert.ok(!source.includes('/flowpilot'));assert.ok(!source.includes('loadFlowpilot'));
    mark('Opening Manual Flow reads saved progress without preparing, changing the job, loading FlowPilot or contacting a provider.');
  }
  {
    const h=harness(source);await h.click('copy');assert.equal(h.clipboard[0],fixture().shots[0].prompt);assert.equal(h.requests.length,0);
    mark('Copy exact prompt writes only the visible editable prompt to the clipboard and performs no provider or production action.');
  }
  {
    const h=harness(source);h.state.dirty=true;h.nodes['[data-manual-field="prompt"]'].value='Changed original prompt';await h.click('next');
    assert.deepEqual(h.requests.map(x=>x.method),['PATCH','GET','POST']);assert.equal(h.requests[0].body.expectedRevision,7);assert.equal(h.requests[0].body.prompt,'Changed original prompt');assert.match(h.requests[1].route,/\?index=1$/);assert.equal(h.requests[2].body.shotId,'shot_index_1');assert.equal(h.state.detail.shots[0].revision,8);
    mark('Navigation saves the exact current shot first, accepts the returned revision, fetches only the next card and persists its stable resume ID.');
  }
  {
    const h=harness(source),file={name:'original.png',type:'image/png',offlineBytes:true};await h.change(h.control('data-manual-image',{files:[file]}));
    assert.equal(h.requests.length,0);assert.match(h.toasts[0].message,/Confirm rights/);
    h.nodes['[data-manual-rights]'].checked=true;h.state.dirty=true;await h.change(h.control('data-manual-image',{files:[file]}));
    const upload=h.requests.find(x=>x.method==='PUT');assert.equal(upload.route,'/api/content/offline_production/manual-flow/shots/shot_original/asset');assert.equal(upload.body,file);assert.equal(upload.headers['x-shot-revision'],'8');assert.equal(upload.headers['x-rights-confirmed'],'true');assert.equal(upload.headers['x-file-name'],'original.png');
    assert.ok(!h.requests.some(x=>x.route.endsWith('/review')));assert.match(h.toasts.at(-1).message,/approval remains pending/);
    mark('Import requires actual rights confirmation, binds original bytes to the exact stable shot and freshly saved revision, and never auto-approves artwork.');
  }
  {
    const h=harness(source);await h.click('approve');assert.equal(h.requests.length,0);assert.match(h.toasts[0].message,/all visual checks/);
    for(const key of CHECKS)h.nodes[`[data-manual-shot-check="${key}"]`].checked=true;
    h.nodes['[data-manual-visual-confirm]'].checked=true;h.nodes['[data-manual-rights]'].checked=true;await h.click('approve');
    const review=h.requests[0];assert.match(review.route,/shots\/shot_original\/review$/);assert.equal(review.body.expectedRevision,7);assert.equal(review.body.confirmed,true);assert.equal(review.body.rightsConfirmed,true);assert.equal(Object.keys(review.body.checks).length,14);assert.ok(Object.values(review.body.checks).every(Boolean));
    mark('Artwork acceptance remains a distinct explicit creator action bound to the current revision, all 14 personal visual checks and rights.');
  }
  {
    const h=harness(source);h.nodes['[data-manual-alignment-confirm]'].checked=true;h.nodes['[data-manual-alignment]'].value=JSON.stringify({method:'creator_audio_review',audioSha256:'wrong_file_hash',segments:[{text:'Exact spoken source.',start:0,end:2}]});await h.click('alignment');
    assert.match(h.requests[0].route,/\/alignment$/);assert.equal(h.requests[0].body.audioSha256,'audio_original_hash');assert.equal(h.requests[0].body.confirmed,true);
    mark('Imported human-reviewed alignment binds the current actual narration hash rather than accepting a stale or pasted audio identity.');
  }
  {
    const h=harness(source);h.state.dirty=true;h.nodes['[data-manual-storyboard-confirm]'].checked=true;await h.click('approve-storyboard');assert.equal(h.requests.length,0);assert.match(h.toasts[0].message,/updated storyboard hash/);
    mark('Unsaved shot edits cannot approve a stale storyboard snapshot; saving and reviewing the updated hash is explicit.');
  }
  {
    for(const action of ['identity','alignment','prepare']){
      const h=harness(source);h.state.dirty=true;h.nodes['[data-manual-field="prompt"]'].value='Unsent exact original prompt';h.nodes['[data-manual-field="notes"]'].value='Unsent creator notes';
      await h.click(action);assert.equal(h.requests.length,0);assert.equal(h.state.dirty,true);assert.equal(h.nodes['[data-manual-field="prompt"]'].value,'Unsent exact original prompt');assert.equal(h.nodes['[data-manual-field="notes"]'].value,'Unsent creator notes');assert.equal(h.body.innerHTML,'');assert.match(h.toasts[0].message,/Save current shot edits/);
    }
    mark('Identity, alignment and preparation actions refuse a reload while a shot draft is dirty, preserving unsaved prompt/notes and all current review bindings.');
  }
  {
    const detail=fixture();detail.shots[0]={...detail.shots[0],isPause:true,requiresNewImage:false,holdPrevious:true,spokenText:'',holdReason:'A deliberate reflection pause.'};const h=harness(source,detail),html=h.render();
    assert.match(html,/No new illustration required/);assert.match(html,/proposed hold, not yet bound/);assert.match(html,/Accept exact preceding image for this hold/);assert.ok(!html.includes('data-manual-image'));assert.ok(!html.includes('data-manual-action="copy"'));
    detail.previousApprovedShot=null;assert.match(h.render(detail),/preceding image must be imported and approved/);assert.match(h.render(detail),/data-manual-action="approve" disabled/);
    detail.shots[0].holdNext=true;detail.previousApprovedShot=fixture().previousApprovedShot;assert.match(h.render(detail),/Accept exact next image for this hold/);assert.match(h.render(detail),/Exact next approved image · required/);
    mark('Narration pauses are explicit reviewed holds, identify the real required adjacent candidate including opening holds and never request or generate another illustration.');
  }
  {
    const h=harness(source);h.nodes['[data-manual-identity-confirm]'].checked=true;await h.change(h.control('data-manual-master',{value:'master_original'}));
    assert.equal(h.nodes['[data-manual-identity-confirm]'].checked,false);assert.match(h.nodes['[data-manual-identity-preview]'].innerHTML,/Actual approved Original Aru front identity/);assert.match(h.nodes['[data-manual-identity-preview]'].innerHTML,/front_identity_hash/);assert.equal(h.requests.length,0);
    mark('Selecting a different identity shows its actual original front and hash while clearing prior consent, without changing Master approval.');
  }
  {
    const detail=fixture();detail.narration={url:'/api/content/offline_production/manual-flow/narration'};detail.output={url:'/api/content/offline_production/manual-flow/output'};
    const h=harness(source,detail),html=h.render();assert.match(html,/<audio controls preload="metadata"/);assert.match(html,/<video controls preload="metadata"/);assert.ok(!html.includes('autoplay'));assert.match(html,/Actual assembled output · creator review required/);assert.equal(h.requests.length,0);
    detail.narration.url='https://private.invalid/audio?token=secret';detail.output.url='javascript:alert(1)';assert.ok(!h.render(detail).includes('<audio'));assert.ok(!h.render(detail).includes('<video'));
    mark('Actual safe local narration/output URLs provide creator-operated listening/viewing without autoplay, provider calls or inferred final approval.');
  }
  {
    const detail=fixture();detail.output={url:'/api/content/offline_production/manual-flow/output',renderSha256:'exact_render_hash',planHash:'actual_render_plan_hash',narrationSha256:'actual_render_audio_hash',stale:false};
    const h=harness(source,detail);await h.click('output-review');assert.equal(h.requests.length,0);assert.match(h.toasts[0].message,/entire actual output/);
    h.nodes['[data-manual-output-confirm]'].checked=true;for(const key of ['visual','audio','coverage'])h.nodes[`[data-manual-output-check="${key}"]`].checked=true;
    await h.click('output-review');assert.equal(h.requests[0].route,'/api/content/offline_production/manual-flow/output-review');assert.deepEqual(h.requests[0].body,{confirmed:true,checks:{visual:true,audio:true,coverage:true},renderSha256:'exact_render_hash',planHash:'actual_render_plan_hash',narrationSha256:'actual_render_audio_hash'});
    assert.ok(!h.requests.some(request=>/publish|youtube/.test(request.route)));
    h.requests.length=0;h.state.detail.output.stale=true;assert.match(h.render(h.state.detail),/This output is stale/);assert.match(h.render(h.state.detail),/data-manual-action="output-review" disabled/);await h.click('output-review');assert.equal(h.requests.length,0);
    mark('Final output approval requires separate personal visual/audio/coverage checks and confirmation, binds exact render/audio/plan hashes and refuses stale output without publishing content.');
  }
  {
    const h=harness(source,fixture(),{canReview:false});await h.click('save');assert.equal(h.requests.length,0);assert.match(h.toasts[0].message,/read-only/);
    assert.match(app,/manual-flowpilot-audit/);const openStart=app.indexOf('async function openContent('),openEnd=app.indexOf('\nasync function ',openStart+10),openBody=app.slice(openStart,openEnd<0?undefined:openEnd);
    assert.ok(openStart>=0);assert.ok(!openBody.includes('await loadFlowpilot'));assert.match(openBody,/loadManualShotWorkspace\(item.id\)/);
    mark('Read-only productions cannot mutate shots, and the primary content review opens independently of optional collapsed FlowPilot history.');
  }
  return {passed:checks.length,checks,offlineOnly:true,browserUsed:false,liveGeneration:false,canonicalRecordsChanged:false};
}
if(require.main===module)manualShotsUITests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={manualShotsUITests};
