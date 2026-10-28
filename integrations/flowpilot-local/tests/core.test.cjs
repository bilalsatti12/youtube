const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../extension/lib/core.js');
const A=require('../extension/lib/agent.js');

test('real Flow label shapes preserve adjacent asset/menu spans and omit icon text',()=>{
  const text=value=>({nodeType:3,textContent:value});
  const el=(tag,attrs={},children=[])=>({nodeType:1,tagName:tag.toUpperCase(),getAttribute:key=>attrs[key]??null,childNodes:children});
  const option=el('button',{role:'option'},[el('span',{},[text('avatar.png')]),el('span',{},[text('Image')])]);
  const menu=el('button',{role:'menuitem'},[el('span',{},[text('720p')]),el('span',{},[text('Original size')])]);
  const radio=el('button',{role:'radio'},[el('mat-icon',{},[text('crop_16_9')]),el('span',{},[text('16:9')])]);
  assert.equal(C.domLabel(option),'avatar.png Image');assert.equal(C.domLabel(menu),'720p Original size');assert.equal(C.domLabel(radio),'16:9');
  assert.equal(C.domLabel(el('button',{'aria-label':'Select model family'},[text('Veo 3.1 - Lite')])),'Select model family');
});

test('only HTTPS Flow origins and project identities are accepted',()=>{
  assert.equal(C.projectID('https://flow.google.com/project/abc/media/xyz'),'abc');
  assert.equal(C.projectID('https://labs.google/fx/tools/flow/project/legacy'),'legacy');
  for(const url of ['https://flow.google.com.evil.example/project/abc','http://flow.google.com/project/abc','javascript:alert(1)','https://labs.google/other/project/abc'])assert.equal(C.flowURL(url),false);
  assert.equal(C.sameProject('https://flow.google.com/project/abc','https://flow.google.com/project/abc/media/xyz'),true);
  assert.equal(C.sameProject('https://flow.google.com/project/abc','https://flow.google.com/project/abcd'),false);
});
test('CSV preserves quoted commas, escaped quotes, CRLF and multiline prompts',()=>{
  const rows=C.parseImport('title,prompt,outputs\r\n"Opening, scene","He says ""hello"".\nA new line.",2\r\n','csv');
  assert.equal(rows.length,1);assert.equal(rows[0].title,'Opening, scene');assert.equal(rows[0].prompt,'He says "hello".\nA new line.');assert.equal(rows[0].outputs,2);
  assert.throws(()=>C.parseCSV('title,prompt\nA,"unterminated'),/unclosed/);
});
test('TXT import keeps paragraphs together and separates on ---',()=>{
  const rows=C.parseImport('The opening.\nCamera moves.\n---\nThe ending.','txt');assert.equal(rows.length,2);assert.match(rows[0].prompt,/Camera/);
});
test('four different image prompts become four x1 jobs in either creation mode',()=>{
  for(const flowAgent of [false,true]){
    const rows=C.imageBatch('Teapot.\nWarm sunlight.\n---\nPerfume.\n---\nSneakers.\n---\nReading corner.',{flowAgent,model:'Nano Banana 2.1'});
    assert.equal(rows.length,4);assert.equal(new Set(rows.map(j=>j.prompt)).size,4);
    assert.ok(rows.every(j=>j.mode==='Image'&&j.outputs===1&&j.flowAgent===flowAgent&&j.ratio==='1:1'));
    assert.equal(rows[0].title,flowAgent?'Agent_01':'Normal_01');assert.equal(rows[0].mediaName,'{title}');
  }
});
test('a distinct-prompt batch rejects duplicate or empty prompts without adding work',()=>{
  assert.throws(()=>C.imageBatch(' A red teapot. \n---\na red   teapot.'),/repeated prompt/);
  assert.throws(()=>C.imageBatch(' \n---\n '),/at least one/);
  assert.throws(()=>C.imageBatch('A'.repeat(20001)),/20,000/);
});
test('a new stable media ID is fresh even when Flow reuses an old title',()=>{
  const old={key:'Same::a',mediaId:'old',label:'Same',type:'image',ready:true};
  const fresh={...old,key:'Same::b',mediaId:'new'};
  assert.deepEqual(C.freshResults([old],[old,fresh]),[fresh]);
});
test('job validation rejects unsupported outputs, oversized prompts and too many frames',()=>{
  assert.throws(()=>C.validateJob({prompt:'x',outputs:0.5}),/Outputs/);
  assert.throws(()=>C.validateJob({prompt:'x',outputs:0}),/Outputs/);
  assert.throws(()=>C.validateJob({prompt:'x'.repeat(20001)}),/20,000/);
  assert.throws(()=>C.validateJob({prompt:'x',videoType:'Frames',references:['a'],assetIds:['b','c']}),/at most/);
  assert.throws(()=>C.validateSteps([{op:'key',value:'Enter'}]),/queue/);
});
test('result matching rejects old titles even after a thumbnail URL rotates',()=>{
  const old={key:'old::url1',label:'Old scene',mediaId:'a',ready:true,type:'video'};
  const cards=[{...old,key:'old::url2'},{key:'new',label:'New scene',mediaId:'b',ready:true,type:'video'}];
  assert.deepEqual(C.freshResults([old],cards).map(x=>x.key),['new']);
});
test('multi-output jobs wait for every result and two stable observations',()=>{
  const job={baseline:[],outputs:2,mode:'Video'},a={key:'a',label:'a',type:'video',ready:true},b={...a,key:'b',label:'b'};
  assert.equal(C.completionDecision(job,{cards:[a]}).kind,'wait');
  const settling=C.completionDecision(job,{cards:[a,b]});assert.equal(settling.kind,'settling');
  job.stableSignature=settling.signature;assert.equal(C.completionDecision(job,{cards:[b,a]}).kind,'complete');
  assert.equal(C.completionDecision(job,{cards:[a,b],busy:true}).kind,'wait');
});
test('extra output and policy errors require review',()=>{
  const job={baseline:[],outputs:1,mode:'Video'},cards=['a','b'].map(key=>({key,label:key,type:'video',ready:true}));
  assert.equal(C.completionDecision(job,{cards}).kind,'review');
  assert.equal(C.completionDecision(job,{cards:[],blocker:'Not enough credits'}).kind,'review');
});
test('native Flow Agent waits 20 seconds after the result set stabilizes',()=>{
  const card={key:'a',label:'a',type:'video',ready:true};
  const job={flowAgent:true,baseline:[],outputs:1,mode:'Video',stableSignature:'a',stableSince:Date.now()};
  assert.equal(C.completionDecision(job,{cards:[card]}).kind,'settling');job.stableSince-=21000;
  assert.equal(C.completionDecision(job,{cards:[card]}).kind,'complete');
});
test('native Agent must return the requested count and pauses on extra images',()=>{
  const card={key:'a',label:'a',mediaId:'a',type:'image',ready:true},job={flowAgent:true,baseline:[],outputs:2,mode:'Image'};
  assert.equal(C.completionDecision(job,{cards:[card]}).kind,'wait');
  assert.equal(C.completionDecision({...job,outputs:1},{cards:[card,{...card,key:'b',label:'b',mediaId:'b'}]}).kind,'review');
});
test('native paid-generation approval is reported immediately rather than timing out',()=>{
  const decision=C.completionDecision({flowAgent:true,mode:'Video',outputs:1,baseline:[]},{cards:[],agentApproval:{pending:true,credits:10}});assert.equal(decision.kind,'review');assert.match(decision.reason,/10 credits/);assert.match(decision.reason,/Monitor existing/);
});
test('the local agent project-download command is a download action without a generation prompt',()=>{
  const plan=A.localPlan('download project');assert.equal(plan.steps.length,1);assert.equal(plan.steps[0].op,'download_project');assert.equal(plan.steps[0].job,undefined);
});
test('crash recovery never replays uncertain submission or preparation',()=>{
  const s=C.initialState();s.mode='running';s.bound={tabId:1};s.jobs=['committing','preparing','submitted'].map(status=>({id:status,status}));
  const r=C.recover(s,true);assert.equal(r.bound,null);assert.equal(r.mode,'paused');assert.deepEqual(r.jobs.map(j=>j.status),['needs_review','needs_review','submitted']);assert.equal(s.mode,'running');
});
test('native download correlation ignores unrelated origins, old files and ambiguous origin-only refs',()=>{
  const now=Date.now(),arm={armedAt:now,singleFlowTab:false},bound={url:'https://flow.google.com/project/abc'};
  const d={startTime:new Date(now).toISOString(),mime:'video/mp4',referrer:bound.url};
  assert.equal(C.matchNativeDownload(d,arm,bound,now),true);
  assert.equal(C.matchNativeDownload({...d,referrer:'https://evil.example/'},arm,bound,now),false);
  assert.equal(C.matchNativeDownload({...d,referrer:'https://flow.google.com/'},arm,bound,now),false);
  assert.equal(C.matchNativeDownload({...d,referrer:'https://flow.google.com/'},{...arm,singleFlowTab:true},bound,now),true);
  assert.equal(C.matchNativeDownload({...d,startTime:new Date(now-3000).toISOString()},arm,bound,now),false);
  assert.equal(C.matchNativeDownload(d,arm,bound,now+31000),false);
});
test('image original download selection follows the actual current menu and never chooses an upscale',()=>{
  const choices=[{label:'2K Original size',disabled:false},{label:'4K Upscaled',disabled:false}];assert.equal(C.downloadChoice(choices,'Image',C.DEFAULT_SETTINGS).label,'2K Original size');
  assert.throws(()=>C.downloadChoice([{label:'4K Upscaled',disabled:false}],'Image',C.DEFAULT_SETTINGS),/unavailable/);
  assert.equal(C.downloadChoice([{label:'720p Original size',disabled:false}],'Video',C.DEFAULT_SETTINGS).label,'720p Original size');
});
test('project ZIP correlation accepts ZIP files only for the project export and tolerates preparation time',()=>{
  const now=Date.now(),bound={url:'https://flow.google.com/project/abc'},arm={kind:'project',armedAt:now,timeoutMs:120000},item={startTime:new Date(now+40000).toISOString(),mime:'application/zip',referrer:bound.url};
  assert.equal(C.matchNativeDownload(item,arm,bound,now+45000),true);assert.equal(C.matchNativeDownload(item,{...arm,kind:'media'},bound,now+45000),false);
  assert.equal(C.matchNativeDownload({...item,referrer:'https://other.example/'},arm,bound,now+45000),false);
  assert.equal(C.downloadExtension(item),'zip');assert.equal(C.downloadPath(C.validateJob({prompt:'Export',downloadName:'My-project.zip'}),C.DEFAULT_SETTINGS,0,0,'zip'),'FlowPilot/My-project.zip');
});
test('native Agent instruction values are validated without losing explicit inactive state',()=>{
  assert.deepEqual(C.validateInstruction({title:' Rule ',description:' Keep identity. ',active:false}),{oldTitle:'',title:'Rule',description:'Keep identity.',active:false});
  assert.throws(()=>C.validateInstruction({title:'',description:'x'}),/title/);assert.throws(()=>C.validateInstruction({title:'Rule',description:''}),/description/);
});
test('Windows filenames are contained and device names are escaped',()=>{
  assert.equal(C.filename('CON',1),'FlowPilot/001-_CON.mp4');
  assert.equal(C.filename('../../a:<b>|?',2).includes('../'),false);
  assert.match(C.filename('Opening',2,'png'),/^FlowPilot\/002-Opening\.png$/);
});
test('exports omit browser binding and media URLs or private download paths',()=>{
  const s=C.initialState();s.bound={tabId:12,url:'private'};const j=C.validateJob({prompt:'x'});j.results=[{key:'signedUrl?Signature=SECRET',src:'secret',label:'result',type:'video',savedFilename:'result.mp4'}];s.jobs.push(j);
  const out=JSON.stringify(C.exportPlan(s));assert.doesNotMatch(out,/SECRET|"src"|"bound"|"key"/);assert.match(out,/result.mp4/);
});
test('local agent extracts a complete generation plan with a reference',()=>{
  const p=A.localPlan('Set Video, Ingredients, 9:16, outputs 2\nModel: Veo 3.1 - Lite\nReference: avatar.png\nTitle: Intro\nPrompt: A person speaks to camera.\nGenerate and download');
  assert.equal(p.steps.length,1);assert.equal(p.steps[0].op,'generate');const j=p.steps[0].job;
  assert.equal(j.ratio,'9:16');assert.equal(j.outputs,2);assert.equal(j.model,'Veo 3.1 - Lite');assert.deepEqual(j.references,['avatar.png']);assert.equal(j.prompt,'A person speaks to camera.');
});
test('local agent explicit control commands and native Flow Agent are distinct',()=>{
  assert.equal(A.localPlan('click "Settings trigger"\nkey Escape').steps[0].label,'Settings trigger');
  assert.equal(A.localPlan('native Flow Agent\nPrompt: Make two variations.').steps[0].job.flowAgent,true);
  assert.throws(()=>A.localPlan('do absolutely everything'),/Local mode/);
});
test('AI planner cannot invent CSS selectors instead of current control IDs',()=>{
  assert.throws(()=>A.validateAIAction({op:'click',selector:'#whatever'}),/control/);
  assert.throws(()=>A.validateAIAction({op:'eval',code:'bad'}),/unsupported/);
  assert.equal(A.validateAIAction({op:'click',controlId:'c1'}).controlId,'c1');
});
