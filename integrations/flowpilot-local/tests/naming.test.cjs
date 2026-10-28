const {test}=require('node:test'),assert=require('node:assert/strict'),C=require('../extension/lib/core.js');
test('explicit download names replace the naming template and preserve actual media format',()=>{
  const j=C.validateJob({prompt:'x',title:'Scene',downloadName:'my-intro.mp4'});
  assert.equal(C.downloadPath(j,C.DEFAULT_SETTINGS,4,0,'mp4'),'FlowPilot/my-intro.mp4');
  assert.equal(C.downloadPath(j,C.DEFAULT_SETTINGS,4,0,'webm'),'FlowPilot/my-intro.webm');
});
test('multiple outputs and native Agent outputs receive distinct requested names',()=>{
  const j=C.validateJob({prompt:'x',mediaName:'My scene',downloadName:'intro',outputs:2});
  assert.equal(C.mediaTitle(j,0,0),'My scene-01');assert.equal(C.mediaTitle(j,0,1),'My scene-02');
  assert.equal(C.downloadPath(j,C.DEFAULT_SETTINGS,0,1,'mp4'),'FlowPilot/intro-02.mp4');
  j.outputs=1;j.actualOutputCount=3;assert.equal(C.mediaTitle(j,0,2),'My scene-03');
});
test('naming templates reject unknown tokens and unsafe directories before use',()=>{
  assert.throws(()=>C.validateJob({prompt:'x',downloadName:'{secret}'}),/Unknown filename token/);
  assert.throws(()=>C.downloadPath(C.validateJob({prompt:'x'}),{downloadFolder:'../Desktop'},0,0),/relative download folder/);
  assert.equal(C.downloadPath(C.validateJob({prompt:'x',title:'CON'}),{downloadFolder:'',filenameTemplate:'{title}'},0,0),'_CON.mp4');
});
test('saved filename verification checks directories and tolerates Chrome duplicate suffixes',()=>{
  assert.equal(C.filenameOutcome('FlowPilot/intro.mp4','C:\\Users\\me\\Downloads\\FlowPilot\\intro.mp4'),'exact');
  assert.equal(C.filenameOutcome('FlowPilot/intro.mp4','/Downloads/FlowPilot/intro (2).mp4'),'uniquified');
  assert.equal(C.filenameOutcome('FlowPilot/intro.mp4','/Downloads/other/intro.mp4'),'mismatch');
});
test('DOM-observed download URLs correlate a file without exposing or guessing a referrer',()=>{
  const now=Date.now(),arm={armedAt:now,observedUrls:['blob:https://flow.google.com/known']},bound={url:'https://flow.google.com/project/abc'};
  const item={startTime:new Date(now).toISOString(),mime:'video/mp4',url:arm.observedUrls[0],referrer:''};
  assert.equal(C.matchNativeDownload(item,arm,bound,now),true);assert.equal(C.matchNativeDownload({...item,url:'blob:https://flow.google.com/other'},arm,bound,now),false);
});
test('media identity survives title changes and never falls back to a matching title alone',()=>{
  const original={key:'old::src',label:'Old',mediaId:'image-123',src:'src'},renamed={...original,key:'new::src',label:'New'};
  assert.equal(C.resolveMedia([renamed],original),renamed);
  assert.throws(()=>C.resolveMedia([{key:'other',label:'Old',mediaId:'other',src:'other'}],original),/identity changed/);
});
test('extended local commands carry resolution, duration, media names and file names',()=>{
  const A=require('../extension/lib/agent.js');const p=A.localPlan('Set Video, 16:9\nModel: Omni 1.1 Flash\nResolution: 720p\nDuration: 10s\nMedia name: Intro\nFile name: intro.mp4\nPrompt: An introduction.');
  assert.equal(p.steps[0].job.resolution,'720p');assert.equal(p.steps[0].job.duration,'10s');assert.equal(p.steps[0].job.mediaName,'Intro');assert.equal(p.steps[0].job.downloadName,'intro.mp4');
  assert.deepEqual(A.localPlan('rename "old" to "new"').steps,[{op:'rename_media',label:'old',newName:'new'}]);
});
