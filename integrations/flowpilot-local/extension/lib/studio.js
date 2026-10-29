/* Narrow Studio contract helpers. No Google credentials, remote provider or page automation. */
(function(root){
  "use strict";
  const BASE="http://127.0.0.1:3457",PATH="/api/flowpilot/bridge",CONNECTION="flowpilotStudioConnection",PENDING="flowpilotStudioPending",JOBS="flowpilotStudioJobs";
  const MAX_REFERENCE=8*1024*1024,MAX_RESULT=30*1024*1024;
  const id=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
  const hash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/i.test(value);
  const imageType=value=>["image/png","image/jpeg","image/webp"].includes(value);
  const basename=value=>String(value||"").split(/[\\/]/).pop();
  const SUPPORTED_TARGET_KINDS=["story_scene","character_reference"];
  const ADAPTER_BUILD="aru-r2-recovery-2026-10-29";
  const ENQUEUE_ACK_ERROR="The scene was queued but Flow did not acknowledge preparation. Inspect the queue before continuing.";
  const ENQUEUE_UNCERTAINTY_ERROR="The job was reserved but preparation acknowledgement is uncertain. Inspect the existing queue; do not generate it again.";
  const REVIEW_ERROR="Inspect this job in the FlowPilot queue and connected Flow tab. No automatic generation retry is allowed.";
  function targetIdentity(contract){
    return contract?.target?.kind==="character_reference"?{kind:"character_reference",masterId:contract.target.masterId,masterRevision:contract.target.masterRevision,slot:contract.target.slot}:{kind:"story_scene",productionId:contract?.productionId,sceneId:contract?.sceneId,sceneRevision:contract?.sceneRevision};
  }
  function sameTarget(a,b){return JSON.stringify(targetIdentity(a))===JSON.stringify(targetIdentity(b));}
  // Retain every raw frozen field, including future fields, for explicit renewal comparison.
  function immutableContract(value){
    const ordered=item=>Array.isArray(item)?item.map(ordered):item&&typeof item==="object"?Object.fromEntries(Object.keys(item).sort().map(key=>[key,ordered(item[key])])):item;
    return JSON.stringify(ordered(Object.fromEntries(Object.entries(value||{}).filter(([key])=>!["authorization","contractHash"].includes(key)))));
  }
  function resultHeaders(contract){
    return contract.target?.kind==="character_reference"?{"x-target-kind":"character_reference","x-master-id":contract.target.masterId,"x-master-revision":String(contract.target.masterRevision),"x-reference-slot":contract.target.slot}:{"x-production-id":contract.productionId,"x-scene-id":contract.sceneId};
  }
  function assertFreshSettings(contract){
    if(contract.target?.kind!=="character_reference")return;
    const time=Date.parse(contract.authorization?.settingsReview?.reviewedAt);
    if(!Number.isFinite(time)||Date.now()-time>15*60000||time-Date.now()>60000)throw Error("Review the current Flow model and credit estimate again before submitting this character job.");
  }
  function validateContract(value,pairId){
    if(!value||![value.id,value.pairId].every(id)||value.pairId!==pairId)throw Error("Studio sent an invalid target identity. Re-pair if necessary.");
    const character=value.target?.kind==="character_reference";
    if(value.target?.kind&&!SUPPORTED_TARGET_KINDS.includes(value.target.kind))throw Error("Studio target kind is unsupported.");
    if(character){
      if(value.version!==2||!id(value.target.masterId)||!Number.isInteger(value.target.masterRevision)||value.target.masterRevision<1||value.target.slot!=="front"||value.productionId||value.sceneId)throw Error("Studio Character Master target identity is invalid.");
      if(!hash(value.targetSnapshotHash)||!id(value.revisionSource?.masterId)||value.revisionSource.masterId===value.target.masterId||!Number.isInteger(value.revisionSource.masterRevision)||value.revisionSource.masterRevision<1||value.revisionSource.slot!=="front"||!hash(value.revisionSource.sha256))throw Error("Studio character snapshot or preserved parent reference is invalid.");
      const review=value.authorization?.settingsReview,time=Date.parse(review?.reviewedAt);
      if(typeof value.model!=="string"||!value.model.trim()||value.model.length>120||review?.confirmed!==true||review.model!==value.model||typeof review.expectedCredits!=="number"||!Number.isFinite(review.expectedCredits)||review.expectedCredits<0||!Number.isFinite(time))throw Error("Review the actual current Flow model and credit estimate before this character generation.");
    }else if(![value.productionId,value.sceneId].every(id)||!Number.isInteger(value.sceneRevision)||value.sceneRevision<1)throw Error("Studio scene revision or identity is invalid.");
    if(!hash(value.promptSha256)||!hash(value.contractHash))throw Error("Studio target fingerprint is invalid.");
    if(typeof value.prompt!=="string"||!value.prompt.trim()||value.prompt.length>20000)throw Error("Studio scene prompt is invalid.");
    if(value.mode!=="Image"||value.ratio!=="16:9"||value.outputs!==1||value.authorization?.generation!==true||value.authorization?.rightsConfirmed!==true)throw Error("Studio must explicitly authorize one 16:9 image with confirmed asset rights.");
    if(typeof value.downloadName!=="string"||!/^[A-Za-z0-9_-]{1,160}$/.test(value.downloadName))throw Error("Studio download identity is invalid.");
    if(!Array.isArray(value.references)||value.references.length>5)throw Error("Studio scene supports at most five exact image references.");
    if(character&&value.references.length!==1)throw Error("A character front revision requires its exact preserved parent reference.");
    const references=value.references.map(reference=>{
      if(!id(reference.id)||!hash(reference.sha256)||!imageType(reference.type)||!Number.isInteger(reference.size)||reference.size<1||reference.size>MAX_REFERENCE)throw Error("A Studio reference is invalid or larger than FlowPilot's 8 MB limit.");
      const url=new URL(reference.url,BASE),expected=`${PATH}/jobs/${encodeURIComponent(value.id)}/references/${encodeURIComponent(reference.id)}`;
      if(url.origin!==BASE||url.pathname!==expected||url.search||url.hash||url.username||url.password)throw Error("Reference transfer must stay on the paired Studio endpoint.");
      return {id:reference.id,label:String(reference.label||reference.id).slice(0,180),sha256:reference.sha256.toLowerCase(),type:reference.type,size:reference.size,url:url.href};
    });
    if(new Set(references.map(reference=>reference.id)).size!==references.length)throw Error("Studio references need distinct identities.");
    if(character&&(references[0].id!=="revision_source_front"||references[0].sha256!==value.revisionSource.sha256.toLowerCase()))throw Error("Character revision must attach the exact preserved parent front hash.");
    const fields={};for(const [key,entry] of Object.entries(value.fields||{})){if(/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(key)&&["string","number","boolean"].includes(typeof entry))fields[key]=typeof entry==="string"?entry.slice(0,6000):entry;}
    if(value.createdAt!==undefined&&(typeof value.createdAt!=="string"||!Number.isFinite(Date.parse(value.createdAt))))throw Error("Studio request creation identity is invalid.");
    const target=character?{version:2,target:targetIdentity(value),model:value.model,targetSnapshotHash:value.targetSnapshotHash,revisionSource:{...value.revisionSource}}: {productionId:value.productionId,sceneId:value.sceneId,sceneRevision:value.sceneRevision};
    return {...target,id:value.id,pairId:value.pairId,prompt:value.prompt,promptSha256:value.promptSha256.toLowerCase(),contractHash:value.contractHash.toLowerCase(),mode:"Image",ratio:"16:9",outputs:1,downloadName:value.downloadName,fields,references,...(value.createdAt!==undefined?{createdAt:value.createdAt}:{}),authorization:{generation:true,rightsConfirmed:true,...(character?{requirementsApproved:value.authorization.requirementsApproved,authorizedAt:value.authorization.authorizedAt,settingsReview:{...value.authorization.settingsReview},...(value.authorization.renewalOf?{renewalOf:value.authorization.renewalOf}:{}),...(value.authorization.preparationContinuationOf?{preparationContinuationOf:value.authorization.preparationContinuationOf,preparationContinuations:Array.isArray(value.authorization.preparationContinuations)?value.authorization.preparationContinuations.map(entry=>({...entry})):[]}:{})}:{})}};
  }
  async function sha256(bytes,cryptoAPI=root.crypto){
    return [...new Uint8Array(await cryptoAPI.subtle.digest("SHA-256",bytes))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
  }
  function identity(contract,extensionJobId){return {...(contract.target?.kind==="character_reference"?{target:targetIdentity(contract)}:{productionId:contract.productionId,sceneId:contract.sceneId}),contractHash:contract.contractHash,extensionJobId};}
  function status(job,attempted){
    if(!job)return attempted?"needs_review":"received";
    if(job.status==="needs_review")return "needs_review";
    if(job.status==="skipped")return "failed";
    if(["complete","generated"].includes(job.status))return "completed";
    return "running";
  }
  function continuationPhase(contract,record,job,nativeState,allowPending=false){
    const marker=record?.continuationPending,markerValid=allowPending?marker?.contractHash===contract?.contractHash&&marker?.reservedAttemptAt===record?.attemptedAt:marker===undefined;
    if(contract?.target?.kind!=="character_reference"||!record||!job||!nativeState||!Number.isSafeInteger(record.attemptedAt)||record.attemptedAt<=0||record.imported!==false||record.blocked||record.receipt||record.renewalPending!==undefined||record.recoveryPending!==undefined||!markerValid||record.preparationContinuationAt!==undefined||typeof record.immutableContract!=="string"||![null,undefined,ENQUEUE_ACK_ERROR,ENQUEUE_UNCERTAINTY_ERROR,REVIEW_ERROR].includes(record.lastError))return false;
    if(record.pairId!==contract.pairId||record.contractHash!==contract.contractHash||record.extensionJobId!==job.id||job.studio?.jobId!==contract.id||job.studio.pairId!==contract.pairId||job.studio.contractHash!==contract.contractHash||job.studio.promptSha256!==contract.promptSha256||!sameTarget(job.studio,contract))return false;
    if(job.status!=="needs_review"||job.error!==ENQUEUE_ACK_ERROR||job.submittedAt!==null||![job.baseline,job.results,job.beforeSteps,job.afterSteps,job.references].every(value=>Array.isArray(value)&&value.length===0)||["projectURL","appliedSettings","namingIndex"].some(key=>Object.prototype.hasOwnProperty.call(job,key)))return false;
    if(job.mode!=="Image"||job.ratio!=="16:9"||job.outputs!==1||job.model!==contract.model||job.prompt!==contract.prompt||job.downloadName!==contract.downloadName||job.flowAgent!==false||job.keepReferences!==false||job.downloadIndex!==0||JSON.stringify(job.assetIds)!==JSON.stringify(contract.references.map(reference=>`studio_${contract.id}_${reference.id}`)))return false;
    return nativeState.mode==="paused"&&nativeState.runSubmissions===0&&nativeState.agentStopAfterJob===job.id&&nativeState.nativeDownload==null&&nativeState.agentBoundary==null&&!nativeState.agentRunning&&nativeState.newProjectCreating==null&&Array.isArray(nativeState.jobs)&&nativeState.jobs.filter(item=>item.id===job.id).length===1&&!nativeState.jobs.some(item=>item.id!==job.id&&!["complete","generated","skipped"].includes(item.status));
  }
  function panelSummary(connection,contract,record,job,nativeState){
    const character=contract?.target?.kind==="character_reference";
    let settingsFresh=true;
    try{assertFreshSettings(contract);}catch{settingsFresh=false;}
    return {connected:!!connection,version:"1.3.1",adapterVersion:1,adapterBuild:ADAPTER_BUILD,supportedTargetKinds:SUPPORTED_TARGET_KINDS,scene:contract?{id:character?contract.target.masterId:contract.sceneId,kind:character?"character_reference":"story_scene",productionId:contract.productionId,revision:character?contract.target.masterRevision:contract.sceneRevision,label:contract.fields?.sceneLabel||contract.fields?.label||(character?"Character Master front":contract.sceneId),prompt:contract.prompt,fields:contract.fields,model:contract.model||null,settingsReview:contract.authorization?.settingsReview||null,references:contract.references.map(reference=>({label:reference.label,sha256:reference.sha256,type:reference.type,size:reference.size}))}:null,
      studioJobId:contract?.id||null,extensionJobId:record?.extensionJobId||null,authorizationHash:contract?.contractHash||null,status:record?.imported?"imported_pending_review":record?.blocked||record?.renewalPending||record?.recoveryPending||record?.continuationPending?"needs_review":contract?status(job,record?.attemptedAt):"idle",canGenerate:!!connection&&!!contract&&settingsFresh&&!record?.attemptedAt&&!record?.blocked&&!record?.renewalPending&&!record?.recoveryPending&&!record?.continuationPending&&(!character||record?.attemptedAt===null&&!job),canRenew:character&&!!connection&&record?.attemptedAt===null&&record?.imported===false&&!job&&!record?.blocked&&!record?.receipt&&!record?.lastError&&!record?.renewalPending&&!record?.recoveryPending&&!record?.continuationPending&&typeof record?.immutableContract==="string"&&Number.isFinite(Date.parse(contract?.createdAt)),canContinuePreparation:!!connection&&continuationPhase(contract,record,job,nativeState),canImport:!!connection&&!!record?.receipt&&!record?.imported&&!record?.blocked&&!record?.recoveryPending&&!record?.continuationPending&&["complete","generated"].includes(job?.status),receipt:record?.receipt||null,lastError:record?.lastError||null,
      capabilities:{scenePrompts:true,settings:true,referenceUpload:true,oneImageJob:true,completionMonitoring:true,nativeDownload:true,resultImport:"creator_selects_exact_downloaded_file",artworkApproval:"Studio creator review required"}};
  }
  const api={BASE,PATH,CONNECTION,PENDING,JOBS,MAX_REFERENCE,MAX_RESULT,SUPPORTED_TARGET_KINDS,ADAPTER_BUILD,ENQUEUE_ACK_ERROR,ENQUEUE_UNCERTAINTY_ERROR,REVIEW_ERROR,id,hash,imageType,basename,targetIdentity,sameTarget,immutableContract,resultHeaders,assertFreshSettings,validateContract,sha256,identity,status,continuationPhase,panelSummary};
  root.FlowStudio=api;if(typeof module==="object"&&module.exports)module.exports=api;
})(typeof globalThis!=="undefined"?globalThis:this);
