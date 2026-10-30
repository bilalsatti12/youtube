const crypto=require('crypto');
const fs=require('fs/promises');
const path=require('path');
const {getMediaDuration,runFFmpeg}=require('./ffmpeg');
const {buildShotPlan,validateAlignment,reconcileShotTiming}=require('./narration-shot-planner');
const {VISUAL_CHECKS}=require('./visual-proof-plan');
const {NarrationAlignmentService,makeSegments,textHash}=require('./narration-alignment-service');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString();
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const POLICY='manual_identity_v1';
const shotSpecHash=s=>hash(JSON.stringify([s.prompt,s.spokenText,s.requiredSlots||[],s.characterImportance||'primary',s.action,s.cameraFraming,s.propsContinuity,s.setting,s.lighting,s.emotion,s.visualType]));
const shotPlanHash=shots=>hash(JSON.stringify(shots.map(s=>[s.id,s.parentSceneId,s.narrationStart,s.narrationEnd,shotSpecHash(s),s.holdReason])));
const sourceScenesHash=scenes=>hash(JSON.stringify(scenes.map(s=>[s.id,s.scriptText,s.prompt,s.flowMetadata])));
const inputIdentity=(state,shots,scenes)=>({planHash:shotPlanHash(shots),sourceHash:sourceScenesHash(scenes),identityPolicyHash:hash(JSON.stringify(state.policy||{})),imageManifestHash:hash(JSON.stringify(shots.map(s=>[s.id,s.revision,s.asset?.sha256]))),narrationSha256:state.narration?.sha256});
const requiredReferenceIdentity=refs=>refs.filter(ref=>ref.required).map(ref=>({slot:ref.slot,sha256:ref.sha256}));

