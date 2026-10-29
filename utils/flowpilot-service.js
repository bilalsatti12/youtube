const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { MASTER_SLOTS } = require('./visual-proof-plan');
const nativeDiagnostics = require('../integrations/flowpilot-local/extension/lib/diagnostic-export');

const EXTENSION_VERSION = '1.3.1';
const ADAPTER_VERSION = 1;
const ADAPTER_BUILD = 'aru-r2-recovery-2026-10-29';
const TARGET_KINDS = ['story_scene','character_reference'];
const SETTINGS_REVIEW_MAX_AGE = 15*60*1000;
const ACTIVE_STATES = ['queued','received','running','completed','needs_review','importing'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const error = (message,status=409) => { throw Object.assign(new Error(message),{status}); };
const equal = (a,b) => typeof a==='string' && typeof b==='string' && a.length===b.length && crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const NATIVE_STAGES = ['pending','preparing','prepared','committing','submitted','renaming','downloading','needs_review','complete','generated','skipped','missing','unknown'];
const NATIVE_LAST_STAGES = ['pending','preparing','prepared','committing','monitoring_completion','renaming','downloading','generated','complete','unknown'];
const DOWNLOAD_STAGES = ['not_started','in_progress','complete','interrupted','unknown'];
function nativeDiagnostic(input,id,external) {
  if(!input||typeof input!=='object'||Array.isArray(input)||input.version!==1||input.studioJobId!==id||input.nativeJobId!==external)error('Native diagnostics must match this exact Studio and FlowPilot job',400);
  if(!input.error||typeof input.error!=='object'||Array.isArray(input.error)||typeof input.error.present!=='boolean'||typeof input.error.redacted!=='boolean'||!(input.error.code===null||typeof input.error.code==='string')||!(input.error.message===null||typeof input.error.message==='string'))error('Invalid sanitized native error shape',400);
  if(!NATIVE_STAGES.includes(input.stage)||!NATIVE_LAST_STAGES.includes(input.lastKnownStage)||!DOWNLOAD_STAGES.includes(input.downloadStatus)||input.submissionOutcome!=='unconfirmed')error('Invalid native diagnostic stage or submission uncertainty',400);
  for(const key of ['observedAt','submittedAt','completedAt','lastEventAt'])if(input[key]!==null&&(!Number.isSafeInteger(input[key])||input[key]<=0))error('Invalid native diagnostic timestamp',400);
  if(input.resultCount!==null&&(!Number.isSafeInteger(input.resultCount)||input.resultCount<0))error('Invalid native diagnostic result count',400);
  for(const key of ['nativeDownloadArmed','receiptAvailable','cachedReceiptPresent'])if(input[key]!==null&&typeof input[key]!=='boolean')error('Invalid native diagnostic download flag',400);
  const safe=nativeDiagnostics.sanitizeNativeDiagnostic(input);
  if(!safe||safe.studioJobId!==id||safe.nativeJobId!==external)error('Native diagnostics could not preserve this exact job binding',400);
  return safe;
}
function readNativeDiagnostic(value) {
  if(!value)return null;
  try {return nativeDiagnostics.sanitizeNativeDiagnostic(typeof value==='string'?JSON.parse(value):value);}catch{return null;}
}
const CAPABILITIES = {
  prompts:'SUPPORTED',settings:'SUPPORTED',characterReferences:'SUPPORTED',previousSceneReferences:'PARTIALLY_SUPPORTED',
  multipleImages:'SUPPORTED',completionDetection:'SUPPORTED',nativeDownloads:'SUPPORTED',durableQueue:'SUPPORTED',boundedFailureHandling:'SUPPORTED',
  automaticFileBytes:'MISSING',creatorSelectedResultImport:'SUPPORTED',liveFlowVerification:'UNVERIFIED'
};
class FlowPilotService {
  constructor(db,scenes,options={}) {
    this.db=db; this.scenes=scenes;this.dataRoot=options.dataRoot||scenes.dataRoot;
    this.clock=options.clock||(()=>Date.now());this.challenge=null;this.restoreChallenge=null;this.serial=Promise.resolve();
    this.recovery=this.db.executeQuery("UPDATE flowpilot_jobs SET state='needs_review',last_error='Studio restarted during image import. Inspect the existing scene; no automatic resubmission or overwrite.',updated_at=? WHERE state='importing'",[this.now()]);
  }
  now() {return new Date(this.clock()).toISOString();}
  locked(fn) {const result=this.serial.then(()=>this.recovery).then(fn);this.serial=result.catch(()=>{});return result;}
  async pairingCode() {
    const code=crypto.randomBytes(16).toString('hex');
    this.challenge={hash:hash(code),expires:this.clock()+300000,attempts:0};
    return {code,expiresAt:new Date(this.challenge.expires).toISOString()};
  }
  async pairing() {return JSON.parse(await this.db.getSetting('flowpilot_pairing')||'null');}
  checkVersion(input) {if(input?.version!==EXTENSION_VERSION || input.adapterVersion!==ADAPTER_VERSION) error('Use audited FlowPilot Local 1.3.1 with the Studio adapter',400);}
  async pair(input,origin) {
    this.checkVersion(input);
    if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin||'')) error('Chrome extension origin required',403);
    const challenge=this.challenge;
    if(!challenge || challenge.expires<this.clock() || ++challenge.attempts>8 || !equal(challenge.hash,hash(String(input.code||'')))) error('Pairing code invalid or expired. Create a new code in Studio.',403);
    return this.locked(async()=>{
      if(await this.db.getRow("SELECT id FROM flowpilot_jobs WHERE state IN ('queued','received','running','completed','needs_review','importing') LIMIT 1"))error('An active job preserves the existing pairing. Restore its connection instead of replacing the pair.');
      if(this.challenge!==challenge||challenge.expires<=this.clock())error('Pairing code changed or expired; request the current code.',403);
      this.challenge=null;
      const token=crypto.randomBytes(32).toString('hex'),pair={id:crypto.randomUUID(),origin,tokenHash:hash(token),createdAt:this.now(),lastSeenAt:this.now(),expiresAt:new Date(this.clock()+30*86400000).toISOString(),version:EXTENSION_VERSION,adapterVersion:ADAPTER_VERSION,adapterBuild:input.adapterBuild===ADAPTER_BUILD?ADAPTER_BUILD:null};
      await this.db.setSetting('flowpilot_pairing',JSON.stringify(pair),'Local paired extension identity; token hash only');
      return {pairId:pair.id,token};
    });
  }
  async currentPair(pair) {
    const latest=await this.pairing();
    if(!latest||latest.id!==pair?.id||latest.origin!==pair?.origin||!equal(latest.tokenHash,pair?.tokenHash)||!Number.isFinite(Date.parse(latest.expiresAt))||Date.parse(latest.expiresAt)<=this.clock())error('The paired active connection changed or expired; preserve the existing job and inspect its connection.',401);
    return latest;
  }
  async restoreContext(id) {
    const rawPair=await this.db.getSetting('flowpilot_pairing'),pair=JSON.parse(rawPair||'null');
    const row=await this.db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);if(!row)error('FlowPilot job not found',404);
    const job=this.parse(row),empty=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0;
    if(!pair||!/^chrome-extension:\/\/[a-p]{32}$/.test(pair.origin||'')||!Number.isFinite(Date.parse(pair.expiresAt))||Date.parse(pair.expiresAt)<=this.clock()||!Number.isFinite(Date.parse(pair.lastSeenAt))||this.clock()-Date.parse(pair.lastSeenAt)<=30000)error('Connection restoration requires the existing nonexpired pair with a stale heartbeat.');
    if(job.target_kind!=='character_reference'||job.state!=='received'||job.pair_id!==pair.id||!job.extension_job_id||!empty(job.receipt)||!empty(job.result)||job.last_error!==null)error('Only the same unused received character job without receipt, result or error can restore its connection.');
    const {contractHash,...frozen}=job.contract;
    if(contractHash!==job.contract_hash||hash(JSON.stringify(frozen))!==contractHash||job.contract.pairId!==pair.id||job.contract.authorization?.generation!==true||job.contract.authorization?.rightsConfirmed!==true||job.contract.authorization?.requirementsApproved!==true)error('The frozen received character request is not intact.');
    await this.revalidate(job);
    return {rawPair,pair,row,job};
  }
  async connectionRecoveryCode(id,input={}) {
    if(input.confirmRestore!==true||typeof input.flowProjectId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.flowProjectId))error('Explicitly confirm restoration of this existing unused job connection and its exact authorized Flow project ID.',400);
    return this.locked(async()=>{
      const context=await this.restoreContext(id),code=crypto.randomBytes(16).toString('hex');
      this.restoreChallenge={hash:hash(code),expires:this.clock()+300000,attempts:0,id,flowProjectId:input.flowProjectId,origin:context.pair.origin,rawPair:context.rawPair,rawJob:JSON.stringify(context.row)};
      return {code,expiresAt:new Date(this.restoreChallenge.expires).toISOString(),jobId:id,flowProjectId:input.flowProjectId,extensionOrigin:context.pair.origin};
    });
  }
  async checkedRestore(input,origin) {
    this.checkVersion(input);
    const challenge=this.restoreChallenge;
    if(!challenge||challenge.origin!==origin||challenge.expires<=this.clock()||++challenge.attempts>8||!equal(challenge.hash,hash(String(input.code||''))))error('Connection recovery code is invalid, expired or belongs to another extension.',403);
    if(input.adapterBuild!==ADAPTER_BUILD||!Array.isArray(input.supportedTargetKinds)||!input.supportedTargetKinds.includes('character_reference'))error('Reload the updated character connection-recovery adapter first.',400);
    const context=await this.restoreContext(challenge.id);
    if(context.rawPair!==challenge.rawPair||JSON.stringify(context.row)!==challenge.rawJob)error('The saved pairing or job changed after recovery review; keep the existing work.');
    return {...context,challenge};
  }
  async restorePreview(input,origin) {
    return this.locked(async()=>{const context=await this.checkedRestore(input,origin);return {pairId:context.pair.id,flowProjectId:context.challenge.flowProjectId,job:this.publicJob(context.job)};});
  }
  async restoreConnection(input,origin) {
    return this.locked(async()=>{
      const context=await this.checkedRestore(input,origin),{job,pair,row,challenge}=context;
      if(input.confirmUnused!==true||input.attemptedAt!==null||input.queueEntries!==0||input.jobId!==job.id||input.flowProjectId!==challenge.flowProjectId)error('The extension must confirm its preserved unused job, authorized Flow project and empty matching native queue.',400);
      const external=this.identity(job,pair,input);
      if(external!==job.extension_job_id)error('The preserved native job identity changed.',403);
      // A lost acknowledgement must never mint another credential from this code.
      this.restoreChallenge=null;
      const token=crypto.randomBytes(32).toString('hex'),at=this.now();
      const recoveries=pair.connectionRecoveries===undefined?[]:pair.connectionRecoveries;
      if(!Array.isArray(recoveries))error('Connection recovery audit is invalid.');
      const restored={...pair,tokenHash:hash(token),lastSeenAt:at,adapterBuild:ADAPTER_BUILD,supportedTargetKinds:this.supportedKinds(input),connectionRecoveries:[...recoveries,{restoredAt:at,jobId:job.id,contractHash:job.contract_hash,extensionJobId:external,flowProjectId:challenge.flowProjectId}]};
      const result=await this.db.executeQuery("UPDATE settings SET value=?,updated_at=datetime('now') WHERE key='flowpilot_pairing' AND value=? AND EXISTS (SELECT 1 FROM flowpilot_jobs WHERE id=? AND target_kind='character_reference' AND state='received' AND pair_id=? AND contract_hash=? AND extension_job_id=? AND contract=? AND reference_files=? AND receipt=? AND result=? AND updated_at=? AND last_error IS NULL)",[JSON.stringify(restored),challenge.rawPair,job.id,pair.id,job.contract_hash,external,row.contract,row.reference_files,row.receipt,row.result,row.updated_at]);
      if(result.changes!==1)error('Pairing or job changed during connection restoration; no retry or generation was started.');
      return {pairId:pair.id,token,restored:true,flowProjectId:challenge.flowProjectId,job:this.publicJob(job)};
    });
  }
  async authenticate(token,origin) {
    const pair=await this.pairing();
    if(!pair || pair.origin!==origin || new Date(pair.expiresAt).getTime()<this.clock() || !equal(pair.tokenHash,hash(String(token||'')))) error('FlowPilot pairing authentication required',401);
    return pair;
  }
  async status() {
    await this.recovery;
    const pair=await this.pairing();
    const connected=Boolean(pair && new Date(pair.expiresAt).getTime()>this.clock() && this.clock()-new Date(pair.lastSeenAt).getTime()<30000);
    const rows=await this.db.getAllRows('SELECT * FROM flowpilot_jobs ORDER BY created_at DESC LIMIT 30');
    return {connected,paired:Boolean(pair),extensionVersion:pair?.version||null,adapterBuild:pair?.adapterBuild||null,extensionOrigin:pair?.origin||null,lastSeenAt:pair?.lastSeenAt||null,
      capabilities:{...CAPABILITIES,characterReferenceJobs:true},supportedTargetKinds:this.supportedKinds(pair),jobs:rows.map(row=>this.publicJob(this.parse(row))),manualResultSelection:true,
      limitation:'FlowPilot downloads through Chrome. Select that job’s downloaded image in its panel to transfer bytes; Studio never reads arbitrary local paths or Google sessions.'};
  }
  supportedKinds(pair) {return Array.isArray(pair?.supportedTargetKinds)?TARGET_KINDS.filter(kind=>pair.supportedTargetKinds.includes(kind)):['story_scene'];}
  async characterParts(masterId) {
    const proof=this.scenes.proofService(),plan=await proof.characterFrontPlan(masterId);
    if(!plan.ready||!plan.source)error((plan.blockedReasons||['Character front reference is not ready']).join(' '));
    const reference=await this.referenceFile('revision_source_front','Preserved r1 revision source (not approved canonical design)',{path:plan.source.path,sha256:plan.source.sha256});
    return {plan,reference};
  }
  async characterReadiness(masterId) {
    const plan=await this.scenes.proofService().characterFrontPlan(masterId),pair=await this.pairing();
    const connected=Boolean(pair&&new Date(pair.expiresAt).getTime()>this.clock()&&this.clock()-new Date(pair.lastSeenAt).getTime()<30000);
    const supportedTargetKinds=this.supportedKinds(pair),blockers=[...(plan.blockedReasons||[])];
    if(plan.ready)try{await this.characterParts(masterId);}catch{blockers.push('The preserved revision-source reference failed its exact hash, decode, location or 8 MB size check.');}
    if(!pair)blockers.push('Pair the adapted FlowPilot extension with Studio.');
    else if(!connected)blockers.push('Open the extension Studio panel for a current heartbeat.');
    if(!supportedTargetKinds.includes('character_reference'))blockers.push('Reload the updated adapted extension and refresh its Studio connection; the installed client has not advertised character-reference support.');
    const active=await this.db.getRow("SELECT id,state FROM flowpilot_jobs WHERE state IN ('queued','received','running','completed','needs_review','importing') LIMIT 1");
    if(active)blockers.push('Resolve the current active FlowPilot job. One job at a time.');
    const rows=await this.db.getAllRows("SELECT * FROM flowpilot_jobs WHERE target_kind='character_reference' AND master_id=? AND reference_slot='front' ORDER BY created_at DESC LIMIT 10",[masterId]);
    return {previewOnly:true,nonSpending:true,jobCreated:false,generationAuthorized:false,plan,connection:{paired:Boolean(pair),connected,extensionVersion:pair?.version||null,lastSeenAt:pair?.lastSeenAt||null,supportedTargetKinds},jobs:rows.map(row=>this.publicJob(this.parse(row))),
      readyForPreparation:plan.ready&&!blockers.some(message=>/preserved revision-source/.test(message)),readyForAuthorization:!blockers.length,blockers:[...new Set(blockers)],
      creditEstimate:{status:'unknown',model:null,expectedCredits:null,message:'Review the actual current Flow model and displayed one-image credit estimate. Preparing this request does not authorize or submit generation.'},checkedAt:this.now()};
  }
  async prepareCharacter(masterId,input={}) {
    if(input.requirementsApproved!==true||input.rightsConfirmed!==true)error('Review the exact front revision prompt and preserved reference rights first',400);
    return this.locked(async()=>{
      const {plan,reference}=await this.characterParts(masterId);
      if(input.targetSnapshotHash!==plan.targetSnapshotHash||input.promptSha256!==plan.promptSha256||input.sourceSha256!==plan.source.sha256)error('Character revision, prompt or reference changed. Refresh the front plan before preparation.');
      const existing=await this.db.getRow("SELECT * FROM flowpilot_jobs WHERE target_kind='character_reference' AND master_id=? AND master_revision=? AND reference_slot='front' AND state='prepared' ORDER BY created_at LIMIT 1",[masterId,plan.revision]);
      if(existing){const job=this.parse(existing);await this.revalidate(job);return this.publicJob(job);}
      const id=`flowpilot_${crypto.randomUUID()}`,target={kind:'character_reference',masterId,masterRevision:plan.revision,slot:'front'};
      const contract={version:2,id,target,targetSnapshotHash:plan.targetSnapshotHash,revisionSource:{masterId:plan.source.masterId,masterRevision:plan.source.revision,slot:'front',sha256:reference.sha256},
        prompt:plan.prompt,promptSha256:plan.promptSha256,pairId:null,mode:'Image',ratio:'16:9',outputs:1,model:'',downloadName:`mdus-${id}`,
        fields:{label:`Aru r${plan.revision} front revision`,requirement:'character_front_revision',characterRef:'Preserved prior design supplied for refinement; not an approved canonical Master.'},
        references:[{...Object.fromEntries(Object.entries(reference).filter(([key])=>key!=='path')),url:`/api/flowpilot/bridge/jobs/${id}/references/${reference.id}`}],
        authorization:{generation:false,rightsConfirmed:true,requirementsApproved:true},createdAt:this.now()};
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      await this.db.executeQuery("INSERT INTO flowpilot_jobs (id,target_kind,master_id,master_revision,reference_slot,state,prompt_hash,contract_hash,contract,reference_files,created_at,updated_at) VALUES (?,'character_reference',?,?,'front','prepared',?,?,?,?,?,?)",
        [id,masterId,plan.revision,plan.promptSha256,contractHash,JSON.stringify(contract),JSON.stringify([reference]),this.now(),this.now()]);
      return this.publicJob(await this.getJob(id));
    });
  }
  settingsReview(input,at=this.now()) {
    if(input?.confirmed!==true||typeof input.model!=='string'||!input.model.trim()||input.model.trim().length>120||typeof input.expectedCredits!=='number'||!Number.isFinite(input.expectedCredits)||input.expectedCredits<0)error('Personally review the actual Flow model and finite displayed expected credits before authorizing this character image',400);
    if(input.reviewedAt!==undefined) {
      const age=this.clock()-new Date(input.reviewedAt).getTime();
      if(!Number.isFinite(age)||age< -30000||age>SETTINGS_REVIEW_MAX_AGE)error('The Flow settings and credit estimate review expired. Inspect the current settings again.');
    }
    return {model:input.model.trim(),expectedCredits:input.expectedCredits,confirmed:true,reviewedAt:at};
  }
  assertFreshSettings(job) {
    const review=job.contract.authorization?.settingsReview;
    this.settingsReview(review,review?.reviewedAt);
    if(review.model!==job.contract.model)error('The reviewed Flow model changed. Prepare and authorize a fresh character request.');
  }
  referencePlan(bundle,scene) {
    const flow=scene.flowMetadata||{},masterId=flow.characterMasterId||bundle.assets?.visualProof?.characterMasterId;
    const expression={physical_action:'effort',emotional_reaction:'uncertainty',prop_closeup:'curiosity',consequence:'pointing',payoff:'relief',establishing:'curiosity'}[flow.requirement]||'curiosity';
    const slots=flow.visualType!=='supporting_diagram'&&(bundle.assets?.visualProof||masterId)?['front','three_quarter',expression]:[];
    const fields={sceneLabel:scene.label,...Object.fromEntries(['characterRef','setting','action','emotion','propsContinuity','cameraFraming','lighting','evidenceTier','reconstructionNote','negativeConstraints','requirement'].map(key=>[key,String(flow[key]||'')]))};
    return {masterId:masterId||null,slots,fields};
  }
  async readiness(productionId,sceneId) {
    // Read the saved bundle directly: getEditableBundle may create a missing scene manifest.
    // This GET must never create a manifest, job, pairing challenge or credit authorization.
    const bundle=await this.db.getProductionBundle(productionId);
    if(!bundle)error('Content not found',404);
    const scene=bundle.scenes?.find(item=>item.id===sceneId);
    if(!scene)error('Saved scene not found; create its scene plan before checking readiness',404);
    const {masterId,slots,fields}=this.referencePlan(bundle,scene),proof=this.scenes.proofService();
    const master=masterId?await proof.master(masterId):null,pair=await this.pairing();
    const connected=Boolean(pair&&new Date(pair.expiresAt).getTime()>this.clock()&&this.clock()-new Date(pair.lastSeenAt).getTime()<30000);
    const connection={paired:Boolean(pair),connected,extensionVersion:pair?.version||null,lastSeenAt:pair?.lastSeenAt||null};
    const preparationBlockers=[],blockers=[],references=[];
    const prompt=String(scene.flowMetadata?.flowPrompt||scene.prompt||'').trim();
    if(bundle.schedule||bundle.review_status==='approved')preparationBlockers.push('Content is approved or scheduled; existing production is protected.');
    if(scene.locked||scene.flowMetadata?.sceneApproved)preparationBlockers.push('Scene artwork is approved or locked; existing artwork is protected.');
    if(!prompt||prompt.length>6000)preparationBlockers.push('Save a complete scene Flow prompt of at most 6000 characters.');
    const missingSlots=master?MASTER_SLOTS.filter(([slot])=>!master.assets[slot]).map(([slot])=>slot):MASTER_SLOTS.map(([slot])=>slot);
    if(slots.length) {
      if(master?.status!=='approved'||master?.approval?.locked!==true)preparationBlockers.push('Character Master requires all nine references, explicit creator approval and lock.');
      if(missingSlots.length)preparationBlockers.push(`Missing Character Master references: ${missingSlots.join(', ')}.`);
      if(master)for(const [slot] of MASTER_SLOTS)if(master.assets[slot]&&!await proof.intact(master.assets[slot]))preparationBlockers.push(`Character Master ${slot} image is missing or changed.`);
      for(const slot of slots) {
        const asset=master?.assets[slot],reference={id:`master_${slot}`,slot,label:`Character Master · ${slot}`,available:Boolean(asset),approved:master?.status==='approved'&&master?.approval?.locked===true,intact:false,sha256:asset?.sha256||null,type:null,size:null};
        if(asset) {
          try {const verified=await this.referenceFile(reference.id,reference.label,asset);Object.assign(reference,{intact:true,sha256:verified.sha256,type:verified.type,size:verified.size});}
          catch {preparationBlockers.push(`Required ${slot} reference is missing, changed, unsupported, outside Studio assets or larger than 8 MB.`);}
        }
        references.push(reference);
      }
    }
    // Reuse the actual job requirements after visible per-reference diagnostics. Never expose file paths.
    if(!preparationBlockers.length) {
      try {await this.requirements(bundle,scene,null);}
      catch {preparationBlockers.push('The current scene or approved references do not pass the existing FlowPilot requirements.');}
    }
    blockers.push(...preparationBlockers);
    if(!pair)blockers.push('Pair the audited FlowPilot extension with this local Studio.');
    else if(!connected)blockers.push('Extension heartbeat is stale or pairing expired; open its Studio panel and refresh the connection.');
    const active=await this.db.getRow("SELECT id,scene_id,state FROM flowpilot_jobs WHERE state IN ('queued','received','running','completed','needs_review','importing') ORDER BY created_at LIMIT 1");
    if(active)blockers.push('Resolve the current active FlowPilot job before authorizing another. One job at a time.');
    return {previewOnly:true,nonSpending:true,jobCreated:false,generationAuthorized:false,checkedAt:this.now(),productionId,
      scene:{id:scene.id,label:scene.label,position:scene.position,revision:scene.revision,prompt,promptSha256:hash(prompt),mode:'Image',ratio:'16:9',outputs:1,fields},
      characterMaster:masterId?{id:masterId,status:master?.status||'missing',revision:master?.revision||null,approved:master?.status==='approved',locked:master?.approval?.locked===true,requiredReferences:MASTER_SLOTS.length,presentReferences:MASTER_SLOTS.length-missingSlots.length,missingSlots}:null,
      references,connection,activeJob:active?{id:active.id,sceneId:active.scene_id,state:active.state}:null,
      readyForPreparation:preparationBlockers.length===0,readyForLiveReview:blockers.length===0,blockers:[...new Set(blockers)],
      creditEstimate:{status:'unknown',credits:null,model:null,message:'Inspect the actual current Flow model, Image / 16:9 / x1 settings and its displayed credit estimate before authorization. The earlier front image zero-credit display is not an estimate for this scene.'},
      creatorAction:'After blockers are resolved, personally review this exact prompt, references and rights, then Prepare scene for FlowPilot. Authorize that specific one-image job and its possible credit use in Studio, review Flow settings, and check the consent before pressing Generate authorized scene once in FlowPilot. No automatic generation or retry.',
      resultAction:'After actual completion and native download, select this exact job downloaded image in FlowPilot. Import stays pending all 14 personal visual QC checks and creator approval.',
      liveProof:'UNVERIFIED',trustedInput:'Keep disabled; installed setting is not verified by this preview.'};
  }
  parse(row) {
    if(!row)return null;
    const diagnostic=readNativeDiagnostic(row.native_diagnostic);
    return {...row,contract:JSON.parse(row.contract),referenceFiles:JSON.parse(row.reference_files),receipt:JSON.parse(row.receipt),result:JSON.parse(row.result),nativeDiagnostic:diagnostic?.studioJobId===row.id&&diagnostic.nativeJobId===row.extension_job_id?diagnostic:null};
  }
  publicJob(job) {
    const displayError=job.nativeDiagnostic?.error?.present?job.nativeDiagnostic.error:nativeDiagnostics.sanitizeError(job.last_error);
    return {id:job.id,targetKind:job.target_kind||'story_scene',target:job.target_kind==='character_reference'?job.contract.target:null,productionId:job.production_id,sceneId:job.scene_id,state:job.state,sceneRevision:job.scene_revision,contractHash:job.contract_hash,extensionJobId:job.extension_job_id,contract:job.contract,receipt:job.receipt,result:job.result,nativeDiagnostic:job.nativeDiagnostic||null,lastError:displayError.present?displayError.message:null,updatedAt:job.updated_at};
  }
  async getJob(id) {const row=await this.db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);if(!row)error('FlowPilot job not found',404);return this.parse(row);}
  async target(productionId,sceneId) {
    const bundle=await this.scenes.getEditableBundle(productionId),scene=bundle.scenes.find(item=>item.id===sceneId);
    if(!scene)error('Scene not found',404);
    if(scene.locked || scene.flowMetadata?.sceneApproved)error('Approved or locked artwork is protected. Explicitly unapprove/unlock it before preparing a new job.');
    return {bundle,scene};
  }
  async referenceFile(id,label,asset) {
    if(!asset?.path || !asset.sha256)error(`${label}: approved reference image required`);
    const resolved=await fs.realpath(asset.path),root=await fs.realpath(this.dataRoot);
    if(!resolved.toLowerCase().startsWith((root+path.sep).toLowerCase()))error('Reference must be an existing Studio asset',400);
    const buffer=await fs.readFile(resolved);
    if(hash(buffer)!==asset.sha256 || buffer.length>8*1024*1024)error(`${label}: reference missing, modified or larger than FlowPilot’s 8 MB limit`);
    const meta=await sharp(buffer).metadata();if(!['png','jpeg','webp'].includes(meta.format)||meta.pages>1)error('Reference must decode as a still PNG/JPEG/WebP',422);
    return {id,label,path:resolved,sha256:asset.sha256,type:`image/${meta.format}`,size:buffer.length};
  }
  async requirements(bundle,scene,previousSceneId) {
    const references=[];
    const {masterId,slots,fields}=this.referencePlan(bundle,scene);
    if(slots.length) {
      const master=await this.scenes.proofService().master(masterId);
      if(master?.status!=='approved')error('Approve the Character Master and import its reference images before preparing this FlowPilot scene.');
      for(const asset of Object.values(master.assets)) if(!await this.scenes.proofService().intact(asset))error('A locked Character Master reference changed or is missing.');
      for(const slot of slots)references.push(await this.referenceFile(`master_${slot}`,`Character Master · ${slot}`,master.assets[slot]));
    }
    if(previousSceneId) {
      const previous=bundle.scenes.find(item=>item.id===previousSceneId && item.position<scene.position);
      if(!previous?.flowMetadata?.sceneApproved || !previous.rightsConfirmed || previous.assetType!=='image')error('The previous-scene reference must be an earlier approved original image');
      const buffer=await fs.readFile(previous.assetPath);
      references.push(await this.referenceFile('previous_scene','Approved previous-scene continuity',{path:previous.assetPath,sha256:previous.flowMetadata.importEvidence?.sha256||hash(buffer)}));
    }
    return {references,fields,characterMasterId:masterId||null,characterReferenceHash:masterId?(await this.scenes.proofService().master(masterId))?.approval?.referenceHash||null:null};
  }
  async prepare(productionId,sceneId,input={}) {
    if(input.requirementsApproved!==true || input.rightsConfirmed!==true)error('Review this exact prompt/reference request and confirm artwork rights first',400);
    return this.locked(async()=>{
      const {bundle,scene}=await this.target(productionId,sceneId),flow=scene.flowMetadata||{};
      const prompt=String(flow.flowPrompt||scene.prompt||'').trim();if(!prompt||prompt.length>6000)error('Save a complete scene Flow prompt first',400);
      const parts=await this.requirements(bundle,scene,input.previousSceneId);
      const id=`flowpilot_${crypto.randomUUID()}`,promptHash=hash(prompt);
      const contract={version:1,id,productionId,sceneId,sceneRevision:scene.revision,prompt,promptSha256:promptHash,pairId:null,
        mode:'Image',ratio:'16:9',outputs:1,model:'',downloadName:`mdus-${id}`,fields:parts.fields,
        characterMasterId:parts.characterMasterId,characterReferenceHash:parts.characterReferenceHash,previousSceneId:input.previousSceneId||null,
        references:parts.references.map(({path:_path,...ref})=>({...ref,url:`/api/flowpilot/bridge/jobs/${id}/references/${ref.id}`})),
        authorization:{generation:false,rightsConfirmed:true,requirementsApproved:true},createdAt:this.now()};
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      await this.db.executeQuery('INSERT INTO flowpilot_jobs (id,production_id,scene_id,state,scene_revision,prompt_hash,contract_hash,contract,reference_files,created_at,updated_at) VALUES (?,?,?,\'prepared\',?,?,?,?,?,?,?)',[id,productionId,sceneId,scene.revision,promptHash,contractHash,JSON.stringify(contract),JSON.stringify(parts.references),this.now(),this.now()]);
      return this.publicJob(await this.getJob(id));
    });
  }
  async revalidate(job) {
    if(job.target_kind==='character_reference') {
      const {plan,reference}=await this.characterParts(job.master_id),target=job.contract.target,source=job.contract.revisionSource;
      if(target?.kind!=='character_reference'||target.masterId!==job.master_id||target.masterRevision!==job.master_revision||target.slot!==job.reference_slot||plan.revision!==job.master_revision||plan.targetSnapshotHash!==job.contract.targetSnapshotHash||plan.promptSha256!==job.prompt_hash||plan.prompt!==job.contract.prompt||plan.source.masterId!==source?.masterId||plan.source.revision!==source?.masterRevision||reference.sha256!==source?.sha256||job.referenceFiles.length!==1||reference.sha256!==job.referenceFiles[0].sha256)error('Character revision, prompt or preserved reference changed. Cancel this request and prepare the current proposal.');
      return {plan,reference};
    }
    const {bundle,scene}=await this.target(job.production_id,job.scene_id);
    if(scene.revision!==job.scene_revision || hash(String(scene.flowMetadata?.flowPrompt||scene.prompt||'').trim())!==job.prompt_hash)error('Scene changed since preparation. Cancel this request and prepare the current scene.');
    const current=await this.requirements(bundle,scene,job.contract.previousSceneId);
    if(JSON.stringify(current.fields)!==JSON.stringify(job.contract.fields) || current.characterReferenceHash!==job.contract.characterReferenceHash || current.references.length!==job.referenceFiles.length || current.references.some((ref,index)=>ref.sha256!==job.referenceFiles[index].sha256))error('Scene requirements or approved references changed. Prepare a fresh request.');
    return {bundle,scene};
  }
  async authorize(id,input={}) {
    if(input.confirmCredits!==true || input.requirementsApproved!==true || input.rightsConfirmed!==true)error('Explicit credit-consuming generation authorization and exact requirements/rights confirmation are required',400);
    return this.locked(async()=>{
      const job=await this.getJob(id);if(job.state!=='prepared')error('Only a prepared request can be authorized. Existing work is never resubmitted.');
      const pair=await this.pairing();if(!(await this.status()).connected)error('Open and pair FlowPilot first; no connected extension heartbeat.');
      if(job.target_kind==='character_reference'&&!this.supportedKinds(pair).includes('character_reference'))error('Reload the updated adapted extension; this connected client does not support character-reference jobs.');
      await this.revalidate(job);
      const contract={...job.contract,pairId:pair.id,authorization:{generation:true,rightsConfirmed:true,requirementsApproved:true,authorizedAt:this.now()}};delete contract.contractHash;
      if(job.target_kind==='character_reference') {
        const settingsReview=this.settingsReview(input.settingsReview);
        contract.model=settingsReview.model;contract.authorization.settingsReview=settingsReview;
      }
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      try {await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'queued\',pair_id=?,contract=?,contract_hash=?,updated_at=? WHERE id=? AND state=\'prepared\'',[pair.id,JSON.stringify(contract),contractHash,this.now(),id]);}
      catch(e){if(e.code==='SQLITE_CONSTRAINT')error('Resolve the current FlowPilot job before authorizing another. One job at a time.');throw e;}
      return this.publicJob(await this.getJob(id));
    });
  }
  async renewAuthorization(pair,id,input={}) {
    if(['confirmUnused','settingsReviewed','authorizeCreditUse','rightsConfirmed','requirementsApproved'].some(key=>input[key]!==true))error('Explicit unused-job confirmation, current settings review and one-image credit/rights authorization are required',400);
    return this.locked(async()=>{
      await this.currentPair(pair);
      const job=await this.getJob(id),external=this.identity(job,pair,input);
      const empty=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0;
      if(job.target_kind!=='character_reference'||job.state!=='received'||!job.extension_job_id||job.extension_job_id!==external||!empty(job.receipt)||!empty(job.result)||job.last_error!==null)error('Only an unused received character job without a receipt, result or error can renew authorization. Inspect existing work; never resubmit it.');
      const latest=await this.pairing();
      if(latest?.id!==pair.id||!(await this.status()).connected||!this.supportedKinds(latest).includes('character_reference'))error('Refresh the same paired character-capable extension before reviewing this unused job.');
      const {contractHash:previousHash,...frozen}=job.contract,prior=job.contract.authorization,review=prior?.settingsReview;
      if(previousHash!==job.contract_hash||hash(JSON.stringify(frozen))!==previousHash||prior?.generation!==true||prior.rightsConfirmed!==true||prior.requirementsApproved!==true||review?.confirmed!==true||!Number.isFinite(Date.parse(review.reviewedAt)))error('The existing authorized contract is not intact. No renewal or generation is allowed.');
      const settingsReview=this.settingsReview({confirmed:true,model:input.model,expectedCredits:input.expectedCredits});
      if(input.model!==job.contract.model||settingsReview.model!==review.model||settingsReview.expectedCredits!==review.expectedCredits)error('The actual model or displayed credit estimate changed. Stop and review the changed request; renewal cannot alter its settings.');
      await this.revalidate(job);
      const at=this.now(),renewals=prior.renewals===undefined?[]:prior.renewals;
      if(!Array.isArray(renewals))error('The authorization renewal history is invalid. Inspect the existing job.');
      const contract={...frozen,authorization:{...prior,authorizedAt:at,settingsReview,renewalOf:previousHash,renewals:[...renewals,{renewedAt:at,previousContractHash:previousHash,previousAuthorizedAt:prior.authorizedAt,previousReviewedAt:review.reviewedAt,unusedAcknowledged:true}]}};
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      const updated=await this.db.executeQuery("UPDATE flowpilot_jobs SET contract=?,contract_hash=?,updated_at=? WHERE id=? AND state='received' AND pair_id=? AND extension_job_id=? AND contract_hash=? AND receipt=? AND result=? AND last_error IS NULL",[JSON.stringify(contract),contractHash,at,id,pair.id,external,previousHash,JSON.stringify(job.receipt),JSON.stringify(job.result)]);
      if(updated.changes!==1)error('The job changed during authorization renewal. Inspect it before any generation; no retry was started.');
      return {job:this.publicJob(await this.getJob(id))};
    });
  }
  async continuePreparation(pair,id,input={}) {
    if(['settingsReviewed','authorizeCreditUse','rightsConfirmed','requirementsApproved'].some(key=>input[key]!==true))error('Explicit current settings review and one-image credit/rights authorization are required for existing preparation.',400);
    const proof=input.preparationProof;
    if(!proof||proof.phase!=='enqueue_ack_failed'||!Number.isSafeInteger(proof.reservedAttemptAt)||proof.reservedAttemptAt<=0||proof.reservedAttemptAt>this.clock()+60000||typeof proof.flowProjectId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(proof.flowProjectId)||proof.submittedAt!==null||proof.results!==0||proof.baseline!==0||proof.queueEntries!==1||proof.preparationStarted!==false)error('Only the exact reserved job with no started preparation or submission can continue.',400);
    return this.locked(async()=>{
      const latest=await this.currentPair(pair),job=await this.getJob(id),external=this.identity(job,pair,input);
      const empty=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0;
      const allowedErrors=['The job was reserved but preparation acknowledgement is uncertain. Inspect the existing queue; do not generate it again.','The scene was queued but Flow did not acknowledge preparation. Inspect the queue before continuing.','Inspect this job in the FlowPilot queue and connected Flow tab. No automatic generation retry is allowed.'];
      if(job.target_kind!=='character_reference'||job.state!=='needs_review'||!job.extension_job_id||job.extension_job_id!==external||!empty(job.receipt)||!empty(job.result)||!allowedErrors.includes(job.last_error))error('Only the existing reserved character job paused before preparation can continue.');
      if(!Number.isFinite(Date.parse(job.contract.createdAt))||proof.reservedAttemptAt<Date.parse(job.contract.createdAt))error('The reserved attempt predates the intact request creation. Inspect its existing history.');
      if(!(await this.status()).connected||!this.supportedKinds(latest).includes('character_reference'))error('Refresh the same paired character-capable extension before reviewing existing preparation.');
      const {contractHash:previousHash,...frozen}=job.contract,prior=job.contract.authorization,review=prior?.settingsReview;
      if(previousHash!==job.contract_hash||hash(JSON.stringify(frozen))!==previousHash||prior?.generation!==true||prior.rightsConfirmed!==true||prior.requirementsApproved!==true||review?.confirmed!==true||!Number.isFinite(Date.parse(review.reviewedAt)))error('The existing authorized contract is not intact. Preparation continuation is blocked.');
      const settingsReview=this.settingsReview({confirmed:true,model:input.model,expectedCredits:input.expectedCredits});
      if(input.model!==job.contract.model||settingsReview.model!==review.model||settingsReview.expectedCredits!==review.expectedCredits)error('The actual model or displayed credit estimate changed. Existing preparation cannot alter its reviewed settings.');
      await this.revalidate(job);
      const continuations=prior.preparationContinuations===undefined?[]:prior.preparationContinuations;
      if(!Array.isArray(continuations))error('The preparation continuation history is invalid. Inspect the existing job.');
      if(continuations.length)error('This job already received its one preparation continuation grant. Inspect its acknowledgement; no automatic repeat is allowed.');
      const at=this.now(),contract={...frozen,authorization:{...prior,authorizedAt:at,settingsReview,preparationContinuationOf:previousHash,preparationContinuations:[...continuations,{continuedAt:at,previousContractHash:previousHash,previousAuthorizedAt:prior.authorizedAt,previousReviewedAt:review.reviewedAt,reservedAttemptAt:proof.reservedAttemptAt,phase:proof.phase,flowProjectId:proof.flowProjectId}]}};
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      const updated=await this.db.executeQuery("UPDATE flowpilot_jobs SET contract=?,contract_hash=?,updated_at=? WHERE id=? AND state='needs_review' AND pair_id=? AND extension_job_id=? AND contract_hash=? AND receipt=? AND result=? AND last_error=?",[JSON.stringify(contract),contractHash,at,id,pair.id,external,previousHash,JSON.stringify(job.receipt),JSON.stringify(job.result),job.last_error]);
      if(updated.changes!==1)error('The reserved job changed during preparation continuation. Inspect it; no retry or generation was started.');
      return {job:this.publicJob(await this.getJob(id))};
    });
  }
  async poll(pair,input) {
    this.checkVersion(input);
    const rawPair=await this.db.getSetting('flowpilot_pairing'),latest=JSON.parse(rawPair||'null');
    if(!latest||latest.id!==pair?.id||latest.origin!==pair?.origin||!equal(latest.tokenHash,pair?.tokenHash)||!Number.isFinite(Date.parse(latest.expiresAt))||Date.parse(latest.expiresAt)<=this.clock())error('Pairing was replaced or its connection credential changed',401);
    const supportedTargetKinds=Array.isArray(input.supportedTargetKinds)?TARGET_KINDS.filter(kind=>input.supportedTargetKinds.includes(kind)):['story_scene'];
    const refreshed=await this.db.executeQuery("UPDATE settings SET value=?,updated_at=datetime('now') WHERE key='flowpilot_pairing' AND value=?",[JSON.stringify({...latest,lastSeenAt:this.now(),supportedTargetKinds,adapterBuild:input.adapterBuild===ADAPTER_BUILD?ADAPTER_BUILD:null}),rawPair]);
    if(refreshed.changes!==1)error('Pairing changed during heartbeat; preserve the existing job.',401);
    const row=await this.db.getRow('SELECT * FROM flowpilot_jobs WHERE pair_id=? AND state IN (\'queued\',\'received\',\'running\',\'completed\',\'needs_review\') ORDER BY created_at LIMIT 1',[pair.id]);
    if(row&&!supportedTargetKinds.includes(row.target_kind||'story_scene'))return {job:null,blocked:true,message:'This installed client does not support the active request target. Reload the adapted extension; no generation was dispatched.'};
    if(row) {
      try {const job=this.parse(row);await this.revalidate(job);if(job.target_kind==='character_reference'&&input.submissionJobId===job.id)this.assertFreshSettings(job);}
      catch {await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'needs_review\',last_error=?,updated_at=? WHERE id=? AND state=? AND contract_hash=?',['Scene or references changed. Resolve the request and prepare current requirements; do not resubmit.',this.now(),row.id,row.state,row.contract_hash]);return {job:null,blocked:true,message:'Scene or approved references changed. Review this request in Studio.'};}
    }
    return {job:row?this.parse(row).contract:null,jobState:row?.state||null};
  }
  identity(job,pair,input) {
    if(job.pair_id!==pair.id||input.contractHash!==job.contract_hash)error('Job/target/contract pairing does not match',403);
    if(job.target_kind==='character_reference') {
      const target=input.target;
      if(target?.kind!=='character_reference'||target.masterId!==job.master_id||target.masterRevision!==job.master_revision||target.slot!==job.reference_slot||input.productionId||input.sceneId)error('Character Master target, revision or slot does not match',403);
    } else if(input.productionId!==job.production_id||input.sceneId!==job.scene_id||input.target?.kind==='character_reference')error('Job/scene/contract pairing does not match',403);
    const external=String(input.extensionJobId||'');if(!external || external.length>150 || !/^[a-zA-Z0-9_-]+$/.test(external))error('FlowPilot persistent job identity required',400);
    if(job.extension_job_id && job.extension_job_id!==external)error('Result belongs to a different FlowPilot job',403);
    return external;
  }
  async updateStatus(pair,id,input={}) {
    return this.locked(async()=>{
      await this.currentPair(pair);
      const job=await this.getJob(id),external=this.identity(job,pair,input);
      if(!['received','running','completed','needs_review','failed'].includes(input.status))error('Unsupported FlowPilot status',400);
      if(job.state==='imported_pending_review')return this.publicJob(job);
      if(!ACTIVE_STATES.includes(job.state))error('This job is no longer active');
      const order={queued:0,received:1,running:2,completed:3,needs_review:4,failed:5};
      if(order[input.status]<order[job.state] && job.state!=='needs_review')return this.publicJob(job);
      if(input.status==='completed' && !job.extension_job_id && job.state==='queued')error('Record extension receipt before completion');
      let receipt=job.receipt;
      if(input.receipt) {
        const name=String(input.receipt.filename||'');
        const filenamePattern=new RegExp(`^${job.contract.downloadName}(?: \\([1-9][0-9]*\\))?\\.(png|jpe?g|webp)$`,'i');
        if(!Number.isSafeInteger(input.receipt.downloadId)||input.receipt.downloadId<0 || name!==path.basename(name) || /[\\/]/.test(name) || name.length>240 || !filenamePattern.test(name))error('An exact image download receipt for this job is required',400);
        receipt={downloadId:input.receipt.downloadId,filename:name,size:Number(input.receipt.size)>0?Number(input.receipt.size):null};
      }
      let diagnostic=job.nativeDiagnostic;
      if(Object.prototype.hasOwnProperty.call(input,'nativeDiagnostic')) {
        const received=nativeDiagnostic(input.nativeDiagnostic,id,external);
        // A generic refresh must not replace the exact earlier native failure.
        diagnostic=diagnostic?.error?.present&&(!received.error.present||['studio_generic_review','unrecognized_native_error'].includes(received.error.code))?{...received,error:diagnostic.error}:received;
      }
      const message=diagnostic?.error?.present?diagnostic.error.message:String(input.error||'').slice(0,700).replace(/https?:\/\/\S+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[redacted]').replace(/[a-zA-Z0-9_-]{40,}/g,'[redacted]');
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=?,extension_job_id=?,receipt=?,last_error=?,native_diagnostic=?,updated_at=? WHERE id=?',[input.status,external,JSON.stringify(receipt),message||null,diagnostic?JSON.stringify(diagnostic):null,this.now(),id]);
      return this.publicJob(await this.getJob(id));
    });
  }
  async reference(pair,id,referenceId) {
    await this.currentPair(pair);
    const job=await this.getJob(id);if(job.pair_id!==pair.id || !ACTIVE_STATES.includes(job.state))error('Reference is not available for this paired active job',403);
    await this.revalidate(job);
    const ref=job.referenceFiles.find(item=>item.id===referenceId);if(!ref)error('Reference not found',404);
    const buffer=await fs.readFile(ref.path);if(hash(buffer)!==ref.sha256)error('Reference image changed');return {buffer,type:ref.type};
  }
  async importResult(pair,id,identity,file) {
    return this.locked(async()=>{
      await this.currentPair(pair);
      const job=await this.getJob(id),external=this.identity(job,pair,identity);
      if(!Buffer.isBuffer(file.buffer)||!file.buffer.length || file.buffer.length>30*1024*1024)error('Import a PNG/JPEG/WebP image up to 30 MB',400);
      const sha256=hash(file.buffer);
      if(job.state==='imported_pending_review') {if(job.result.sha256!==sha256)error('This job already imported a different image');return this.publicJob(job);}
      if(job.state!=='completed')error('Wait for the completed FlowPilot job and its native download receipt');
      if(!job.receipt.filename || file.filename!==job.receipt.filename || Number(file.downloadId)!==job.receipt.downloadId || (job.receipt.size && job.receipt.size!==file.buffer.length))error('Selected file does not match this job’s exact download receipt',400);
      if(!/^image\/(png|jpeg|webp)$/.test(String(file.contentType||'').split(';')[0]))error('Image content type required',415);
      const info=await this.scenes.proofService().image(file.buffer,true);
      await this.revalidate(job);
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'importing\',updated_at=? WHERE id=?',[this.now(),id]);
      let imported;
      const provenance={jobId:id,extensionJobId:external,contractHash:job.contract_hash,downloadId:job.receipt.downloadId,sha256,referenceHashes:job.referenceFiles.map(ref=>ref.sha256),transfer:'creator_selected_native_download',importedAt:this.now()};
      try {
        if(job.target_kind==='character_reference') imported=await this.scenes.proofService().importMaster(job.master_id,job.reference_slot,{buffer:file.buffer,rightsConfirmed:true},
          {expectedSnapshotHash:job.contract.targetSnapshotHash,generationEvidence:{...provenance,provider:'flowpilot_local',settingsReview:job.contract.authorization.settingsReview,creatorApproved:false}});
        else imported=await this.scenes.replaceAsset(job.production_id,job.scene_id,{buffer:file.buffer,filename:file.filename,contentType:file.contentType,rightsConfirmed:true,sceneApproved:false,expectedRevision:job.scene_revision,preserveApproved:true,flowpilot:provenance});
      }
      catch(e){await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'needs_review\',last_error=?,updated_at=? WHERE id=?',['Import could not commit. Review the target before any retry.',this.now(),id]);throw e;}
      const result={...(job.target_kind==='character_reference'?{target:job.contract.target,masterId:imported.id,masterRevision:imported.revision,slot:job.reference_slot}:{sceneId:imported.id,sceneRevision:imported.revision}),assetSha256:sha256,sha256,width:info.width,height:info.height,approval:'pending',transfer:'creator_selected_native_download'};
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'imported_pending_review\',result=?,last_error=NULL,updated_at=? WHERE id=?',[JSON.stringify(result),this.now(),id]);
      return this.publicJob(await this.getJob(id));
    });
  }
  async cancel(id,input={}) {
    return this.locked(async()=>{
      const job=await this.getJob(id);
      if(['received','running','completed','needs_review','importing'].includes(job.state) && input.confirmResolved!==true)error('Pause/resolve the job in FlowPilot first, then explicitly confirm it is resolved. Cancellation never resubmits generation.');
      if(job.state==='imported_pending_review')error('Imported artwork remains in the existing target review. Record feedback or request a revision there.');
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'cancelled\',updated_at=? WHERE id=?',[this.now(),id]);return this.publicJob(await this.getJob(id));
    });
  }
}
module.exports={FlowPilotService,EXTENSION_VERSION,ADAPTER_VERSION,CAPABILITIES,ACTIVE_STATES,SETTINGS_REVIEW_MAX_AGE};
