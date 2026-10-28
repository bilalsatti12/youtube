/* Narrow Studio contract helpers. No Google credentials, remote provider or page automation. */
(function(root){
  "use strict";
  const BASE="http://127.0.0.1:3457",PATH="/api/flowpilot/bridge",CONNECTION="flowpilotStudioConnection",PENDING="flowpilotStudioPending",JOBS="flowpilotStudioJobs";
  const MAX_REFERENCE=8*1024*1024,MAX_RESULT=30*1024*1024;
  const id=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
  const hash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/i.test(value);
  const imageType=value=>["image/png","image/jpeg","image/webp"].includes(value);
  const basename=value=>String(value||"").split(/[\\/]/).pop();
  function validateContract(value,pairId){
    if(!value||![value.id,value.productionId,value.sceneId,value.pairId].every(id)||value.pairId!==pairId)throw Error("Studio sent an invalid scene identity. Re-pair if necessary.");
    if(!Number.isInteger(value.sceneRevision)||value.sceneRevision<1||!hash(value.promptSha256)||!hash(value.contractHash))throw Error("Studio scene revision or fingerprint is invalid.");
    if(typeof value.prompt!=="string"||!value.prompt.trim()||value.prompt.length>20000)throw Error("Studio scene prompt is invalid.");
    if(value.mode!=="Image"||value.ratio!=="16:9"||value.outputs!==1||value.authorization?.generation!==true||value.authorization?.rightsConfirmed!==true)throw Error("Studio must explicitly authorize one 16:9 image with confirmed asset rights.");
    if(typeof value.downloadName!=="string"||!/^[A-Za-z0-9_-]{1,160}$/.test(value.downloadName))throw Error("Studio download identity is invalid.");
    if(!Array.isArray(value.references)||value.references.length>5)throw Error("Studio scene supports at most five exact image references.");
    const references=value.references.map(reference=>{
      if(!id(reference.id)||!hash(reference.sha256)||!imageType(reference.type)||!Number.isInteger(reference.size)||reference.size<1||reference.size>MAX_REFERENCE)throw Error("A Studio reference is invalid or larger than FlowPilot's 8 MB limit.");
      const url=new URL(reference.url,BASE),expected=`${PATH}/jobs/${encodeURIComponent(value.id)}/references/${encodeURIComponent(reference.id)}`;
      if(url.origin!==BASE||url.pathname!==expected||url.search||url.hash||url.username||url.password)throw Error("Reference transfer must stay on the paired Studio endpoint.");
      return {id:reference.id,label:String(reference.label||reference.id).slice(0,180),sha256:reference.sha256.toLowerCase(),type:reference.type,size:reference.size,url:url.href};
    });
    if(new Set(references.map(reference=>reference.id)).size!==references.length)throw Error("Studio references need distinct identities.");
    const fields={};for(const [key,entry] of Object.entries(value.fields||{})){if(/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(key)&&["string","number","boolean"].includes(typeof entry))fields[key]=typeof entry==="string"?entry.slice(0,6000):entry;}
    return {id:value.id,productionId:value.productionId,sceneId:value.sceneId,sceneRevision:value.sceneRevision,pairId:value.pairId,prompt:value.prompt,promptSha256:value.promptSha256.toLowerCase(),contractHash:value.contractHash.toLowerCase(),mode:"Image",ratio:"16:9",outputs:1,downloadName:value.downloadName,fields,references,authorization:{generation:true,rightsConfirmed:true}};
  }
  async function sha256(bytes,cryptoAPI=root.crypto){
    return [...new Uint8Array(await cryptoAPI.subtle.digest("SHA-256",bytes))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
  }
  function identity(contract,extensionJobId){return {productionId:contract.productionId,sceneId:contract.sceneId,contractHash:contract.contractHash,extensionJobId};}
  function status(job,attempted){
    if(!job)return attempted?"needs_review":"received";
    if(job.status==="needs_review")return "needs_review";
    if(job.status==="skipped")return "failed";
    if(["complete","generated"].includes(job.status))return "completed";
    return "running";
  }
  function panelSummary(connection,contract,record,job){
    return {connected:!!connection,version:"1.3.1",adapterVersion:1,scene:contract?{id:contract.sceneId,productionId:contract.productionId,revision:contract.sceneRevision,label:contract.fields?.sceneLabel||contract.fields?.label||contract.sceneId,prompt:contract.prompt,fields:contract.fields,references:contract.references.map(reference=>({label:reference.label,sha256:reference.sha256,type:reference.type,size:reference.size}))}:null,
      studioJobId:contract?.id||null,extensionJobId:record?.extensionJobId||null,status:record?.imported?"imported_pending_review":record?.blocked?"needs_review":contract?status(job,record?.attemptedAt):"idle",canGenerate:!!contract&&!record?.attemptedAt&&!record?.blocked,canImport:!!record?.receipt&&!record?.imported&&!record?.blocked&&["complete","generated"].includes(job?.status),receipt:record?.receipt||null,lastError:record?.lastError||null,
      capabilities:{scenePrompts:true,settings:true,referenceUpload:true,oneImageJob:true,completionMonitoring:true,nativeDownload:true,resultImport:"creator_selects_exact_downloaded_file",artworkApproval:"Studio creator review required"}};
  }
  const api={BASE,PATH,CONNECTION,PENDING,JOBS,MAX_REFERENCE,MAX_RESULT,id,hash,imageType,basename,validateContract,sha256,identity,status,panelSummary};
  root.FlowStudio=api;if(typeof module==="object"&&module.exports)module.exports=api;
})(typeof globalThis!=="undefined"?globalThis:this);
