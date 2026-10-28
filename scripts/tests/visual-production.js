// All artwork/audio in this test is a disposable technical fixture, never canonical project media.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const sharp=require('sharp');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {AIVideoGenerator}=require('../../utils/ai-video-generator');
const {MASTER_SLOTS,MASTER_CHECKS,VISUAL_CHECKS}=require('../../utils/visual-proof-plan');
const {runFFmpeg,getMediaDuration}=require('../../utils/ffmpeg');

async function visualProductionTests() {
  const directory=await fs.mkdtemp(path.resolve(__dirname,'../../temp/visual-production-test-'));
  const db=new Database();db.dbPath=path.join(directory,'isolated.sqlite');await db.initialize();
  const generator=new AIVideoGenerator(), scenes=new SceneRepairService(db,generator,{dataRoot:directory}), service=scenes.proofService();
  const checks=[], mark=name=>checks.push(name), all=keys=>Object.fromEntries(keys.map(key=>[key,true]));
  const image=async(index,width=1280,height=720)=>sharp({create:{width,height,channels:3,background:{r:20+index*8,g:70,b:90}}}).png().toBuffer();
  try {
    const master=await service.propose({name:'DISPOSABLE TECHNICAL TEST',design:'Original test silhouette',proportions:'5.5 head units',wardrobe:'Clay wrap',palette:'Teal / clay in daylight',historicalVariant:'Illustrative unknown-era maker'});
    await assert.rejects(service.approveMaster(master.id,{confirmed:true,checks:all(MASTER_CHECKS)}),/Missing/);mark('Missing references cannot be approved');
    await assert.rejects(service.importMaster(master.id,'side',{buffer:await image(1),rightsConfirmed:true}),/front/);mark('Front reference must precede derived views');
    for (const [index,[slot]] of MASTER_SLOTS.entries()) await service.importMaster(master.id,slot,{buffer:await image(index),rightsConfirmed:true});
    const reviewedMaster=await service.master(master.id);
    const approved=await service.approveMaster(master.id,{confirmed:true,checks:all(MASTER_CHECKS),reviewReferenceHash:reviewedMaster.reviewReferenceHash});assert.equal(approved.status,'approved');assert.ok(approved.approval.referenceHash);
    await assert.rejects(service.importMaster(master.id,'front',{buffer:await image(10),rightsConfirmed:true}),/locked/);mark('Nine reference approvals lock immutable original designs');
    const candidate={id:'technical_candidate',key:'birch_problem',title:'Provisional test topic',profileRevision:2,generationId:'test_generation',learningIds:['unapproved'],evidence:[{sourceType:'scholarly_research',url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC10202989/'}]};
    const proof=await service.createProof(candidate,master.id);assert.equal((await service.createProof(candidate,master.id)).id,proof.id);assert.equal(proof.status,'awaiting_artwork');assert.equal(proof.scenes.length,7);assert.equal(proof.scenes.reduce((sum,s)=>sum+s.duration,0),54);assert.equal(proof.assets.visualProof.thumbnails.length,3);mark('Idempotent provisional seven-scene 54s plan and three differentiated briefs');
    assert.equal(new Set(proof.scenes.map(s=>s.flowMetadata.requirement)).size,7);for (const scene of proof.scenes) {assert.match(scene.prompt,/16:9/);assert.match(scene.prompt,/Lighting/);if(scene.position!==5) assert.match(scene.prompt,/IMAGE REFERENCES/);}mark('Distinct prompts carry actual reference instructions, props, lighting and evidence boundaries');
    const first=proof.scenes[0],second=proof.scenes[1], buffer=await image(12);
    await assert.rejects(scenes.updateScene(proof.id,first.id,{sceneApproved:'true'}),/explicit boolean/);mark('Approval cannot be bypassed by truthy string payloads');
    await assert.rejects(scenes.updateScene(proof.id,first.id,{sceneApproved:true}),/Import/);await assert.rejects(scenes.rebuild(proof.id),/Cannot rebuild/);mark('Missing artwork never becomes approval or a fallback video');
    await assert.rejects(scenes.replaceAsset(proof.id,first.id,{buffer:await image(12,640,480),contentType:'image/png',filename:'fixture.png',rightsConfirmed:true}),/16:9/);mark('Reject wrong framing and low-resolution imports');
    const imported=await scenes.replaceAsset(proof.id,first.id,{buffer,contentType:'image/png',filename:'fixture.png',rightsConfirmed:true,sceneApproved:true});assert.equal(imported.flowMetadata.sceneApproved,false);mark('Upload cannot bypass manual visual QC');
    await assert.rejects(scenes.updateScene(proof.id,first.id,{sceneApproved:true}),/14 visual/);
    const reviewed=await scenes.updateScene(proof.id,first.id,{sceneApproved:true,visualConfirmed:true,visualChecks:all(VISUAL_CHECKS)});assert.equal(reviewed.flowMetadata.characterReferenceHash,approved.approval.referenceHash);mark('All 14 manual checks bind an intact image to locked character references');
    await scenes.replaceAsset(proof.id,second.id,{buffer,contentType:'image/png',filename:'fixture.png',rightsConfirmed:true});
    await assert.rejects(scenes.updateScene(proof.id,second.id,{sceneApproved:true,visualConfirmed:true,visualChecks:all(VISUAL_CHECKS)}),/Duplicate/);mark('Exact recycled artwork is rejected');
    await scenes.updateScene(proof.id,first.id,{flowPrompt:reviewed.prompt+' Changed staging',sceneApproved:false});assert.equal((await db.getProductionScene(proof.id,first.id)).flowMetadata.sceneApproved,false);mark('Prompt edits invalidate visual review');
    await assert.rejects(scenes.updateScene(proof.id,second.id,{visualType:'supporting_diagram'}),/distinct planned/);mark('Story beats cannot evade character approval by changing their category');
    await assert.rejects(service.attachLessons(proof.id,{lessonIds:['unapproved']}),/creator-approved/);assert.deepEqual((await service.detail(proof.id)).creativeTrace,[]);mark('No fabricated approved source-to-image/frame trace');
    await db.setSetting('competitor_learning_generation',JSON.stringify({id:'test_generation'}));
    await db.executeQuery('INSERT INTO channel_references (id,channel_id,kind,canonical_url,external_id,category,metadata,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',['technical_reference','default','channel','https://example.invalid/technical-reference','technical_reference','adjacent_visual',JSON.stringify({generationId:'test_generation'}),new Date().toISOString(),new Date().toISOString()]);
    const technicalLesson=await db.saveLearningRecommendation({fingerprint:'isolated_visual_trace',category:'creative_observation',title:'DISPOSABLE technical observation fixture',rationale:'Keep the same original tool orientation in the close-up and payoff.',evidence:{generationId:'test_generation',referenceId:'technical_reference',sourceUrl:'https://example.invalid/technical-reference',inspectedMaterials:['VIDEO_VISUALLY_REVIEWED'],reviewMoments:[{seconds:4,observation:'Technical fixture only'}],hypothesis:'Focus on one legible physical mismatch.'}});
    await db.reviewLearningRecommendation(technicalLesson.id,'approved');
    const traceBundle=await service.bundle(proof.id);await service.writeProof(traceBundle,{...traceBundle.assets.visualProof,candidateLessonIds:[technicalLesson.id]});await service.attachLessons(proof.id,{lessonIds:[technicalLesson.id]});
    const trace=(await service.detail(proof.id)).creativeTrace[0];assert.equal(trace.sourceMoments[0].seconds,4);assert.equal(trace.scenes.length,3);assert.ok(trace.scenes.every(scene=>scene.prompt.includes(technicalLesson.rationale) && !scene.approvedImage && !scene.renderedFrames.length));mark('Approved relevant source timestamps reach specific original prompts; trace stops at missing approved images');
    const thumbnail=await service.importThumbnail(proof.id,'physical_problem',{buffer:await image(15),rightsConfirmed:true});assert.equal(thumbnail.assets.visualProof.thumbnails[0].status,'review_required');await assert.rejects(service.selectThumbnail(proof.id,'physical_problem',{confirmed:true,checks:{}}),/160px/);mark('Thumbnail import remains pending actual small-size review');
    await scenes.updateScene(proof.id,second.id,{scriptText:'Disposable technical audio, not canonical.'});
    const audio=path.join(directory,'technical-tone.wav');await runFFmpeg(['-y','-f','lavfi','-i','sine=frequency=330:duration=2','-c:a','pcm_s16le',audio]);
    const timed=await service.importNarration(proof.id,second.id,{buffer:await fs.readFile(audio),rightsConfirmed:true,technicalOnly:true});assert.ok(timed.duration>=2.2 && timed.duration<=2.3);assert.equal(timed.flowMetadata.audioEvidence.technicalOnly,true);mark('Real decoded audio determines cut duration with an untrimmed tail; offline audio labelled technical only');
    await scenes.updateScene(proof.id,second.id,{duration:2});assert.ok((await service.blockers(await service.bundle(proof.id))).some(text=>/trim spoken/.test(text)));mark('Assembly preflight detects narration clipping by an early cut');
    const frameA=path.join(directory,'technical-a.png'),frameB=path.join(directory,'technical-b.png');await fs.writeFile(frameA,await image(19));await fs.writeFile(frameB,await image(22));
    const render=path.join(directory,'technical-motion.mp4');await generator.renderMediaTimeline([{type:'image',path:frameA,duration:2,motion:'slow_push_in'},{type:'image',path:frameB,duration:2,motion:'slow_pull_out'}],render);
    await runFFmpeg(['-v','error','-i',render,'-f','null','-']);assert.ok(Math.abs(await getMediaDuration(render)-4)<0.1);mark('Actual FFmpeg push/pull fixture renders and decodes with correct timing; no canonical quality claim');
    const technicalId='disposable_technical_qc_fixture';
    await db.saveProductionData({id:technicalId,status:'needs_review',assets:{visualProof:{...proof.assets.visualProof,approvedLessonIds:[]}},timeline:{},priority:1,estimatedDuration:4});
    await db.replaceProductionScenes(technicalId,[{...proof.scenes[0],id:undefined,duration:2,flowMetadata:{...proof.scenes[0].flowMetadata,audioEvidence:{technicalOnly:true}}},{...proof.scenes[1],id:undefined,duration:2}]);
    const audio4=path.join(directory,'technical-4s.wav'),mixed=path.join(directory,'technical-mixed.mp4');await runFFmpeg(['-y','-f','lavfi','-i','sine=frequency=330:duration=4','-c:a','pcm_s16le',audio4]);await generator.addAudioToVideo(render,audio4,mixed);
    const qc=await service.outputQC(technicalId,mixed);assert.equal(qc.decode,true);assert.equal(qc.width,1920);assert.equal(qc.fps,30);assert.equal(qc.audioPresent,true);assert.equal(qc.technicalOnly,true);assert.equal(qc.frames.length,6);assert.equal(qc.manualReview,null);assert.equal(qc.clippingRisk,false);mark('Actual technical MP4 QC decodes video/audio and six timeline frames, measures peak level and keeps manual review pending');
    return {passed:checks.length,checks,canonicalAssetsCreated:false};
  } finally {await db.close();await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module) visualProductionTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={visualProductionTests};
