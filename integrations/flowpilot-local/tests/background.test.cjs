/* global structuredClone, TextEncoder, Blob */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../extension/lib/core.js');
const root=path.join(__dirname,'../extension');
async function harness(options={}) {
  const listeners=[];let storage={flowpilot:options.saved&&structuredClone(options.saved),...structuredClone(options.studioStorage||{})},submissions=0,downloads=0,renames=0,preparations=0,tabURL='https://flow.google.com/project/test-project',studioPoll=options.studioPoll;
  const page={prompt:options.pagePrompt||'',cards:[{key:'old',label:'Old clip',type:'video',ready:true}],busy:false,blocker:null};
  const records=[],submittedJobs=[],preparedJobs=[];let downloadItems=[],releasePrepare,clock=Date.now();
  class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  const prepareEntered=new Promise(resolve=>releasePrepare={entered:resolve});
  const event=()=>({addListener:()=>{}});
  const chrome={
    runtime:{id:'test-extension',onMessage:{addListener:fn=>listeners.push(fn)},onStartup:event(),getPlatformInfo:async()=>({os:'win'})},
    storage:{local:{get:async()=>structuredClone(storage),set:async value=>Object.assign(storage,structuredClone(value))},session:{get:async()=>({}),set:async()=>{}}},
    alarms:{create:async()=>{},onAlarm:event()},sidePanel:{setPanelBehavior:async()=>{}},permissions:{contains:async()=>false},scripting:{executeScript:async()=>{records.push('inject');}},
    tabs:{get:async id=>({id,url:tabURL,title:'Test project'}),query:async()=>[{id:1,url:tabURL}],sendMessage:async(id,msg)=>{
      const cmd=msg.command;records.push(cmd);
      switch(cmd){
        case 'PING':return {ok:true,data:{url:tabURL}};
        case 'RESET_INTERRUPT':case 'INTERRUPT':return {ok:true,data:{}};
        case 'OBSERVE':return {ok:true,data:structuredClone({...page,url:tabURL,title:'Test project',promptFound:page.promptFound??true,generateFound:true})};
        case 'PREPARE':preparations++;preparedJobs.push({prompt:msg.job.prompt,previousPrompt:msg.previousPrompt});if(options.gatePrepare){releasePrepare.entered();await new Promise(resolve=>releasePrepare.release=resolve);}page.prompt=msg.job.prompt;return {ok:true,data:{}};
        case 'SUBMIT':submissions++;submittedJobs.push(structuredClone(msg.job));page.prompt=options.retainPrompt?msg.job.prompt:'';page.cards.push({key:'new-'+submissions,label:'New clip '+submissions,type:msg.job.mode.toLowerCase(),mediaId:'media-'+submissions,src:'src-'+submissions,ready:true});if(options.nativeThinking){page.promptFound=false;page.busy=true;}if(options.lostSubmitAck)throw Error('connection lost after side effect');return {ok:true,data:{clicked:true}};
        case 'RENAME_RESULT':{renames++;const item=C.resolveMedia(page.cards,msg.result);item.label=msg.newName;item.key=msg.newName+'::'+item.src;if(options.lostRenameAck)throw Error('lost rename ack');return {ok:true,data:{verified:true,result:structuredClone(item),newName:msg.newName}};}
        case 'BACK':return {ok:true,data:{}};
        case 'OPEN_RESULT':return {ok:true,data:{}};
        case 'DOWNLOAD_MENU':return {ok:true,data:options.imageDownload?{direct:true,choices:[]}:{choices:options.originalImageMenu?[{label:'1K Original size',disabled:false},{label:'2K Upscaled',disabled:false}]:[{label:'720p Original size',disabled:false}]}};
        case 'DOWNLOAD_CLICK':downloads++;downloadItems.push({id:downloads,startTime:new Date().toISOString(),referrer:tabURL,mime:'video/mp4',state:'complete',filename:'C:\\Downloads\\clip.mp4'});if(options.lostDownloadAck)throw Error('lost download ack');return {ok:true,data:{clicked:true}};
        case 'PROJECT_DOWNLOAD_PREPARE':return {ok:true,data:{items:3,description:'3 items in Test project will be downloaded in a ZIP file.'}};
        case 'PROJECT_DOWNLOAD_CLICK':downloads++;downloadItems.push({id:downloads,startTime:new Date().toISOString(),referrer:tabURL,mime:'application/zip',state:'complete',filename:'C:\\Downloads\\FlowPilot\\Test-project.zip'});if(options.lostProjectAck)throw Error('lost project download acknowledgement');return {ok:true,data:{clicked:true}};
        case 'AGENT_SNAPSHOT':return {ok:true,data:{title:'Test',controls:[{id:'c1',label:'Settings trigger'}]}};
        default:return {ok:true,data:{}};
      }
    }},
    downloads:{search:async query=>query.id?downloadItems.filter(d=>d.id===query.id):downloadItems,onDeterminingFilename:event()}
  };
  const context=vm.createContext({chrome,console,URL,Date:options.fakeClock?Clock:Date,Math,Set,Map,Promise,structuredClone,crypto:crypto.webcrypto,setTimeout,clearTimeout,AbortSignal,TextEncoder,Blob,fetch:async url=>{if(studioPoll&&url==='http://127.0.0.1:3457/api/flowpilot/bridge/poll')return new Response(JSON.stringify({success:true,result:studioPoll}),{status:200,headers:{'Content-Type':'application/json'}});throw Error('Unexpected network call in offline regression');}});
  context.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file}));
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),context,{filename:'background.js'});
  const ask=(type,data={},sender={id:'test-extension'})=>new Promise((resolve,reject)=>{
    for(const listener of listeners)listener({type,...data},sender,r=>r.ok?resolve(r.data):reject(Error(r.error)));
  });
  const snapshot=()=>ask('GET_STATE');
  async function ticks(n=1){for(let i=0;i<n;i++){await ask('TICK');await snapshot();}}
  await snapshot();
  return {ask,snapshot,ticks,page,records,submittedJobs,preparedJobs,advance:ms=>clock+=ms,prepareEntered,release:()=>releasePrepare.release(),get submissions(){return submissions;},get downloads(){return downloads;},get renames(){return renames;},get preparations(){return preparations;},setURL:url=>tabURL=url,setStudioPoll:value=>studioPoll=value};
}
async function begin(h){await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A new cinematic scene.',title:'Opening'}]});await h.ask('START');await h.snapshot();}
test('queue integration generates once, waits for stable output and downloads once',async()=>{
  const h=await harness();await begin(h);await h.ticks(14);const s=await h.snapshot();
  assert.equal(h.submissions,1);assert.equal(h.downloads,1);assert.equal(s.jobs[0].status,'complete');assert.equal(s.jobs[0].results[0].savedFilename,'clip.mp4');assert.equal(s.mode,'idle');
});
test('direct image download controls do not require a video resolution menu',async()=>{
  const h=await harness({imageDownload:true});await begin(h);await h.ticks(14);assert.equal((await h.snapshot()).jobs[0].status,'complete');assert.equal(h.downloads,1);
});
test('lost acknowledgement after Generate pauses without replaying or reinjecting',async()=>{
  const h=await harness({lostSubmitAck:true});await begin(h);await h.ticks(12);const s=await h.snapshot();assert.equal(h.submissions,1);assert.equal(s.jobs[0].status,'needs_review');assert.equal(s.mode,'paused');assert.equal(h.records.filter(x=>x==='inject').length,0);
});
test('a persisted commit at worker restart requires review and never submits',async()=>{
  const s=C.initialState();s.mode='running';s.bound={tabId:1,url:'https://flow.google.com/project/test-project'};const j=C.validateJob({prompt:'x'});j.status='committing';j.submittedAt=Date.now();s.jobs=[j];
  const h=await harness({saved:s});await h.ticks(5);assert.equal(h.submissions,0);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');
});
test('pausing while preparation runs prevents the later commit',async()=>{
  const h=await harness({gatePrepare:true});await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A scene'}]});await h.ask('START');await h.prepareEntered;
  const paused=h.ask('PAUSE');h.release();await paused;await h.ticks(5);assert.equal(h.submissions,0);assert.equal((await h.snapshot()).mode,'paused');
});
test('tab identity is checked before submitting into a changed project',async()=>{
  const h=await harness();await begin(h);h.setURL('https://flow.google.com/project/someone-else');await h.ticks(3);assert.equal(h.submissions,0);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');
});
test('a failed download acknowledgement never repeats the generation or download',async()=>{
  const h=await harness({lostDownloadAck:true});await begin(h);await h.ticks(16);assert.equal(h.submissions,1);assert.equal(h.downloads,1);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');
});
test('explicit duplicate-generation acknowledgement is required on manual retry',async()=>{
  const h=await harness({lostSubmitAck:true});await begin(h);await h.ticks(3);const j=(await h.snapshot()).jobs[0];
  await assert.rejects(h.ask('JOB_ACTION',{id:j.id,action:'retry'}),/acknowledgement/);assert.equal(h.submissions,1);
  await h.ask('JOB_ACTION',{id:j.id,action:'retry',acknowledgeDuplicateRisk:true});assert.equal((await h.snapshot()).jobs[0].status,'pending');
});
test('page scripts cannot call privileged dashboard commands',async()=>{
  const h=await harness();await assert.rejects(h.ask('ADD_JOBS',{jobs:[{prompt:'malicious'}]},{id:'test-extension',tab:{id:1},url:'https://flow.google.com/project/test-project'}),/dashboard/);
});
test('AI snapshot contains result IDs, never signed thumbnail URLs',async()=>{
  const h=await harness();await h.ask('CONNECT',{tabId:1});h.page.cards=[{key:'title::https://cdn.example/private?Signature=SECRET',label:'My clip',type:'video',ready:true}];
  const s=await h.ask('AGENT_SNAPSHOT');assert.equal(s.cards[0].id,'r1');assert.doesNotMatch(JSON.stringify(s),/SECRET|Signature|cdn.example/);
});
test('generated media is renamed before downloading and its verified identity is saved',async()=>{
  const h=await harness();await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A scene',mediaName:'Named Flow clip'}]});await h.ask('START');await h.ticks(18);
  const j=(await h.snapshot()).jobs[0];assert.equal(h.submissions,1);assert.equal(h.renames,1);assert.equal(j.results[0].renameVerified,true);assert.equal(j.results[0].label,'Named Flow clip');assert.equal(j.status,'complete');
  assert.ok(h.records.indexOf('RENAME_RESULT')<h.records.indexOf('DOWNLOAD_CLICK'));
});
test('uncertain rename acknowledgement pauses without regenerating or renaming another item',async()=>{
  const h=await harness({lostRenameAck:true});await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A scene',mediaName:'Final title'}]});await h.ask('START');await h.ticks(15);
  assert.equal(h.submissions,1);assert.equal(h.renames,1);assert.equal(h.downloads,0);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');
});
test('an explicitly requested filename mismatch is surfaced after download without another generation',async()=>{
  const h=await harness();await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A scene',downloadName:'my-exact-name.mp4'}]});await h.ask('START');await h.ticks(17);
  const j=(await h.snapshot()).jobs[0];assert.equal(h.submissions,1);assert.equal(h.downloads,1);assert.equal(j.status,'needs_review');assert.match(j.error,/my-exact-name/);
});
test('native Agent thinking can temporarily replace the prompt without forcing a false failure',async()=>{
  const h=await harness({nativeThinking:true});await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'One image',mode:'Image',flowAgent:true}]});await h.ask('START');await h.ticks(7);
  const j=(await h.snapshot()).jobs[0];assert.equal(h.submissions,1);assert.equal(j.status,'submitted');assert.equal(j.error,null);
});
test('four normal and four native Agent prompts run as eight serial x1 jobs',async()=>{
  const h=await harness({fakeClock:true});await h.ask('CONNECT',{tabId:1});await h.ask('SAVE_SETTINGS',{settings:{autoDownload:false,intervalSeconds:5}});
  const jobs=[...C.imageBatch('Teapot\n---\nPerfume\n---\nSneakers\n---\nReading corner'),...C.imageBatch('Robot gardener\n---\nBicycle\n---\nStrawberry tart\n---\nAlpine tent',{flowAgent:true})];
  await h.ask('ADD_JOBS',{jobs});await h.ask('START');
  for(let i=0;i<90;i++){h.advance(10000);await h.ticks();}
  const s=await h.snapshot();assert.equal(h.submissions,8);assert.equal(h.renames,8);assert.equal(s.mode,'idle');
  assert.ok(s.jobs.every(j=>j.status==='generated'&&j.outputs===1&&j.results.length===1));
  assert.deepEqual(h.submittedJobs.map(j=>j.prompt),jobs.map(j=>j.prompt));assert.equal(new Set(h.submittedJobs.map(j=>j.prompt)).size,8);
  assert.deepEqual(h.submittedJobs.map(j=>j.flowAgent),[false,false,false,false,true,true,true,true]);
});
test('only a completed generation in the bound project supplies ownership of a retained prompt',async()=>{
  const h=await harness({fakeClock:true,retainPrompt:true});await h.ask('CONNECT',{tabId:1});await h.ask('SAVE_SETTINGS',{settings:{autoDownload:false,intervalSeconds:5}});
  await h.ask('ADD_JOBS',{jobs:C.imageBatch('First prompt\n---\nSecond prompt')});await h.ask('START');for(let i=0;i<30;i++){h.advance(10000);await h.ticks();}
  assert.equal(h.submissions,2);assert.deepEqual(h.preparedJobs,[{prompt:'First prompt',previousPrompt:''},{prompt:'Second prompt',previousPrompt:'First prompt'}]);
});
test('image jobs select the actual original image option rather than the video resolution label',async()=>{
  const h=await harness({originalImageMenu:true});await h.ask('CONNECT',{tabId:1});await h.ask('ADD_JOBS',{jobs:[{prompt:'A square image',mode:'Image'}]});await h.ask('START');await h.ticks(16);
  const j=(await h.snapshot()).jobs[0];assert.equal(j.downloadChoice,'1K Original size');assert.equal(j.status,'complete');assert.equal(h.downloads,1);
});
test('native project ZIP is downloaded once without preparing or submitting any generation',async()=>{
  const h=await harness();await h.ask('CONNECT',{tabId:1});await h.ask('AGENT_PROJECT_DOWNLOAD',{downloadName:'Test-project.zip'});await h.ticks(12);
  const j=(await h.snapshot()).jobs[0];assert.equal(j.task,'project_download');assert.equal(j.status,'complete');assert.equal(j.exportItems,3);assert.equal(j.results[0].savedFilename,'Test-project.zip');assert.equal(h.preparations,0);assert.equal(h.submissions,0);assert.equal(h.downloads,1);
  const exported=await h.ask('EXPORT');assert.equal(exported.jobs.length,0);assert.equal(exported.downloads[0].task,'project_download');
});
test('an uncertain project ZIP acknowledgement is never retried as a generation',async()=>{
  const h=await harness({lostProjectAck:true});await h.ask('CONNECT',{tabId:1});await h.ask('AGENT_PROJECT_DOWNLOAD',{downloadName:'Test-project.zip'});await h.ticks(8);
  const j=(await h.snapshot()).jobs[0];assert.equal(j.status,'needs_review');assert.equal(h.downloads,1);assert.equal(h.submissions,0);
  await assert.rejects(h.ask('JOB_ACTION',{id:j.id,action:'retry'}),/download-only/);await assert.rejects(h.ask('JOB_ACTION',{id:j.id,action:'monitor'}),/download-only/);
});
test('native approval pauses and resumes monitoring the same generation without another submission',async()=>{
  const h=await harness({fakeClock:true});await h.ask('CONNECT',{tabId:1});await h.ask('SAVE_SETTINGS',{settings:{autoDownload:false}});await h.ask('ADD_JOBS',{jobs:[{prompt:'One clip',flowAgent:true}]});await h.ask('START');await h.ticks(1);h.page.agentApproval={pending:true,credits:10};await h.ticks(2);
  const j=(await h.snapshot()).jobs[0];assert.equal(j.status,'needs_review');assert.equal(h.submissions,1);assert.match(j.error,/10 credits/);
  h.page.agentApproval=null;await h.ask('JOB_ACTION',{id:j.id,action:'monitor'});await h.ticks(1);h.advance(21000);await h.ticks(2);assert.equal(h.submissions,1);assert.equal((await h.snapshot()).jobs[0].status,'generated');
});
function preparedStudioFixture(){
  const S=require('../extension/lib/studio'),hash=text=>crypto.createHash('sha256').update(text).digest('hex');
  const prompt='DISPOSABLE prepared original Studio scene, 16:9.',contract={id:'job_guard_fixture',productionId:'production_guard_fixture',sceneId:'scene_guard_fixture',sceneRevision:1,pairId:'pair_guard_fixture',prompt,promptSha256:hash(prompt),contractHash:hash('guard_contract'),mode:'Image',ratio:'16:9',outputs:1,downloadName:'guard_fixture',fields:{sceneLabel:'Disposable guarded scene'},references:[],authorization:{generation:true,rightsConfirmed:true}};
  const job=C.validateJob({prompt,mode:'Image',ratio:'16:9',outputs:1});job.id='studio_job_guard_fixture';job.status='prepared';job.studio={jobId:contract.id,pairId:contract.pairId,...S.identity(contract,job.id),sceneRevision:1,promptSha256:contract.promptSha256};
  const saved=C.initialState();saved.mode='running';saved.bound={tabId:1,url:'https://flow.google.com/project/test-project'};saved.jobs=[job];
  return {saved,contract,pagePrompt:prompt,studioStorage:{[S.CONNECTION]:{pairId:contract.pairId,token:'offline-guard-value'},[S.PENDING]:contract,[S.JOBS]:{[contract.id]:{pairId:contract.pairId,contractHash:contract.contractHash,extensionJobId:job.id,attemptedAt:1,imported:false}}}};
}
test('a queued Studio job cancelled or changed after preparation never reaches SUBMIT',async()=>{
  for(const response of [{job:null,jobState:null},{job:null,blocked:true,message:'Scene changed'}, {jobState:'needs_review'}, {jobState:'completed'}]){
    const fixture=preparedStudioFixture(),h=await harness({...fixture,studioPoll:{job:fixture.contract,jobState:'running'}});
    h.setStudioPoll({...response,...(response.jobState&&response.job===undefined?{job:fixture.contract}:{})});await h.ticks(3);
    assert.equal(h.submissions,0);assert.equal(h.records.includes('SUBMIT'),false);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');assert.equal((await h.snapshot()).mode,'paused');
  }
});
test('an unreachable Studio at the final submission guard pauses without spending',async()=>{
  const h=await harness(preparedStudioFixture());await h.ticks(3);assert.equal(h.submissions,0);assert.equal((await h.snapshot()).jobs[0].status,'needs_review');
});
test('a still-authorized queued Studio job passes the guard and submits only once',async()=>{
  const fixture=preparedStudioFixture(),h=await harness({...fixture,studioPoll:{job:fixture.contract,jobState:'running'}});await h.ticks(4);assert.equal(h.submissions,1);assert.equal(h.records.filter(command=>command==='SUBMIT').length,1);
});
