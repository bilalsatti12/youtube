/* global FlowCore, FlowAgent, chrome, Blob, FlowAssets, crypto */
(() => {
  "use strict";
  const C=FlowCore,A=FlowAgent,$=id=>document.getElementById(id);
  const demo=!globalThis.chrome?.runtime?.id;
  let state=C.initialState(),plan=null,agentRunning=false,attachedRecipe=[],assetURLs=[],noticeTimer;
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function notice(message,error=false){$("notice").textContent=message;$("notice").classList.toggle("error",error);$("notice").hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("notice").hidden=true,error?15000:6500);}
  async function api(type,data={}) {
    if(demo) {
      if(type==="GET_STATE")return state;
      if(type==="LIST_TABS")return [{id:1,url:"https://flow.google.com/project/demo",title:"Studio · My film",projectId:"demo"}];
      if(type==="EXPORT")return C.exportPlan(state);
      if(type==="EXPORT_LOG")return {logs:state.logs};
      if(type==="TICK")return {};
      throw Error("This is a dashboard preview. Load the extension in Chrome to connect to Flow.");
    }
    const result=await chrome.runtime.sendMessage({type,...data});
    if(!result?.ok)throw Error(result?.error||"FlowPilot did not respond.");return result.data;
  }
  function action(id,fn){$(id).addEventListener("click",async e=>{try{await fn(e);}catch(err){notice(err.message,true);}});}
  function show(view){document.querySelectorAll(".view").forEach(el=>el.hidden=el.id!==`view-${view}`);document.querySelectorAll(".tabs button").forEach(el=>el.classList.toggle("selected",el.dataset.view===view));if(view==="assets")loadAssets().catch(e=>notice(e.message,true));}
  document.querySelectorAll(".tabs button").forEach(el=>el.addEventListener("click",()=>show(el.dataset.view)));
  async function refresh(){state=await api("GET_STATE");render();return state;}
  function render() {
    $("modeText").textContent=agentRunning?"Agent working":state.mode==="running"?"Production queue running":state.mode==="paused"?"Paused · progress saved":state.bound?"Connected · ready to create":"Ready when you are";
    $("statusDot").className=`dot ${state.mode}`;$("connectedTo").textContent=state.bound?`Connected: ${state.bound.title||"Flow project"}`:"Open a project in Google Flow, then connect its tab.";
    $("queueCount").textContent=state.jobs.filter(j=>!C.TERMINAL.includes(j.status)).length;
    $("totalMetric").textContent=state.jobs.length;$("doneMetric").textContent=state.jobs.filter(j=>C.TERMINAL.includes(j.status)&&j.status!=="skipped").length;$("reviewMetric").textContent=state.jobs.filter(j=>j.status==="needs_review").length;
    $("queueMessage").textContent=state.lastMessage;
    $("jobList").innerHTML=state.jobs.length?state.jobs.map((job,i)=>{
      const buttons=[];
      if(job.status==='needs_review'&&['project_download','media_download'].includes(job.task))buttons.push(['download','Download again'],['done','Mark done'],['skip','Skip']);
      else if(job.status==="needs_review")buttons.push(["monitor","Monitor existing"],["download","Download only"],["done","Mark done"],["retry","Retry generation"],["skip","Skip"]);
      else if(["complete","generated","skipped"].includes(job.status))buttons.push(["download","Download again"],["remove","Remove"]);
      else if(job.status==="pending")buttons.push(["remove","Remove"]);
      else if(job.status==="prepared")buttons.push(["retry","Reset preparation"],["skip","Skip"]);
      const detail=job.task==='project_download'?`Project ZIP${job.exportItems?` · ${job.exportItems} items`:''}`:`${job.flowAgent?'Native Agent':job.mode} · ${job.ratio} · ${job.outputs} output${job.outputs>1?'s':''}${job.references.length?` · ${job.references.length} reference(s)`:''}`;
      return `<article class="job"><div class="job-head"><span class="job-index">${String(i+1).padStart(2,"0")}</span><span class="job-title">${esc(job.title)}</span><span class="badge ${esc(job.status)}">${esc(job.status.replaceAll("_"," "))}</span></div><div class="job-meta">${esc(detail)}</div>${job.error?`<div class="job-error">${esc(job.error)}</div>`:""}<div class="job-actions">${buttons.map(([cmd,label])=>`<button data-job="${esc(job.id)}" data-action="${cmd}">${label}</button>`).join("")}</div></article>`;
    }).join(""):'<div class="empty">Your next story starts here. Add a scene below.</div>';
    $("logList").innerHTML=state.logs.slice(-35).reverse().map(l=>`<div class="log ${esc(l.level)}"><time>${new Date(l.at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</time><span>${esc(l.message)}</span></div>`).join("")||'<div class="empty">Activity appears here.</div>';
  }
  function settingsForm(){for(const field of ["intervalSeconds","timeoutMinutes","maxSubmissions","downloadLabel","imageDownloadLabel","downloadFolder","filenameTemplate"])$(field).value=state.settings[field]??'';for(const field of ["autoDownload","trustedInput","requireFilenameMatch","agentExpanded"])$(field).checked=state.settings[field];$("selectorsJSON").value=JSON.stringify(state.settings.selectors,null,2);$("sceneMode").value=state.settings.inputMode;$("sceneVideoType").value=state.settings.videoType;$("sceneRatio").value=state.settings.ratio;$("sceneOutputs").value=state.settings.outputs;$("sceneModel").value=state.settings.model;}
  async function tabs(){const rows=await api("LIST_TABS"),old=$("tabSelect").value;$("tabSelect").innerHTML='<option value="">Choose a Flow project…</option>'+rows.map(t=>`<option value="${t.id}" ${t.projectId?"":"disabled"}>${esc(t.title||"Google Flow")}${t.projectId?"":" (open a project first)"}</option>`).join("");$("tabSelect").value=old||state.bound?.tabId||rows.find(t=>t.projectId)?.id||"";}
  function downloadJSON(data,name){const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  action("wide",async()=>{if(demo)return;await chrome.tabs.create({url:chrome.runtime.getURL("panel.html")});});
  action("refreshTabs",tabs);action("connect",async()=>{state=await api("CONNECT",{tabId:$("tabSelect").value});render();notice("Connected to Flow.");});
  action("openFlow",async()=>{if(demo)throw Error("Load the extension in Chrome first.");await chrome.tabs.create({url:"https://flow.google.com/"});});
  action("newProject",async()=>{notice("Creating a Flow project…");await api("CREATE_PROJECT");await refresh();await tabs();notice("New project created and connected.");});
  action("start",async()=>{await api("START");await refresh();});action("pause",async()=>{agentRunning=false;await api("PAUSE");await refresh();});
  action("preview",async()=>{await api("PREVIEW");await refresh();notice("Check the prepared scene in Flow. Start / resume submits it when ready.");});
  action("exportQueue",async()=>downloadJSON(await api("EXPORT"),"flowpilot-queue.json"));action("exportLog",async()=>downloadJSON(await api("EXPORT_LOG"),"flowpilot-activity.json"));
  action("clearFinished",async()=>{await api("CLEAR_FINISHED");await refresh();});
  $("jobList").addEventListener("click",async e=>{
    const b=e.target.closest("button[data-job]");if(!b)return;
    try{
      const job=state.jobs.find(j=>j.id===b.dataset.job),cmd=b.dataset.action;
      if(cmd==="retry"&&job.submittedAt&&!confirm("This scene may already have generated a result. Retrying can use Flow credits again. Create another generation?"))return;
      await api("JOB_ACTION",{id:job.id,action:cmd,acknowledgeDuplicateRisk:cmd==="retry"&&!!job.submittedAt});await refresh();
    }catch(e){notice(e.message,true);}
  });
  $("sceneForm").addEventListener("submit",async e=>{
    e.preventDefault();try{
      const job={title:$("sceneTitle").value||`Scene ${String(state.jobs.length+1).padStart(3,"0")}`,prompt:$("scenePrompt").value,
        mode:$("sceneMode").value,videoType:$("sceneVideoType").value,ratio:$("sceneRatio").value,outputs:Number($("sceneOutputs").value),model:$("sceneModel").value,
        references:$("sceneReferences").value.split("\n").map(x=>x.trim()).filter(Boolean),assetIds:[...$("sceneAssets").selectedOptions].map(o=>o.value),flowAgent:$("sceneNativeAgent").checked,beforeSteps:attachedRecipe};
      Object.assign(job,{resolution:$("sceneResolution").value,duration:$("sceneDuration").value,mediaName:$("sceneMediaName").value,downloadName:$("sceneDownloadName").value,flowSettings:JSON.parse($("sceneFlowSettings").value||'{}')});
      await api("ADD_JOBS",{jobs:[job]});$("sceneTitle").value="";$("scenePrompt").value="";attachedRecipe=[];$("recipeAttached").textContent="";await refresh();notice("Scene added to your queue.");
    }catch(e){notice(e.message,true);}
  });
  function batchOptions(){return {flowAgent:$("batchMode").value==='agent',prefix:$("batchPrefix").value,ratio:$("batchRatio").value,model:$("batchModel").value};}
  function batchPreview(){
    if(!$("batchPrompts").value.trim()){$("batchSummary").textContent='0 prompts · 0 images';return;}
    try{const jobs=C.imageBatch($("batchPrompts").value,batchOptions());$("batchSummary").textContent=`${jobs.length} different prompts · ${jobs.length} images · 1 image per prompt · ${jobs[0].flowAgent?'Native Agent':'Normal'}`;}
    catch(e){$("batchSummary").textContent=e.message;}
  }
  $("batchMode").addEventListener('change',()=>{if(['','Normal','Agent'].includes($("batchPrefix").value))$("batchPrefix").value=$("batchMode").value==='agent'?'Agent':'Normal';batchPreview();});
  for(const id of ['batchPrompts','batchPrefix','batchRatio','batchModel'])$(id).addEventListener('input',batchPreview);
  $("batchForm").addEventListener('submit',async e=>{
    e.preventDefault();try{const jobs=C.imageBatch($("batchPrompts").value,batchOptions());await api('ADD_JOBS',{jobs});$("batchPrompts").value='';batchPreview();await refresh();notice(`${jobs.length} separate prompts added. Each requests 1 image.`);}catch(e){notice(e.message,true);}
  });
  $("importQueue").addEventListener("change",async e=>{try{const file=e.target.files[0];if(!file)return;const kind=file.name.split(".").pop().toLowerCase();await api("ADD_JOBS",{jobs:C.parseImport(await file.text(),kind)});await refresh();notice("Imported scenes as pending. Exported completion statuses are not replayed.");}catch(e){notice(e.message,true);}finally{$("importQueue").value="";}});
  async function loadAssets(){
    const assets=demo?[]:await FlowAssets.list();assetURLs.forEach(URL.revokeObjectURL);assetURLs=[];
    $("assetList").innerHTML=assets.map(a=>{const url=URL.createObjectURL(a.blob);assetURLs.push(url);return `<div class="asset"><img src="${url}" alt="${esc(a.name)}"><div class="asset-name">${esc(a.name)}</div><div class="hint">${Math.round(a.blob.size/1024)} KB · ${esc(a.id.slice(0,8))}</div><button data-rename-asset="${esc(a.id)}" class="text-button">Rename</button> <button data-remove-asset="${esc(a.id)}" class="text-button">Remove</button></div>`;}).join("")||'<div class="empty">Add an avatar, product photo, or a scene reference.</div>';
    const selected=new Set([...$("sceneAssets").selectedOptions].map(x=>x.value));$("sceneAssets").innerHTML=assets.map(a=>`<option value="${esc(a.id)}" ${selected.has(a.id)?"selected":""}>${esc(a.name)}</option>`).join("");
  }
  $("assetFiles").addEventListener("change",async e=>{try{if(demo)throw Error("Install the extension to save images.");for(const file of e.target.files){if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>8*1024*1024)throw Error(`${file.name}: choose a PNG, JPG, or WEBP up to 8 MB.`);await FlowAssets.put({id:crypto.randomUUID(),name:file.name,type:file.type,blob:file,createdAt:Date.now()});}await loadAssets();notice("Images saved locally. Attach them in Add a scene.");}catch(e){notice(e.message,true);}finally{$("assetFiles").value="";}});
  $("assetList").addEventListener("click",async e=>{const id=e.target.closest("[data-remove-asset]")?.dataset.removeAsset;if(!id)return;try{if(state.jobs.some(j=>j.assetIds.includes(id)&&!C.TERMINAL.includes(j.status)))throw Error("This image is attached to an unfinished scene. Remove or finish that scene first.");await FlowAssets.remove(id);await loadAssets();}catch(e){notice(e.message,true);}});
  $("settingsForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("SAVE_SETTINGS",{settings:{intervalSeconds:Number($("intervalSeconds").value),timeoutMinutes:Number($("timeoutMinutes").value),maxSubmissions:Number($("maxSubmissions").value),downloadLabel:$("downloadLabel").value.trim(),imageDownloadLabel:$("imageDownloadLabel").value.trim(),autoDownload:$("autoDownload").checked,trustedInput:$("trustedInput").checked,agentExpanded:$("agentExpanded").checked,downloadFolder:$("downloadFolder").value,filenameTemplate:$("filenameTemplate").value,requireFilenameMatch:$("requireFilenameMatch").checked,selectors:JSON.parse($("selectorsJSON").value)}});await refresh();settingsForm();notice("Settings saved.");}catch(e){notice(e.message,true);}});
  action("grantDebugger",async()=>{if(demo)throw Error("Install the extension first.");const ok=await chrome.permissions.contains({permissions:["debugger"]});if(!ok)throw Error('This build needs debugger permission granted at installation. Review the updated extension permissions in Chrome, then reload this panel.');$("trustedInput").checked=true;notice('Permission is present. Save settings to turn on trusted input for the connected Flow tab.');});
  action("pickControl",async()=>{await api("PICK",{field:$("pickField").value});notice("Click the matching control inside Flow. Escape cancels.");});
  action("diagnose",async()=>{
    const snap=await api("OBSERVE");$("diagnosticOutput").textContent=JSON.stringify({project:snap.title,promptFound:snap.promptFound,generateFound:snap.generateFound,busy:snap.busy,agentActive:snap.agentActive,agentExpanded:snap.agentExpanded,blocker:snap.blocker,settings:snap.settingsSummary,visibleResults:snap.cards.length},null,2);
    const job=state.jobs.find(j=>j.status==="needs_review");$("resultPicker").innerHTML=snap.cards.filter(c=>c.ready).map(c=>`<div class="result-choice">${esc(c.label)} <small>· ${esc(c.type)}</small><div class="row"><button class="text-button" data-download-key="${esc(c.key)}">Download this</button>${job?`<button class="text-button" data-adopt="${esc(c.key)}" data-job="${job.id}">Use for ${esc(job.title)}</button>`:""}</div></div>`).join("");
  });
  $("resultPicker").addEventListener("click",async e=>{try{if(e.target.dataset.adopt)await api("ADOPT_RESULT",{id:e.target.dataset.job,key:e.target.dataset.adopt});if(e.target.dataset.downloadKey)await api("AGENT_DOWNLOAD",{key:e.target.dataset.downloadKey});await refresh();}catch(e){notice(e.message,true);}});
  function planView(value) {
    const steps=value.steps||[value.action];$("agentPlan").classList.remove("empty");
    $("agentPlan").innerHTML=`<div>${esc(value.summary||value.reason||"Next agent action")}</div>`+steps.filter(Boolean).map((s,i)=>`<div class="step"><b>${String(i+1).padStart(2,"0")}</b><div><strong>${esc(s.op)}</strong><pre>${esc(JSON.stringify(s,null,2))}</pre></div></div>`).join("");
  }
  action("inspectAgent",async()=>{const snapshot=await api("AGENT_SNAPSHOT");$("agentPlan").classList.remove("empty");$("agentPlan").innerHTML=`<strong>${snapshot.controls.length} visible controls</strong><pre>${esc(snapshot.controls.map(c=>`${c.id} · ${c.role} · ${c.label}${c.checked?` [${c.checked}]`:""}${c.disabled?" (disabled)":""}`).join("\n"))}</pre>`;});
  action("planAgent",async()=>{
    if($("agentEngine").value==="local")plan=A.localPlan($("agentTask").value,state.settings);
    else {const snapshot=await api("AGENT_SNAPSHOT");plan=await api("AI_PLAN",{task:$("agentTask").value,snapshot,history:[]});plan.engine="ai";}
    planView(plan);$("runAgent").disabled=false;
  });
  async function waitJob(id) {
    while(agentRunning){await sleep(1500);await api("TICK");await refresh();const job=state.jobs.find(j=>j.id===id);if(!job)throw Error("Agent's scene disappeared.");if(job.status==="needs_review")throw Error(job.error);if(C.TERMINAL.includes(job.status))return {status:job.status,results:job.results.map(r=>({label:r.label,downloadState:r.downloadState}))};}
    throw Error("Agent stopped. Queued work remains saved.");
  }
  async function execute(step) {
    if(step.op==="done")return {done:true};
    if(step.op==="configure")return api("AGENT_CONFIGURE",{config:step});
    if(step.op==='set_setting')return api('SET_SETTING',{name:step.name,value:step.value});
    if(step.op==='rename_media')return api('RENAME_MEDIA',{resultId:step.resultId,label:step.label,newName:step.newName});
    if(step.op==='rename_project')return api('RENAME_PROJECT',{newName:step.newName});
    if(step.op==="add_reference")return api("AGENT_REFERENCE",{name:step.name,index:step.index||0});
    if(step.op==="generate"){
      const {jobId}=await api("AGENT_GENERATE",{job:step.job});show("queue");return waitJob(jobId);
    }
    if(step.op==="download") {const {jobId}=await api("AGENT_DOWNLOAD",{resultId:step.resultId,label:step.label,downloadName:step.downloadName});show("queue");return waitJob(jobId);}
    if(step.op==='download_project'){const {jobId}=await api('AGENT_PROJECT_DOWNLOAD',{downloadName:step.downloadName});show('queue');return waitJob(jobId);}
    if(step.op.endsWith("_label")) {
      const snapshot=await api("AGENT_SNAPSHOT"),found=snapshot.controls.filter(c=>c.label===step.label&&!c.disabled);
      if(found.length!==1)throw Error(`The label “${step.label}” matched ${found.length} controls. Inspect the page and use a unique label.`);
      return api("AGENT_ACTION",{action:{op:step.op.replace("_label",""),controlId:found[0].id,value:step.value}});
    }
    return api("AGENT_ACTION",{action:step});
  }
  action("runAgent",async()=>{
    if(!plan)throw Error("Preview a plan first.");agentRunning=true;$("runAgent").disabled=true;$("stopAgent").disabled=false;render();
    const task=$("agentTask").value,history=[];let generations=0;
    try {
      if(plan.engine==="local") {
        for(const step of plan.steps){if(!agentRunning)break;await execute(step);history.push({action:step,result:"complete"});}
      } else {
        const limit=Math.max(1,Math.min(100,Number($("agentStepLimit").value)||30)),generationLimit=Math.max(0,Math.min(20,Number($("agentGenerationLimit").value)||0));
        let done=false;
        for(let i=0;i<limit&&agentRunning;i++) {
          const snapshot=await api("AGENT_SNAPSHOT"),next=await api("AI_PLAN",{task,snapshot,history});planView(next);
          if(next.action.op==="done"){done=true;break;}
          if(next.action.op==="generate"&&generations>=generationLimit)throw Error("The agent's generation limit was reached. Review results before running another task.");
          if(next.action.op==="generate")generations++;
          const result=await execute(next.action);history.push({action:next.action,result});
          await refresh();
        }
        if(agentRunning&&!done)throw Error("Agent step limit reached. Review the page before continuing.");
      }
      if(agentRunning)notice("Agent task finished.");
    }finally{agentRunning=false;$("stopAgent").disabled=true;$("runAgent").disabled=false;await refresh();}
  });
  action("stopAgent",async()=>{agentRunning=false;await api("PAUSE");notice("Agent stopped. Progress is saved.");});
  action("saveAgentConnection",async()=>{if(demo)throw Error("Install the extension first.");const ok=await chrome.permissions.request({origins:["http://127.0.0.1:4318/*"]});if(!ok)return;await api("SET_AGENT_CONNECTION",{token:$("agentToken").value});$("agentToken").value="";notice("Local companion connected for this browser session.");});
  action("recordStart",async()=>{await api("RECORD_START");notice("Recording. Operate Flow, then return here and Stop recording.");});
  action("recordStop",async()=>{const r=await api("RECORD_STOP");$("recipeEditor").value=JSON.stringify(r.steps.map(({label:_label,...s})=>s),null,2);notice(`Captured ${r.steps.length} actions.`);});
  function recipe(){const steps=C.validateSteps(JSON.parse($("recipeEditor").value||"[]"));if(!steps.length)throw Error("Record or paste a workflow first.");return steps;}
  action("replayRecipe",async()=>{await api("REPLAY",{steps:recipe()});notice("Setup workflow completed.");});
  action("useRecipe",async()=>{attachedRecipe=recipe();$("recipeAttached").textContent=`${attachedRecipe.length} setup action(s) attached to the next scene.`;show("queue");notice("Workflow attached. Add the scene to save it.");});
  action("exportRecipe",async()=>downloadJSON({steps:recipe()},"flowpilot-workflow.json"));
  if(demo) {
    const banner=document.createElement("div");banner.className="demo-banner";banner.textContent="Dashboard preview · Install the extension to operate Google Flow.";document.body.prepend(banner);
    state.bound={tabId:1,title:"Studio · My film",url:"https://flow.google.com/project/demo"};
    state.jobs=[{title:"The opening",prompt:"A cinematic opening…",status:"complete"},{title:"Meet the character",prompt:"Introduce the character…",status:"generated"},{title:"A new beginning",prompt:"Morning light…",status:"pending"}].map((j,i)=>({...C.validateJob(j,i),status:j.status}));
    state.lastMessage="Dashboard preview. No browser actions are active.";
  }else {
    chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.flowpilot){state=changes.flowpilot.newValue;render();}});
    setInterval(()=>{api("TICK").catch(()=>{});},2500);
    window.addEventListener("beforeunload",()=>{if(agentRunning)api('PAUSE').catch(()=>{});});
  }
  Promise.resolve().then(refresh).then(async()=>{settingsForm();await tabs();await loadAssets();if(state.recordedSteps)$("recipeEditor").value=JSON.stringify(state.recordedSteps.map(({label:_label,...s})=>s),null,2);}).catch(e=>notice(e.message,true));
  globalThis.FlowPilotPanel={api,refresh,notice,esc,show,loadAssets,getState:()=>state};
})();
