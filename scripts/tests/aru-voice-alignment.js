// The original seven-scene proof is NOT modified. This is an isolated, unapproved spoken test reconstruction.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {Database}=require('../../database/db');
const {SceneRepairService}=require('../../utils/scene-repair-service');
const {ManualProductionService}=require('../../utils/manual-production-service');
const {NarrationAlignmentService}=require('../../utils/narration-alignment-service');
const {createOfflineNarrationFixture}=require('./windows-speech-alignment');

const ARU_TEST_SCENES=[
  ['Establish the work area','Aru kneels beside a russet work mat in a birch woodland. He lifts a notched wooden handle with his right hand, then checks the dark stone point at its tip.'],
  ['The physical action fails','He presses the tool against a pale strip of bark. The point shifts at the joint, and he catches it safely in his left palm.'],
  ['A readable reaction','Aru frowns at the loose point. He glances from the point to the empty notch, then raises one eyebrow in uncertainty.'],
  ['Inspect the actual gap','He brings the two parts close together and inspects the visible gap. A close view shows where wood and stone no longer make contact.'],
  ['Cause and consequence','He compares a bare joint with a joint carrying a dark adhesive. The next press makes the different physical outcomes visible.'],
  ['What the evidence can show','A diagram separates the physical test from the historical claim. Archaeological evidence can support an interpretation, while this maker and his actions remain an illustrated reconstruction.'],
  ['Return to the story','Aru returns to the work mat and tests the joint again. His cautious expression eases as he checks the connection, then he places both hands where the viewer can see the result.']
];

async function aruVoiceAlignmentTests(options={}){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-speech-'));
  assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));
  const db=new Database();db.dbPath=path.join(directory,'DISPOSABLE-seven-scene.sqlite');
  try{
    const aligner=new NarrationAlignmentService({dataRoot:directory}),capability=await aligner.capabilities();
    if(!capability.available)return {passed:0,skipped:1,checks:[],blocker:capability.blocker,actualSpeechAlignmentVerified:false};
    await db.initialize();
    const id='DISPOSABLE_Aru_seven_scene_voice',text=ARU_TEST_SCENES.map(([,spoken])=>spoken).join('\n\n');
    const voice=await createOfflineNarrationFixture(directory,text);
    await db.saveProductionData({id,status:'awaiting_narration',assets:{},timeline:{},estimatedDuration:54,priority:0});
    await db.replaceProductionScenes(id,ARU_TEST_SCENES.map(([label,scriptText],index)=>({id:`fixture_original_role_${index}`,label,scriptText,duration:54/7,flowMetadata:{visualType:index===5?'supporting_diagram':'story_scene',setting:'Provisional birch woodland work area',visualIdentity:'Original birch, teal and clay illustrated stickman story; not copied competitor art',characterRef:'Preserve the original Aru face and character-left shoulder wrap after its separate creator approval',propsContinuity:'P1 pale bark; P2 dark stone point caught in left palm; P3 notched handle in right hand; P4 russet mat',evidenceTier:'disposable_test_reconstruction',reconstructionNote:'This narration is a technical fixture, not an approved historical script.'}})));
    const repair=new SceneRepairService(db,{}, {dataRoot:directory}),service=new ManualProductionService(db,repair,{alignmentService:aligner});
    await service.importNarration(id,{buffer:await fs.readFile(voice.path),fileName:'DISPOSABLE-offline-voice.wav',rightsConfirmed:true});
    await service.prepare(id,{confirmed:true});
    const before=await service.shots(id),parents=JSON.stringify(await db.listProductionScenes(id));
    const status=await service.status(id);
    const aligned=await service.automaticAlignment(id,{confirmed:true,audioSha256:status.timing.audioSha256});
    const review=aligned.alignmentReview;
    assert.equal(review.measurement.actualAudio,true);assert.ok(review.measurement.decodedDuration>20);
    assert.ok(review.coverage.matchedWords>review.coverage.totalWords/2,JSON.stringify(review.coverage));
    assert.ok(review.segments.every(segment=>Number.isFinite(segment.start)&&Number.isFinite(segment.end)||segment.start===null&&segment.end===null&&segment.needsReview));
    assert.equal(aligned.sceneSummaries.length,7);assert.ok(aligned.counts.totalImages>7);
    const shotTypes=[...new Set(before.filter(s=>!s.isPause).map(s=>s.shotType))];assert.ok(shotTypes.includes('detail'));assert.ok(shotTypes.includes('reaction'));
    assert.equal(aligned.timing.alignmentVerified,false);assert.equal(aligned.storyboard.approved,false);
    assert.equal(aligned.counts.approved,0);assert.equal(aligned.counts.completed,0);
    assert.equal(JSON.stringify(await db.listProductionScenes(id)),parents);assert.deepEqual((await service.shots(id)).map(s=>s.id),before.map(s=>s.id));
    await assert.rejects(service.render(id,{confirmed:true}),/Finish and accept the current narration playback review/);
    assert.equal(before.filter(s=>!s.isPause).map(s=>s.spokenText).join(' ').replace(/\s+/g,' ').trim(),text.replace(/\s+/g,' ').trim());
    const report={fixtureOnly:true,creatorApprovedProductionVoice:false,canonicalRecordsChanged:false,providerCalls:0,logicalScenes:7,plannedImages:aligned.counts.totalImages,shotTypes,decodedDuration:review.measurement.decodedDuration,measurement:review.measurement,method:review.method,engine:review.engine,recognizedWords:review.coverage.matchedWords,scriptWords:review.coverage.totalWords,completeAcousticMatch:review.coverage.complete,completeStoryboardTextCoverage:true,flaggedPhrases:review.segments.filter(s=>s.needsReview).length,unassignedPhrases:review.segments.filter(s=>s.start===null||s.end===null).map(s=>s.text),reviewedPhrases:0,timingStatus:'actual_acoustic_candidates_pending_creator_review',renderBlockers:['Creator alignment and storyboard review pending',`${aligned.counts.missing} original image shots missing`,'Character identity and all personal visual checks pending'],examples:review.segments.slice(0,5).map(s=>({text:s.text,start:s.start,end:s.end,confidence:s.confidence,needsReview:s.needsReview})),promptExamples:before.slice(0,2).map(s=>s.prompt)};
    if(options.outputDirectory){const output=path.resolve(options.outputDirectory),allowed=path.resolve(__dirname,'../../temp');assert.ok(output.startsWith(allowed+path.sep));await fs.mkdir(output,{recursive:true});await fs.copyFile(voice.path,path.join(output,'DISPOSABLE-Aru-offline-narration.wav'));await fs.writeFile(path.join(output,'seven-scene-actual-audio-evidence.json'),JSON.stringify(report,null,2));}
    return {passed:1,checks:['Actual offline spoken seven-scene Aru-role fixture preserves every spoken word in distinct shot proposals, retains real acoustic candidates and flags unmatched phrases while all creator/media approvals and final render remain blocked.'],actualInstalledRecognizer:true,...report};
  }finally{if(db.db)await db.close();await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module)aruVoiceAlignmentTests({outputDirectory:path.resolve(__dirname,'../../temp/deliverables/aru-actual-audio-alignment')}).then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={aruVoiceAlignmentTests,ARU_TEST_SCENES};
