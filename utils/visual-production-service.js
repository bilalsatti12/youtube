const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { getMediaDuration, runFFmpeg } = require('./ffmpeg');
const { MASTER_SLOTS, MASTER_CHECKS, VISUAL_CHECKS, THUMBNAIL_CHECKS, masterPrompt, proofPlan } = require('./visual-proof-plan');

const stamp = () => new Date().toISOString();
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const checksComplete = (keys, input) => keys.every(key => input?.[key] === true);
const OUTPUT_CHECKS = ['narration_timing','scene_variety','prop_continuity','clean_composition','motion_transitions','character_consistency','opening_clarity','understandable_payoff','audio_listened_no_clipping'];
const EDITORIAL_CHECKS = ['topic_reviewed','facts_sources','dramatization','narration'];

class VisualProductionService {
  constructor(db, scenes, options = {}) {
    this.db = db; this.scenes = scenes;
    this.dataRoot = options.dataRoot || scenes?.dataRoot || path.resolve(__dirname, '../data');
  }

  async masters() {
    const rows = await this.db.getAllRows('SELECT * FROM character_masters ORDER BY created_at');
    return rows.map(row => this.parseMaster(row));
  }
  parseMaster(row) {
    if (!row) return null;
    const master = { ...row, spec: JSON.parse(row.spec), assets: JSON.parse(row.assets), approval: JSON.parse(row.approval) };
    Object.defineProperty(master,'snapshot',{value:{assets:row.assets,approval:row.approval,spec:row.spec,status:row.status,revision:row.revision}});
    master.designReview=master.approval.designReview||null;
    master.reviewHistory=master.approval.reviewHistory||[];
    master.lineage=master.spec.lineage||null;
    master.reviewReferenceHash=sha(JSON.stringify(master.assets));
    master.slots = MASTER_SLOTS.map(([key, label]) => ({ key, label, prompt: masterPrompt(master,key), asset: master.assets[key] ? { ...master.assets[key], url: `/api/visual-production/masters/${encodeURIComponent(master.id)}/assets/${key}` } : null }));
    return master;
  }
  async master(id) {
    return this.parseMaster(await this.db.getRow('SELECT * FROM character_masters WHERE id = ?', [id]));
  }
  async propose(input = {}) {
    const spec = {};
    for (const key of ['name','design','proportions','wardrobe','palette','historicalVariant']) {
      spec[key] = String(input[key] || '').trim();
      if (!spec[key] || spec[key].length > 1500) fail(`Character ${key} is required (maximum 1500 characters)`,400);
    }
    const id = `character_${crypto.randomUUID()}`, at = stamp();
    await this.db.executeQuery('INSERT INTO character_masters (id,revision,status,spec,assets,approval,created_at,updated_at) VALUES (?,1,\'proposed\',?,\'{}\',\'{}\',?,?)',[id,JSON.stringify(spec),at,at]);
    return this.master(id);
  }
  async updateMasterSnapshot(master, changes) {
    const columns=Object.keys(changes);
    if (columns.some(key=>!['assets','approval','status'].includes(key))) throw new Error('Invalid Character Master update');
    const values=columns.map(key=>key==='status'?changes[key]:JSON.stringify(changes[key]));
    const result=await this.db.executeQuery(`UPDATE character_masters SET ${columns.map(key=>`${key}=?`).join(',')},updated_at=? WHERE id=? AND revision=? AND status=? AND assets=? AND approval=? AND spec=?`,
      [...values,stamp(),master.id,master.snapshot.revision,master.snapshot.status,master.snapshot.assets,master.snapshot.approval,master.snapshot.spec]);
    if (result.changes!==1) fail('Character Master changed during review. Refresh and review the current revision.');
    return this.master(master.id);
  }
  async boundFront(id,input={}) {
    const master=await this.master(id);
    if (!master) fail('Character Master not found',404);
    if (!master.assets.front || !await this.intact(master.assets.front)) fail('An intact imported front reference is required.');
    if (input.revision!==master.revision || input.frontSha256!==master.assets.front.sha256) fail('Review the current front image and revision before saving.');
    return master;
  }
  async reviewDesign(id,input={}) {
    const master=await this.boundFront(id,input), action=input.action;
    if (!['approve','request_revision','feedback'].includes(action)) fail('Choose approve, request_revision or feedback',400);
    if (input.confirmed!==true) fail('Explicit creator confirmation is required for this review.');
    if (input.feedback!==undefined && typeof input.feedback!=='string') fail('Creator feedback must be text',400);
    const feedback=(input.feedback||'').trim();
    if (feedback.length>3000 || (action!=='approve' && feedback.length<10)) fail('Use 10 to 3000 characters for feedback or a revision request',400);
    if (master.status==='approved' && action!=='feedback') fail('Approved Character Master is locked. Create a new revision proposal.');
    const event={id:`review_${crypto.randomUUID()}`,action,feedback,confirmed:true,at:stamp(),revision:master.revision,frontSha256:master.assets.front.sha256};
    const approval={...master.approval,reviewHistory:[...(master.approval.reviewHistory||[]),event]};
    if (action!=='feedback') approval.designReview={status:action==='approve'?'approved':'revision_requested',feedback,at:event.at,revision:event.revision,frontSha256:event.frontSha256};
    return this.updateMasterSnapshot(master,{approval});
  }
  async reviseMaster(id,input={}) {
    const master=await this.boundFront(id,input);
    if (input.confirmed!==true) fail('Confirm creation of a separate revision proposal.');
    if (typeof input.reason!=='string' || input.reason.trim().length<10 || input.reason.length>3000) fail('Describe the requested revision in 10 to 3000 characters',400);
    if (input.spec!==undefined && (!input.spec || typeof input.spec!=='object' || Array.isArray(input.spec))) fail('Revision specification must be an object',400);
    const fields=['name','design','proportions','wardrobe','palette','historicalVariant'], patch=input.spec||{};
    if (Object.keys(patch).some(key=>!fields.includes(key))) fail('Unknown character specification field',400);
    const spec={};
    for (const key of fields) {
      spec[key]=patch[key]===undefined?master.spec[key]:patch[key];
      if (typeof spec[key]!=='string' || !spec[key].trim() || spec[key].length>1500) fail(`Character ${key} is required (maximum 1500 characters)`,400);
      spec[key]=spec[key].trim();
    }
    const nextId=`character_${crypto.randomUUID()}`, at=stamp();
    spec.lineage={rootId:master.lineage?.rootId||master.id,parentId:master.id,parentRevision:master.revision,parentFrontSha256:master.assets.front.sha256,reason:input.reason.trim(),createdAt:at};
    const result=await this.db.executeQuery('INSERT INTO character_masters (id,revision,status,spec,assets,approval,created_at,updated_at) SELECT ?,?,\'proposed\',?,\'{}\',\'{}\',?,? FROM character_masters WHERE id=? AND revision=? AND status=? AND assets=? AND approval=? AND spec=?',
      [nextId,master.revision+1,JSON.stringify(spec),at,at,master.id,master.snapshot.revision,master.snapshot.status,master.snapshot.assets,master.snapshot.approval,master.snapshot.spec]);
    if (result.changes!==1) fail('Character Master changed. Refresh before creating a revision.');
    return this.master(nextId);
  }
  async referencePlan(id,slot) {
    const master=await this.master(id);
    if (!master) fail('Character Master not found',404);
    if (!MASTER_SLOTS.some(([key])=>key===slot)) fail('Unknown reference slot',400);
    if (slot==='front' && master.lineage) return this.characterFrontPlan(id);
    const blockedReasons=[], front=master.assets.front, review=master.designReview;
    let reference=null;
    if (slot==='front') {
      if (front) blockedReasons.push('The existing front is preserved. Create a separate revision proposal to redesign it.');
    } else {
      if (!front || !await this.intact(front)) blockedReasons.push('Import an intact front reference first.');
      else {
        const approved=master.status==='approved' || (review?.status==='approved' && review.frontSha256===front.sha256 && review.revision===master.revision);
        if (!approved) blockedReasons.push('Creator approval of this front design is required before preparing derived references.');
        if (approved) reference={slot:'front',url:`/api/visual-production/masters/${encodeURIComponent(master.id)}/assets/front`,sha256:front.sha256,width:front.width,height:front.height,contentType:`image/${front.format}`,byteLength:(await fs.stat(front.path)).size};
      }
    }
    return {masterId:master.id,revision:master.revision,slot,ready:!blockedReasons.length,blockedReasons,prompt:masterPrompt(master,slot),reference,liveGenerationAuthorized:false,submissionSupported:false};
  }
  masterSnapshotHash(master) {
    return sha(JSON.stringify(master.snapshot));
  }
  async characterFrontPlan(id) {
    const master=await this.master(id);
    if (!master) fail('Character Master not found',404);
    const blockedReasons=[],lineage=master.lineage;
    if (master.status!=='proposed' || master.approval.locked===true) blockedReasons.push('Character reference generation requires an unlocked proposed revision.');
    if (master.assets.front) blockedReasons.push('The existing front is preserved. Create a separate revision proposal before generating a changed design.');
    let source=null;
    const parent=lineage?.parentId && lineage.parentId!==master.id ? await this.master(lineage.parentId) : null;
    if (!parent || parent.revision!==lineage?.parentRevision || master.revision!==parent.revision+1 || lineage.rootId!==(parent.lineage?.rootId||parent.id)) blockedReasons.push('The revision must identify its exact preserved parent Character Master and revision.');
    else {
      const front=parent.assets.front;
      if (!front || front.sha256!==lineage.parentFrontSha256 || front.rightsConfirmed!==true) blockedReasons.push('The preserved parent front and its confirmed rights must match the revision source hash.');
      else {
        try {
          const resolved=await fs.realpath(front.path),root=await fs.realpath(this.dataRoot);
          if (!resolved.toLowerCase().startsWith((root+path.sep).toLowerCase())) throw new Error('outside asset root');
          const buffer=await fs.readFile(resolved),info=await this.image(buffer);
          if (info.sha256!==front.sha256 || buffer.length>8*1024*1024) throw new Error('changed or too large');
          source={masterId:parent.id,revision:parent.revision,slot:'front',sha256:front.sha256,width:info.width,height:info.height,format:info.format,type:`image/${info.format}`,size:buffer.length,byteLength:buffer.length,
            url:`/api/visual-production/masters/${encodeURIComponent(master.id)}/revision-reference`,previewUrl:`/api/visual-production/masters/${encodeURIComponent(parent.id)}/assets/front?v=${front.sha256}`,role:'preserved_parent_front_for_revision',approvalStatus:parent.status==='approved'?'approved_parent_only':'unapproved_revision_reference',canonicalForTarget:false};
          Object.defineProperty(source,'path',{value:resolved});
        } catch { blockedReasons.push('The exact parent reference is missing, changed, unsupported, outside Studio assets or larger than the 8 MB FlowPilot limit.'); }
      }
    }
    const prompt=masterPrompt(master,'front');
    return {kind:'character_reference',masterId:master.id,revision:master.revision,slot:'front',ready:!blockedReasons.length,blockedReasons,prompt,promptSha256:sha(prompt),targetSnapshotHash:this.masterSnapshotHash(master),source,reference:source,
      liveGenerationAuthorized:false,canonicalMasterApproved:false,instructions:'Attach this exact preserved parent front as a historical revision reference. It is not approval of the new design. Generate only after separate explicit creator authorization for the reviewed settings and credit estimate.'};
  }
  async revisionReference(id) {
    const plan=await this.characterFrontPlan(id);
    if (!plan.source) fail('The exact preserved revision reference is unavailable.');
    return plan.source.path;
  }
  async image(buffer, fullFrame = false) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) fail('Import an actual image',400);
    let metadata;
    try { metadata = await sharp(buffer).metadata(); } catch { fail('Image cannot be decoded',422); }
    if (!['png','jpeg','webp'].includes(metadata.format) || metadata.pages > 1) fail('Use a still PNG, JPEG or WebP',415);
    const width = metadata.autoOrient?.width || metadata.width, height = metadata.autoOrient?.height || metadata.height;
    if (fullFrame && (width < 1280 || height < 720 || Math.abs(width / height - 16 / 9) > 0.02)) fail('Proof artwork must be 16:9 and at least 1280 × 720',422);
    const pixels = await sharp(buffer).rotate().resize(9,8,{fit:'fill'}).greyscale().raw().toBuffer();
    let fingerprint = '';
    for (let y=0;y<8;y++) for (let x=0;x<8;x++) fingerprint += pixels[y*9+x] > pixels[y*9+x+1] ? '1' : '0';
    return { sha256: sha(buffer), fingerprint, width, height, format:metadata.format };
  }
  async storeImage(directory, buffer, metadata) {
    await fs.mkdir(directory,{recursive:true});
    const output = path.join(directory,`${crypto.randomUUID()}.${metadata.format === 'jpeg' ? 'jpg' : metadata.format}`);
    await fs.writeFile(output,buffer,{flag:'wx'}); return output;
  }
  async importMaster(id,slot,file,options={}) {
    const master = await this.master(id);
    if (!master) fail('Character Master not found',404);
    if (master.status === 'approved') fail('Approved Character Master is locked. Create a new proposal.');
    if (!MASTER_SLOTS.some(([key])=>key===slot)) fail('Unknown reference slot',400);
    if (slot==='front' && master.assets.front) fail('The existing front is preserved. Create a separate revision proposal instead of overwriting it.');
    if (file.rightsConfirmed !== true) fail('Confirm original artwork rights',400);
    if (slot !== 'front' && !master.assets.front) fail('Import the front proposal before generating its other views/poses.');
    if (slot !== 'front' && !await this.intact(master.assets.front)) fail('The front reference is missing or changed.');
    const jobImport=options.expectedSnapshotHash!==undefined || options.generationEvidence!==undefined;
    let jobPlan=null;
    if (jobImport) {
      if (slot!=='front' || typeof options.expectedSnapshotHash!=='string' || !options.generationEvidence || typeof options.generationEvidence!=='object' || Array.isArray(options.generationEvidence)) fail('A bound front-reference job snapshot and generation provenance are required.');
      jobPlan=await this.characterFrontPlan(id);
      if (!jobPlan.ready || jobPlan.targetSnapshotHash!==options.expectedSnapshotHash || this.masterSnapshotHash(master)!==options.expectedSnapshotHash) fail('Character revision or parent reference changed since job preparation. Refresh and prepare a new request.');
      if (options.generationEvidence.referenceHashes && (!Array.isArray(options.generationEvidence.referenceHashes) || !options.generationEvidence.referenceHashes.includes(jobPlan.source.sha256))) fail('Generation provenance does not match the exact parent reference.');
    }
    const info = await this.image(file.buffer,jobImport);
    if (jobImport && options.generationEvidence.sha256 && options.generationEvidence.sha256!==info.sha256) fail('Generation result hash does not match the imported bytes.');
    if (Object.entries(master.assets).some(([key,asset])=>key!==slot && asset.sha256===info.sha256)) fail('Each view/pose requires its own distinct reference image.');
    const assetPath = await this.storeImage(path.join(this.dataRoot,'character-masters',id),file.buffer,info);
    const assets = { ...master.assets };
    assets[slot] = { ...info,path:assetPath,importedAt:stamp(),rightsConfirmed:true,frontSha256:slot==='front' ? info.sha256 : master.assets.front.sha256 };
    if (jobImport) assets[slot].generationEvidence={...options.generationEvidence,targetKind:'character_reference',masterId:master.id,masterRevision:master.revision,referenceSlot:slot,sourceMasterId:jobPlan.source.masterId,sourceMasterRevision:jobPlan.source.revision,sourceFrontSha256:jobPlan.source.sha256,creatorApproved:false};
    try {
      if (jobImport) {
        const current=await this.characterFrontPlan(id);
        if (!current.ready || current.targetSnapshotHash!==options.expectedSnapshotHash || current.source?.sha256!==jobPlan.source.sha256) fail('Character revision or parent reference changed during import.');
      }
      return await this.updateMasterSnapshot(master,{assets});
    }
    catch (error) { await fs.unlink(assetPath).catch(()=>{}); throw error; }
  }
  async approveMaster(id,input) {
    const master = await this.master(id);
    if (!master) fail('Character Master not found',404);
    if (master.status === 'approved') return master;
    if (input.confirmed !== true || !checksComplete(MASTER_CHECKS,input.checks)) fail('Personally review all Character Master checks before approval.');
    for (const [slot] of MASTER_SLOTS) {
      const asset = master.assets[slot];
      if (!asset || asset.frontSha256 !== master.assets.front?.sha256 || !await this.intact(asset)) fail(`Missing or changed ${slot} reference`);
    }
    if (input.reviewReferenceHash!==master.reviewReferenceHash) fail('Reference inventory changed since it was displayed. Refresh and personally review all current references before approval.');
    const at=stamp(), event={id:`review_${crypto.randomUUID()}`,action:'full_master_approval',feedback:'All nine references and six creator checks explicitly approved.',confirmed:true,at,revision:master.revision,frontSha256:master.assets.front.sha256};
    const approval = { ...master.approval,checks:input.checks,at,locked:true,referenceHash:sha(JSON.stringify(master.assets)),
      designReview:{status:'approved',feedback:event.feedback,at,revision:master.revision,frontSha256:event.frontSha256},reviewHistory:[...(master.approval.reviewHistory||[]),event] };
    return this.updateMasterSnapshot(master,{status:'approved',approval});
  }
  async intact(asset) {
    try { return asset.sha256 === sha(await fs.readFile(asset.path)); } catch { return false; }
  }
  async bundle(id) {
    const bundle = await this.db.getProductionBundle(id);
    if (!bundle?.assets?.visualProof) fail('Visual proof not found',404);
    return bundle;
  }
  async writeProof(bundle,proof,extra = {}) {
    await this.db.updateProductionData({id:bundle.id,status:bundle.status,assets:{...bundle.assets,visualProof:proof,...extra},timeline:bundle.timeline,scheduledPublishTime:bundle.scheduled_publish_time,priority:bundle.priority});
  }
  async createProof(candidate,masterId) {
    if (candidate?.key !== 'birch_problem') fail('Select the current birch connection candidate for this proof',400);
    const master = await this.master(masterId);
    if (!master) fail('Select a Character Master proposal',400);
    const existing = await this.db.getAllRows('SELECT id,assets FROM productions');
    const same = existing.find(row=>{ const p=JSON.parse(row.assets||'{}').visualProof; return p?.candidateId===candidate.id && p.characterMasterId===masterId; });
    if (same) return this.bundle(same.id);
    const plan = proofPlan(candidate,master,[]), id=`proof_${crypto.randomUUID()}`;
    const visualProof = {version:1,candidateId:candidate.id,profileRevision:candidate.profileRevision,generationId:candidate.generationId,
      characterMasterId:masterId,titleStatus:plan.titleStatus,sourceUrls:plan.sourceUrls,continuity:plan.continuity,thumbnails:plan.thumbnails,candidateLessonIds:candidate.learningIds||[],
      editorialApproval:null,approvedLessonIds:[],createdAt:stamp(),outputQC:null};
    const production = {id,status:'awaiting_artwork',priority:1,estimatedDuration:54,assets:{visualProof,finalVideo:{path:null,simulated:false,blockedReason:'BLOCKED_BY_MISSING_ASSET: original Flow artwork and creator approval required'},audio:{path:null,status:'unavailable'}},timeline:{plannedAt:stamp()},
      strategy:{topic:plan.topic,visualMode:'clean_illustration',proofOnly:true},script:{title:`Visual proof · ${plan.topic}`,fullScript:'',scenes:plan.scenes},thumbnail:{},seo:{}};
    await this.db.saveProductionData(production); await this.db.saveProductionSnapshot(production);
    await this.db.replaceProductionScenes(id,plan.scenes);
    return this.bundle(id);
  }
  async validateSceneEdit(bundle,scene,nextFlow,input,changed) {
    if (!bundle.assets?.visualProof) return;
    if (input.sceneApproved !== undefined && typeof input.sceneApproved !== 'boolean') fail('Scene approval must be an explicit boolean',400);
    const requiredType = scene.flowMetadata.requirement === 'evidence_explanation' ? 'supporting_diagram' : 'story_scene';
    if (nextFlow.visualType !== requiredType) fail('Keep the distinct planned visual requirement for this proof beat.');
    if (changed) { nextFlow.sceneApproved=false; nextFlow.visualQC=null; }
    if (input.sceneApproved === true) {
      if (changed) fail('Uncheck artwork approval and save narration, timing and prompt changes first; then review the resulting artwork.');
      if (!scene.assetPath || scene.assetType !== 'image' || !scene.rightsConfirmed || !await this.intact({path:scene.assetPath,...scene.flowMetadata.importEvidence})) fail('Import original, intact artwork before approval.');
      if (scene.status === 'visual_stale') fail('Import artwork matching the changed prompt before approval.');
      if (!checksComplete(VISUAL_CHECKS,input.visualChecks) || input.visualConfirmed !== true) fail('Personally inspect all 14 visual checks before approval.');
      if (scene.flowMetadata.duplicateFlags?.some(flag=>flag.kind==='exact')) fail('Duplicate scene artwork must be replaced.');
      if (scene.flowMetadata.duplicateFlags?.length && String(input.continuityNote||'').trim().length<20) fail('Explain the flagged visual similarity and confirm distinct action/composition.');
      if (nextFlow.visualType !== 'supporting_diagram') {
        const master = await this.master(bundle.assets.visualProof.characterMasterId);
        if (master?.status !== 'approved') fail('Approve and lock the Character Master first.');
        for (const asset of Object.values(master.assets)) if (!await this.intact(asset)) fail('Character reference changed or missing');
        nextFlow.characterMasterId=master.id; nextFlow.characterMasterRevision=master.revision; nextFlow.characterReferenceHash=master.approval.referenceHash;
      }
      nextFlow.visualQC={checks:input.visualChecks,confirmed:true,at:stamp(),assetSha256:scene.flowMetadata.importEvidence.sha256,continuityNote:String(input.continuityNote||'').slice(0,1500)};
    }
    if (changed) await this.writeProof(bundle,{...bundle.assets.visualProof,editorialApproval:null,outputQC:null});
  }
  async sceneImportEvidence(bundle,scene,file) {
    if (!bundle.assets?.visualProof) return null;
    const info = await this.image(file.buffer,true), flags=[];
    for (const other of bundle.scenes) {
      const previous=other.flowMetadata?.importEvidence;
      if (other.id===scene.id || !previous) continue;
      if (previous.sha256===info.sha256) flags.push({sceneId:other.id,kind:'exact'});
      else if (previous.fingerprint && [...info.fingerprint].filter((bit,i)=>bit!==previous.fingerprint[i]).length<=6) flags.push({sceneId:other.id,kind:'similar',manualReviewRequired:true});
    }
    return {importEvidence:info,duplicateFlags:flags,visualQC:null,sceneApproved:false};
  }
  async editorial(id,input) {
    await this.scenes.getEditableBundle(id);
    const bundle=await this.bundle(id);
    if (input.confirmed!==true || !checksComplete(EDITORIAL_CHECKS,input.checks)) fail('Review topic, narration, sources and dramatization before editorial approval.');
    if (bundle.scenes.some(scene=>!scene.scriptText.trim())) fail('Write and review each narration beat before editorial approval.');
    await this.writeProof(bundle,{...bundle.assets.visualProof,editorialApproval:{at:stamp(),checks:input.checks,confirmed:true},outputQC:null});
    return this.bundle(id);
  }
  async attachLessons(id,input) {
    await this.scenes.getEditableBundle(id);
    const bundle=await this.bundle(id), proof=bundle.assets.visualProof;
    if (bundle.scenes.some(scene=>scene.flowMetadata.sceneApproved)) fail('Attach principles before approving artwork so the image can be reviewed against the decision.');
    const ids=[...new Set(Array.isArray(input.lessonIds)?input.lessonIds:[])];
    const candidate=await this.db.getRow('SELECT planning_context FROM content_ideas WHERE id=?',[proof.candidateId]);
    const eligible=proof.candidateLessonIds||JSON.parse(candidate?.planning_context||'{}').learningIds||[];
    for (const lessonId of ids) {
      const lesson=await this.db.getLearningRecommendation(lessonId);
      if (!eligible.includes(lessonId)) fail('Choose an observation relevant to this candidate, not an unrelated story.');
      if (!await this.validLesson(lesson,proof)) fail('Only inspected, creator-approved observations in this active generation can be attached.');
      if (!lesson.evidence?.reviewMoments?.length) fail('The lesson needs inspected visual timestamps.');
    }
    for (const scene of bundle.scenes) {
      const requirements = ['physical_action','prop_closeup','payoff'];
      const applicable=ids.filter((lessonId)=>requirements.includes(scene.flowMetadata.requirement) && (eligible.indexOf(lessonId)===0 || scene.flowMetadata.requirement!=='physical_action'));
      const decisions=[]; for (const lessonId of applicable) decisions.push((await this.db.getLearningRecommendation(lessonId)).rationale);
      const basePrompt=scene.flowMetadata.baseFlowPrompt||scene.prompt;
      const prompt=basePrompt+(decisions.length?` CREATOR-APPROVED TRANSFERABLE PRINCIPLE, ORIGINAL STAGING DECISION: ${decisions.join(' ')} Preserve our own character, prop system and composition; do not trace reference artwork.`:'');
      await this.db.updateProductionScene(id,scene.id,{prompt,revision:scene.revision+1,status:scene.assetPath?'visual_stale':'missing_asset',flowMetadata:{...scene.flowMetadata,baseFlowPrompt:basePrompt,flowPrompt:prompt,approvedLessonIds:applicable,sceneApproved:false,visualQC:null}});
    }
    await this.writeProof(bundle,{...proof,approvedLessonIds:ids,editorialApproval:null,outputQC:null});
    return this.bundle(id);
  }
  async validLesson(lesson,proof) {
    if (!lesson || lesson.status!=='approved' || lesson.evidence.generationId!==proof.generationId) return false;
    if (JSON.parse(await this.db.getSetting('competitor_learning_generation')||'{}').id!==proof.generationId) return false;
    const reference=await this.db.getRow('SELECT * FROM channel_references WHERE id=?',[lesson.evidence.referenceId]);
    return reference && !reference.archived && JSON.parse(reference.metadata||'{}').generationId===proof.generationId && lesson.evidence.inspectedMaterials?.includes('VIDEO_VISUALLY_REVIEWED');
  }
  async importNarration(id,sceneId,file) {
    const bundle=await this.scenes.getEditableBundle(id); await this.bundle(id);
    const scene=bundle.scenes.find(item=>item.id===sceneId);
    if (!scene || scene.locked) fail('Select an unlocked scene');
    if (!scene.scriptText.trim()) fail('Save the exact spoken narration first.');
    if (file.rightsConfirmed!==true || !Buffer.isBuffer(file.buffer) || !file.buffer.length) fail('Import narration with confirmed rights',400);
    const directory=path.join(this.dataRoot,'audio','visual-proofs',id); await fs.mkdir(directory,{recursive:true});
    const output=path.join(directory,`${crypto.randomUUID()}.audio`); await fs.writeFile(output,file.buffer,{flag:'wx'});
    let duration;
    try { await runFFmpeg(['-v','error','-i',output,'-map','0:a:0','-f','null','-']); duration=await getMediaDuration(output); if (duration<1 || duration>25) throw new Error('Use a 1–25 second narration segment'); }
    catch (error) { await fs.unlink(output).catch(()=>{}); fail(error.message,422); }
    const next=await this.db.updateProductionScene(id,sceneId,{audioPath:output,duration:Math.max(2,Math.ceil((duration+0.25)*30)/30),narrationStatus:'current',narrationProvider:'creator-import',narrationModel:file.technicalOnly?'offline_technical_only':'approved_recording',narrationGeneratedAt:stamp(),status:scene.assetPath?'needs_rebuild':'missing_asset',
      flowMetadata:{...scene.flowMetadata,audioEvidence:{sha256:sha(file.buffer),measuredDuration:duration,scriptSha256:sha(scene.scriptText),technicalOnly:file.technicalOnly===true},sceneApproved:false,visualQC:null}});
    await this.writeProof(bundle,{...bundle.assets.visualProof,editorialApproval:null,outputQC:null});
    return next;
  }
  async importThumbnail(id,briefId,file) {
    const bundle=await this.scenes.getEditableBundle(id), proof=(await this.bundle(id)).assets.visualProof;
    const brief=proof.thumbnails.find(item=>item.id===briefId); if (!brief) fail('Thumbnail brief not found',404);
    if (!file.rightsConfirmed) fail('Confirm original image rights',400);
    const info=await this.image(file.buffer,true), output=await this.storeImage(path.join(this.dataRoot,'thumbnails','visual-proofs',id),file.buffer,info);
    const thumbnails=proof.thumbnails.map(item=>item.id===briefId?{...item,asset:{...info,path:output},status:'review_required',approval:null}:item);
    const replacedSelection=proof.selectedThumbnailId===briefId;
    await this.writeProof(bundle,{...proof,thumbnails,selectedThumbnailId:replacedSelection?null:proof.selectedThumbnailId||null},replacedSelection?{thumbnail:{path:null,status:'selection_required'}}:{}); return this.bundle(id);
  }
  async selectThumbnail(id,briefId,input) {
    const bundle=await this.scenes.getEditableBundle(id), proof=(await this.bundle(id)).assets.visualProof;
    const brief=proof.thumbnails.find(item=>item.id===briefId);
    if (!brief?.asset || !await this.intact(brief.asset)) fail('Import intact thumbnail artwork first');
    if (input.confirmed!==true || !checksComplete(THUMBNAIL_CHECKS,input.checks)) fail('Inspect the actual 160px preview and all thumbnail checks.');
    if ((await this.master(proof.characterMasterId))?.status!=='approved') fail('Approve the Character Master before selecting canonical thumbnail artwork.');
    const thumbnails=proof.thumbnails.map(item=>item.id===briefId?{...item,status:'selected',approval:{at:stamp(),checks:input.checks}}:{...item,status:item.asset?'review_required':'asset_required',approval:null});
    await this.writeProof(bundle,{...proof,thumbnails,selectedThumbnailId:briefId},{thumbnail:{path:brief.asset.path,provider:'creator-import'}}); return this.bundle(id);
  }
  async blockers(bundle) {
    const proof=bundle.assets.visualProof, blockers=[];
    if (!proof) return blockers;
    bundle={...bundle,scenes:bundle.scenes||await this.db.listProductionScenes(bundle.id)};
    const master=await this.master(proof.characterMasterId);
    if (master?.status!=='approved') blockers.push('Character Master requires nine imported references and creator approval');
    if (master?.status==='approved') for (const asset of Object.values(master.assets)) if (!await this.intact(asset)) {blockers.push('Locked Character Master reference is missing or changed');break;}
    const duration=bundle.scenes.reduce((sum,scene)=>sum+scene.duration,0);
    if (duration<45 || duration>60) blockers.push(`Narration-driven duration is ${duration.toFixed(2)}s; proof target is 45–60s`);
    if (bundle.scenes.length!==7 || new Set(bundle.scenes.map(scene=>scene.flowMetadata.requirement)).size!==7) blockers.push('Seven distinct visual requirements are required');
    if (!proof.editorialApproval) blockers.push('Topic, source, dramatization and spoken narration review required');
    for (const lessonId of proof.approvedLessonIds) if (!await this.validLesson(await this.db.getLearningRecommendation(lessonId),proof)) blockers.push(`Creative observation ${lessonId} no longer eligible`);
    for (const scene of bundle.scenes) {
      const flow=scene.flowMetadata, audio=flow.audioEvidence;
      if (!flow.sceneApproved || !flow.visualQC || !await this.intact({path:scene.assetPath,...flow.importEvidence})) blockers.push(`${scene.label}: original artwork and manual visual QC required`);
      if (flow.visualType!=='supporting_diagram' && (flow.characterMasterId!==master?.id || flow.characterReferenceHash!==master?.approval.referenceHash)) blockers.push(`${scene.label}: locked Character Master reference required`);
      if (scene.narrationStatus!=='current' || !audio || audio.scriptSha256!==sha(scene.scriptText) || !await this.intact({path:scene.audioPath,sha256:audio?.sha256})) blockers.push(`${scene.label}: exact reviewed narration import required`);
      if (audio && scene.duration<audio.measuredDuration+0.2) blockers.push(`${scene.label}: cut would trim spoken narration`);
    }
    return blockers;
  }
  async outputQC(id,finalPath) {
    const bundle=await this.bundle(id), proof=bundle.assets.visualProof;
    await runFFmpeg(['-v','error','-xerror','-i',finalPath,'-map','0:v:0','-map','0:a:0','-f','null','-']);
    const duration=await getMediaDuration(finalPath);
    const {stderr}=await runFFmpeg(['-i',finalPath,'-af','volumedetect','-vn','-f','null','-']);
    const video=stderr.match(/Video:.*?\b(\d{3,5})x(\d{3,5})\b[^\n]*?([\d.]+) fps/), peak=stderr.match(/max_volume:\s*([\d.-]+) dB/);
    if (!video || Number(video[1])!==1920 || Number(video[2])!==1080 || Number(video[3])!==30 || Math.abs(duration-bundle.scenes.reduce((sum,s)=>sum+s.duration,0))>0.3) fail('Rendered output failed resolution/frame-rate/timing QC',422);
    const directory=path.join(this.dataRoot,'videos','visual-proof-qc',id,crypto.randomUUID()); await fs.mkdir(directory,{recursive:true});
    const frames=[]; let cursor=0;
    for (const scene of bundle.scenes) {
      for (const fraction of [0.1,0.5,0.9]) {
        const seconds=cursor+scene.duration*fraction, frame=path.join(directory,`${scene.position}_${fraction}.jpg`);
        await runFFmpeg(['-y','-ss',seconds.toFixed(3),'-i',finalPath,'-frames:v','1','-update','1',frame]);
        frames.push({sceneId:scene.id,seconds,path:frame});
      }
      cursor+=scene.duration;
    }
    const qc={decode:true,width:1920,height:1080,fps:30,duration,audioPresent:true,peakDb:peak?Number(peak[1]):null,clippingRisk:!peak || Number(peak[1])>=-0.1,
      frames,renderSha256:sha(await fs.readFile(finalPath)),technicalOnly:bundle.scenes.some(s=>s.flowMetadata.audioEvidence?.technicalOnly),manualReview:null,at:stamp()};
    await this.writeProof(bundle,{...proof,outputQC:qc}); return qc;
  }
  async approveOutput(id,input) {
    await this.scenes.getEditableBundle(id);
    const bundle=await this.bundle(id), proof=bundle.assets.visualProof, qc=proof.outputQC;
    if ((await this.blockers(bundle)).length || bundle.scenes.some(scene=>scene.status!=='ready')) fail('Rebuild all reviewed scenes before final output review');
    if (!qc || qc.technicalOnly || qc.clippingRisk || !await this.intact({path:bundle.assets.finalVideo.path,sha256:qc.renderSha256})) fail('An intact canonical render without clipping risk is required');
    if (input.confirmed!==true || !checksComplete(OUTPUT_CHECKS,input.checks)) fail('Watch/listen to the render and inspect the decoded timeline frames before output approval');
    await this.writeProof(bundle,{...proof,outputQC:{...qc,manualReview:{at:stamp(),checks:input.checks}}}); return this.bundle(id);
  }
  async detail(id) {
    const bundle=await this.bundle(id), proof=bundle.assets.visualProof, lessons=[];
    const candidate=await this.db.getRow('SELECT planning_context FROM content_ideas WHERE id=?',[proof.candidateId]);
    const eligible=proof.candidateLessonIds||JSON.parse(candidate?.planning_context||'{}').learningIds||[];
    const candidateObservations=[];
    for (const lessonId of eligible) {
      const lesson=await this.db.getLearningRecommendation(lessonId);
      if (lesson?.evidence.generationId===proof.generationId) candidateObservations.push({id:lesson.id,status:lesson.status,observation:lesson.title,principle:lesson.evidence.hypothesis,originalDecision:lesson.rationale,sourceUrl:lesson.evidence.sourceUrl,moments:lesson.evidence.reviewMoments||[]});
    }
    for (const lessonId of proof.approvedLessonIds) {
      const lesson=await this.db.getLearningRecommendation(lessonId);
      if (await this.validLesson(lesson,proof)) lessons.push({lessonId,sourceUrl:lesson.evidence.sourceUrl,sourceMoments:lesson.evidence.reviewMoments||[],observation:lesson.title,principle:lesson.evidence.hypothesis,originalDecision:lesson.rationale,
        scenes:bundle.scenes.filter(scene=>scene.flowMetadata.approvedLessonIds?.includes(lessonId)).map(scene=>({sceneId:scene.id,prompt:scene.prompt,approvedImage:scene.flowMetadata.sceneApproved?scene.flowMetadata.importEvidence:null,renderedFrames:scene.flowMetadata.sceneApproved?(proof.outputQC?.frames||[]).filter(f=>f.sceneId===scene.id).map(f=>f.seconds):[]}))});
    }
    return {...bundle,proofBlockers:await this.blockers(bundle),creativeTrace:lessons,candidateObservations,master:await this.master(proof.characterMasterId),checklists:{visual:VISUAL_CHECKS,editorial:EDITORIAL_CHECKS,thumbnail:THUMBNAIL_CHECKS,output:OUTPUT_CHECKS}};
  }
  async summary() {
    const rows=await this.db.getAllRows('SELECT id,assets FROM productions');
    const proofs=[]; for (const row of rows) if (JSON.parse(row.assets||'{}').visualProof) proofs.push(await this.detail(row.id));
    return {masters:await this.masters(),proofs,checklists:{master:MASTER_CHECKS,visual:VISUAL_CHECKS,editorial:EDITORIAL_CHECKS,thumbnail:THUMBNAIL_CHECKS,output:OUTPUT_CHECKS}};
  }
}
module.exports={VisualProductionService,OUTPUT_CHECKS,EDITORIAL_CHECKS};
