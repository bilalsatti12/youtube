/* global TextEncoder, Blob, atob, FlowStudioBridge, chrome, crypto, FlowAssets, FlowCore, FlowStudio, locked, state, target, enqueueSingle, tick */
/* Small paired loopback adapter; the existing FlowPilot queue owns all Flow actions. */
(function(root){
  "use strict";
  function create(dependencies){
    const {chrome,fetch,crypto,assets,core,getState,assertTarget,enqueueSingle,tick,preflight,prepareContinuation,commitContinuation,pauseContinuation}=dependencies,S=dependencies.studio||root.FlowStudio;
    const diagnostics=dependencies.diagnostics||root.FlowDiagnosticExport||(typeof module==="object"&&module.exports?require("./lib/diagnostic-export"):null);
    const load=async key=>(await chrome.storage.local.get(key))[key];
    const store=async(key,value)=>chrome.storage.local.set({[key]:value});
    async function connection(){const value=await load(S.CONNECTION);if(!value||!S.id(value.pairId)||typeof value.token!=="string"||!value.token)throw Error("Pair FlowPilot with Studio first.");return value;}
    async function request(route,{method="POST",body,raw=false,binary=false,headers={}}={},pair){
      const auth=pair||await connection();
      const response=await fetch(S.BASE+S.PATH+route,{method,headers:{...(raw?{}:{"Content-Type":"application/json"}),Authorization:`Bearer ${auth.token}`,...headers},body:body===undefined?undefined:raw?body:JSON.stringify(body),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(20000)});
      if(binary){
        if(!response.ok){
          const payload=await response.json().catch(()=>({}));
          const reason=payload.error==="Only the paired Chrome extension may use the bridge"?"; extension origin was not accepted":payload.error==="Extension origin is not paired"?"; extension pairing origin changed":"";
          throw Error(`Studio reference transfer was refused (HTTP ${response.status}${reason}). Keep the existing job and pairing; inspect its authorization before any manual retry.`);
        }
        return response;
      }
      let payload;try{payload=await response.json();}catch{throw Error("Studio returned an invalid bridge response.");}
      if(!response.ok||payload.success===false)throw Error(response.status===401||response.status===403?"Studio pairing or scene authorization expired. Re-pair before continuing.":"Studio refused this scene operation. Review its current scene status.");
      return payload.result;
    }
    async function current(){
      const auth=await load(S.CONNECTION),contract=await load(S.PENDING),records=await load(S.JOBS)||{},record=contract&&records[contract.id],job=record&&getState().jobs.find(item=>item.id===record.extensionJobId);
      return {auth,contract,records,record,job};
    }
    async function localDiagnostics(){
      const auth=await load(S.CONNECTION),pending=await load(S.PENDING),saved=await load(S.JOBS),native=getState()?.jobs;
      const object=value=>!!value&&typeof value==="object"&&!Array.isArray(value),validStore=object(saved),entries=validStore?Object.entries(saved):[];
      const records=entries.sort((a,b)=>(Number(b[1]?.receivedAt)||0)-(Number(a[1]?.receivedAt)||0)).slice(0,10).map(([key,value])=>{
        const record=object(value)?value:{},samePending=S.id(key)&&pending?.id===key;
        return {jobId:S.id(key)?key:null,recordValid:object(value),pairIdPrefix:S.id(record.pairId)?record.pairId.slice(0,12):null,contractHashPrefix:S.hash(record.contractHash)?record.contractHash.slice(0,12):null,extensionJobId:S.id(record.extensionJobId)?record.extensionJobId:null,
          explicitAttempt:record.attemptedAt===null?"never_attempted":typeof record.attemptedAt==="number"&&Number.isFinite(record.attemptedAt)&&record.attemptedAt>0?"attempted":"missing_or_invalid",imported:typeof record.imported==="boolean"?record.imported:null,blocked:!!record.blocked,hasReceipt:!!record.receipt,hasError:!!record.lastError,renewalUncertain:record.renewalPending!==undefined,recoveryUncertain:record.recoveryPending!==undefined,
          matchingNativeQueueEntries:Array.isArray(native)&&S.id(record.extensionJobId)?native.filter(job=>job?.id===record.extensionJobId).length:null,
          matchesConnectionPair:S.id(auth?.pairId)?S.id(record.pairId)&&record.pairId===auth.pairId:null,matchesPendingPair:samePending?S.id(record.pairId)&&S.id(pending.pairId)&&record.pairId===pending.pairId:null,matchesPendingHash:samePending?S.hash(record.contractHash)&&S.hash(pending.contractHash)&&record.contractHash===pending.contractHash:null};
      });
      return {connectionStored:auth!==undefined,pendingJobId:S.id(pending?.id)?pending.id:null,recordStorePresent:saved!==undefined,recordStoreValid:validStore,savedRecordCount:entries.length,truncated:entries.length>records.length,nativeQueueReadable:Array.isArray(native),records};
    }
    async function reviewedTarget(record,projectId=record?.continuationFlowProjectId!==undefined?record.continuationFlowProjectId:record?.recoveryFlowProjectId){
      const tab=await assertTarget();
      if(projectId!==undefined&&(typeof projectId!=="string"||core.projectID(tab?.url)!==projectId))throw Error("Return to the original creator-authorized Flow project before continuing this front job.");
      return tab;
    }
    async function recoveryRequest(route,body){
      const response=await fetch(S.BASE+S.PATH+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(15000)});
      let payload;try{payload=await response.json();}catch{throw Error("Studio did not acknowledge connection recovery. Keep the existing job; no retry is automatic.");}
      if(!response.ok||payload.success===false)throw Error("Studio refused this connection recovery. Keep the existing job and pairing; inspect the recovery code and saved job state.");
      return payload.result;
    }
    async function validateRecoveryJob(value,pairId){
      const empty=object=>!!object&&typeof object==="object"&&!Array.isArray(object)&&Object.keys(object).length===0;
      if(!value||value.targetKind!=="character_reference"||value.state!=="received"||!S.id(value.extensionJobId)||!empty(value.receipt)||!empty(value.result)||value.lastError!==null||value.id!==value.contract?.id||value.contractHash!==value.contract?.contractHash)throw Error("Recovery requires the exact unused received front job without results or errors.");
      const contract=S.validateContract(value.contract,pairId),{contractHash,...unsigned}=value.contract;
      if(contract.target?.kind!=="character_reference"||!S.sameTarget(value,contract)||contract.authorization.requirementsApproved!==true||!Number.isFinite(Date.parse(contract.createdAt))||await S.sha256(new TextEncoder().encode(contract.prompt),crypto)!==contract.promptSha256||await S.sha256(new TextEncoder().encode(JSON.stringify(unsigned)),crypto)!==contractHash)throw Error("The preserved front job did not pass connection recovery integrity checks.");
      return contract;
    }
    async function restoreConnection(code){
      if(typeof code!=="string"||!code.trim()||code.length>80)throw Error("Enter the short-lived connection recovery code from Studio.");
      if(await load(S.CONNECTION)!==undefined)throw Error("A saved Studio connection already exists. Inspect it; recovery cannot replace it.");
      const records=await load(S.JOBS)||{},pending=await load(S.PENDING);
      if(Object.values(records).some(record=>record?.recoveryPending))throw Error("An earlier connection recovery is uncertain. Keep the existing job; do not retry recovery.");
      const metadata={code:code.trim(),version:"1.3.1",adapterVersion:1,adapterBuild:S.ADAPTER_BUILD,supportedTargetKinds:S.SUPPORTED_TARGET_KINDS};
      const preview=await recoveryRequest("/restore-preview",metadata),contract=await validateRecoveryJob(preview?.job,preview?.pairId),record=records[contract.id],jobId=preview.job.extensionJobId;
      if(typeof preview.flowProjectId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(preview.flowProjectId))throw Error("The connection recovery code lacks its original authorized Flow project.");
      if(!Object.prototype.hasOwnProperty.call(records,contract.id)||!record||record.pairId!==preview.pairId||record.contractHash!==contract.contractHash||record.extensionJobId!==jobId||record.attemptedAt!==null||record.imported!==false||record.blocked||record.receipt||record.lastError||record.renewalPending!==undefined||record.recoveryPending!==undefined)throw Error("This Chrome profile lacks an intact saved unused-job record. Connection recovery cannot invent or reset its attempt history.");
      const jobs=getState().jobs;
      if(!Array.isArray(jobs)||getState().mode==="running"||jobs.some(item=>item.id===jobId||core.ACTIVE.includes(item.status)))throw Error("An existing native queue entry or active job prevents connection recovery. No job will be reset or repeated.");
      if(record.immutableContract&&record.immutableContract!==S.immutableContract(preview.job.contract))throw Error("The frozen saved job changed. Connection recovery is blocked.");
      if(pending!==undefined){
        if(!pending||pending.id!==contract.id||pending.pairId!==preview.pairId||pending.contractHash!==contract.contractHash)throw Error("Another pending Studio request prevents connection recovery.");
        const incoming={...contract};if(pending.createdAt===undefined)delete incoming.createdAt;
        if(S.immutableContract(pending)!==S.immutableContract(incoming))throw Error("The saved pending front request changed. Connection recovery is blocked.");
      }
      await reviewedTarget(record,preview.flowProjectId);
      const recoveryPending={contractHash:contract.contractHash,flowProjectId:preview.flowProjectId,requestedAt:Date.now()};record.recoveryPending=recoveryPending;
      await store(S.JOBS,records);
      try{
        const response=await recoveryRequest("/restore-connection",{...metadata,jobId:contract.id,flowProjectId:preview.flowProjectId,...S.identity(contract,jobId),confirmUnused:true,attemptedAt:null,queueEntries:0});
        const restored=await validateRecoveryJob(response?.job,preview.pairId);
        if(response?.restored!==true||response.pairId!==preview.pairId||response.flowProjectId!==preview.flowProjectId||typeof response.token!=="string"||!/^[a-f0-9]{64}$/i.test(response.token)||JSON.stringify(response.job)!==JSON.stringify(preview.job)||getState().jobs.some(item=>item.id===jobId))throw Error("Connection recovery did not preserve the exact saved request.");
        await reviewedTarget(record,preview.flowProjectId);
        record.immutableContract=S.immutableContract(preview.job.contract);record.connectionRestoredAt=Date.now();record.recoveryFlowProjectId=preview.flowProjectId;delete record.recoveryPending;
        await chrome.storage.local.set({[S.CONNECTION]:{pairId:response.pairId,token:response.token},[S.PENDING]:restored,[S.JOBS]:records});
        return S.panelSummary({pairId:response.pairId},restored,record,null);
      }catch(error){
        record.recoveryPending=recoveryPending;record.lastError="Connection recovery acknowledgement is uncertain. Keep this job and pairing; no automatic recovery or generation retry is allowed.";
        await store(S.JOBS,records);throw Error(record.lastError);
      }
    }
    async function postStatus(contract,record,state,error,receipt,nativeDiagnostic){
      return request(`/jobs/${encodeURIComponent(contract.id)}/status`,{body:{...S.identity(contract,record.extensionJobId),status:state,...(error?{error}:{}),...(receipt?{receipt}:{}),...(nativeDiagnostic?{nativeDiagnostic}:{})}});
    }
    async function receipt(job,contract){
      if(!job||!["complete","generated"].includes(job.status)||job.results.length!==1||!Number.isInteger(job.results[0].downloadId)||job.results[0].downloadState!=="complete")return null;
      const result=job.results[0],[item]=await chrome.downloads.search({id:result.downloadId});
      if(!item||item.id!==result.downloadId||item.state!=="complete")return null;
      const filename=S.basename(item.filename);
      const expected=new RegExp(`^${contract.downloadName}(?: \\([1-9]\\d*\\))?\\.(?:png|jpg|jpeg|webp)$`,"i");
      if(filename!==result.savedFilename||!expected.test(filename))throw Error("The exact Studio download could not be verified. Inspect this job in Chrome Downloads.");
      return {downloadId:item.id,filename,...(Number.isFinite(item.fileSize)&&item.fileSize>0?{size:item.fileSize}:{})};
    }
    async function sync(){
      const context=await current();if(!context.auth||!context.contract||!context.record)return S.panelSummary(context.auth,context.contract,context.record,context.job);
      const {contract,records,record,job}=context;
      if(record.pairId!==context.auth.pairId||record.contractHash!==contract.contractHash)throw Error("Studio job identity changed. No generation will be repeated.");
      if(record.blocked||record.renewalPending||record.recoveryPending||record.continuationPending)return S.panelSummary(context.auth,contract,record,job,getState());
      if(!record.imported){
        const state=S.status(job,record.attemptedAt);
        const verifiedReceipt=await receipt(job,contract);
        record.receipt=verifiedReceipt||record.receipt||null;
        const nativeDiagnostic=diagnostics.nativeDiagnostic(getState(),{pending:contract,record,verifiedReceipt});
        const error=["needs_review","failed"].includes(state)?nativeDiagnostic?.error.present?nativeDiagnostic.error.message:S.REVIEW_ERROR:null;
        record.nativeDiagnostic=nativeDiagnostic;
        record.lastError=error;
        await store(S.JOBS,records);
        const response=await postStatus(contract,record,state,error,record.receipt,nativeDiagnostic),serverState=response?.state||response?.status||response?.job?.status;
        if(serverState==="imported_pending_review") {record.imported=true;record.importedAt=Date.now();record.lastError=null;await store(S.JOBS,records);}
      }
      return S.panelSummary(context.auth,contract,record,job,getState());
    }
    async function pair(code){
      if(typeof code!=="string"||!code.trim()||code.length>80)throw Error("Enter the pairing code shown in Studio.");
      if(Object.values(await load(S.JOBS)||{}).some(record=>record?.recoveryPending))throw Error("Resolve the uncertain existing connection recovery before pairing. No job or pairing will be reset.");
      const response=await fetch(S.BASE+S.PATH+"/pair",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:code.trim(),version:"1.3.1",adapterVersion:1,adapterBuild:S.ADAPTER_BUILD,supportedTargetKinds:S.SUPPORTED_TARGET_KINDS}),credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(15000)});
      const payload=await response.json();const value=payload.result;
      if(!response.ok||payload.success===false||!value||!S.id(value.pairId)||typeof value.token!=="string"||!value.token)throw Error("Studio pairing was refused. Request a fresh code in Studio.");
      await store(S.CONNECTION,{pairId:value.pairId,token:value.token});await chrome.storage.local.remove(S.PENDING);return S.panelSummary({pairId:value.pairId},null,null,null);
    }
    async function poll(){
      const auth=await load(S.CONNECTION);
      if(!auth){
        const record=Object.values(await load(S.JOBS)||{}).find(item=>item?.recoveryPending);
        return {...S.panelSummary(null,null,record,null),lastError:record?.lastError||"No saved Studio connection in this Chrome profile. Restore the existing job connection; do not reset its pairing."};
      }
      const result=await request("/poll",{body:{version:"1.3.1",adapterVersion:1,adapterBuild:S.ADAPTER_BUILD,supportedTargetKinds:S.SUPPORTED_TARGET_KINDS}});
      if(!result?.job&&result?.blocked){
        const blocked=await current();
        if(blocked.record){blocked.record.blocked=true;blocked.record.lastError=String(result.message||"Studio scene requirements changed; review and authorize the scene again.").replace(/(?:https?|chrome-extension):\/\/\S+/g,"[endpoint]").replace(/Bearer\s+\S+/gi,"[redacted]").slice(0,350);await store(S.JOBS,blocked.records);return S.panelSummary(auth,blocked.contract,blocked.record,blocked.job);}
        return {...S.panelSummary(auth,null,null,null),status:"needs_review",lastError:"Studio scene requirements need review before a generation can be received."};
      }
      if(result?.job){
        const contract=S.validateContract(result.job,auth.pairId);
        if(await S.sha256(new TextEncoder().encode(contract.prompt),crypto)!==contract.promptSha256)throw Error("Studio prompt fingerprint changed; generation is blocked.");
        const existing=await current();
        if(existing.contract?.id!==contract.id&&existing.record&&!existing.record.imported&&existing.record.attemptedAt&&!['complete','generated','skipped'].includes(existing.job?.status))throw Error("Resolve the current Studio scene before receiving another one.");
        const records=existing.records,record=records[contract.id];
        if(contract.target?.kind==="character_reference"&&!record&&(result.jobState!=="queued"||getState().jobs.some(item=>item.id===`studio_${contract.id}`)))throw Error("Saved character job history is missing. Receiving this request cannot recreate an unused attempt record or reset an existing native queue entry.");
        if(record&&(record.contractHash!==contract.contractHash||record.pairId!==contract.pairId))throw Error("A Studio job identity was reused with different content. Generation is blocked.");
        if(record?.renewalPending||record?.recoveryPending||record?.continuationPending)return S.panelSummary(auth,existing.contract,record,existing.job,getState());
        if(record&&existing.contract?.id===contract.id){
          const previous={...existing.contract},incoming={...contract};
          // Earlier adapters omitted creation metadata. Only the same authenticated
          // contract hash may hydrate it; all already-cached frozen fields must agree.
          if(previous.createdAt===undefined)delete incoming.createdAt;
          if(S.immutableContract(previous)!==S.immutableContract(incoming)||record.immutableContract&&record.immutableContract!==S.immutableContract(result.job))throw Error("Studio frozen request changed while retaining its identity. Generation is blocked.");
        }
        records[contract.id]=record||{pairId:contract.pairId,contractHash:contract.contractHash,extensionJobId:`studio_${contract.id}`,receivedAt:Date.now(),attemptedAt:null,imported:false};
        records[contract.id].immutableContract=S.immutableContract(result.job);
        records[contract.id].blocked=false;
        await store(S.JOBS,records);await store(S.PENDING,contract);
      }
      return sync();
    }
    async function renewAuthorization(message){
      const {auth,contract,records,record,job}=await current();
      if(!auth||!contract||contract.id!==message.studioJobId||contract.target?.kind!=="character_reference"||!record||record.pairId!==auth.pairId||contract.pairId!==auth.pairId||record.contractHash!==contract.contractHash)throw Error("Receive this exact character job before renewing its authorization.");
      if(record.attemptedAt!==null||record.imported!==false||record.blocked||record.receipt||record.lastError||record.renewalPending||record.recoveryPending||record.continuationPending||job||getState().jobs.some(item=>item.id===record.extensionJobId))throw Error("This job has an attempt, queue entry or uncertain state. Authorization cannot be renewed or generation repeated.");
      if(typeof record.immutableContract!=="string"||!Number.isFinite(Date.parse(contract.createdAt)))throw Error("Receive / refresh the unchanged existing job once before reviewing renewal.");
      if(["confirmUnused","settingsReviewed","authorizeCreditUse","rightsConfirmed","requirementsApproved"].some(key=>message[key]!==true)||typeof message.model!=="string"||message.model!==contract.model||typeof message.expectedCredits!=="number"||!Number.isFinite(message.expectedCredits)||message.expectedCredits<0||message.expectedCredits!==contract.authorization?.settingsReview?.expectedCredits)throw Error("Personally review the same actual model and displayed credits, then explicitly authorize this one unused job. Changed settings require review.");
      if(await S.sha256(new TextEncoder().encode(contract.prompt),crypto)!==contract.promptSha256)throw Error("The frozen character prompt changed. Renewal is blocked.");
      await reviewedTarget(record);
      const renewalPending={contractHash:contract.contractHash,requestedAt:Date.now()};
      record.renewalPending=renewalPending;
      await store(S.JOBS,records);
      try {
        const response=await request(`/jobs/${encodeURIComponent(contract.id)}/renew-authorization`,{body:{...S.identity(contract,record.extensionJobId),confirmUnused:true,settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:message.model,expectedCredits:message.expectedCredits}});
        const next=response?.job,raw=next?.contract;
        if(next?.id!==contract.id||next.state!=="received"||next.extensionJobId!==record.extensionJobId||next.contractHash!==raw?.contractHash||!S.hash(raw?.contractHash)||raw.contractHash===contract.contractHash||raw.authorization?.renewalOf!==contract.contractHash||raw.authorization?.requirementsApproved!==true||raw.authorization?.settingsReview?.expectedCredits!==message.expectedCredits||S.immutableContract(raw)!==record.immutableContract)throw Error("The renewed contract did not preserve the exact unused character request.");
        const renewed=S.validateContract(raw,auth.pairId),{contractHash,...hashed}=raw;
        S.assertFreshSettings(renewed);
        if(renewed.model!==message.model||await S.sha256(new TextEncoder().encode(renewed.prompt),crypto)!==contract.promptSha256||await S.sha256(new TextEncoder().encode(JSON.stringify(hashed)),crypto)!==contractHash||getState().jobs.some(item=>item.id===record.extensionJobId))throw Error("Renewal integrity or queue identity changed. No generation may be repeated.");
        record.renewalHistory=[...(record.renewalHistory||[]),{previousContractHash:contract.contractHash,contractHash:renewed.contractHash,reviewedAt:renewed.authorization.settingsReview.reviewedAt}];
        record.contractHash=renewed.contractHash;
        delete record.renewalPending;
        await chrome.storage.local.set({[S.JOBS]:records,[S.PENDING]:renewed});
        return S.panelSummary(auth,renewed,record,null);
      } catch(error) {
        // A server response can be lost after its CAS succeeds. Never retry or adopt
        // another hash through polling; retain this durable uncertainty marker.
        record.renewalPending=renewalPending;
        record.lastError="Authorization renewal acknowledgement is uncertain. Keep this job and pairing; no automatic renewal or generation retry is allowed.";
        await store(S.JOBS,records);
        throw Error(record.lastError);
      }
    }
    async function continuePreparation(message){
      const {auth,contract,records,record,job}=await current();
      if(!auth||!contract||contract.id!==message.studioJobId||record?.pairId!==auth.pairId||contract.pairId!==auth.pairId||!S.continuationPhase(contract,record,job,getState()))throw Error("This exact reserved job lacks proof that preparation never started. Keep its queue and attempt history unchanged.");
      if(["settingsReviewed","authorizeCreditUse","rightsConfirmed","requirementsApproved"].some(key=>message[key]!==true)||message.model!==contract.model||typeof message.expectedCredits!=="number"||!Number.isFinite(message.expectedCredits)||message.expectedCredits<0||message.expectedCredits!==contract.authorization.settingsReview.expectedCredits)throw Error("Freshly review the same Flow model, known expected credits, reference rights and this one reserved front before continuing preparation.");
      if([preflight,prepareContinuation,commitContinuation,pauseContinuation].some(helper=>typeof helper!=="function"))throw Error("Reload the updated native preparation helpers before continuing this reserved job.");
      if(await S.sha256(new TextEncoder().encode(contract.prompt),crypto)!==contract.promptSha256)throw Error("The reserved prompt fingerprint changed. Preparation remains paused.");
      const tab=await preflight(),flowProjectId=core.projectID(tab?.url);
      if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(flowProjectId||""))throw Error("Connect the exact creator-reviewed Flow project before continuing preparation.");
      if(record.recoveryFlowProjectId!==undefined&&record.recoveryFlowProjectId!==flowProjectId)throw Error("The preserved authorized Flow project changed.");
      const pending={contractHash:contract.contractHash,reservedAttemptAt:record.attemptedAt,flowProjectId,requestedAt:Date.now()};
      record.continuationPending=pending;let renewed;
      try{
        await store(S.JOBS,records);
        const acknowledged=await prepareContinuation(contract,record);
        if(acknowledged?.acknowledged!==true||acknowledged.flowProjectId!==flowProjectId||!S.continuationPhase(contract,record,job,getState(),true))throw Error("The native preparation boundary was not acknowledged or changed.");
        const response=await request(`/jobs/${encodeURIComponent(contract.id)}/continue-preparation`,{body:{...S.identity(contract,record.extensionJobId),settingsReviewed:true,authorizeCreditUse:true,rightsConfirmed:true,requirementsApproved:true,model:message.model,expectedCredits:message.expectedCredits,preparationProof:{phase:"enqueue_ack_failed",reservedAttemptAt:record.attemptedAt,flowProjectId,submittedAt:null,results:0,baseline:0,queueEntries:1,preparationStarted:false}}});
        const next=response?.job,raw=next?.contract,audit=raw?.authorization?.preparationContinuations?.at(-1),empty=value=>!!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===0;
        if(next?.id!==contract.id||next.targetKind!=="character_reference"||next.state!=="needs_review"||next.extensionJobId!==record.extensionJobId||next.contractHash!==raw?.contractHash||!empty(next.receipt)||!empty(next.result)||![S.ENQUEUE_ACK_ERROR,S.ENQUEUE_UNCERTAINTY_ERROR,S.REVIEW_ERROR].includes(next.lastError)||raw?.contractHash===contract.contractHash||raw?.authorization?.preparationContinuationOf!==contract.contractHash||audit?.previousContractHash!==contract.contractHash||audit?.phase!=="enqueue_ack_failed"||audit?.reservedAttemptAt!==record.attemptedAt||audit?.flowProjectId!==flowProjectId||raw?.authorization?.requirementsApproved!==true||S.immutableContract(raw)!==record.immutableContract)throw Error("Studio did not preserve this exact reserved preparation and its original attempt.");
        const validated=S.validateContract(raw,auth.pairId),{contractHash,...unsigned}=raw;
        S.assertFreshSettings(validated);
        if(validated.model!==message.model||validated.authorization.settingsReview.expectedCredits!==message.expectedCredits||await S.sha256(new TextEncoder().encode(JSON.stringify(unsigned)),crypto)!==contractHash||!S.continuationPhase(contract,record,job,getState(),true))throw Error("Continuation integrity or reserved native phase changed.");
        renewed=validated;
        await reviewedTarget(record,flowProjectId);
        const running=await postStatus(renewed,record,"running");
        if(running?.state!=="running"||running.id!==contract.id||running.contractHash!==renewed.contractHash||running.extensionJobId!==record.extensionJobId)throw Error("Studio did not acknowledge the same reserved preparation as running.");
        await commitContinuation(contract,record,renewed,records);
        tick().catch(()=>{});
        return S.panelSummary(auth,renewed,record,getState().jobs.find(item=>item.id===record.extensionJobId),getState());
      }catch(error){
        record.continuationPending=pending;record.lastError="Preparation continuation acknowledgement is uncertain. Keep this reserved job paused; no automatic continuation or generation retry is allowed.";
        await pauseContinuation(record.extensionJobId).catch(()=>{});
        await store(S.JOBS,records).catch(()=>{});
        if(renewed)await postStatus(renewed,record,"needs_review",record.lastError).catch(()=>{});
        throw Error(record.lastError);
      }
    }
    async function generate(studioJobId){
      const {auth,contract,records,record,job}=await current();
      if(!auth||!contract||contract.id!==studioJobId||!record||record.pairId!==auth.pairId||record.contractHash!==contract.contractHash)throw Error("Receive the current authorized Studio scene first.");
      if(record.blocked||record.renewalPending||record.recoveryPending||record.continuationPending)throw Error("Studio scene requirements need review before generation.");
      if(record.attemptedAt){await sync();return {...S.panelSummary(auth,contract,record,job),alreadyAttempted:true};}
      if(contract.target?.kind==="character_reference"&&(record.attemptedAt!==null||getState().jobs.some(item=>item.id===record.extensionJobId)))throw Error("This character job has an uncertain attempt marker or existing queue identity. Inspect it; generation cannot be repeated.");
      S.assertFreshSettings(contract);
      if(getState().mode==="running"||getState().jobs.some(item=>core.ACTIVE.includes(item.status)))throw Error("Resolve the active FlowPilot scene before generating this Studio scene.");
      const fresh=await request("/poll",{body:{version:"1.3.1",adapterVersion:1,adapterBuild:S.ADAPTER_BUILD,supportedTargetKinds:S.SUPPORTED_TARGET_KINDS,submissionJobId:contract.id}});
      if(!fresh?.job||fresh.job.id!==contract.id||fresh.job.contractHash!==contract.contractHash||fresh.job.pairId!==auth.pairId||fresh.job.authorization?.generation!==true)throw Error("Studio scene authorization changed. Refresh its requirements before generating.");
      const refreshed=S.validateContract(fresh.job,auth.pairId);
      if(!S.sameTarget(refreshed,contract)||refreshed.model!==contract.model)throw Error("Studio target or reviewed model changed. Review the exact request again.");
      await reviewedTarget(record);
      if(typeof preflight!=="function")throw Error("Reload the current Flow helper preflight before reserving a Studio generation.");
      await preflight();
      const assetIds=[];
      for(const reference of contract.references){
        // Privileged Chrome extension GETs can omit Origin. A JSON POST keeps the
        // same narrow endpoint and strict paired-Origin/token checks intact.
        const response=await request(`/jobs/${encodeURIComponent(contract.id)}/references/${encodeURIComponent(reference.id)}`,{method:"POST",body:{},binary:true});
        if(Number(response.headers.get("content-length"))>S.MAX_REFERENCE)throw Error("A reference exceeds FlowPilot's 8 MB limit; attach a reviewed smaller reference manually.");
        const bytes=await response.arrayBuffer();
        if(bytes.byteLength!==reference.size||bytes.byteLength>S.MAX_REFERENCE||await S.sha256(bytes,crypto)!==reference.sha256)throw Error("A Character Master or previous-scene reference changed. Refresh the authorized scene.");
        const assetId=`studio_${contract.id}_${reference.id}`,extension=reference.type==="image/jpeg"?"jpg":reference.type.split("/")[1],name=`${contract.id}_${reference.id}.${extension}`;
        await assets.put({id:assetId,name,type:reference.type,blob:new Blob([bytes],{type:reference.type}),studioReference:{sha256:reference.sha256,jobId:contract.id,referenceId:reference.id}});assetIds.push(assetId);
      }
      const prepared=core.validateJob({title:contract.fields.sceneLabel||contract.fields.label||`Studio ${contract.sceneId||contract.target?.masterId}`,prompt:contract.prompt,mode:"Image",videoType:"Ingredients",ratio:"16:9",model:contract.model||"",outputs:1,assetIds,references:[],flowAgent:false,keepReferences:false,downloadName:contract.downloadName});
      prepared.id=record.extensionJobId;prepared.studio={jobId:contract.id,pairId:auth.pairId,...S.identity(contract,record.extensionJobId),sceneRevision:contract.sceneRevision,promptSha256:contract.promptSha256};
      record.attemptedAt=Date.now();await store(S.JOBS,records);
      try{await enqueueSingle(prepared);}catch(error){record.lastError="The job was reserved but preparation acknowledgement is uncertain. Inspect the existing queue; do not generate it again.";await store(S.JOBS,records);await postStatus(contract,record,"needs_review",record.lastError).catch(()=>{});throw Error(record.lastError);}
      tick().catch(()=>{});await postStatus(contract,record,"running");return S.panelSummary(auth,contract,record,prepared);
    }
    async function validateSubmission(job){
      const {auth,contract,records,record}=await current();
      try {
        if(!job?.studio||!auth||!contract||!record||!record.attemptedAt||record.blocked||record.renewalPending||record.recoveryPending||record.continuationPending||record.imported||record.extensionJobId!==job.id||record.pairId!==auth.pairId||record.contractHash!==contract.contractHash||job.studio.jobId!==contract.id||!S.sameTarget(job.studio,contract)||job.studio.contractHash!==contract.contractHash)throw Error("Studio job identity or authorization changed before submission.");
        if(job.mode!=="Image"||job.ratio!=="16:9"||job.outputs!==1||await S.sha256(new TextEncoder().encode(job.prompt),crypto)!==contract.promptSha256)throw Error("Studio scene settings or prompt changed before submission.");
        if(contract.target?.kind==="character_reference"&&job.model!==contract.model)throw Error("The actual model must match the creator-reviewed character request.");
        if(record.recoveryFlowProjectId!==undefined||record.continuationFlowProjectId!==undefined)await reviewedTarget(record);
        S.assertFreshSettings(contract);
        const fresh=await request("/poll",{body:{version:"1.3.1",adapterVersion:1,adapterBuild:S.ADAPTER_BUILD,supportedTargetKinds:S.SUPPORTED_TARGET_KINDS,submissionJobId:contract.id}});
        if(fresh?.blocked||!["queued","received","running"].includes(fresh?.jobState)||!fresh?.job)throw Error("Studio request was cancelled, changed or needs review before submission.");
        const authorized=S.validateContract(fresh.job,auth.pairId);
        if(authorized.id!==contract.id||!S.sameTarget(authorized,contract)||authorized.model!==contract.model||authorized.contractHash!==contract.contractHash||authorized.promptSha256!==contract.promptSha256)throw Error("Studio target or exact references changed before submission.");
        return true;
      } catch(error) {
        const message="Studio authorization could not be revalidated immediately before generation. The job is paused for review; no generation was submitted or automatically retried.";
        if(record){record.blocked=true;record.lastError=message;await store(S.JOBS,records);}
        throw Error(message);
      }
    }
    async function importResult(message){
      const context=await current(),{contract,records,record,job}=context;
      if(!context.auth||!contract||contract.id!==message.studioJobId||!record?.attemptedAt||record.recoveryPending||record.continuationPending||record.pairId!==context.auth.pairId)throw Error("Select the exact completed Studio job first.");
      if(record.imported)return {imported:true,pendingReview:true,alreadyImported:true};
      const verified=await receipt(job,contract);if(!verified)throw Error("Download this exact job through the existing FlowPilot queue before importing it.");
      if(!S.imageType(message.type)||typeof message.filename!=="string"||message.filename!==verified.filename||message.filename!==S.basename(message.filename)||!Number.isInteger(message.size)||message.size<1||message.size>S.MAX_RESULT||verified.size&&message.size!==verified.size)throw Error("Select this job's exact downloaded PNG, JPEG or WebP file; filename and known size must match its receipt.");
      if(typeof message.base64!=="string"||message.base64.length>Math.ceil(S.MAX_RESULT/3)*4+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(message.base64))throw Error("The selected image data is invalid or too large.");
      const bytes=Uint8Array.from(atob(message.base64),character=>character.charCodeAt(0));if(bytes.byteLength!==message.size)throw Error("Selected image size does not match its data.");
      await request(`/jobs/${encodeURIComponent(contract.id)}/result`,{method:"PUT",raw:true,body:new Blob([bytes],{type:message.type}),headers:{"Content-Type":message.type,...S.resultHeaders(contract),"x-contract-hash":contract.contractHash,"x-extension-job-id":record.extensionJobId,"x-file-name":message.filename,"x-download-id":String(verified.downloadId)}});
      record.imported=true;record.importedAt=Date.now();record.lastError=null;record.receipt=verified;await store(S.JOBS,records);return {imported:true,pendingReview:true};
    }
    async function disconnect(){await chrome.storage.local.remove([S.CONNECTION,S.PENDING]);return S.panelSummary(null,null,null,null);}
    return {pair,restoreConnection,poll,sync,localDiagnostics,renewAuthorization,continuePreparation,generate,validateSubmission,importResult,disconnect,current};
  }
  function install(dependencies){
    const bridge=create(dependencies),{chrome,locked}=dependencies;
    chrome.runtime.onMessage.addListener((message,sender,respond)=>{
      if(!String(message?.type||"").startsWith("STUDIO_"))return;
      let allowed=false;try{const url=new URL(sender.url);allowed=sender.id===chrome.runtime.id&&!sender.tab&&url.protocol==="chrome-extension:"&&url.hostname===chrome.runtime.id&&url.pathname==="/panel.html";}catch{/* Reject absent or unrelated sender URLs. */}
      if(!allowed){respond({ok:false,error:"Studio operations require FlowPilot's own panel."});return;}
      const handlers={STUDIO_PAIR:()=>bridge.pair(message.code),STUDIO_RESTORE_CONNECTION:()=>bridge.restoreConnection(message.code),STUDIO_POLL:()=>bridge.poll(),STUDIO_STATUS:()=>bridge.sync(),STUDIO_LOCAL_DIAGNOSTICS:()=>bridge.localDiagnostics(),STUDIO_RENEW_AUTHORIZATION:()=>bridge.renewAuthorization(message),STUDIO_CONTINUE_PREPARATION:()=>bridge.continuePreparation(message),STUDIO_GENERATE:()=>bridge.generate(message.studioJobId),STUDIO_IMPORT:()=>bridge.importResult(message),STUDIO_DISCONNECT:()=>bridge.disconnect()};
      if(!handlers[message.type]){respond({ok:false,error:"Unknown Studio operation."});return;}
      locked(handlers[message.type]).then(data=>respond({ok:true,data}),error=>respond({ok:false,error:String(error?.message||"Studio operation stopped; inspect the existing FlowPilot queue.").replace(/(?:https?|chrome-extension):\/\/\S+/g,"[endpoint]").replace(/Bearer\s+\S+/gi,"[redacted]").slice(0,350)}));return true;
    });return bridge;
  }
  root.FlowStudioBridge={create,install};
  if(typeof module==="object"&&module.exports)module.exports=root.FlowStudioBridge;
})(typeof globalThis!=="undefined"?globalThis:this);
if(typeof chrome!=="undefined"&&typeof locked==="function"){
  FlowStudioBridge.active=FlowStudioBridge.install({chrome,fetch,crypto,assets:FlowAssets,core:FlowCore,studio:FlowStudio,locked,getState:()=>state,assertTarget:target,...globalThis.FlowStudioNative,enqueueSingle,tick});
}
