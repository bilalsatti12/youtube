/* Read-only diagnostic snapshots. No browser, storage, provider or queue actions. */
(function(root){
  "use strict";
  const UI_BUILD="exports-2026-10-29",MAX_JOBS=100,MAX_LOGS=200,MAX_RESULTS=8;
  const object=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
  const list=value=>Array.isArray(value)?value:[];
  const id=value=>typeof value==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(value)&&!/^(?:sk[_-]|gh[pousr]_|github_pat_|AIza|Bearer)/i.test(value)?value:null;
  const hash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/i.test(value)?value.toLowerCase():null;
  const integer=value=>Number.isSafeInteger(value)&&value>=0?value:null;
  const timestamp=value=>value===null?null:Number.isSafeInteger(value)&&value>0?value:null;
  const choice=(value,values)=>values.includes(value)?value:null;
  const ownFlag=(value,key)=>object(value)&&Object.prototype.hasOwnProperty.call(value,key);
  const errors=new Map([
    ["Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.","generation_monitor_timeout"],
    ["Flow needs attention: could not connect to the reCAPTCHA service. Inspect Flow; no automatic resubmission is allowed.","recaptcha_service_unreachable"],
    ["Could not connect to the reCAPTCHA service. Please check your internet connection and reload to get a reCAPTCHA challenge.","recaptcha_service_unreachable"],
    ["Flow needs attention: verification, sign-in, credits, or an account dialog.","provider_attention_required"],
    ["The scene was queued but Flow did not acknowledge preparation. Inspect the queue before continuing.","preparation_acknowledgement_uncertain"],
    ["The job was reserved but preparation acknowledgement is uncertain. Inspect the existing queue; do not generate it again.","reservation_acknowledgement_uncertain"],
    ["Inspect this job in the FlowPilot queue and connected Flow tab. No automatic generation retry is allowed.","studio_generic_review"],
    ["Flow did not acknowledge the action. Review the page before retrying.","page_acknowledgement_uncertain"],
    ["The Flow page did not respond.","page_unresponsive"],
    ["Return to the project's main grid so the tool can identify the new result.","media_grid_required"],
    ["More new results than expected. Select this job's result manually.","ambiguous_results"],
    ["The prepared page changed. Check its prompt and current generation.","prepared_page_changed"],
    ["The prepared prompt changed. Submission was stopped.","prepared_prompt_changed"],
    ["Prompt text did not match after typing. Nothing was submitted.","prompt_verification_failed"],
    ["Studio authorization could not be revalidated immediately before generation. The job is paused for review; no generation was submitted or automatically retried.","final_authorization_refused"],
    ["The browser stopped during a UI action. Review Flow before retrying; the generation may already exist.","interrupted_ui_action"],
    ["FlowPilot was updated or reloaded. Refresh this Flow tab, then reconnect.","helper_context_invalidated"],
    ["Download timed out. Check Chrome Downloads; no generation will be repeated.","download_timeout"],
    ["Download tracking lost its state. Review this result before trying again.","download_tracking_missing"],
    ["The download record disappeared. Check Chrome Downloads.","download_record_missing"],
    ["Several downloads started together. Select the correct file manually, then mark this scene done.","ambiguous_downloads"],
    ["Flow's download could not be matched to this tab. Check Chrome Downloads, then mark done or restart download only.","download_match_unconfirmed"],
    ["Paused by user.","paused_by_creator"]
  ]);
  const systemMessages=new Set([
    "Queue running. Keep the connected Flow tab available.",
    "Queue paused. An already-submitted generation or download can finish monitoring.",
    "Browser restarted. Reconnect the Flow project to resume saved work.",
    "An interrupted UI action needs review. No automatic resubmission.",
    "Connected to your Flow project.","Queue finished.",
    "Run submission limit reached.",
    "The run submission limit was reached. Review the queue before starting a new run."
  ]);
  function error(value){
    if(value===null||value===undefined||value==="")return {present:false,code:null,message:null,redacted:false};
    if(typeof value==="string"&&errors.has(value))return {present:true,code:errors.get(value),message:value,redacted:false};
    // Provider errors and recorder strings can contain short unlabeled secrets.
    // Only known static native messages leave the process; unknown text is omitted.
    return {present:true,code:"unrecognized_native_error",message:"[redacted free text]",redacted:true};
  }
  function target(value){
    if(value?.kind==="character_reference")return {kind:"character_reference",masterId:id(value.masterId),masterRevision:integer(value.masterRevision),slot:choice(value.slot,["front","three_quarter","side","curiosity","frustration","uncertainty","relief","effort","pointing"])};
    return value?.kind==="story_scene"?{kind:"story_scene",productionId:id(value.productionId),sceneId:id(value.sceneId),sceneRevision:integer(value.sceneRevision)}:null;
  }
  function model(value){
    return typeof value==="string"&&value.length<=120&&/^(?:Nano Banana(?: (?:Pro|\d+(?:\.\d+)*))?|Veo \d+(?:\.\d+)*(?: - (?:Fast|Lite|Quality))?|Imagen \d+(?: Ultra| Fast)?|Gemini \d+(?:\.\d+)*(?: Flash| Pro)?)(?: Preview)?$/i.test(value)?value:null;
  }
  function filename(value,studioJobId){
    if(typeof value!=="string"||!id(studioJobId))return null;
    const base=value.split(/[\\/]/).pop(),stem=`mdus-${studioJobId}`;
    // This is the same bounded one-image name used by the Studio receipt gate.
    return base&&new RegExp(`^${stem}(?: \\([1-9]\\d*\\))?\\.(?:png|jpg|jpeg|webp)$`,"i").test(base)?base:null;
  }
  function select(state,context){
    const jobs=list(state?.jobs).filter(object),pending=object(context?.pending)?context.pending:null;
    const requested=id(pending?.id)||id(context?.studioJobId);
    if(requested){const selected=jobs.filter(job=>job.studio?.jobId===requested);return {jobs:selected.slice(0,MAX_JOBS),allJobs:jobs,pending,studioJobId:requested,kind:"studio_job",ambiguous:selected.length>1,total:selected.length};}
    const unresolved=jobs.filter(job=>id(job.studio?.jobId)&&!["complete","generated","skipped"].includes(job.status));
    if(unresolved.length===1)return {jobs:unresolved,allJobs:jobs,pending:null,studioJobId:unresolved[0].studio.jobId,kind:"studio_job",ambiguous:false,total:1};
    if(unresolved.length>1)return {jobs:[],allJobs:jobs,pending:null,studioJobId:null,kind:"ambiguous_studio_jobs",ambiguous:true,total:unresolved.length};
    return {jobs:jobs.slice(0,MAX_JOBS),allJobs:jobs,pending:null,studioJobId:null,kind:"queue",ambiguous:false,total:jobs.length};
  }
  function receipt(value,studioJobId){
    if(!object(value))return null;
    const saved=filename(value.filename,studioJobId);
    return {downloadId:integer(value.downloadId),filename:saved,filenameRedacted:typeof value.filename==="string"&&!saved,size:integer(value.size)};
  }
  function record(context,selection){
    const saved=object(context?.record)?context.record:null,nativeId=selection.jobs[0]?.id||`studio_${selection.studioJobId}`;
    if(!saved||!selection.studioJobId||saved.extensionJobId!==nativeId)return null;
    return {extensionJobId:id(saved.extensionJobId),contractHash:hash(saved.contractHash),attemptedAt:timestamp(saved.attemptedAt),attemptState:saved.attemptedAt===null?"never_attempted":timestamp(saved.attemptedAt)?"attempted":"missing_or_invalid",imported:typeof saved.imported==="boolean"?saved.imported:null,blocked:typeof saved.blocked==="boolean"?saved.blocked:null,
      renewalPending:ownFlag(saved,"renewalPending"),recoveryPending:ownFlag(saved,"recoveryPending"),continuationPending:ownFlag(saved,"continuationPending"),
      preparationContinuationAt:timestamp(saved.preparationContinuationAt),lastError:error(saved.lastError),receipt:receipt(saved.receipt,selection.studioJobId),receiptSource:"saved_studio_job_record_not_revalidated_by_export"};
  }
  function metadata(kind,state,context,now,selection){
    const time=Number.isFinite(now)&&now>=0?now:Date.now();
    const expectedNative=selection.studioJobId?`studio_${selection.studioJobId}`:null;
    const savedNative=context?.record?.extensionJobId===expectedNative?expectedNative:null;
    return {format:"flowpilot-local-diagnostics",schemaVersion:1,diagnosticOnly:true,restorablePlan:false,exportKind:kind,exportedAt:new Date(time).toISOString(),uiBuild:UI_BUILD,
      source:context?.preview===true?"offline_ui_preview":"local_extension_snapshot",preview:context?.preview===true,extensionVersion:typeof context?.extensionVersion==="string"&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(context.extensionVersion)?context.extensionVersion:null,
      extensionId:typeof context?.extensionId==="string"&&/^[a-p]{32}$/.test(context.extensionId)?context.extensionId:null,
      scope:{kind:selection.kind,studioJobId:selection.studioJobId,nativeJobId:id(selection.jobs[0]?.id)||savedNative,expectedNativeJobId:expectedNative,missingNativeJob:selection.kind==="studio_job"&&selection.jobs.length===0,ambiguous:selection.ambiguous,matchingJobs:selection.total},
      queue:{mode:choice(state?.mode,["idle","paused","running"]),runSubmissions:integer(state?.runSubmissions)},providerAcceptance:"not_established_by_this_export",
      redaction:"Allowlisted diagnostic fields only. Prompts, titles, settings, recipes, credentials, URLs, private paths and unknown free text are omitted. Filenames are retained only for the exact Studio job-bound receipt pattern."};
  }
  function snapshot(job,selection){
    const studio=object(job.studio)?job.studio:null,studioJobId=id(studio?.jobId),results=list(job.results),declared=hash(studio?.promptSha256);
    return {id:id(job.id),label:studio?.target?.kind==="character_reference"?"Character Master front":studio?"Studio scene":"Queue job",
      status:choice(job.status,["pending","preparing","prepared","committing","submitted","renaming","downloading","needs_review","complete","generated","skipped"]),
      mode:choice(job.mode,["Image","Video"]),ratio:choice(job.ratio,["16:9","9:16","1:1","4:3","3:4"]),outputs:integer(job.outputs),model:model(job.model),modelRedacted:!!job.model&&!model(job.model),
      createdAt:timestamp(job.createdAt),submittedAt:timestamp(job.submittedAt),completedAt:timestamp(job.completedAt),monitorResumedAt:timestamp(job.monitorResumedAt),
      promptPresent:typeof job.prompt==="string"&&job.prompt.length>0,promptLength:typeof job.prompt==="string"?job.prompt.length:null,promptSha256:declared,promptSha256Source:declared?"declared_native_studio_marker":null,
      studio:studio?{jobId:studioJobId,contractHash:hash(studio.contractHash),target:target(studio.target)||target({...studio,kind:"story_scene"})}:null,
      error:error(job.error),baselineCount:list(job.baseline).length,baselineMediaIds:list(job.baseline).slice(0,100).map(item=>id(item?.mediaId)).filter(Boolean),resultCount:results.length,resultsTruncated:results.length>MAX_RESULTS,
      results:results.slice(0,MAX_RESULTS).map(result=>{const saved=filename(result?.savedFilename,studioJobId),expected=filename(result?.expectedFilename,studioJobId);return {mediaId:id(result?.mediaId),type:choice(result?.type,["Image","Video","image","video"]),downloadId:integer(result?.downloadId),downloadState:choice(result?.downloadState,["complete","in_progress","interrupted","pending"]),savedFilename:saved,expectedFilename:expected,filenameRedacted:!!(result?.savedFilename||result?.expectedFilename)&&(!saved||!!result?.expectedFilename&&!expected),filenameVerification:choice(result?.filenameVerification,["exact","matched","mismatch","verified","unverified","uniquified"])};}),
      nativeDownloadArmed:selection.nativeDownloadJobId===job.id};
  }
  function pendingSummary(pending){
    if(!pending)return null;
    return {jobId:id(pending.id),contractHash:hash(pending.contractHash),promptSha256:hash(pending.promptSha256),promptSha256Source:"declared_frozen_contract",target:target(pending.target)||target({...pending,kind:"story_scene"}),targetSnapshotHash:hash(pending.targetSnapshotHash),
      references:list(pending.references).slice(0,5).map(reference=>({id:id(reference?.id),sha256:hash(reference?.sha256),type:choice(reference?.type,["image/png","image/jpeg","image/webp"]),size:integer(reference?.size)})),
      revisionSource:object(pending.revisionSource)?{masterId:id(pending.revisionSource.masterId),masterRevision:integer(pending.revisionSource.masterRevision),slot:choice(pending.revisionSource.slot,["front"]),sha256:hash(pending.revisionSource.sha256)}:null};
  }
  function queue(state,context={},now=Date.now()){
    const selection=select(state,context);selection.nativeDownloadJobId=id(state?.nativeDownload?.jobId);
    return {...metadata("queue",state,context,now,selection),pending:pendingSummary(selection.pending),record:record(context,selection),jobs:selection.jobs.map(job=>snapshot(job,selection)),jobsTruncated:selection.total>selection.jobs.length};
  }
  function logMessage(log,job){
    const known=error(log.message);if(known.present&&!known.redacted)return {event:known.code,message:known.message,redacted:false};
    const title=typeof job?.title==="string"&&job.title.length<=120?job.title:"";
    for(const [message,event,replacement] of [
      [`Preparing ${title}.`,"preparing","Preparing this queue job."],[`Preparing ${title} (preview only).`,"preview_preparing","Preparing this queue job for preview only."],
      [`Ready to submit ${title}.`,"prepared","This queue job is ready for its existing submission boundary."],[`Submitted ${title}; monitoring the new result.`,"submitted","Submitted this queue job; monitoring the new result."],
      [`Agent queued ${title}.`,"queued","This queue job was queued."]
    ]){if(log.message===message)return {event,message:replacement,redacted:false};}
    if(log.message===`${title}: downloaded.`)return {event:"downloaded",message:"This queue job was downloaded.",redacted:false};
    if(log.message===`${title}: generation ready.`)return {event:"generated",message:"This queue job's generation was detected.",redacted:false};
    const count=typeof log.message==="string"&&log.message.match(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}: ([1-9]\\d{0,2}) result\\(s\\) detected\\.$`));
    if(count)return {event:"results_detected",message:`${count[1]} result(s) detected for this queue job.`,redacted:false};
    return {event:"unrecognized",message:"[redacted free text]",redacted:true};
  }
  function activity(state,context={},now=Date.now()){
    const selection=select(state,context),jobs=new Map(selection.jobs.filter(job=>id(job.id)).map(job=>[job.id,job])),all=list(state?.logs),scoped=all.filter(log=>object(log)&&jobs.has(log.jobId));
    const earliest=Math.min(...selection.jobs.map(job=>timestamp(job.createdAt)).filter(Boolean));
    const system=selection.kind==="studio_job"&&Number.isFinite(earliest)?all.filter(log=>object(log)&&!log.jobId&&timestamp(log.at)>=earliest&&systemMessages.has(log.message)).slice(-10):[];
    return {...metadata("activity",state,context,now,selection),logs:scoped.slice(-MAX_LOGS).map(log=>({at:timestamp(log.at),level:choice(log.level,["info","warn","error","success"]),jobId:id(log.jobId),...logMessage(log,jobs.get(log.jobId))})),logsTruncated:scoped.length>MAX_LOGS,
      systemLogs:system.map(log=>({at:timestamp(log.at),level:choice(log.level,["info","warn","error","success"]),event:"system",message:log.message,jobCorrelated:false})),unrelatedLogsOmitted:all.length-scoped.length-system.length};
  }
  const stages=["pending","preparing","prepared","committing","submitted","renaming","downloading","needs_review","complete","generated","skipped","missing","unknown"];
  const lastStages=["pending","preparing","prepared","committing","monitoring_completion","renaming","downloading","generated","complete","unknown"];
  function sanitizeNativeDiagnostic(value){
    if(!object(value)||value.version!==1||!id(value.studioJobId)||!id(value.nativeJobId))return null;
    const input=value.error,known=object(input)&&input.present===true?[...errors].find(([,code])=>code===input.code):null;
    const safeError=known?error(known[0]):object(input)&&input.present===false?error(null):error("unrecognized");
    const flag=key=>typeof value[key]==="boolean"?value[key]:null;
    return {version:1,studioJobId:id(value.studioJobId),nativeJobId:id(value.nativeJobId),error:safeError,
      stage:choice(value.stage,stages)||"unknown",lastKnownStage:choice(value.lastKnownStage,lastStages)||"unknown",
      observedAt:timestamp(value.observedAt),submittedAt:timestamp(value.submittedAt),completedAt:timestamp(value.completedAt),lastEventAt:timestamp(value.lastEventAt),
      resultCount:integer(value.resultCount),nativeDownloadArmed:flag("nativeDownloadArmed"),downloadStatus:choice(value.downloadStatus,["not_started","in_progress","complete","interrupted","unknown"])||"unknown",
      receiptAvailable:flag("receiptAvailable"),cachedReceiptPresent:flag("cachedReceiptPresent"),submissionOutcome:"unconfirmed"};
  }
  function nativeDiagnostic(state,context={},now=Date.now()){
    const selection=select(state,context),saved=context.record,studioJobId=selection.studioJobId,nativeJobId=id(saved?.extensionJobId)||id(`studio_${studioJobId}`);
    if(!studioJobId||selection.ambiguous||!nativeJobId)return null;
    const job=selection.jobs.find(item=>item.id===nativeJobId),results=job?list(job.results):null;
    if(job&&(job.studio?.contractHash!==context.pending?.contractHash||job.studio?.contractHash!==saved?.contractHash))return null;
    const logs=list(state?.logs).filter(log=>object(log)&&log.jobId===nativeJobId&&timestamp(log.at)).sort((a,b)=>a.at-b.at);
    const stage=job?choice(job.status,stages)||"unknown":"missing";
    const events={preparing:"preparing",preview_preparing:"preparing",prepared:"prepared",submitted:"monitoring_completion",results_detected:"renaming",generated:"generated",downloaded:"complete"};
    let lastKnownStage=choice(stage,lastStages)||"unknown";
    if(lastKnownStage==="unknown"){
      for(const log of logs){const event=events[logMessage(log,job).event];if(event)lastKnownStage=event;}
      if(lastKnownStage==="unknown"&&timestamp(job?.submittedAt))lastKnownStage="monitoring_completion";
    }
    const armed=job?state?.nativeDownload?.jobId===nativeJobId:null;
    const states=results?.map(item=>item.downloadState)||[];
    const verified=ownFlag(context,"verifiedReceipt")?!!context.verifiedReceipt:null;
    const downloadStatus=verified===true?"complete":states.includes("interrupted")?"interrupted":armed||stage==="downloading"||states.includes("in_progress")?"in_progress":states.length>0&&states.every(item=>item==="complete")?"complete":job&&results.length===0?"not_started":"unknown";
    const original=error(job?.error||saved?.lastError),previous=sanitizeNativeDiagnostic(saved?.nativeDiagnostic);
    const retain=previous?.error.present&&!previous.error.redacted&&previous.error.code!=="studio_generic_review"&&(!original.present||original.redacted||original.code==="studio_generic_review");
    return sanitizeNativeDiagnostic({version:1,studioJobId,nativeJobId,error:retain?previous.error:original,stage,lastKnownStage,
      observedAt:now,submittedAt:job?.submittedAt??null,completedAt:job?.completedAt??null,lastEventAt:logs.at(-1)?.at??null,resultCount:results?.length??null,
      nativeDownloadArmed:armed,downloadStatus,receiptAvailable:verified,cachedReceiptPresent:object(saved)?!!saved.receipt:null,submissionOutcome:"unconfirmed"});
  }
  const api={UI_BUILD,queue,activity,sanitizeError:error,sanitizeNativeDiagnostic,nativeDiagnostic};root.FlowDiagnosticExport=api;
  if(typeof module==="object"&&module.exports)module.exports=api;
})(typeof globalThis!=="undefined"?globalThis:this);
