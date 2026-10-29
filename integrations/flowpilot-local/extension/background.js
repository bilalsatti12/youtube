/* global importScripts, FlowCore, chrome, FlowAssets, HTMLInputElement, atob, DataTransfer, File, Event, FlowDownloadTap, crypto, FlowAgent, FlowStudio, FlowStudioBridge */
"use strict";
importScripts("lib/core.js", "lib/assets.js", "lib/agent.js", "lib/download-tap.js", "lib/studio.js", "lib/diagnostic-export.js");
const C = FlowCore;
let state, serial = Promise.resolve(), ticking = false, pauseRequested = false;
const boot = (async()=>{
  const saved=(await chrome.storage.local.get("flowpilot")).flowpilot;
  state=saved?.schemaVersion===C.VERSION?saved:C.initialState();
  state.settings={...C.DEFAULT_SETTINGS,...state.settings,selectors:{...C.DEFAULT_SELECTORS,...state.settings?.selectors}};
  const uncertain=!!state.agentBoundary||state.jobs.some(j=>["preparing","committing"].includes(j.status)||(j.status==="downloading"&&j.downloadPhase==="clicking"&&!state.nativeDownload?.downloadId));
  if(uncertain){state=C.recover(state);state.lastMessage="An interrupted UI action needs review. No automatic resubmission.";await save();}
  await chrome.alarms.create("flowpilot-tick",{periodInMinutes:0.5});
  await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});
})();
function locked(fn) {
  const p=serial.then(()=>boot).then(fn);serial=p.catch(()=>{});return p;
}
async function save(){await chrome.storage.local.set({flowpilot:state});}
function log(level,message,jobId=null){state.logs.push({at:Date.now(),level,message,jobId});state.logs=state.logs.slice(-350);state.lastMessage=message;}
const active=()=>state.jobs.find(j=>C.ACTIVE.includes(j.status));
function review(job,message){job.status="needs_review";job.error=message;state.mode="paused";log("warn",message,job.id);}
async function target() {
  if(!state.bound)throw Error("Connect a Flow project first.");
  const tab=await chrome.tabs.get(state.bound.tabId).catch(()=>null);
  if(!tab||!C.sameProject(tab.url,state.bound.url))throw Error("The connected tab closed or changed projects. Return to the saved project and reconnect.");
  return tab;
}
async function page(command,extra={}) {
  const tab=await target();
  let response;
  try{response=await chrome.tabs.sendMessage(tab.id,{channel:"FLOWPILOT",command,settings:state.settings,...extra});}
  catch(e){
    // Only a read command may inject/retry. Never replay a mutating command after an uncertain result.
    if(!["PING","OBSERVE","CONTROLS","SELECTOR_TEST"].includes(command))throw Error("Flow did not acknowledge the action. Review the page before retrying.");
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:["lib/core.js","lib/settings.js","content.js"]});
    response=await chrome.tabs.sendMessage(tab.id,{channel:"FLOWPILOT",command,settings:state.settings,...extra});
  }
  if(!response?.ok)throw Error(response?.error||"The Flow page did not respond.");
  return response.data;
}
async function assertContentSender(sender) {
  await boot;
  if(sender.id!==chrome.runtime.id||!sender.tab||sender.tab.id!==state.bound?.tabId||!C.sameProject(sender.url,state.bound.url))throw Error("Page helper is limited to the connected Flow project.");
  const job=active();
  if(!state.agentBoundary&&(!job||!['preparing','committing','downloading','prepared','renaming'].includes(job.status)))throw Error("No authorized UI action is in progress.");
  if(pauseRequested&&!['downloading','renaming'].includes(job?.status)&&!state.agentBoundary)throw Error("Paused by user.");
  await target();return job;
}
async function withDebugger(sender,fn) {
  await assertContentSender(sender);
  if(!state.settings.trustedInput||!await chrome.permissions.contains({permissions:["debugger"]}))throw Error("Enable Trusted input in Settings first.");
  const debuggee={tabId:sender.tab.id};
  try{await chrome.debugger.attach(debuggee,"1.3");}
  catch{throw Error("Trusted input could not attach. Close DevTools or use normal input; Chrome permits one debugger per tab.");}
  try{return await fn((method,params)=>chrome.debugger.sendCommand(debuggee,method,params));}
  finally{await chrome.debugger.detach(debuggee).catch(()=>{});}
}
async function trusted(msg,sender) {
  return withDebugger(sender,async send=>{
    if(msg.type==="TRUSTED_CLICK"||msg.type==="TRUSTED_MOVE"){
      if(!Number.isFinite(msg.x)||!Number.isFinite(msg.y)||msg.x<0||msg.y<0)throw Error("Invalid click location.");
      await send("Input.dispatchMouseEvent",{type:'mouseMoved',x:msg.x,y:msg.y});
      if(msg.type==='TRUSTED_CLICK')for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x:msg.x,y:msg.y,button:"left",clickCount:1});
    } else if(msg.type==="TRUSTED_FILL") {
      if(typeof msg.value!=="string"||msg.value.length>20000)throw Error("Invalid input text.");
      const os=(await chrome.runtime.getPlatformInfo()).os,modifiers=os==="mac"?4:2;
      await send("Input.dispatchKeyEvent",{type:"keyDown",key:"a",code:"KeyA",windowsVirtualKeyCode:65,modifiers});
      await send("Input.dispatchKeyEvent",{type:"keyUp",key:"a",code:"KeyA",windowsVirtualKeyCode:65,modifiers});
      await send("Input.insertText",{text:msg.value});
    } else {
      const codes={Escape:27,Enter:13,Tab:9,ArrowDown:40,ArrowUp:38,ArrowLeft:37,ArrowRight:39,Home:36,End:35};if(!codes[msg.value])throw Error("Unsupported key.");
      for(const type of ["keyDown","keyUp"])await send("Input.dispatchKeyEvent",{type,key:msg.value,code:msg.value,windowsVirtualKeyCode:codes[msg.value]});
    }
    return {done:true};
  });
}
async function uploadImage(msg,sender) {
  const job=await assertContentSender(sender);
  if(!job.assetIds.includes(msg.assetId))throw Error("This image is not attached to the current scene.");
  const asset=await FlowAssets.pack(msg.assetId);
  const results=await chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:"MAIN",args:[asset],func:async file=>{
    // Fill only the input invoked by Flow's visible Upload media control. No filesystem access.
    const buttons=[...document.querySelectorAll("button")].filter(b=>{
      const c=b.cloneNode(true);c.querySelectorAll('mat-icon,svg,[aria-hidden="true"]').forEach(n=>n.remove());
      return (b.getAttribute("aria-label")||c.textContent).trim()==="Upload media"&&b.getBoundingClientRect().width>0;
    });
    if(buttons.length!==1)throw Error("Open the Flow asset picker before uploading.");
    const proto=HTMLInputElement.prototype,originalClick=proto.click,originalPicker=proto.showPicker;
    let cleaned=false,timeout,observer;
    return await new Promise((resolve,reject)=>{
      function cleanup(){if(cleaned)return;cleaned=true;clearTimeout(timeout);observer?.disconnect();proto.click=originalClick;if(originalPicker)proto.showPicker=originalPicker;}
      function setFile(input){
        if(input.type!=="file")return false;
        try{
          const data=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0)),dt=new DataTransfer();
          dt.items.add(new File([data],file.name,{type:file.type}));input.files=dt.files;
          cleanup();input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));resolve({uploaded:true,name:file.name});
        }catch(e){cleanup();reject(e);}return true;
      }
      proto.click=function(...args){if(!setFile(this))return originalClick.apply(this,args);};
      if(originalPicker)proto.showPicker=function(...args){if(!setFile(this))return originalPicker.apply(this,args);};
      timeout=setTimeout(()=>{cleanup();reject(Error("Flow did not expose a file input. Upload this image manually once, then use its asset name."));},10000);
      try{buttons[0].click();}catch(e){cleanup();reject(e);}
    });
  }});
  if(!results[0]?.result?.uploaded)throw Error("The image upload was not acknowledged.");
  return results[0].result;
}
async function packWorkflow(job) {
  const ids=new Set([...job.beforeSteps,...job.afterSteps].filter(s=>s.op==="upload").map(s=>s.assetId));
  const assets={};for(const id of ids)assets[id]=await FlowAssets.pack(id);return assets;
}
async function prepareJob(job,preview=false) {
  const snap=await page("OBSERVE");
  if(snap.blocker)throw Error(snap.blocker);
  if(snap.busy)throw Error("Wait for the current Flow generation to finish before starting the queue.");
  job.baseline=snap.cards;job.status="preparing";job.error=null;job.projectURL=state.bound.url;job.namingIndex=state.jobs.indexOf(job);
  log("info",`Preparing ${job.title}${preview?" (preview only)":""}.`,job.id);await save();
  try {
    const assets=await packWorkflow(job);
    const previous=state.jobs.filter(j=>['complete','generated'].includes(j.status)&&j.submittedAt&&j.results.length&&C.sameProject(j.projectURL,state.bound.url)).sort((a,b)=>b.submittedAt-a.submittedAt)[0];
    const prepared=await page("PREPARE",{job,assetMap:assets,previousPrompt:previous?.prompt||''});job.appliedSettings=prepared?.appliedSettings||null;
    job.status="prepared";
    if(preview)state.mode="paused";
    log("info",preview?"Preview is ready in Flow. No generation was submitted.":`Ready to submit ${job.title}.`,job.id);
  }catch(e){review(job,e.message);}
  await save();
}
async function finishJob(job) {
  if(job.afterSteps.length) {
    // Treat arbitrary post-generation UI steps as a single uncertain boundary on suspension.
    job.status="preparing";await save();
    try{await page("AFTER",{job,assetMap:await packWorkflow(job)});}catch(e){review(job,e.message);await save();return;}
  }
  job.status=job.results.length&&job.results.every(r=>r.downloadState==="complete")?"complete":"generated";job.completedAt=Date.now();job.error=null;
  state.nativeDownload=null;state.nextAt=Date.now()+state.settings.intervalSeconds*1000;
  if(state.agentStopAfterJob===job.id){state.mode="paused";state.agentStopAfterJob=null;}
  log("success",`${job.title}: ${job.status==="complete"?"downloaded":"generation ready"}.`,job.id);
  await save();
}
async function monitor(job) {
  const snap=await page("OBSERVE");
  if(!snap.promptFound&&!job.flowAgent) {review(job,"Return to the project's main grid so the tool can identify the new result.");return;}
  const decision=C.completionDecision(job,snap);
  if(decision.kind==="review"){review(job,decision.reason);return;}
  if(decision.kind==="settling"){if(job.stableSignature!==decision.signature)job.stableSince=Date.now();job.stableSignature=decision.signature;return;}
  if(decision.kind==="complete") {
    job.results=decision.results;job.actualOutputCount=decision.results.length;job.downloadIndex=0;job.renameIndex=0;job.downloadPhase="open";
    log("success",`${job.title}: ${job.results.length} result(s) detected.`,job.id);
    if(job.mediaName)job.status='renaming';else if(state.settings.autoDownload)job.status="downloading";else await finishJob(job);
    return;
  }
  if(Date.now()-(job.monitorResumedAt||job.submittedAt)>state.settings.timeoutMinutes*60000)review(job,"Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.");
}
async function renameOutputs(job) {
  const index=job.renameIndex||0,result=job.results[index];
  if(!result){job.downloadIndex=0;job.downloadPhase='open';if(state.settings.autoDownload)job.status='downloading';else await finishJob(job);return;}
  const newName=C.mediaTitle(job,job.namingIndex??state.jobs.indexOf(job),index);
  const renamed=await page('RENAME_RESULT',{result,newName});
  if(!renamed?.verified)throw Error('Flow did not verify the requested media name.');
  job.results[index]={...result,...renamed.result,originalLabel:result.originalLabel||result.label,renamedTo:newName,renameVerified:true};
  for(const pending of state.jobs.filter(j=>j.status==='pending'))pending.references=pending.references.map(name=>name===result.label?newName:name);
  job.renameIndex=index+1;log('success',`Renamed result ${index+1}: ${newName}.`,job.id);await save();
}
async function collectDownloadURLs(arm) {
  if(!arm?.tapNonce||!state.bound)return;
  try{
    await target();const out=await chrome.scripting.executeScript({target:{tabId:state.bound.tabId},world:'MAIN',func:FlowDownloadTap.read,args:[arm.tapNonce]});
    arm.observedUrls=out?.[0]?.result?.urls||arm.observedUrls||[];
  }catch{/* Referrer-based correlation remains available. */}
}
async function monitorDownload(job) {
  const result=job.results[job.downloadIndex];
  if(!result){await page("BACK");await finishJob(job);return;}
  if(job.downloadPhase==="open") {
    if(job.task==='project_download'){
      const preview=await page('PROJECT_DOWNLOAD_PREPARE');job.exportDescription=preview.description;job.exportItems=preview.items;job.downloadPhase='ready';await save();return;
    }
    await page("OPEN_RESULT",{result});job.downloadPhase="menu";await save();return;
  }
  if(job.downloadPhase==="menu") {
    const {choices,direct}=await page("DOWNLOAD_MENU");
    if(direct){job.downloadPhase="ready";await save();return;}
    const desired=C.downloadChoice(choices,job.mode,state.settings);job.downloadChoice=desired.label;
    job.downloadPhase="ready";await save();return;
  }
  if(job.downloadPhase==="ready") {
    const flowTabs=(await chrome.tabs.query({})).filter(t=>C.projectID(t.url));
    const tapNonce=crypto.randomUUID();
    state.nativeDownload={kind:job.task==='project_download'?'project':'media',timeoutMs:state.settings.timeoutMinutes*60000,jobId:job.id,resultIndex:job.downloadIndex,armedAt:Date.now(),singleFlowTab:flowTabs.length===1,downloadId:null,tapNonce,observedUrls:[],
      namingJob:{title:job.title,outputs:Math.max(job.outputs,job.results.length),mode:job.task==='project_download'?'Archive':job.mode,model:job.model,downloadName:job.downloadName||''},namingSettings:{downloadFolder:state.settings.downloadFolder,filenameTemplate:state.settings.filenameTemplate},namingIndex:job.namingIndex??state.jobs.indexOf(job)};
    try{await chrome.scripting.executeScript({target:{tabId:state.bound.tabId},world:'MAIN',func:FlowDownloadTap.install,args:[tapNonce]});}catch{/* Naming will use verified project referrers if DOM observation is unavailable. */}
    job.downloadPhase="clicking";await save();
    if(job.task==='project_download')await page('PROJECT_DOWNLOAD_CLICK',{description:job.exportDescription});
    else await page("DOWNLOAD_CLICK",{choice:job.downloadChoice});
    job.downloadPhase="awaiting";await save();return;
  }
  const arm=state.nativeDownload;
  if(!arm)throw Error("Download tracking lost its state. Review this result before trying again.");
  if(!arm.downloadId) {
    await collectDownloadURLs(arm);
    if(arm.suggestedItemId){arm.downloadId=arm.suggestedItemId;return;}
    const possible=(await chrome.downloads.search({startedAfter:new Date(arm.armedAt-1000).toISOString()})).filter(d=>C.matchNativeDownload(d,arm,state.bound));
    if(possible.length>1)throw Error("Several downloads started together. Select the correct file manually, then mark this scene done.");
    if(possible.length===1)arm.downloadId=possible[0].id;
    else if(Date.now()-arm.armedAt>(arm.kind==='project'?arm.timeoutMs:30000))throw Error("Flow's download could not be matched to this tab. Check Chrome Downloads, then mark done or restart download only.");
    return;
  }
  const [item]=await chrome.downloads.search({id:arm.downloadId});
  if(!item)throw Error("The download record disappeared. Check Chrome Downloads.");
  result.downloadId=item.id;result.downloadState=item.state;
  if(item.state==="interrupted")throw Error(`Chrome interrupted this download: ${item.error||"unknown reason"}. Resume it in Chrome Downloads, then resume monitoring.`);
  if(item.state==="complete") {
    result.savedFilename=item.filename.split(/[\\/]/).pop();
    const expected=C.downloadPath(arm.namingJob||job,arm.namingSettings||state.settings,arm.namingIndex??state.jobs.indexOf(job),arm.resultIndex,C.downloadExtension(item,job.mode));
    result.expectedFilename=expected;result.filenameVerification=C.filenameOutcome(expected,item.filename);
    if((job.downloadName||state.settings.requireFilenameMatch)&&result.filenameVerification==='mismatch')throw Error(`The file downloaded as “${result.savedFilename}”, but “${expected}” was requested. Review the download; generation will not be repeated.`);
    job.downloadIndex++;job.downloadPhase="open";state.nativeDownload=null;
    log("success",`Downloaded result ${job.downloadIndex}/${job.results.length} for ${job.title}.`,job.id);
    await page("BACK");await save();
  } else if(Date.now()-arm.armedAt>state.settings.timeoutMinutes*60000)throw Error("Download timed out. Check Chrome Downloads; no generation will be repeated.");
}
async function tick() {
  if(ticking)return;ticking=true;
  try{await locked(async()=>{
    let job=active();
    if(!job&&state.mode!=="running")return;
    if(job?.status==="needs_review")return;
    if(!state.bound)return;
    try {
      await target();
      if(!job) {
        if(pauseRequested||state.mode!=="running")return;
        if(state.runSubmissions>=state.settings.maxSubmissions){state.mode="paused";log("warn","The run submission limit was reached. Review the queue before starting a new run.");await save();return;}
        job=state.jobs.find(j=>j.status==="pending");
        if(!job){state.mode="idle";log("success","Queue finished.");await save();return;}
        if(Date.now()<state.nextAt)return;
        await prepareJob(job);return;
      }
      if(job.status==="prepared") {
        if(state.mode!=="running"||pauseRequested)return;
        if(state.runSubmissions>=state.settings.maxSubmissions){state.mode="paused";log("warn","Run submission limit reached.");await save();return;}
        // Commit is durable BEFORE clicking Generate. This action is never automatically replayed.
        const snap=await page("OBSERVE");
        if(C.normalize(snap.prompt)!==C.normalize(job.prompt)||snap.blocker||snap.busy)throw Error(snap.blocker||"The prepared page changed. Check its prompt and current generation.");
        if(job.studio){
          if(!FlowStudioBridge.active?.validateSubmission)throw Error("Studio submission guard is unavailable; review the scene before generation.");
          await FlowStudioBridge.active.validateSubmission(job);
        }
        job.baseline=snap.cards;job.status="committing";job.submittedAt=Date.now();state.runSubmissions++;
        await save();
        if(pauseRequested){job.status="prepared";job.submittedAt=null;state.runSubmissions--;await save();return;}
        await page("SUBMIT",{job});job.status="submitted";
        log("info",`Submitted ${job.title}; monitoring the new result.`,job.id);await save();return;
      }
      if(job.status==="submitted")await monitor(job);
      else if(job.status==="renaming")await renameOutputs(job);
      else if(job.status==="downloading")await monitorDownload(job);
      await save();
    } catch(e) {
      if(job)review(job,e.message);else{state.mode="paused";log("warn",e.message);}
      await save();
    }
  });}finally{ticking=false;}
}
async function enqueueSingle(job) {
  if(state.mode==="running"||active())throw Error("Resolve the current scene before generating another.");
  state.jobs.unshift(job);state.mode="running";state.runSubmissions=0;state.agentStopAfterJob=job.id;pauseRequested=false;
  // Persist this exact identity before a page action can have an uncertain acknowledgement.
  await save();
  try {await page("RESET_INTERRUPT");}
  catch(error){review(job,FlowStudio.ENQUEUE_ACK_ERROR);await save();throw error;}
  log("info",`Agent queued ${job.title}.`,job.id);await save();return {jobId:job.id};
}
async function studioPagePreflight(){
  const tab=await target(),reply=await page("PING");
  if(reply?.release!=="1.3.1")throw Error("Refresh the connected Flow tab to load the current helper before reserving a Studio job.");
  return tab;
}
async function prepareStudioContinuation(contract,record){
  const job=state.jobs.find(item=>item.id===record.extensionJobId);
  if(pauseRequested||!FlowStudio.continuationPhase(contract,record,job,state,true))throw Error("This reserved job is not at the unstarted enqueue boundary or was paused by its creator.");
  const tab=await studioPagePreflight(),flowProjectId=C.projectID(tab.url);
  await page("RESET_INTERRUPT");
  const latest=await target();
  if(pauseRequested||C.projectID(latest.url)!==flowProjectId||!FlowStudio.continuationPhase(contract,record,job,state,true))throw Error("Preparation continuation was paused or its exact Flow target changed.");
  return {acknowledged:true,flowProjectId};
}
async function commitStudioContinuation(contract,record,renewed,records){
  const job=state.jobs.find(item=>item.id===record.extensionJobId);
  if(pauseRequested||!FlowStudio.continuationPhase(contract,record,job,state,true))throw Error("The reserved preparation changed before its continuation was committed.");
  const tab=await target();
  if(C.projectID(tab.url)!==record.continuationPending.flowProjectId)throw Error("The authorized Flow project changed before preparation continuation.");
  record.preparationContinuationAudit={continuedAt:Date.now(),originalNativeError:job.error,originalRecordError:record.lastError||null,reservedAttemptAt:record.attemptedAt,previousContractHash:contract.contractHash};
  job.studio.contractHash=renewed.contractHash;job.status="pending";job.error=null;
  record.contractHash=renewed.contractHash;record.preparationContinuationAt=Date.now();record.continuationFlowProjectId=record.continuationPending.flowProjectId;
  delete record.continuationPending;record.lastError=null;
  // Cache acknowledgement precedes enabling the existing queue; no new job is enqueued.
  state.mode="paused";
  await chrome.storage.local.set({flowpilot:state,[FlowStudio.JOBS]:records,[FlowStudio.PENDING]:renewed});
  if(pauseRequested)throw Error("Preparation continuation was paused before the existing queue could resume.");
  state.mode="running";await save();
  if(pauseRequested)throw Error("Preparation continuation was paused while queue acknowledgement was pending.");
  return {jobId:job.id};
}
async function pauseStudioContinuation(id){
  pauseRequested=true;state.mode="paused";
  const job=state.jobs.find(item=>item.id===id);
  if(job?.submittedAt===null&&["pending","needs_review"].includes(job.status)){job.status="needs_review";job.error="Preparation continuation acknowledgement is uncertain. Keep the reserved job paused; no automatic continuation or generation retry is allowed.";}
  await save();
}
globalThis.FlowStudioNative={preflight:studioPagePreflight,prepareContinuation:prepareStudioContinuation,commitContinuation:commitStudioContinuation,pauseContinuation:pauseStudioContinuation};
async function command(msg,sender) {
  switch(msg.type) {
    case "GET_STATE":return state;
    case "LIST_TABS":return (await chrome.tabs.query({})).filter(t=>C.flowURL(t.url)).map(({id,url,title})=>({id,url,title,projectId:C.projectID(url)}));
    case "CREATE_PROJECT":{
      if(state.mode==="running"||active())throw Error("Finish or resolve the active scene before creating a project.");
      if(state.newProjectCreating)throw Error("A project creation was interrupted. Check the open Flow tab and connect it before creating another.");
      const tab=await chrome.tabs.create({url:"https://flow.google.com/"});
      state.newProjectCreating={tabId:tab.id,at:Date.now()};await save();
      let clicked=false;
      for(let i=0;i<60;i++){
        const current=await chrome.tabs.get(tab.id);
        if(C.projectID(current.url)){
          state.bound={tabId:tab.id,url:current.url,projectId:C.projectID(current.url),title:current.title};state.newProjectCreating=null;
          log("success","New Flow project created and connected.");await save();return state;
        }
        if(!clicked&&current.status==="complete"){
          try{
            await chrome.tabs.sendMessage(tab.id,{channel:"FLOWPILOT",command:"PING",settings:state.settings});
            clicked=true;
            const response=await chrome.tabs.sendMessage(tab.id,{channel:"FLOWPILOT",command:"NEW_PROJECT",settings:state.settings});
            if(!response?.ok)throw Error(response?.error||"Flow did not acknowledge project creation.");
          }catch(e){if(clicked)throw e;}
        }
        await new Promise(r=>setTimeout(r,250));
      }
      throw Error("Open the new Flow tab, complete any initial setup yourself, then connect the project. Project creation will not be replayed automatically.");
    }
    case "CONNECT":{
      if(state.mode==="running")throw Error("Pause the queue before changing tabs.");
      const tab=await chrome.tabs.get(Number(msg.tabId));if(!C.projectID(tab.url))throw Error("Open an existing Flow project first, then connect its tab.");
      const current=active();if(current?.submittedAt&&(current.projectURL||state.bound?.url)&&!C.sameProject(tab.url,current.projectURL||state.bound.url))throw Error("Resolve the active scene before switching projects.");
      state.bound={tabId:tab.id,url:tab.url,projectId:C.projectID(tab.url),title:tab.title};
      state.newProjectCreating=null;
      await page("PING");log("success","Connected to your Flow project.");await save();return state;
    }
    case "ADD_JOBS":{
      const rows=msg.jobs;if(!Array.isArray(rows)||!rows.length||rows.length>500)throw Error("Add 1–500 scenes.");
      const jobs=rows.map((j,i)=>C.validateJob(j,state.jobs.length+i));
      if(state.jobs.length+jobs.length>1000)throw Error("Export and clear older scenes before adding more.");
      state.jobs.push(...jobs);log("info",`Added ${jobs.length} scene(s).`);await save();return state;
    }
    case "START":{
      await target();if(active()?.status==="needs_review")throw Error("Resolve the scene marked Needs review first.");
      pauseRequested=false;await page("RESET_INTERRUPT");
      state.mode="running";state.runSubmissions=0;log("info","Queue running. Keep the connected Flow tab available.");await save();return state;
    }
    case "PAUSE":state.mode="paused";log("info","Queue paused. An already-submitted generation or download can finish monitoring.");await save();return state;
    case "PREVIEW":{
      if(state.mode==="running")throw Error("Pause the queue before previewing.");
      if(active())throw Error("Resolve the active scene before previewing another one.");
      const job=state.jobs.find(j=>j.status==="pending");if(!job)throw Error("Add a scene first.");
      pauseRequested=false;await page("RESET_INTERRUPT");await prepareJob(job,true);return state;
    }
    case "OBSERVE":return page("OBSERVE");
    case "CONTROLS":return page("CONTROLS");
    case "AGENT_SNAPSHOT":{
      if(state.mode==="running")throw Error("Wait for the queue to finish before operating Agent controls.");
      const snapshot=await page("AGENT_SNAPSHOT"),cards=(await page("OBSERVE")).cards;
      state.agentCards=Object.fromEntries(cards.map((c,i)=>[`r${i+1}`,c.key]));
      snapshot.cards=cards.map(({label,type,ready},i)=>({id:`r${i+1}`,label,type,ready}));return snapshot;
    }
    case "AGENT_CONFIGURE":case "AGENT_ACTION":case "AGENT_REFERENCE":case "REPLAY":case 'SETTINGS_SCAN':case 'MODELS_SCAN':case 'SET_SETTING':case 'RENAME_MEDIA':case 'RENAME_PROJECT':case 'MEDIA_SCAN':case 'CLOSE_FLOW_CONTROLS':case 'INSTRUCTIONS_SCAN':case 'INSTRUCTION_SAVE':{
      if(state.mode==="running"||active())throw Error("Finish or resolve the active scene before running browser actions.");
      pauseRequested=false;await page("RESET_INTERRUPT");
      state.agentBoundary={type:msg.type,at:Date.now(),tabId:state.bound.tabId};await save();
      try{
        let result;
        if(msg.type==="AGENT_CONFIGURE") {
          const job=C.validateJob({prompt:"Settings preview",...msg.config});result=await page("AGENT_CONFIGURE",{job});
          state.settings={...state.settings,inputMode:job.mode,videoType:job.videoType,ratio:job.ratio,outputs:job.outputs,model:job.model};
        }else if(msg.type==="AGENT_REFERENCE"){
          const job=C.validateJob({prompt:"Reference",mode:state.settings.inputMode,videoType:state.settings.videoType});
          result=await page("AGENT_REFERENCE",{name:String(msg.name),index:msg.index||0,job});
        }else if(msg.type==='MEDIA_SCAN'){await page('BACK');result=await page('OBSERVE');}
        else if(msg.type==='CLOSE_FLOW_CONTROLS')result=await page('BACK');
        else if(msg.type==='SETTINGS_SCAN')result=await page('SETTINGS_SCAN',{scope:msg.scope||'generation'});
        else if(msg.type==='MODELS_SCAN')result=await page('MODELS_SCAN',{mode:msg.mode});
        else if(msg.type==='SET_SETTING')result=await page('SET_SETTING',{name:String(msg.name),value:msg.value});
        else if(msg.type==='INSTRUCTIONS_SCAN')result=await page('INSTRUCTIONS_SCAN');
        else if(msg.type==='INSTRUCTION_SAVE')result=await page('INSTRUCTION_SAVE',{instruction:C.validateInstruction(msg.instruction)});
        else if(msg.type==='RENAME_PROJECT'){
          if(!C.normalize(msg.newName)||String(msg.newName).length>200)throw Error('Use a project title between 1 and 200 characters.');
          result=await page('RENAME_PROJECT',{newName:C.normalize(msg.newName)});state.bound.title=result.newName;
        }
        else if(msg.type==='RENAME_MEDIA'){
          await page('BACK');const snap=await page('OBSERVE'),key=msg.resultId?state.agentCards?.[msg.resultId]:msg.key;
          const matches=snap.cards.filter(c=>c.ready&&(c.key===key||(!key&&c.label===msg.label)));
          if(matches.length!==1)throw Error('Select exactly one current media item before renaming.');
          result=await page('RENAME_RESULT',{result:matches[0],newName:C.normalize(msg.newName)});
          if(!result?.verified)throw Error('Rename was not verified.');
          for(const j of state.jobs){j.references=j.references.map(n=>n===matches[0].label?result.newName:n);j.results=j.results.map(r=>r.key===matches[0].key?{...r,...result.result,renameVerified:true}:r);}
        }
        else if(msg.type==="REPLAY")result=await page("REPLAY",{steps:C.validateSteps(msg.steps),assetMap:{}});
        else result=await page("AGENT_ACTION",{action:FlowAgent.validateAIAction(msg.action)});
        state.agentBoundary=null;log("info",`Agent action complete: ${msg.type}.`);await save();return result;
      }catch(e){state.agentBoundary=null;log("warn",`Agent stopped: ${e.message}`);await save();throw e;}
    }
    case "AGENT_GENERATE":{
      const job=C.validateJob({mode:state.settings.inputMode,ratio:state.settings.ratio,videoType:state.settings.videoType,outputs:state.settings.outputs,model:state.settings.model,...msg.job});
      return enqueueSingle(job);
    }
    case "AGENT_DOWNLOAD":{
      if(state.mode==="running"||active())throw Error("Resolve the current scene before downloading another.");
      await page("BACK");const snapshot=await page("OBSERVE");
      const key=msg.resultId?state.agentCards?.[msg.resultId]:msg.key;
      const result=snapshot.cards.find(c=>c.ready&&(c.key===key||c.label===msg.label));
      if(!result)throw Error("Select an exact visible result name or key.");
      const job=C.validateJob({prompt:"Download existing media",title:result.label,mode:result.type==="video"?"Video":"Image"});
      job.task='media_download';
      job.downloadName=C.normalize(msg.downloadName);job.projectURL=state.bound.url;job.namingIndex=0;
      job.status="downloading";job.results=[result];job.downloadPhase="open";state.jobs.unshift(job);state.agentStopAfterJob=job.id;
      pauseRequested=false;await page("RESET_INTERRUPT");await save();return {jobId:job.id};
    }
    case 'AGENT_PROJECT_DOWNLOAD':{
      if(state.mode==='running'||active())throw Error('Finish or resolve the active scene before downloading the project.');
      const tab=await target();await page('BACK');const snap=await page('OBSERVE');if(snap.busy||snap.blocker)throw Error(snap.blocker||'Wait for Flow to finish generating before exporting.');
      const job=C.validateJob({prompt:'Download project media ZIP',title:snap.title||state.bound.title||'Flow project',mode:'Image',downloadName:C.normalize(msg.downloadName)||`${snap.title||'Flow-project'}-project.zip`});
      job.task='project_download';job.projectURL=tab.url;job.status='downloading';job.results=[{label:job.title,type:'archive',ready:true}];job.downloadPhase='open';job.namingIndex=0;
      state.jobs.unshift(job);state.agentStopAfterJob=job.id;pauseRequested=false;await page('RESET_INTERRUPT');log('info','Preparing the native Flow project ZIP.',job.id);await save();return {jobId:job.id};
    }
    case "RECORD_START":case "RECORD_STOP":{
      if(state.mode==="running"||active())throw Error("Finish the active scene before recording.");
      const result=await page(msg.type);state.recording=msg.type==="RECORD_START";
      if(result.steps)state.recordedSteps=result.steps;log("info",state.recording?"Recording visible UI actions. Generate is captured without submitting.":"Recording saved locally.");await save();return result;
    }
    case "RECORDER_NOTE":log("info",String(msg.message).slice(0,300));await save();return {done:true};
    case "SET_AGENT_CONNECTION":{
      await chrome.storage.session.set({flowpilotAgentToken:String(msg.token||"")});return {saved:true};
    }
    case "AI_PLAN":{
      if(!await chrome.permissions.contains({origins:["http://127.0.0.1:4318/*"]}))throw Error("Enable the local AI connection in Agent settings.");
      const {flowpilotAgentToken:token}=await chrome.storage.session.get("flowpilotAgentToken");if(!token)throw Error("Paste the companion's connection token first.");
      const response=await fetch("http://127.0.0.1:4318/plan",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},
        body:JSON.stringify({task:String(msg.task).slice(0,20000),snapshot:msg.snapshot,history:(msg.history||[]).slice(-20)}),signal:AbortSignal.timeout(45000)});
      let result;try{result=await response.json();}catch{throw Error("The local AI companion returned an invalid response.");}
      if(!response.ok)throw Error(result.error||"AI planning failed.");
      result.action=FlowAgent.validateAIAction(result.action);return result;
    }
    case "PICK":{
      if(state.mode==="running"||active()?.submittedAt)throw Error("Pause and finish the active generation before repairing selectors.");
      if(!Object.hasOwn(C.DEFAULT_SELECTORS,msg.field))throw Error("Unknown selector field.");return page("PICK",{field:msg.field});
    }
    case "PICK_RESULT":{
      if(sender.tab?.id!==state.bound?.tabId||!C.sameProject(sender.url,state.bound.url))throw Error("Unexpected picker tab.");
      if(!Object.hasOwn(C.DEFAULT_SELECTORS,msg.field)||typeof msg.selector!=="string")throw Error("Invalid selector.");
      state.settings.selectors[msg.field]=msg.selector;log("info",`Updated the ${msg.field} selector.`);await save();return state;
    }
    case "SAVE_SETTINGS":{
      if(state.mode==="running")throw Error("Pause before changing Settings.");
      const next={...state.settings,...msg.settings,selectors:{...state.settings.selectors,...msg.settings?.selectors}};
      next.intervalSeconds=Math.max(5,Math.min(600,Number(next.intervalSeconds)||15));
      next.timeoutMinutes=Math.max(2,Math.min(120,Number(next.timeoutMinutes)||20));
      next.maxSubmissions=Math.max(1,Math.min(500,Math.floor(Number(next.maxSubmissions)||20)));
      if(Object.values(next.selectors).some(v=>typeof v!=="string"||!v.trim()))throw Error("Every selector needs a value.");
      next.trustedInput=!!next.trustedInput&&await chrome.permissions.contains({permissions:["debugger"]});
      C.downloadPath(C.validateJob({prompt:'Validation',title:'Scene'}),next,0,0,'mp4');
      state.settings=next;log("info","Settings saved.");await save();return state;
    }
    case "JOB_ACTION":{
      if(state.mode==="running")throw Error("Pause before changing a scene.");
      const job=state.jobs.find(j=>j.id===msg.id);if(!job)throw Error("Scene not found.");
      if(job.studio&&msg.action==='retry')throw Error('Studio-linked generation cannot be replayed. Review and authorize a new Studio job; Monitor existing or Download only does not spend again.');
      if(job.studio&&msg.action==='remove'){
        const records=(await chrome.storage.local.get('flowpilotStudioJobs')).flowpilotStudioJobs||{};
        if(!records[job.studio.jobId]?.imported)throw Error('Import this Studio job result before removing its queue identity.');
      }
      if(['project_download','media_download'].includes(job.task)&&['retry','monitor'].includes(msg.action))throw Error('This is a download-only job. Use Download again; generation cannot be retried for this item.');
      const other=active();if(other&&other.id!==job.id&&!['remove'].includes(msg.action))throw Error('Resolve the active scene before changing another scene.');
      if(msg.action==="remove") {if(job.submittedAt&&!C.TERMINAL.includes(job.status))throw Error("Resolve a submitted scene before removing it.");state.jobs=state.jobs.filter(j=>j.id!==job.id);}
      else if(msg.action==="skip"){job.status="skipped";job.error=null;state.nativeDownload=null;}
      else if(msg.action==="done"){job.status="complete";job.completedAt=Date.now();job.error=null;state.nativeDownload=null;}
      else if(msg.action==="retry"){
        if(job.submittedAt&&!msg.acknowledgeDuplicateRisk)throw Error("Retrying could spend credits again. Explicit acknowledgement is required.");
        Object.assign(job,{status:"pending",submittedAt:null,error:null,results:[],baseline:[],stableSignature:null,downloadIndex:0});state.nativeDownload=null;
      }
      else if(msg.action==="monitor"){
        if(!job.submittedAt)throw Error("This scene has not been submitted.");job.status="submitted";job.error=null;job.stableSignature=null;job.monitorResumedAt=Date.now();
      }
      else if(msg.action==="download"){
        if(!job.results.length)throw Error("Select a result in Diagnose first.");if(msg.downloadName!=null)job.downloadName=C.normalize(msg.downloadName);job.downloadIndex=0;job.status="downloading";job.error=null;job.downloadPhase="open";state.nativeDownload=null;
      }
      else throw Error("Unknown scene action.");
      if(["monitor","download"].includes(msg.action)){pauseRequested=false;await page("RESET_INTERRUPT");}
      log("info",`${job.title}: ${msg.action}.`,job.id);await save();return state;
    }
    case "ADOPT_RESULT":{
      if(state.mode==="running")throw Error("Pause before selecting a result.");
      const job=state.jobs.find(j=>j.id===msg.id);if(!job)throw Error("Scene not found.");
      if(job.task==='project_download')throw Error('A project ZIP cannot be replaced with an image result. Use Download again.');
      const snap=await page("OBSERVE"),result=snap.cards.find(c=>c.key===msg.key&&c.ready);
      if(!result)throw Error("The result is no longer visible. Refresh Diagnose.");
      job.results=[result];job.downloadIndex=0;job.downloadPhase="open";job.status=state.settings.autoDownload?"downloading":"generated";job.error=null;
      state.nativeDownload=null;log("info",`Selected a result for ${job.title}.`,job.id);await save();return state;
    }
    case "CLEAR_FINISHED":{
      const records=(await chrome.storage.local.get('flowpilotStudioJobs')).flowpilotStudioJobs||{};
      state.jobs=state.jobs.filter(j=>!C.TERMINAL.includes(j.status)||(j.studio&&!records[j.studio.jobId]?.imported));await save();return state;
    }
    case "EXPORT":return C.exportPlan(state);
    case "EXPORT_LOG":return {exportedAt:new Date().toISOString(),logs:state.logs};
    default:throw Error("Unknown FlowPilot command.");
  }
}
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(String(msg?.type||"").startsWith("STUDIO_"))return;
  if(sender.id!==chrome.runtime.id)return;
  if(msg.type==="HEARTBEAT"){
    boot.then(()=>{if(sender.tab?.id===state.bound?.tabId)tick().catch(()=>{});});sendResponse({ok:true});return;
  }
  // Restricted content-script helpers bypass the queue lock to avoid deadlock during a page action.
  if(["TRUSTED_CLICK","TRUSTED_FILL","TRUSTED_KEY","TRUSTED_MOVE","UPLOAD_IMAGE"].includes(msg.type)){
    Promise.resolve(msg.type==="UPLOAD_IMAGE"?uploadImage(msg,sender):trusted(msg,sender)).then(data=>sendResponse({ok:true,data}),e=>sendResponse({ok:false,error:e.message}));return true;
  }
  if(sender.tab&&!["PICK_RESULT","RECORDER_NOTE"].includes(msg.type)){sendResponse({ok:false,error:"This command requires the extension dashboard."});return;}
  if(msg.type==="PAUSE"){
    pauseRequested=true;
    if(state?.bound&&(["preparing","prepared","committing"].includes(active()?.status)||state.agentBoundary))chrome.tabs.sendMessage(state.bound.tabId,{channel:"FLOWPILOT",command:"INTERRUPT"}).catch(()=>{});
  }
  if(msg.type==="TICK"){tick().then(()=>sendResponse({ok:true})).catch(e=>sendResponse({ok:false,error:e.message}));return true;}
  locked(()=>command(msg,sender)).then(data=>{sendResponse({ok:true,data});if(["START","ADOPT_RESULT","AGENT_GENERATE","AGENT_DOWNLOAD","AGENT_PROJECT_DOWNLOAD"].includes(msg.type))tick().catch(()=>{});},e=>sendResponse({ok:false,error:e.message}));
  return true;
});
importScripts("studio-background.js");
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==="flowpilot-tick")tick().catch(()=>{});});
chrome.runtime.onStartup.addListener(()=>locked(async()=>{state=C.recover(state,true);log("info","Browser restarted. Reconnect the Flow project to resume saved work.");await save();}).catch(()=>{}));
chrome.downloads.onDeterminingFilename.addListener((item,suggest)=>{
  boot.then(async()=>{
    const arm=state.nativeDownload,job=arm&&state.jobs.find(j=>j.id===arm.jobId);
    if(arm?.suggestedItemId!=null&&arm.suggestedItemId!==item.id){suggest();return;}
    await collectDownloadURLs(arm);
    const exactURL=arm?.observedUrls?.includes(item.url)||arm?.observedUrls?.includes(item.finalUrl);
    if(state.nativeDownload===arm&&job&&C.matchNativeDownload(item,arm,state.bound)&&(exactURL||C.sameProject(item.referrer,state.bound.url))) {
      const filename=C.downloadPath(arm.namingJob||job,arm.namingSettings||state.settings,arm.namingIndex??state.jobs.indexOf(job),arm.resultIndex,C.downloadExtension(item,job.mode));
      arm.suggestedItemId=item.id;arm.expectedPath=filename;suggest({filename,conflictAction:'uniquify'});locked(save).catch(()=>{});
    }else suggest();
  }).catch(()=>suggest());return true;
});
