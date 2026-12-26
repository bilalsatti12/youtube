// Pure/offline planning fixtures only: no provider, browser, runtime database or media calls.
const assert=require('node:assert/strict');
const {buildShotPlan,validateAlignment,reconcileShotTiming,normalized}=require('../../utils/narration-shot-planner');
const {ScriptWriterAgent}=require('../../agents/script-writer-agent');
const {AIVideoGenerator}=require('../../utils/ai-video-generator');

async function narrationShotPlannerTests() {
  const checks=[],mark=name=>checks.push(name);
  {
    const segments=[{text:'Stop',start:0,end:1},{text:'Go',start:1,end:2}];
    for(const text of ['Stop!Go','StopXGo']) {
      assert.throws(()=>validateAlignment(text,segments,2),/exactly cover/);
    }
    const spaced=validateAlignment('Stop  \n Go',segments,2);
    assert.equal(spaced.segments[1].sourceStart,8);
    const adjacent=validateAlignment('Stop!Go',[{...segments[0],text:'Stop!'},segments[1]],2);
    assert.equal(adjacent.segments[1].sourceStart,5);
    mark('Alignment preserves every non-space character between timestamped segments.');
  }
  const scene={id:'disposable_scene',label:'Aru inspects the joint',scriptText:'Aru enters the woodland. He inspects the joint and then drops the tool. He feels frustrated.',flowMetadata:{characterMasterId:'disposable_original_master',characterRef:'Approved original face, simple limbs and clay wrap',visualIdentity:'Original birch, clay and teal palette',setting:'Illustrative woodland work area',lighting:'Soft daylight from camera left',propsContinuity:'Same notched handle and stone point',evidenceTier:'dramatized_illustration'}};
  {
    const before=JSON.stringify(scene),plan=buildShotPlan([scene],{duration:12});
    assert.equal(plan.shots.length,4);assert.deepEqual(plan.shots.map(shot=>shot.shotType),['establishing','detail','consequence','reaction']);
    assert.equal(plan.coverage.complete,true);assert.equal(normalized(plan.shots.map(shot=>shot.spokenText).join(' ')),normalized(scene.scriptText));
    assert.equal(plan.timingBasis,'measured_audio_estimated_alignment');assert.ok(plan.shots.every(shot=>shot.timingConfidence==='estimated'));
    assert.equal(plan.shots[0].narrationStart,0);assert.equal(plan.shots.at(-1).narrationEnd,12);
    for(const [index,shot] of plan.shots.entries()) {
      assert.equal(scene.scriptText.slice(shot.sourceStart,shot.sourceEnd),shot.spokenText);
      assert.equal(shot.parentSceneId,scene.id);assert.ok(shot.prompt.includes('16:9'));assert.ok(shot.prompt.includes('same physical space'));
      assert.deepEqual(shot.referenceRequirements,[{kind:'character_identity',masterId:'disposable_original_master',slot:'front',required:true}]);
      assert.ok(shot.duration>0);if(index)assert.ok(Math.abs(shot.narrationStart-plan.shots[index-1].narrationEnd)<0.00001);
    }
    assert.equal(new Set(plan.shots.map(shot=>shot.prompt)).size,4);assert.equal(JSON.stringify(scene),before);
    const provisional=buildShotPlan([scene],{duration:54,timingBasis:'estimated'});
    assert.equal(provisional.timingBasis,'estimated_text');assert.equal(provisional.duration,54);
    assert.ok(provisional.warnings.some(message=>/No actual narration audio/.test(message)));
    assert.ok(!provisional.warnings.some(message=>/duration is measured/.test(message)));
    const physical=buildShotPlan([{...scene,scriptText:'The point shifts at the joint, and he catches it. He glances at the notch, then raises one eyebrow.'}],{duration:8,timingBasis:'estimated'});
    assert.equal(physical.shots.length,4);assert.match(physical.shots[1].spokenText,/catches/);assert.equal(physical.shots[3].shotType,'reaction');
    mark('One logical scene expands into distinct meaningful image moments, exact spoken ranges and clearly estimated audio-based cuts without mutating its source.');
  }
  {
    const scenes=Array.from({length:137},(_,index)=>({id:`long_scene_${index}`,label:`Chapter ${index+1}`,scriptText:`Original action ${index+1} is visible. Its consequence ${index+1} changes the scene.`}));
    const plan=buildShotPlan(scenes);
    assert.equal(plan.shots.length,274);assert.equal(plan.coverage.logicalScenes,137);assert.equal(plan.coverage.plannedImages,274);
    assert.equal(plan.shots.at(-1).parentSceneId,'long_scene_136');assert.match(plan.shots.at(-1).spokenText,/137/);
    assert.equal(normalized(plan.shots.map(shot=>shot.spokenText).join(' ')),normalized(scenes.map(item=>item.scriptText).join(' ')));
    assert.equal(plan.timingBasis,'estimated_text');assert.ok(plan.warnings.some(message=>/No actual narration audio/.test(message)));
    const normalizedSections=ScriptWriterAgent.prototype.normalizeAISections(scenes.map(item=>({title:item.label,content:[item.scriptText]})),{topic:'Disposable long coverage',researchSources:[]});
    assert.equal(normalizedSections.length,137);assert.match(normalizedSections.at(-1).content[0],/137/);
    mark('137 logical scenes and 274 image requirements survive planning and AI-section normalization with no 24/50/100 creative cap or lost narration.');
  }
  {
    const segments=[{text:'Aru enters the woodland.',start:0.5,end:2.5},{text:'He inspects the joint',start:3.5,end:5.5},{text:'and then drops the tool.',start:5.6,end:7.6},{text:'He feels frustrated.',start:8.6,end:10.6}];
    const validated=validateAlignment(scene.scriptText,segments,11.6);assert.equal(validated.coverage.complete,true);
    const plan=buildShotPlan([scene],{duration:11.6,alignment:{verified:true,method:'creator_reviewed_cut_alignment',segments}});
    assert.equal(plan.timingBasis,'verified_alignment');assert.equal(plan.coverage.plannedImages,4);assert.equal(plan.coverage.pauseHolds,4);
    assert.ok(plan.shots.filter(shot=>shot.isPause).every(shot=>!shot.requiresNewImage&&shot.spokenText===''&&/do not generate/.test(shot.prompt)));
    assert.equal(plan.shots[0].holdNext,true);assert.equal(plan.shots[0].holdPrevious,false);
    for(const [index,shot] of plan.shots.entries()){assert.ok(shot.duration>0);if(index)assert.ok(Math.abs(shot.narrationStart-plan.shots[index-1].narrationEnd)<0.00001);}
    assert.equal(plan.shots.at(-1).narrationEnd,11.6);
    mark('Reviewed imported cut times cover measured audio including explicit important pause holds; holds do not inflate image requests or invent word timestamps.');
  }
  {
    const plan=buildShotPlan([scene],{duration:10,alignment:{verified:true,method:'creator_reviewed_sentence_alignment',segments:[{text:scene.scriptText,start:0,end:10}]}});
    assert.equal(plan.timingBasis,'mixed_alignment_estimate');assert.ok(plan.shots.every(shot=>shot.timingConfidence==='estimated_within_alignment'));
    assert.ok(plan.warnings.some(message=>/not verified/.test(message)));
    for(const bad of [
      [{text:scene.scriptText,start:1,end:12}],
      [{text:'Omitted approved words',start:0,end:10}],
      [{text:'Aru enters the woodland.',start:0,end:6},{text:'He inspects the joint and then drops the tool. He feels frustrated.',start:5,end:10}],
      [{text:scene.scriptText,start:0,end:Infinity}]
    ])assert.throws(()=>validateAlignment(scene.scriptText,bad,10),/Alignment|alignment/);
    assert.throws(()=>buildShotPlan([scene],{duration:10,alignment:{method:'unreviewed',segments:[{text:scene.scriptText,start:0,end:10}]}}),/verified method/);
    assert.throws(()=>buildShotPlan([scene],{alignment:{verified:true,method:'creator_reviewed_sentence_alignment',segments:[{text:scene.scriptText,start:0,end:1}]}}),/actual narration audio duration/);
    assert.throws(()=>buildShotPlan([{id:'empty',scriptText:''}]),/spoken narration text is missing/);
    mark('Sentence timings cannot masquerade as precise internal cuts; unverified, omitted, overlapping, invalid and out-of-duration alignment fails closed.');
  }
  {
    const original=buildShotPlan([scene],{duration:12}).shots.map((shot,index)=>({...shot,id:`preserved_shot_${index}`,assetPath:`unchanged_image_${index}.png`,approval:{sha256:`original_${index}`}}));
    const before=JSON.stringify(original),reconciled=reconcileShotTiming(original,{duration:18});
    assert.throws(()=>reconcileShotTiming([{...original[0],duration:-1}],{duration:18}),/finite positive duration/);
    assert.equal(reconciled.shots.length,original.length);assert.equal(reconciled.requiresCreatorReview,true);assert.equal(reconciled.shots.at(-1).narrationEnd,18);
    for(const [index,shot] of reconciled.shots.entries()){assert.equal(shot.id,original[index].id);assert.equal(shot.assetPath,original[index].assetPath);assert.deepEqual(shot.approval,original[index].approval);assert.equal(shot.timingReviewRequired,true);}
    const aligned=reconcileShotTiming(original,{duration:14,alignment:{verified:true,method:'creator_reviewed_cut_alignment',segments:original.map((shot,index)=>({text:shot.spokenText,start:index*3,end:index*3+2}))}});
    assert.equal(aligned.shots[0].narrationStart,0);assert.equal(aligned.shots.at(-1).narrationEnd,14);
    assert.ok(aligned.warnings.some(message=>/pause/.test(message)));
    for(let index=1;index<aligned.shots.length;index++)assert.equal(aligned.shots[index].narrationStart,aligned.shots[index-1].narrationEnd);
    assert.equal(JSON.stringify(original),before);
    mark('Narration reconciliation proposes a complete reviewed timeline while retaining every shot ID, imported image and approval record; existing input is immutable.');
  }
  {
    const lines=Array.from({length:137},(_,index)=>`Original complete line ${index+1} ${'spoken '.repeat(35)}ending_${index+1}`);
    const formatted=AIVideoGenerator.prototype.formatSectionContent({content:lines});assert.ok(formatted.includes('ending_137'));assert.equal((formatted.match(/<p>/g)||[]).length,137);
    assert.ok(AIVideoGenerator.prototype.formatSectionContent({items:lines.map(title=>({title}))}).includes('ending_137'));
    assert.ok(AIVideoGenerator.prototype.formatSectionContent({steps:lines.map(title=>({title}))}).includes('ending_137'));
    const duration=AIVideoGenerator.prototype.calculateScriptDuration({mainContent:{sections:[{content:lines}]}});
    assert.ok(duration>1000);
    const {scriptScenes}=require('../../utils/scene-repair-service');
    const source=scriptScenes({hook:'',introduction:{greeting:'Welcome back to the channel: this is approved spoken narration.'},mainContent:{sections:[{title:'Complete source',content:['Keep this entire paragraph [with uncertainty] and its ending.','Example 1: [Specific case study]']}]}});
    assert.ok(source.some(s=>s.scriptText.includes('Welcome back to the channel: this is approved spoken narration.')));
    assert.ok(source.some(s=>s.scriptText==='Keep this entire paragraph [with uncertainty] and its ending.'));
    assert.ok(source.some(s=>s.flowMetadata.narrationWarnings.some(w=>w.includes('[Specific case study]'))));
    mark('Legacy content formatting retains all items/steps/lines and long line endings; provisional duration includes array-based spoken text.');
  }
  return {passed:checks.length,checks,syntheticFixturesOnly:true,providerCalls:0};
}
if(require.main===module)narrationShotPlannerTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={narrationShotPlannerTests};
