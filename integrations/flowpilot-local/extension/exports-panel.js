/* global FlowDiagnosticExport, FlowStudio, chrome, Blob */
/* User-operated local JSON only. No page, queue, pairing or provider actions. */
(()=>{
  "use strict";
  const panel=globalThis.FlowPilotPanel;if(!panel)return;
  const queueButton=document.getElementById("exportQueue"),logButton=document.getElementById("exportLog");
  if(!queueButton||!logButton)return;
  let busy=false;
  async function context(){
    const preview=!globalThis.chrome?.runtime?.id;
    if(preview)return {preview:true};
    // Read only the frozen pending request and its job record, never connection credentials.
    const saved=await chrome.storage.local.get([FlowStudio.PENDING,FlowStudio.JOBS]);
    const pending=saved[FlowStudio.PENDING],record=pending&&saved[FlowStudio.JOBS]?.[pending.id];
    return {pending,record,preview:false,extensionVersion:chrome.runtime.getManifest?.().version,extensionId:chrome.runtime.id};
  }
  async function exportFile(kind,filename){
    if(busy)return;
    busy=true;queueButton.disabled=true;logButton.disabled=true;
    let url=null,anchor=null;
    try{
      const snapshot=await panel.api("GET_STATE");
      const data=await FlowDiagnosticExport[kind](snapshot,await context());
      const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
      url=URL.createObjectURL(blob);anchor=document.createElement("a");
      anchor.href=url;anchor.download=filename;document.body.appendChild(anchor);anchor.click();
      panel.notice(`Download requested: ${filename}. Redacted diagnostic JSON only; no job or generation changed.`);
    }catch{
      panel.notice("Diagnostic export could not be saved. The job and pairing were kept unchanged. Reopen this existing panel and try the export again; do not retry generation.",true);
    }finally{
      anchor?.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),1000);
      busy=false;queueButton.disabled=false;logButton.disabled=false;
    }
  }
  queueButton.addEventListener("click",()=>exportFile("queue","flowpilot-queue.json"));
  logButton.addEventListener("click",()=>exportFile("activity","flowpilot-activity.json"));
})();
