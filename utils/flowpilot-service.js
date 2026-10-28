const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');

const EXTENSION_VERSION = '1.3.1';
const ADAPTER_VERSION = 1;
const ACTIVE_STATES = ['queued','received','running','completed','needs_review','importing'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const error = (message,status=409) => { throw Object.assign(new Error(message),{status}); };
const equal = (a,b) => typeof a==='string' && typeof b==='string' && a.length===b.length && crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const CAPABILITIES = {
  prompts:'SUPPORTED',settings:'SUPPORTED',characterReferences:'SUPPORTED',previousSceneReferences:'PARTIALLY_SUPPORTED',
  multipleImages:'SUPPORTED',completionDetection:'SUPPORTED',nativeDownloads:'SUPPORTED',durableQueue:'SUPPORTED',boundedFailureHandling:'SUPPORTED',
  automaticFileBytes:'MISSING',creatorSelectedResultImport:'SUPPORTED',liveFlowVerification:'UNVERIFIED'
};
class FlowPilotService {
  constructor(db,scenes,options={}) {
    this.db=db; this.scenes=scenes;this.dataRoot=options.dataRoot||scenes.dataRoot;
    this.clock=options.clock||(()=>Date.now());this.challenge=null;this.serial=Promise.resolve();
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
    this.challenge=null;
    const token=crypto.randomBytes(32).toString('hex'),pair={id:crypto.randomUUID(),origin,tokenHash:hash(token),createdAt:this.now(),lastSeenAt:this.now(),expiresAt:new Date(this.clock()+30*86400000).toISOString(),version:EXTENSION_VERSION,adapterVersion:ADAPTER_VERSION};
    await this.db.setSetting('flowpilot_pairing',JSON.stringify(pair),'Local paired extension identity; token hash only');
    return {pairId:pair.id,token};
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
    return {connected,paired:Boolean(pair),extensionVersion:pair?.version||null,extensionOrigin:pair?.origin||null,lastSeenAt:pair?.lastSeenAt||null,
      capabilities:CAPABILITIES,jobs:rows.map(row=>this.publicJob(this.parse(row))),manualResultSelection:true,
      limitation:'FlowPilot downloads through Chrome. Select that job’s downloaded image in its panel to transfer bytes; Studio never reads arbitrary local paths or Google sessions.'};
  }
  parse(row) {if(!row)return null;return {...row,contract:JSON.parse(row.contract),referenceFiles:JSON.parse(row.reference_files),receipt:JSON.parse(row.receipt),result:JSON.parse(row.result)};}
  publicJob(job) {return {id:job.id,productionId:job.production_id,sceneId:job.scene_id,state:job.state,sceneRevision:job.scene_revision,contractHash:job.contract_hash,extensionJobId:job.extension_job_id,contract:job.contract,receipt:job.receipt,result:job.result,lastError:job.last_error,updatedAt:job.updated_at};}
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
    const flow=scene.flowMetadata||{},references=[];
    const masterId=flow.characterMasterId||bundle.assets?.visualProof?.characterMasterId;
    if(flow.visualType!=='supporting_diagram' && (bundle.assets?.visualProof||masterId)) {
      const master=await this.scenes.proofService().master(masterId);
      if(master?.status!=='approved')error('Approve the Character Master and import its reference images before preparing this FlowPilot scene.');
      for(const asset of Object.values(master.assets)) if(!await this.scenes.proofService().intact(asset))error('A locked Character Master reference changed or is missing.');
      const expression={physical_action:'effort',emotional_reaction:'uncertainty',prop_closeup:'curiosity',consequence:'pointing',payoff:'relief',establishing:'curiosity'}[flow.requirement]||'curiosity';
      for(const slot of ['front','three_quarter',expression])references.push(await this.referenceFile(`master_${slot}`,`Character Master · ${slot}`,master.assets[slot]));
    }
    if(previousSceneId) {
      const previous=bundle.scenes.find(item=>item.id===previousSceneId && item.position<scene.position);
      if(!previous?.flowMetadata?.sceneApproved || !previous.rightsConfirmed || previous.assetType!=='image')error('The previous-scene reference must be an earlier approved original image');
      const buffer=await fs.readFile(previous.assetPath);
      references.push(await this.referenceFile('previous_scene','Approved previous-scene continuity',{path:previous.assetPath,sha256:previous.flowMetadata.importEvidence?.sha256||hash(buffer)}));
    }
    const fields={sceneLabel:scene.label,...Object.fromEntries(['characterRef','setting','action','emotion','propsContinuity','cameraFraming','lighting','evidenceTier','reconstructionNote','negativeConstraints','requirement'].map(key=>[key,String(flow[key]||'')]))};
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
      await this.revalidate(job);
      const contract={...job.contract,pairId:pair.id,authorization:{generation:true,rightsConfirmed:true,requirementsApproved:true,authorizedAt:this.now()}};delete contract.contractHash;
      const contractHash=hash(JSON.stringify(contract));contract.contractHash=contractHash;
      try {await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'queued\',pair_id=?,contract=?,contract_hash=?,updated_at=? WHERE id=? AND state=\'prepared\'',[pair.id,JSON.stringify(contract),contractHash,this.now(),id]);}
      catch(e){if(e.code==='SQLITE_CONSTRAINT')error('Resolve the current FlowPilot job before authorizing another. One job at a time.');throw e;}
      return this.publicJob(await this.getJob(id));
    });
  }
  async poll(pair,input) {
    this.checkVersion(input);
    const latest=await this.pairing();if(latest?.id!==pair.id)error('Pairing was replaced',401);
    await this.db.setSetting('flowpilot_pairing',JSON.stringify({...latest,lastSeenAt:this.now()}),'Local paired extension identity; token hash only');
    const row=await this.db.getRow('SELECT * FROM flowpilot_jobs WHERE pair_id=? AND state IN (\'queued\',\'received\',\'running\',\'completed\',\'needs_review\') ORDER BY created_at LIMIT 1',[pair.id]);
    if(row) {
      try {await this.revalidate(this.parse(row));}
      catch {await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'needs_review\',last_error=?,updated_at=? WHERE id=?',['Scene or references changed. Resolve the request and prepare current requirements; do not resubmit.',this.now(),row.id]);return {job:null,blocked:true,message:'Scene or approved references changed. Review this request in Studio.'};}
    }
    return {job:row?this.parse(row).contract:null,jobState:row?.state||null};
  }
  identity(job,pair,input) {
    if(job.pair_id!==pair.id || input.productionId!==job.production_id || input.sceneId!==job.scene_id || input.contractHash!==job.contract_hash)error('Job/scene/contract pairing does not match',403);
    const external=String(input.extensionJobId||'');if(!external || external.length>150 || !/^[a-zA-Z0-9_-]+$/.test(external))error('FlowPilot persistent job identity required',400);
    if(job.extension_job_id && job.extension_job_id!==external)error('Result belongs to a different FlowPilot job',403);
    return external;
  }
  async updateStatus(pair,id,input={}) {
    return this.locked(async()=>{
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
      const message=String(input.error||'').slice(0,700).replace(/https?:\/\/\S+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[redacted]').replace(/[a-zA-Z0-9_-]{40,}/g,'[redacted]');
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=?,extension_job_id=?,receipt=?,last_error=?,updated_at=? WHERE id=?',[input.status,external,JSON.stringify(receipt),message||null,this.now(),id]);
      return this.publicJob(await this.getJob(id));
    });
  }
  async reference(pair,id,referenceId) {
    const job=await this.getJob(id);if(job.pair_id!==pair.id || !ACTIVE_STATES.includes(job.state))error('Reference is not available for this paired active job',403);
    await this.revalidate(job);
    const ref=job.referenceFiles.find(item=>item.id===referenceId);if(!ref)error('Reference not found',404);
    const buffer=await fs.readFile(ref.path);if(hash(buffer)!==ref.sha256)error('Reference image changed');return {buffer,type:ref.type};
  }
  async importResult(pair,id,identity,file) {
    return this.locked(async()=>{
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
      try {imported=await this.scenes.replaceAsset(job.production_id,job.scene_id,{buffer:file.buffer,filename:file.filename,contentType:file.contentType,rightsConfirmed:true,sceneApproved:false,expectedRevision:job.scene_revision,preserveApproved:true,
        flowpilot:{jobId:id,extensionJobId:external,contractHash:job.contract_hash,downloadId:job.receipt.downloadId,sha256,referenceHashes:job.referenceFiles.map(ref=>ref.sha256),transfer:'creator_selected_native_download',importedAt:this.now()}});}
      catch(e){await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'needs_review\',last_error=?,updated_at=? WHERE id=?',['Import could not commit. Review the scene before any retry.',this.now(),id]);throw e;}
      const result={sceneId:imported.id,assetSha256:sha256,sha256,width:info.width,height:info.height,sceneRevision:imported.revision,approval:'pending',transfer:'creator_selected_native_download'};
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'imported_pending_review\',result=?,last_error=NULL,updated_at=? WHERE id=?',[JSON.stringify(result),this.now(),id]);
      return this.publicJob(await this.getJob(id));
    });
  }
  async cancel(id,input={}) {
    return this.locked(async()=>{
      const job=await this.getJob(id);
      if(['received','running','completed','needs_review','importing'].includes(job.state) && input.confirmResolved!==true)error('Pause/resolve the job in FlowPilot first, then explicitly confirm it is resolved. Cancellation never resubmits generation.');
      if(job.state==='imported_pending_review')error('Imported artwork remains in the existing scene review. Reject/unapprove it there.');
      await this.db.executeQuery('UPDATE flowpilot_jobs SET state=\'cancelled\',updated_at=? WHERE id=?',[this.now(),id]);return this.publicJob(await this.getJob(id));
    });
  }
}
module.exports={FlowPilotService,EXTENSION_VERSION,ADAPTER_VERSION,CAPABILITIES,ACTIVE_STATES};