// Child image requirements use the existing production and parent-scene authority.
// The extension bridge, historical attempts and Character Master locks are independent.
class ManualProductionService {
  constructor(db,scenes,options={}){this.db=db;this.scenes=scenes;this.dataRoot=options.dataRoot||scenes.dataRoot;this.duration=options.getMediaDuration||getMediaDuration;this.aligner=options.alignmentService||new NarrationAlignmentService({dataRoot:this.dataRoot});this.locks=new Map();}
  async locked(id,action){const previous=this.locks.get(id)||Promise.resolve();const next=previous.catch(()=>{}).then(action);this.locks.set(id,next);try{return await next;}finally{if(this.locks.get(id)===next)this.locks.delete(id);}}
  async bundle(id,editable=false){const b=editable?await this.scenes.getEditableBundle(id):await this.db.getProductionBundle(id);if(!b)fail('Production not found',404);return b;}
  state(b){return b.assets?.manualFlow||{version:1,prepared:false,policy:{version:POLICY,creatorApproved:false},storyboard:{approved:false},progress:{}};}
  parse(row){return row?{...JSON.parse(row.data),id:row.id,parentSceneId:row.scene_id,position:row.position,revision:row.revision}:null;}
  async shots(id){return (await this.db.getAllRows('SELECT * FROM production_shots WHERE production_id=? AND active=1 ORDER BY position',[id])).map(row=>this.parse(row));}
  async shot(id,shotId){const shot=this.parse(await this.db.getRow('SELECT * FROM production_shots WHERE production_id=? AND id=? AND active=1',[id,shotId]));if(!shot)fail('Shot not found in this production',404);return shot;}
  async writeState(id,state,extra={}){
    const b=await this.bundle(id,true),assets={...b.assets,manualFlow:state,...extra.assets};
    if(extra.invalidate&&assets.finalVideo)assets.finalVideo={...assets.finalVideo,stale:true,creatorReviewRequired:true};
    if(extra.invalidate&&state.output)state.output={...state.output,stale:true,creatorVisualAudioReview:null};
    const result=await this.db.executeQuery(`UPDATE productions SET status=?,assets=?,timeline=? WHERE id=? AND assets=? AND NOT EXISTS(SELECT 1 FROM content_reviews WHERE production_id=? AND status='approved') AND NOT EXISTS(SELECT 1 FROM publish_schedule WHERE production_id=?)`,[extra.status||b.status,JSON.stringify(assets),JSON.stringify({...b.timeline,...extra.timeline}),id,JSON.stringify(b.assets),id,id]);
    if(result.changes!==1)fail('Production changed or became approved/scheduled. Refresh before editing.');
  }
  async saveShot(id,shot,expected){if(shot.approval?.status==='approved')shot.approval={...shot.approval,shotRevision:expected+1};const result=await this.db.executeQuery(`UPDATE production_shots SET scene_id=?,position=?,revision=revision+1,data=?,updated_at=? WHERE production_id=? AND id=? AND revision=? AND active=1 AND NOT EXISTS(SELECT 1 FROM content_reviews WHERE production_id=? AND status='approved') AND NOT EXISTS(SELECT 1 FROM publish_schedule WHERE production_id=?)`,[shot.parentSceneId,shot.position,JSON.stringify(shot),now(),id,shot.id,expected,id,id]);if(result.changes!==1)fail('Shot changed during this operation. Refresh; previous artwork is preserved.');return this.shot(id,shot.id);}
  async insert(id,shot){await this.db.executeQuery(`INSERT OR IGNORE INTO production_shots(id,production_id,scene_id,position,revision,data,created_at,updated_at) SELECT ?,?,?,?,1,?,?,? WHERE NOT EXISTS(SELECT 1 FROM content_reviews WHERE production_id=? AND status='approved') AND NOT EXISTS(SELECT 1 FROM publish_schedule WHERE production_id=?)`,[shot.id,id,shot.parentSceneId,shot.position,JSON.stringify(shot),now(),now(),id,id]);}
  sourceHash(scenes){return sourceScenesHash(scenes);}
  planHash(shots){return shotPlanHash(shots);}
  specHash(s){return shotSpecHash(s);}
  assertSource(b,state){if(state.sourceHash&&state.sourceHash!==this.sourceHash(b.scenes||[]))fail('Parent narration or scene directions changed. Existing artwork is preserved; reconcile the approved source before production.');}
  async policyValid(policy){const m=policy?.masterId?await this.scenes.proofService().master(policy.masterId):null;return !!(policy?.version===POLICY&&policy.creatorApproved&&m&&m.revision===policy.masterRevision&&m.assets.front?.rightsConfirmed===true&&m.assets.front.sha256===policy.frontSha256&&await this.intact(m.assets.front)&&(m.status==='approved'||m.designReview?.status==='approved'&&m.designReview.revision===m.revision&&m.designReview.frontSha256===policy.frontSha256));}
  async intact(asset){try{await this.safePath(asset.path);return hash(await fs.readFile(asset.path))===asset.sha256;}catch{return false;}}
  async safePath(filename){const root=await fs.realpath(this.dataRoot),file=await fs.realpath(filename);if(!file.toLowerCase().startsWith((root+path.sep).toLowerCase()))fail('Asset is outside this production media root',403);return file;}
  async masterOptions(){return (await this.scenes.proofService().masters()).map(m=>({id:m.id,revision:m.revision,name:m.spec.name,frontApproved:m.status==='approved'||m.designReview?.status==='approved'&&m.designReview.revision===m.revision&&m.designReview.frontSha256===m.assets.front?.sha256,frontSha256:m.assets.front?.sha256||null,frontUrl:m.assets.front?`/api/visual-production/masters/${encodeURIComponent(m.id)}/assets/front`:null}));}
  async references(b,shot,all){
    if(shot.isPause)return [];
    const policy=this.state(b).policy, master=policy?.masterId?await this.scenes.proofService().master(policy.masterId):null;
    const slots=shot.characterImportance==='none'||shot.visualType==='supporting_diagram'?[]:shot.requiredSlots||['front'];
    const refs=[];
    const identityReady=await this.policyValid(policy);
    for(const slot of slots){const asset=master?.assets[slot];refs.push({slot,label:`${master?.spec.name||'Approved character'} · ${slot}`,required:true,sha256:asset?.sha256||null,url:asset?`/api/visual-production/masters/${encodeURIComponent(master.id)}/assets/${encodeURIComponent(slot)}`:null,ready:identityReady&&!!asset&&(slot==='front'?asset.sha256:asset.frontSha256)===policy.frontSha256&&await this.intact(asset)});}
    const prior=all?.slice(0,shot.position).reverse().find(s=>s.approval?.status==='approved'&&s.asset);
    if(prior)refs.push({slot:'previous_approved_shot',label:'Previous approved image · attach when continuity benefits',required:false,url:`/api/content/${encodeURIComponent(b.id)}/manual-flow/shots/${encodeURIComponent(prior.id)}/asset`,sha256:prior.asset.sha256,shotId:prior.id,ready:await this.intact(prior.asset)});
    return refs;
  }
  alignmentSource(b,shots){
    const rows=this.state(b).prepared?shots.filter(s=>!s.isPause).map(s=>({id:s.id,text:s.spokenText})):b.scenes.map(s=>({id:s.id,text:s.scriptText}));
    let text='';const segments=[];
    for(const row of rows){if(!String(row.text||'').trim())continue;if(text)text+='\n\n';const offset=text.length;text+=row.text;
      for(const segment of makeSegments(row.text))segments.push({...segment,id:`${row.id}_${segment.id}`,sourceStart:offset+segment.sourceStart,sourceEnd:offset+segment.sourceEnd});}
    return {text,segments,sourceTextSha256:textHash(text)};
  }
  async alignmentStatus(b,shots){
    const n=this.state(b).narration;if(!n?.path)return null;
    const source=this.alignmentSource(b,shots),draft=n.alignmentDraft;
    if(draft){const stale=draft.audioSha256!==n.sha256||draft.sourceTextSha256!==source.sourceTextSha256;return {...draft,words:undefined,stale,blocker:stale?'Narration or spoken script changed; create a new alignment proposal.':draft.blocker};}
    const capability=await this.aligner.capabilities();return {audioSha256:n.sha256,sourceTextSha256:source.sourceTextSha256,status:'not_started',method:capability.method||'manual_audio_boundary_review_v1',automaticAvailable:capability.available===true||capability.automaticAvailable===true,blocker:capability.blocker||null,revision:0,segments:[]};
  }
  async status(id,query={}){
    const b=await this.bundle(id),state=this.state(b),all=await this.shots(id),scenes=b.scenes||await this.db.listProductionScenes(id);
    let index=Number.isSafeInteger(Number(query.index))?Number(query.index):0;
    if(query.shotId)index=all.findIndex(s=>s.id===query.shotId);
    else if(query.missing==='true'||query.missing===true)index=all.findIndex(s=>s.approval?.status!=='approved');
    else if(query.sceneId)index=all.findIndex(s=>s.parentSceneId===query.sceneId);
    else if(query.index===undefined&&state.progress?.shotId)index=all.findIndex(s=>s.id===state.progress.shotId);
    index=Math.max(0,Math.min(Math.max(0,all.length-1),index));
    const shot=all[index],candidate=shot?.holdNext?all[index+1]:shot?.isPause?all[index-1]:all.slice(0,index).reverse().find(s=>s.approval?.status==='approved'&&s.asset),prior=candidate?.approval?.status==='approved'&&candidate.asset&&await this.intact(candidate.asset)?candidate:null;
    const publicShot=shot?{...shot,asset:shot.asset?{...shot.asset,path:undefined,url:`/api/content/${encodeURIComponent(id)}/manual-flow/shots/${encodeURIComponent(shot.id)}/asset`}:null,assetHistory:undefined,referenceRequirements:await this.references(b,shot,all)}:null;
    const counts={totalImages:all.filter(s=>s.requiresNewImage!==false).length,completed:all.filter(s=>s.asset).length,missing:all.filter(s=>!s.asset&&s.requiresNewImage!==false).length,rejected:all.filter(s=>s.approval?.status==='rejected').length,approved:all.filter(s=>s.approval?.status==='approved').length};
    return {productionId:id,version:1,prepared:state.prepared===true,productionRoute:'manual_google_flow',flowpilotRequired:false,alignmentReview:await this.alignmentStatus(b,all),sceneSummaries:scenes.map(s=>({id:s.id,label:s.label,shotCount:all.filter(x=>x.parentSceneId===s.id).length})),shots:publicShot?[publicShot]:[],currentIndex:index,total:all.length,counts,timing:{status:state.narration?.alignmentVerified?'verified_alignment':state.narration?.path?'alignment_required':'estimated',duration:state.narration?.duration||state.duration||0,method:state.narration?.alignment?.method||'text_weighted_estimate',audioSha256:state.narration?.sha256||null,alignmentVerified:state.narration?.alignmentVerified===true,warnings:state.warnings||[],audioAvailable:!!state.narration?.path},narration:state.narration?{duration:state.narration.duration,sha256:state.narration.sha256,url:`/api/content/${encodeURIComponent(id)}/manual-flow/narration`}:null,policy:state.policy||{version:POLICY,creatorApproved:false},storyboard:{...state.storyboard,planHash:this.planHash(all)},progress:state.progress||{},masters:await this.masterOptions(),previousApprovedShot:prior?{id:prior.id,revision:prior.revision,asset:{url:`/api/content/${encodeURIComponent(id)}/manual-flow/shots/${encodeURIComponent(prior.id)}/asset`,sha256:prior.asset.sha256,width:prior.asset.width,height:prior.asset.height}}:null,output:state.output?{duration:state.output.duration,renderSha256:state.output.renderSha256,planHash:state.output.planHash,narrationSha256:state.output.narrationSha256,technicalQC:state.output.technicalQC,stale:state.output.stale,creatorVisualAudioReview:state.output.creatorVisualAudioReview,url:`/api/content/${encodeURIComponent(id)}/manual-flow/output`}:null};
  }
  async prepare(id,input={}){return this.locked(id,async()=>{
    if(input.confirmed!==true)fail('Confirm preparation of this provisional manual storyboard. No media generation is performed.');
    const b=await this.bundle(id,true),state=this.state(b),scenes=b.scenes||await this.db.listProductionScenes(id),existing=await this.shots(id);
    if(existing.length&&state.prepared)return this.status(id);
    const narration=state.narration||{},duration=narration.duration||scenes.reduce((n,s)=>n+Number(s.duration||0),0);
    const pendingAlignment=narration.alignmentDraft&&narration.alignmentDraft.status!=='accepted';
    const plan=buildShotPlan(scenes,{duration,timingBasis:narration.path?'measured_audio_estimated_alignment':'estimated',alignment:pendingAlignment?undefined:narration.alignment});
    const sourceHash=this.sourceHash(scenes),preparingPlanIdentity=hash(JSON.stringify({sourceHash,audioSha256:narration.sha256,alignment:narration.alignment,shots:plan.shots}));if(existing.length&&(state.preparingSourceHash!==sourceHash||state.preparingPlanIdentity!==preparingPlanIdentity))fail('A partial plan belongs to different narration or alignment. Preserve it and review reconciliation.');
    const next={...state,version:1,prepared:false,preparingSourceHash:sourceHash,preparingPlanIdentity,duration:plan.duration,warnings:[...(plan.warnings||[]),...scenes.flatMap(s=>s.flowMetadata?.narrationWarnings||[])],productionRoute:'manual_google_flow'};
    await this.writeState(id,next);
    for(const [position,raw] of plan.shots.entries()){
      const scene=scenes.find(s=>s.id===raw.parentSceneId);if(!scene)fail('Planned shot has no parent scene',422);
      const shot={...raw,timingConfidence:raw.timingConfidence==='verified_alignment'?'verified':raw.timingConfidence,holdReason:raw.isPause?raw.reason:undefined,id:`shot_${hash(`${id}:${sourceHash}:${position}`).slice(0,32)}`,parentSceneId:scene.id,position,requiredSlots:raw.visualType==='supporting_diagram'?[]:[...new Set(['front',...(raw.referenceRequirements||[]).filter(r=>r.required).map(r=>r.slot)])],characterImportance:raw.visualType==='supporting_diagram'?'none':'primary',asset:null,approval:{status:'pending'},notes:'',feedback:''};
      await this.insert(id,shot);
    }
    const persisted=await this.shots(id);if(persisted.length!==plan.shots.length||persisted.some((s,index)=>s.id!==`shot_${hash(`${id}:${sourceHash}:${index}`).slice(0,32)}`))fail('The interrupted storyboard has a conflicting inventory. Existing rows are preserved for review.');
    next.prepared=true;next.sourceHash=sourceHash;next.storyboard={approved:false};next.planCreatedAt=now();if(next.narration){next.narration.alignmentVerified=plan.timingBasis==='verified_alignment';next.narration.timingBasis=plan.timingBasis;}
    await this.writeState(id,next,{status:'awaiting_artwork'});return this.status(id);
  });}
  async approveStoryboard(id,input={}){return this.locked(id,async()=>{const b=await this.bundle(id,true),state=this.state(b),shots=await this.shots(id);this.assertSource(b,state);if(!state.prepared||!shots.length||input.confirmed!==true||input.planHash!==this.planHash(shots))fail('Review the current complete storyboard and confirm its exact plan hash.');state.storyboard={approved:true,planHash:input.planHash,at:now(),timingStatus:state.narration?.alignmentVerified?'verified_alignment':'estimated'};await this.writeState(id,state);return this.status(id);});}
  async identityPolicy(id,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),master=await this.scenes.proofService().master(input.masterId),front=master?.assets.front,review=master?.designReview;
    if(input.version!==POLICY||input.confirmed!==true||!master||master.revision!==input.masterRevision||front?.sha256!==input.frontSha256||front?.rightsConfirmed!==true||!await this.intact(front))fail('Review and bind an intact, rights-confirmed original identity front.');
    if(master.status!=='approved'&&!(review?.status==='approved'&&review.revision===master.revision&&review.frontSha256===front.sha256))fail('The creator must approve the actual front design first. A revision request or historical r1 is not approval.');
    const state=this.state(b);state.policy={version:POLICY,creatorApproved:true,masterId:master.id,masterRevision:master.revision,frontSha256:front.sha256,approvedAt:now(),scope:'manual_shot_identity_only',legacyMasterLockChanged:false};
    await this.writeState(id,state,{invalidate:true});return this.status(id);
  });}
  async update(id,shotId,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),shot=await this.shot(id,shotId);if(input.expectedRevision!==shot.revision)fail('Refresh the current shot revision.');
    const next={...shot};for(const key of ['prompt','notes','feedback','action','cameraFraming','propsContinuity','setting','lighting'])if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key].length>100000)fail(`Invalid ${key}; use text within the request safety limit.`,400);next[key]=input[key];}
    if(input.requiredSlots!==undefined){if(!Array.isArray(input.requiredSlots)||input.requiredSlots.some(x=>!['front','three_quarter','side','curiosity','frustration','uncertainty','relief','effort','pointing'].includes(x)))fail('Unknown reference slot',400);next.requiredSlots=[...new Set(input.requiredSlots)];if(shot.characterImportance!=='none'&&!next.requiredSlots.includes('front'))next.requiredSlots.unshift('front');}
    const changed=this.specHash(next)!==this.specHash(shot);if(changed){next.approval={status:'pending'};next.visualStale=!!shot.asset;const state=this.state(b);state.storyboard={approved:false};await this.writeState(id,state,{invalidate:true});}
    await this.saveShot(id,next,shot.revision);return this.status(id,{shotId});
  });}
  async importImage(id,shotId,file){return this.locked(id,async()=>{
    if(!/^[a-zA-Z0-9_-]{1,160}$/.test(id)||!/^[a-zA-Z0-9_-]{1,160}$/.test(shotId))fail('Invalid local media identity',400);
    const b=await this.bundle(id,true),shot=await this.shot(id,shotId),state=this.state(b);
    this.assertSource(b,state);
    if(!state.storyboard?.approved||state.storyboard.planHash!==this.planHash(await this.shots(id)))fail('Approve the current storyboard before image production.');
    if(file.expectedRevision!==shot.revision||!file.rightsConfirmed||!Buffer.isBuffer(file.buffer)||!file.buffer.length||file.buffer.length>30*1024*1024)fail('Current shot revision, image bytes and confirmed rights are required',400);
    if(shot.approval?.status==='approved')fail('Approved artwork is preserved. Reject it explicitly before importing a replacement.');
    if(shot.requiresNewImage===false)fail('This explicit pause hold uses its reviewed preceding image; no new image import is required.');
    const info=await this.scenes.proofService().image(file.buffer,true),all=await this.shots(id);
    if(all.some(s=>s.id!==shot.id&&s.asset?.sha256===info.sha256))fail('This exact image already belongs to another shot; import distinct artwork.');
    const directory=path.join(this.dataRoot,'manual-flow',id,shotId);await fs.mkdir(directory,{recursive:true});
    const filename=path.join(directory,`${crypto.randomUUID()}.${info.format==='jpeg'?'jpg':info.format}`);await fs.writeFile(filename,file.buffer,{flag:'wx'});
    const next={...shot,assetHistory:[...(shot.assetHistory||[]),...(shot.asset?[shot.asset]:[])],asset:{...info,path:filename,rightsConfirmed:true,importedAt:now(),specHash:this.specHash(shot)},approval:{status:'pending'},visualStale:false};
    try{await this.bundle(id,true);await this.saveShot(id,next,shot.revision);await this.writeState(id,state,{invalidate:true,status:'awaiting_artwork'});}catch(error){if(!(await this.shot(id,shotId)).asset?.path?.includes(path.basename(filename)))await fs.unlink(filename).catch(()=>{});throw error;}
    return this.status(id,{shotId});
  });}
  async review(id,shotId,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),shot=await this.shot(id,shotId),state=this.state(b);if(input.expectedRevision!==shot.revision||input.confirmed!==true||!['approve','reject'].includes(input.action))fail('Explicit review of the current shot is required.');
    if(input.action==='reject'){shot.approval={status:'rejected',confirmed:true,at:now()};shot.feedback=String(input.feedback||shot.feedback||'');await this.saveShot(id,shot,shot.revision);await this.writeState(id,state,{invalidate:true,status:'awaiting_artwork'});return this.status(id,{shotId});}
    this.assertSource(b,state);
    if(!state.storyboard?.approved||state.storyboard.planHash!==this.planHash(await this.shots(id)))fail('The current storyboard needs creator approval.');
    if(input.rightsConfirmed!==true||!VISUAL_CHECKS.every(key=>input.checks?.[key]===true))fail('Personally inspect all 14 visual checks and rights before accepting this exact image.');
    const all=await this.shots(id);
    if(shot.requiresNewImage===false){const adjacent=all[shot.position+(shot.holdNext?1:-1)];if(!shot.isPause||!shot.holdReason||adjacent?.approval?.status!=='approved'||!adjacent.asset||!await this.intact(adjacent.asset))fail('An explicit pause hold needs its exact adjacent approved image.');shot.asset={...adjacent.asset,specHash:this.specHash(shot),holdFromShotId:adjacent.id};}
    if(!shot.asset||shot.visualStale||shot.asset.specHash!==this.specHash(shot)||!await this.intact(shot.asset))fail('Import and inspect intact artwork matching this shot prompt.');
    const references=await this.references(b,shot,all);
    if(!shot.isPause&&shot.characterImportance!=='none'&&shot.visualType!=='supporting_diagram'){
      if(!await this.policyValid(state.policy))fail('Approve the exact identity front and this versioned manual reference policy first.');
      if(references.some(ref=>ref.required&&!ref.ready))fail('This shot is missing a required intact approved reference.');
    }
    shot.approval={status:'approved',confirmed:true,at:now(),checks:input.checks,assetSha256:shot.asset.sha256,promptSha256:hash(shot.prompt),shotRevision:shot.revision+1,identityPolicyHash:hash(JSON.stringify(state.policy||{})),references:requiredReferenceIdentity(references)};await this.saveShot(id,shot,shot.revision);return this.status(id,{shotId});
  });}
  async progress(id,input){return this.locked(id,async()=>{const b=await this.bundle(id,true),shot=await this.shot(id,input.shotId),state=this.state(b);state.progress={shotId:shot.id,savedAt:now()};await this.writeState(id,state);return this.status(id,{shotId:shot.id});});}
  async reindex(id,ordered){
    await this.bundle(id,true);
    // Queue the two-phase unique-index reorder as one SQLite transaction. No unrelated
    // JavaScript awaits occur between its negative staging positions and final order.
    const quote=value=>`'${String(value).replace(/'/g,"''")}'`,prod=quote(id);
    const guard=`NOT EXISTS(SELECT 1 FROM content_reviews WHERE production_id=${prod} AND status='approved') AND NOT EXISTS(SELECT 1 FROM publish_schedule WHERE production_id=${prod})`;
    const cases=ordered.map((shot,position)=>`WHEN ${quote(shot.id)} THEN ${position}`).join(' ');
    const sql=`BEGIN IMMEDIATE; UPDATE production_shots SET position=-position-1 WHERE production_id=${prod} AND active=1 AND ${guard}; UPDATE production_shots SET position=CASE id ${cases} ELSE position END,updated_at=${quote(now())} WHERE production_id=${prod} AND active=1 AND ${guard}; COMMIT;`;
    await new Promise((resolve,reject)=>this.db.db.exec(sql,error=>{if(!error)return resolve();this.db.db.exec('ROLLBACK',()=>reject(error));}));
    const rows=await this.shots(id);if(rows.length!==ordered.length||rows.some((shot,index)=>shot.id!==ordered[index].id||shot.position!==index))fail('Reordering was refused because the production changed; refresh the preserved inventory.');
  }
  async restructure(id,input,kind){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),all=await this.shots(id),state=this.state(b);let first=all.find(s=>s.id===(input.shotId||input.shotIds?.[0]));if(!first)fail('Shot not found',404);
    if(kind==='split'){
      if(first.revision!==input.expectedRevision||first.asset||first.isPause)fail('Split is supported only on the current unillustrated spoken shot; existing artwork is preserved.');
      const offset=Number(input.offset);if(!Number.isInteger(offset)||offset<1||offset>=first.spokenText.length)fail('Choose a valid spoken-text split offset',400);
      const fraction=offset/first.spokenText.length,cut=first.narrationStart+first.duration*fraction;
      const second={...first,id:`shot_${crypto.randomUUID()}`,spokenText:first.spokenText.slice(offset),sourceStart:first.sourceStart+offset,narrationStart:cut,duration:first.narrationEnd-cut,position:all.length,timingConfidence:'estimated',approval:{status:'pending'},prompt:`${first.prompt} Separate moment: ${first.spokenText.slice(offset)}`};
      first={...first,spokenText:first.spokenText.slice(0,offset),sourceEnd:first.sourceStart+offset,narrationEnd:cut,duration:cut-first.narrationStart,timingConfidence:'estimated',approval:{status:'pending'}};
      await this.saveShot(id,first,first.revision);await this.insert(id,second);all.splice(all.findIndex(s=>s.id===first.id)+1,0,second);
    }else if(kind==='merge'){
      const second=all.find(s=>s.id===input.shotIds?.[1]);if(!second||second.position!==first.position+1||first.parentSceneId!==second.parentSceneId||first.asset||second.asset||first.isPause||second.isPause||first.revision!==input.expectedRevisions?.[0]||second.revision!==input.expectedRevisions?.[1])fail('Merge requires adjacent unillustrated shots of the same scene and current revisions.');
      first={...first,spokenText:first.spokenText+' '+second.spokenText,sourceEnd:second.sourceEnd,narrationEnd:second.narrationEnd,duration:second.narrationEnd-first.narrationStart,timingConfidence:'estimated',approval:{status:'pending'},prompt:`${first.prompt} Coherent merged moment: ${second.action||second.spokenText}`};
      await this.saveShot(id,first,first.revision);const removed=await this.db.executeQuery(`UPDATE production_shots SET active=0,data=?,updated_at=? WHERE id=? AND production_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM content_reviews WHERE production_id=? AND status='approved') AND NOT EXISTS(SELECT 1 FROM publish_schedule WHERE production_id=?)`,[JSON.stringify({...second,mergedInto:first.id}),now(),second.id,id,second.revision,id,id]);if(removed.changes!==1)fail('Adjacent shot changed; preserve both records and refresh.');all.splice(second.position,1);
    }else{
      if(first.revision!==input.expectedRevision)fail('Refresh the current shot revision.');if(state.narration?.alignmentVerified)fail('Reordering verified narration needs explicit new alignment; existing images remain intact.');
      const target=first.position+(input.direction==='up'?-1:input.direction==='down'?1:0);if(target<0||target>=all.length||target===first.position)fail('No adjacent shot in that direction.');[all[first.position],all[target]]=[all[target],all[first.position]];
    }
    await this.reindex(id,all);state.storyboard={approved:false};if(state.narration){state.narration.alignmentVerified=false;delete state.narration.alignment;}state.warnings=['Shot boundaries/order changed. Review narration alignment and storyboard before production.'];await this.writeState(id,state,{invalidate:true});
    // Reordering provisional requirements must not leave overlapping old timestamps.
    if(kind==='move'){const ordered=await this.shots(id),total=ordered.reduce((sum,s)=>sum+s.duration,0);let cursor=0;for(const shot of ordered){shot.narrationStart=cursor;cursor+=shot.duration;shot.narrationEnd=cursor;shot.timingConfidence='estimated';await this.saveShot(id,shot,shot.revision);}if(Math.abs(cursor-total)>0.001)fail('Reordered duration needs review.');}
    return this.status(id,{shotId:first.id});
  });}
  async importNarration(id,file){return this.locked(id,async()=>{
    if(!/^[a-zA-Z0-9_-]{1,160}$/.test(id))fail('Invalid local narration identity',400);
    const b=await this.bundle(id,true);if(!file.rightsConfirmed||!Buffer.isBuffer(file.buffer)||!file.buffer.length||file.buffer.length>100*1024*1024)fail('Import a rights-confirmed narration file within the 100 MB technical request limit',400);
    const directory=path.join(this.dataRoot,'audio','manual-flow',id);await fs.mkdir(directory,{recursive:true});const ext=path.extname(String(file.fileName||'')).toLowerCase(),safeExt=['.wav','.mp3','.m4a','.ogg','.flac','.aac','.webm'].includes(ext)?ext:'.audio';const filename=path.join(directory,`${crypto.randomUUID()}${safeExt}`);await fs.writeFile(filename,file.buffer,{flag:'wx'});
    let duration;try{await runFFmpeg(['-v','error','-xerror','-i',filename,'-map','0:a:0','-f','null','-']);duration=await this.duration(filename);if(!Number.isFinite(duration)||duration<=0)throw Error('Narration has no real measurable duration');}catch(error){await fs.unlink(filename).catch(()=>{});fail(error.message,422);}
    const state=this.state(b);state.narrationHistory=[...(state.narrationHistory||[]),...(state.narration?[state.narration]:[])];state.narration={path:filename,sha256:hash(file.buffer),duration,rightsConfirmed:true,alignmentVerified:false,importedAt:now(),timingBasis:'measured_duration_unaligned'};state.storyboard={approved:false};state.warnings=['Audio duration measured. Spoken word/sentence timing is not aligned yet; existing artwork is preserved. Review imported timestamps and reconcile.'];
    await this.writeState(id,state,{status:'awaiting_artwork',invalidate:true});return this.status(id);
  });}
  async alignment(id,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),state=this.state(b),shots=await this.shots(id);if(!state.narration?.path||!await this.intact(state.narration)||input.confirmed!==true||input.audioSha256!==state.narration.sha256)fail('Review the exact imported audio and current hash before importing verified timestamps.');
    if(typeof input.method!=='string'||!input.method.trim()||/word.?count|estimate/i.test(input.method))fail('Use creator-reviewed real audio alignment, not word-count estimates.',400);
    const scenes=b.scenes||await this.db.listProductionScenes(id),text=shots.length?shots.filter(s=>!s.isPause).map(s=>s.spokenText).join(' '):scenes.map(s=>s.scriptText).join(' ');
    const alignment={verified:true,method:input.method,segments:input.segments};validateAlignment(text,alignment.segments,state.narration.duration);
    state.narration.alignment=alignment;delete state.narration.alignmentDraft;state.narration.alignmentVerified=false;state.storyboard={approved:false};state.warnings=['Reviewed timestamps imported. Reconcile existing shots before final timeline approval.'];await this.writeState(id,state,{invalidate:true});return this.status(id);
  });}
  async automaticAlignment(id,input={},manualOnly=false){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),state=this.state(b),n=state.narration,shots=await this.shots(id);this.assertSource(b,state);
    if(input.confirmed!==true||!n?.path||input.audioSha256!==n.sha256||!await this.intact(n))fail('Confirm alignment of the exact imported narration and approved spoken script.');
    const source=this.alignmentSource(b,shots);if(!source.segments.length)fail('The existing scenes have no approved spoken narration. Preserve them and supply the reviewed script first.');
    const proposal=manualOnly?{audioSha256:n.sha256,sourceTextSha256:source.sourceTextSha256,method:'manual_audio_boundary_review_v1',automaticAvailable:(await this.aligner.capabilities()).available===true,status:'review_required',segments:source.segments.map(s=>({...s,start:null,end:null,confidence:null,needsReview:true,reviewed:false})),blocker:null}:await this.aligner.align({audio:n,text:source.text,segments:source.segments});
    const latest=await this.bundle(id,true),current=this.state(latest),currentSource=this.alignmentSource(latest,await this.shots(id));
    if(current.narration?.sha256!==n.sha256||currentSource.sourceTextSha256!==source.sourceTextSha256||!await this.intact(current.narration))fail('Narration or spoken text changed during alignment; proposal discarded.');
    current.narration.alignmentDraft={...proposal,revision:(current.narration.alignmentDraft?.revision||0)+1,createdAt:now()};
    if(proposal.measurement){current.narration.duration=proposal.measurement.decodedDuration;current.narration.durationMeasurement=proposal.measurement;}
    current.narration.alignmentVerified=false;current.storyboard={approved:false};current.warnings=['Actual audio alignment is a proposal. Listen to flagged phrases, correct uncertain boundaries and accept the reviewed alignment before reconciliation.'];
    await this.writeState(id,current,{invalidate:true});return this.status(id);
  });}
  async reviewAlignment(id,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),state=this.state(b),n=state.narration,draft=n?.alignmentDraft,source=this.alignmentSource(b,await this.shots(id));this.assertSource(b,state);
    if(input.confirmed!==true||!draft||input.expectedRevision!==draft.revision||input.audioSha256!==n.sha256||draft.audioSha256!==n.sha256||input.sourceTextSha256!==source.sourceTextSha256||draft.sourceTextSha256!==source.sourceTextSha256||!await this.intact(n))fail('Alignment review changed or is stale. Reload its exact audio, script and revision.');
    if(!Array.isArray(input.segments)||input.segments.length!==draft.segments.length)fail('Preserve every exact spoken phrase in the alignment review.',400);
    const segments=input.segments.map((value,index)=>{
      const original=draft.segments[index];if(value.id!==original.id||value.text!==original.text)fail('Alignment phrases must retain their exact identity and spoken text.',400);
      const start=value.start,end=value.end,finite=v=>typeof v==='number'&&Number.isFinite(v);
      if(start!==null&&!finite(start)||end!==null&&!finite(end)||finite(start)&&(start<0||start>n.duration)||finite(end)&&(end<=0||end>n.duration+0.001)||finite(start)&&finite(end)&&end<=start)fail(`Phrase ${index+1}: choose actual playback boundaries inside the narration.`,400);
      const changed=start!==original.start||end!==original.end,needsReview=original.needsReview||changed;
      return {...original,start,end,needsReview,reviewed:value.reviewed===true&&finite(start)&&finite(end),timingSource:changed?'creator_audio_playback_review':original.timingSource||draft.method};
    });
    if(input.accept===true){
      if(segments.some(s=>s.start===null||s.end===null||s.needsReview&&!s.reviewed))fail('Listen to every flagged or corrected phrase and confirm its actual boundaries before accepting alignment.');
      validateAlignment(source.text,segments,n.duration);
      n.alignmentHistory=[...(n.alignmentHistory||[]),...(n.alignment?[n.alignment]:[])];
      n.alignment={verified:true,method:draft.method==='manual_audio_boundary_review_v1'?draft.method:`${draft.method}+creator_review`,audioSha256:n.sha256,sourceTextSha256:source.sourceTextSha256,segments:segments.map(s=>({text:s.text,start:s.start,end:s.end})),reviewedAt:now()};
      n.alignmentVerified=false;state.storyboard={approved:false};state.warnings=['Reviewed audio alignment accepted. Reconcile existing shots to retain their image associations and review the final timeline.'];
    }
    n.alignmentDraft={...draft,segments,revision:draft.revision+1,status:input.accept===true?'accepted':'review_required',savedAt:now()};
    n.alignmentVerified=false;state.storyboard={approved:false};
    await this.writeState(id,state,{invalidate:true});return this.status(id);
  });}
  async reconcile(id,input={}){return this.locked(id,async()=>{
    if(input.confirmed!==true)fail('Confirm timing reconciliation; existing image IDs and artwork will be preserved.');
    const b=await this.bundle(id,true),state=this.state(b),shots=await this.shots(id);if(!shots.length)fail('Prepare a storyboard first.');
    if(state.narration?.alignmentDraft&&state.narration.alignmentDraft.status!=='accepted')fail('Finish and accept the current narration playback review before reconciling. Existing artwork is preserved.');
    this.assertSource(b,state);if(!state.narration||!await this.intact(state.narration))fail('Import the actual approved narration before timing reconciliation.');
    const plan=reconcileShotTiming(shots,{duration:state.narration.duration,alignment:state.narration.alignment});
    state.storyboard={approved:false};state.narration.alignmentVerified=false;await this.writeState(id,state,{invalidate:true});
    for(const shot of plan.shots){shot.timingConfidence=shot.timingConfidence==='verified_alignment'?'verified':shot.timingConfidence;await this.saveShot(id,shot,shot.revision);}
    state.narration.alignmentVerified=plan.timingBasis==='verified_alignment';state.narration.timingBasis=plan.timingBasis;state.duration=state.narration.duration;state.warnings=plan.warnings;await this.writeState(id,state);return this.status(id);
  });}
  async render(id,input={}){return this.locked(id,async()=>{
    if(input.confirmed!==true)fail('Confirm local rendering of this exact reviewed timeline.');const b=await this.bundle(id,true),state=this.state(b),shots=await this.shots(id),planHash=this.planHash(shots);
    if(state.narration?.alignmentDraft&&state.narration.alignmentDraft.status!=='accepted')fail('Finish and accept the current narration playback review before rendering.');
    this.assertSource(b,state);if(!state.storyboard?.approved||state.storyboard.planHash!==planHash)fail('Approve the current storyboard before rendering.');
    for(const shot of shots){if(shot.approval?.status!=='approved')fail(`Shot ${shot.position+1}: approved artwork is required.`);const refs=await this.references(b,shot,shots);if(refs.some(ref=>ref.required&&!ref.ready)||JSON.stringify(requiredReferenceIdentity(refs))!==JSON.stringify(shot.approval.references||[]))fail(`Shot ${shot.position+1}: identity references changed or are missing.`);if(shot.approval.identityPolicyHash!==hash(JSON.stringify(state.policy||{})))fail('The reviewed identity policy changed; re-review shot artwork.');}
    const identity=inputIdentity(state,shots,b.scenes),inputHash=hash(JSON.stringify(identity));
    const {ManualShotRenderer}=require('./manual-shot-renderer');const renderer=new ManualShotRenderer(this.scenes.videoGenerator,{dataRoot:this.dataRoot});
    const result=await renderer.render({productionId:id,shots,narration:state.narration});
    const current=await this.bundle(id,true),latest=await this.shots(id);if(hash(JSON.stringify(inputIdentity(this.state(current),latest,current.scenes)))!==inputHash)fail('Timeline, narration, references or source changed during render; existing artwork is preserved and output needs review.');
    for(const shot of latest){const refs=await this.references(current,shot,latest);if(refs.some(ref=>ref.required&&!ref.ready)||JSON.stringify(requiredReferenceIdentity(refs))!==JSON.stringify(shot.approval.references||[]))fail('Identity reference changed during render; output remains unapproved.');}
    const next={...this.state(current),output:{...result,...identity,inputHash,shotManifest:shots.map(s=>({id:s.id,revision:s.revision,assetSha256:s.asset.sha256})),creatorVisualAudioReview:null}};await this.writeState(id,next,{status:'needs_review',assets:{audio:{...b.assets?.audio,...state.narration,status:'ready',simulated:false,previousPath:b.assets?.audio?.path||null},finalVideo:{...b.assets?.finalVideo,path:result.path,previousPath:b.assets?.finalVideo?.path||null,simulated:false,duration:result.duration,shotCount:shots.length,technicalQC:result.technicalQC,stale:false,creatorReviewRequired:true}},timeline:{manualShotRenderAt:now()}});return this.status(id);
  });}
  async outputReview(id,input={}){return this.locked(id,async()=>{
    const b=await this.bundle(id,true),state=this.state(b),output=state.output,shots=await this.shots(id);this.assertSource(b,state);
    if(output?.technicalQC?.technicalOnly===true)fail('A technical fixture cannot receive canonical output approval. Import actual production media and render its reviewed narration.');
    if(!output||output.stale||input.confirmed!==true||!['visual','audio','coverage'].every(key=>input.checks?.[key]===true)||input.renderSha256!==output.renderSha256||input.planHash!==output.planHash||input.narrationSha256!==output.narrationSha256||hash(JSON.stringify(inputIdentity(state,shots,b.scenes)))!==output.inputHash||!await this.intact({path:output.path,sha256:output.renderSha256}))fail('Watch and listen to the actual unchanged output, then confirm its exact render, narration and timeline identity.');
    const timeline=require('./manual-shot-renderer').validateTimeline(shots,state.narration);if(!timeline.ok||!await this.intact(state.narration))fail('Actual narration or current approved timeline changed; review before accepting output.');
    for(const shot of shots){const refs=await this.references(b,shot,shots);if(!await this.intact(shot.asset)||refs.some(ref=>ref.required&&!ref.ready)||JSON.stringify(requiredReferenceIdentity(refs))!==JSON.stringify(shot.approval.references||[]))fail('An exact source image or required identity reference changed; output remains unapproved.');}
    state.output.creatorVisualAudioReview={confirmed:true,checks:{visual:true,audio:true,coverage:true},renderSha256:output.renderSha256,planHash:output.planHash,narrationSha256:output.narrationSha256,at:now()};state.output.technicalQC={...output.technicalQC,manualReview:state.output.creatorVisualAudioReview};await this.writeState(id,state,{assets:{finalVideo:{...b.assets.finalVideo,technicalQC:state.output.technicalQC,creatorReviewRequired:false}}});return this.status(id);
  });}
}
module.exports={ManualProductionService,POLICY,shotSpecHash,shotPlanHash,sourceScenesHash,inputIdentity,requiredReferenceIdentity};
