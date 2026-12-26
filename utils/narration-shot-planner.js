// A local editorial proposal, never provider generation or a claim of automatic speech recognition.
const crypto = require('node:crypto');

const normalized = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const finite = value => typeof value === 'number' && Number.isFinite(value);
const round = value => Number(value.toFixed(6));
function failure(message) { throw Object.assign(new Error(message), {status:400,code:'INVALID_NARRATION_TIMING'}); }
function normalizedMap(value) {
  const text=String(value ?? ''),map=[],characters=[];
  let whitespace=false;
  for(let index=0;index<text.length;index++) {
    if(/\s/u.test(text[index])) {if(characters.length)whitespace=true;continue;}
    if(whitespace){characters.push(' ');map.push(index);whitespace=false;}
    characters.push(text[index]);map.push(index);
  }
  return {text:characters.join(''),map};
}

/** Validate supplied timestamps against all spoken text, not word-count estimates. */
function validateAlignment(text,segments,duration) {
  if(!finite(duration)||duration<=0)failure('A measured positive audio duration is required for alignment.');
  if(!Array.isArray(segments)||!segments.length)failure('Supply reviewed word or sentence alignment segments.');
  const source=normalizedMap(text),clean=[];
  let previousEnd=0,cursor=0;
  for(const [index,item] of segments.entries()) {
    const spoken=normalized(item?.text ?? item?.word),start=item?.start ?? item?.narrationStart,end=item?.end ?? item?.narrationEnd;
    if(!spoken||!finite(start)||!finite(end)||start<0||end<=start||start<previousEnd-0.000001||end>duration+0.000001)failure(`Alignment segment ${index+1} has invalid, overlapping or out-of-audio timestamps.`);
    // Only skip a real normalized word separator. Never discard a letter or punctuation.
    if(index && source.text[cursor]===' ')cursor++;
    if(source.text.slice(cursor,cursor+spoken.length)!==spoken)failure(`Alignment segment ${index+1} does not exactly cover the approved spoken text in order.`);
    clean.push({text:spoken,start,end,sourceStart:source.map[cursor],sourceEnd:source.map[cursor+spoken.length-1]+1});
    cursor+=spoken.length;previousEnd=end;
  }
  if(cursor!==source.text.length)failure('Alignment does not cover the complete approved narration; omitted or extra spoken text is not permitted.');
  return {segments:clean,duration,spokenText:source.text,coverage:{complete:true,segmentCount:clean.length,textSha256:crypto.createHash('sha256').update(source.text).digest('hex')}};
}

function trimRange(text,start,end) {
  while(start<end&&/\s/u.test(text[start]))start++;
  while(end>start&&/\s/u.test(text[end-1]))end--;
  return start<end?{start,end,text:text.slice(start,end)}:null;
}

/** Split on language/action boundaries, never a fixed image count. */
function visualUnits(text) {
  const boundaries=new Set([0,text.length]);
  // Sentence endings, paragraph changes and clause changes remain reviewable editorial boundaries.
  for(const match of text.matchAll(/[.!?;]+(?:["'’”)]*)(?=\s|$)|\n+/gu))boundaries.add(match.index+match[0].length);
  const action=/\b(?:then|next|afterwards|finally|meanwhile|but|and\s+then|before|after|while|and)\s+(?:(?:Aru|he|she|they|the\s+(?:maker|character|tool|stone|joint|handle|bark))\s+)?(?:looks?|turns?|lifts?|reaches?|touches?|pulls?|pushes?|holds?|places?|moves?|inspects?|notices?|sees?|checks?|drops?|slips?|breaks?|reacts?|smiles?|frowns?|tests?|presses?|reveals?|opens?|closes?|falls?|changes?|tightens?|releases?|points?|examines?|compares?|realizes?|steps?|walks?|runs?|catches|catch|glances?|raises?|lowers?|shifts?|separates?|connects?|binds?|adds?|applies|apply)\b/giu;
  for(const match of text.matchAll(action))if(match.index>0)boundaries.add(match.index);
  const ordered=[...boundaries].sort((a,b)=>a-b),units=[];
  for(let index=0;index<ordered.length-1;index++) {
    const range=trimRange(text,ordered[index],ordered[index+1]);if(range)units.push(range);
  }
  return units;
}

function shotDirection(scene,text,index) {
  const flow=scene.flowMetadata||{},lower=text.toLowerCase();
  let cameraFraming=flow.cameraFraming||'Medium view showing the specific action and its physical context',shotType='action';
  if(/\b(feels?|realizes?|reacts?|worried|uncertain|frustrat\w*|relie\w*|surpris\w*|brows?|eyebrows?|expression|eyes?|smiles?|frowns?)\b/u.test(lower)){cameraFraming='Expressive face and hands close-up; preserve the approved face and readable emotional reaction';shotType='reaction';}
  else if(/\b(joint|notch|residue|grain|edge|tip|connection|adhesive|detail)\b/u.test(lower)){cameraFraming='Detail close-up of the named object interaction, with unchanged geometry and clear contact';shotType='detail';}
  else if(/\b(forest|woodland|work area|workshop|arrives?|landscape|surroundings|room|village|camp)\b/u.test(lower)&&index===0){cameraFraming='Wide establishing view of the relevant environment and character position';shotType='establishing';}
  else if(/\b(consequence|slips?|drops?|falls?|breaks?|before|after|result|reveals?)\b/u.test(lower)){cameraFraming='Medium causal-action view showing the changed physical state and its consequence';shotType='consequence';}
  const visualType=flow.visualType||scene.visualType||'story_scene',masterId=flow.characterMasterId||null;
  const referenceRequirements=[];
  if(masterId&&visualType!=='supporting_diagram') {
    referenceRequirements.push({kind:'character_identity',masterId,slot:'front',required:true});
    if(/three.quarter/iu.test(cameraFraming))referenceRequirements.push({kind:'character_view',masterId,slot:'three_quarter',required:true});
  }
  const action=normalized(text).replace(/^(?:and\s+then|then|next|meanwhile|and)\s+/iu,'');
  const setting=flow.setting||scene.setting||'Original story-relevant environment; preserve the established location and historical evidence boundary';
  const lighting=flow.lighting||'Preserve the approved scene lighting, palette and shadow direction';
  const propsContinuity=flow.propsContinuity||scene.propsContinuity||'Keep named props, orientation, hand dominance and screen direction consistent';
  const prompt=[
    'Create ONE original Mind Decode US illustrated image, 16:9 clean full-frame composition.',
    `Parent story scene: ${scene.label||scene.title||scene.id}. Depict one coherent visual moment: ${action}.`,
    `Camera: ${cameraFraming}. Setting: ${setting}. Lighting: ${lighting}. Props and continuity: ${propsContinuity}.`,
    flow.visualIdentity?`Original Visual Bible direction: ${flow.visualIdentity}.`:'Original expressive stickman storytelling with readable hands, face and silhouette; rich relevant environments, no unnecessary realism.',
    flow.characterRef?`Preserve the creator-approved character identity: ${flow.characterRef}.`:'',
    referenceRequirements.length?`Attach the exact creator-approved identity reference for Character Master ${masterId}; use only the additional view references this shot requires. Never redesign the character from text.`:'',
    'Attach the previous approved image only when it helps preserve the same physical space or prop interaction; do not copy its whole composition.',
    flow.evidenceTier?`Evidence boundary: ${flow.evidenceTier}. ${flow.reconstructionNote||'Preserve uncertainty and distinguish dramatization from evidence.'}`:'Illustrative staging is a proposal; do not invent historical discoveries, quotations or unsupported scientific details.',
    flow.negativeConstraints||'',
    'No text, labels, captions, logos, watermark, giant overlay or dark scrim. No copied competitor artwork or characters. Show this moment, not several successive actions in one still.'
  ].filter(Boolean).join(' ');
  return {action,cameraFraming,shotType,setting,lighting,propsContinuity,visualType,referenceRequirements,prompt,emotion:flow.emotion||scene.emotion||'Expression appropriate to the spoken meaning',characterMasterId:masterId};
}

function sourceNarration(scenes) {
  let narrationText='';const parents=[];
  for(const [position,scene] of scenes.entries()) {
    const text=String(scene.scriptText ?? scene.narration ?? '');
    if(!normalized(text)){parents.push({scene,text:'',start:narrationText.length,end:narrationText.length,position});continue;}
    if(narrationText)narrationText+='\n\n';
    const start=narrationText.length;narrationText+=text;parents.push({scene,text,start,end:narrationText.length,position});
  }
  return {narrationText,parents};
}

function alignmentCut(segments,offset) {
  let low=0,high=segments.length;
  while(low<high){const middle=(low+high)>>1;if(segments[middle].sourceStart<offset)low=middle+1;else high=middle;}
  const next=segments[low],before=segments[low-1];
  if(before&&offset<before.sourceEnd) {
    const fraction=(offset-before.sourceStart)/(before.sourceEnd-before.sourceStart),at=before.start+fraction*(before.end-before.start);
    return {left:at,right:at,exact:false};
  }
  return {left:before?.end??segments[0].start,right:next?.start??segments.at(-1).end,exact:true};
}

function buildShotPlan(scenes,options={}) {
  if(!Array.isArray(scenes)||!scenes.length)failure('Existing logical scenes are required.');
  if(scenes.some(scene=>typeof scene.id!=='string'||!scene.id))failure('Every logical scene requires its stable existing scene ID.');
  const {narrationText,parents}=sourceNarration(scenes),warnings=[];
  if(!normalized(narrationText))failure('Approved spoken narration text is missing; add it before planning image shots.');
  const suppliedDuration=finite(options.duration)&&options.duration>0,measured=suppliedDuration&&options.timingBasis!=='estimated',duration=suppliedDuration?options.duration:normalized(narrationText).split(' ').length/(finite(options.wordsPerMinute)&&options.wordsPerMinute>0?options.wordsPerMinute/60:2.5);
  const supplied=options.alignment;
  let alignment=null;
  if(supplied) {
    if(!measured)failure('Measure the actual narration audio duration before supplying verified alignment.');
    if(supplied.verified!==true||typeof supplied.method!=='string'||!supplied.method.trim())failure('Alignment needs an identified verified method and explicit creator confirmation.');
    alignment=validateAlignment(narrationText,supplied.segments,duration);
  }
  let timingBasis=alignment?'verified_alignment':measured?'measured_audio_estimated_alignment':'estimated_text';
  if(!alignment)warnings.push(measured?'Audio duration is measured; spoken boundaries are estimated and require alignment review.':'No actual narration audio: all timing is a provisional text estimate.');
  warnings.push('Shot directions are local editorial proposals. Personally review meaning, staging, reference requirements and timing before production.');
  const units=[];
  const pauseThreshold=finite(options.pauseThreshold)&&options.pauseThreshold>=0?options.pauseThreshold:0.4;
  const pauseOffsets=alignment?alignment.segments.filter((segment,index)=>index&&segment.start-alignment.segments[index-1].end>=pauseThreshold).map(segment=>segment.sourceStart):[];
  for(const parent of parents) {
    if(!parent.text){warnings.push(`Scene ${parent.scene.id} has no spoken text and needs narration review.`);continue;}
    for(const unit of visualUnits(parent.text)) {
      const start=parent.start+unit.start,end=parent.start+unit.end,cuts=[start,...pauseOffsets.filter(offset=>offset>start&&offset<end),end];
      for(let index=0;index<cuts.length-1;index++) {
        const part=trimRange(narrationText,cuts[index],cuts[index+1]);if(part)units.push({...part,parentSceneId:parent.scene.id,scene:parent.scene,parentPosition:parent.position});
      }
    }
  }
  const shots=[];
  if(alignment) {
    let previousEnd=0;
    for(const [index,unit] of units.entries()) {
      const cut=alignmentCut(alignment.segments,unit.start),following=alignmentCut(alignment.segments,units[index+1]?.start??narrationText.length);
      let start=cut.right;const end=following.left;
      if(start-previousEnd>=pauseThreshold&&start>previousEnd+0.000001)shots.push(pauseShot(unit,previousEnd,start,shots.length===0));
      else if(start>previousEnd)start=previousEnd; // Keep the image present through a short, known inter-word/sentence gap.
      if(end<=start)failure('The imported alignment cannot assign a positive duration to this visual beat; supply more precise reviewed timestamps.');
      const confidence=cut.exact&&following.exact?'verified_alignment':'estimated_within_alignment';
      if(confidence!=='verified_alignment')timingBasis='mixed_alignment_estimate';
      shots.push({...shotDirection(unit.scene,unit.text,index),parentSceneId:unit.parentSceneId,parentPosition:unit.parentPosition,spokenText:unit.text,sourceStart:unit.start,sourceEnd:unit.end,narrationStart:round(start),narrationEnd:round(end),duration:round(end-start),timingConfidence:confidence,isPause:false,requiresNewImage:true,reason:'A distinct spoken meaning or physical-action boundary',storyboardReviewRequired:true});
      previousEnd=end;
    }
    if(duration-previousEnd>=pauseThreshold&&duration>previousEnd+0.000001)shots.push(pauseShot(units.at(-1),previousEnd,duration,false));
    else if(duration>previousEnd){const last=shots.at(-1);last.narrationEnd=round(duration);last.duration=round(duration-last.narrationStart);}
    if(timingBasis==='mixed_alignment_estimate')warnings.push('Some visual cuts fall inside a supplied alignment segment. Their times are estimated, not verified; supply word/cut timestamps or personally reconcile them before final rendering.');
  } else {
    const weights=units.map(unit=>normalized(unit.text).split(' ').length),total=weights.reduce((sum,value)=>sum+value,0);let cursor=0;
    for(const [index,unit] of units.entries()) {
      const end=index===units.length-1?duration:cursor+weights[index]/total*duration;
      shots.push({...shotDirection(unit.scene,unit.text,index),parentSceneId:unit.parentSceneId,parentPosition:unit.parentPosition,spokenText:unit.text,sourceStart:unit.start,sourceEnd:unit.end,narrationStart:round(cursor),narrationEnd:round(end),duration:round(end-cursor),timingConfidence:'estimated',isPause:false,requiresNewImage:true,reason:'A distinct spoken meaning or physical-action boundary',storyboardReviewRequired:true});cursor=end;
    }
  }
  shots.forEach((shot,index)=>{shot.position=index;if(shot.isPause){shot.holdPrevious=index>0;shot.holdNext=index===0;}});
  const complete=normalized(shots.filter(shot=>!shot.isPause).map(shot=>shot.spokenText).join(' '))===normalized(narrationText);
  if(!complete)failure('Shot extraction could not preserve all approved narration; no partial plan was produced.');
  return {version:1,shots,narrationText,timingBasis,duration:round(duration),alignmentMethod:alignment?supplied.method:null,warnings,coverage:{complete:true,spokenSegments:units.length,logicalScenes:scenes.length,plannedImages:shots.filter(shot=>shot.requiresNewImage).length,pauseHolds:shots.filter(shot=>shot.isPause).length,textSha256:crypto.createHash('sha256').update(normalized(narrationText)).digest('hex')}};
}

function pauseShot(unit,start,end,opening) {
  return {...shotDirection(unit.scene,'Keep the established physical composition during the verified narration pause.',0),prompt:'TIMELINE HOLD ONLY: do not generate another image. Explicitly bind the exact approved adjacent image and review the purpose of this narration pause.',parentSceneId:unit.parentSceneId,parentPosition:unit.parentPosition,spokenText:'',sourceStart:unit.start,sourceEnd:unit.start,narrationStart:round(start),narrationEnd:round(end),duration:round(end-start),timingConfidence:'verified_alignment',isPause:true,requiresNewImage:false,holdPrevious:!opening,holdNext:opening,reason:'Verified narration silence: hold an explicitly reviewed adjacent image rather than generate a duplicate.',storyboardReviewRequired:true,shotType:'pause_hold'};
}

/** A timing-only proposal: never remove an existing ID, image, approval or review record. */
function reconcileShotTiming(existingShots,options={}) {
  if(!Array.isArray(existingShots)||!existingShots.length)failure('Existing shots are required for safe reconciliation.');
  const speech=existingShots.filter(shot=>!shot.isPause),text=speech.map(shot=>String(shot.spokenText||'')).join('\n\n');
  const duration=options.duration;
  if(!finite(duration)||duration<=0)failure('Measure the replacement narration duration before reconciling.');
  let alignment=null;
  if(options.alignment) {
    if(options.alignment.verified!==true||!options.alignment.method)failure('Reconciliation requires explicitly verified alignment.');
    alignment=validateAlignment(text,options.alignment.segments,duration);
  }
  if(existingShots.some(shot=>!finite(Number(shot.duration))||Number(shot.duration)<=0))failure('Every existing shot needs a finite positive duration before reconciliation.');
  const total=existingShots.reduce((sum,shot)=>sum+Number(shot.duration),0);
  if(!Number.isFinite(total)||total<=0)failure('The existing timeline has invalid durations.');
  let oldCursor=0,sourceCursor=0;
  const shots=existingShots.map(shot=>{
    let start=oldCursor/total*duration,end=(oldCursor+Number(shot.duration||0))/total*duration,confidence='estimated';oldCursor+=Number(shot.duration||0);
    if(alignment&&!shot.isPause) {
      const spoken=String(shot.spokenText||''),sourceStart=sourceCursor;sourceCursor+=spoken.length;
      const left=alignmentCut(alignment.segments,sourceStart),right=alignmentCut(alignment.segments,sourceCursor);
      start=left.right;end=right.left;confidence=left.exact&&right.exact?'verified_alignment':'estimated_within_alignment';sourceCursor+=2;
    }
    return {...shot,narrationStart:round(start),narrationEnd:round(end),duration:round(end-start),timingConfidence:confidence,timingReviewRequired:true};
  });
  const warnings=['This is a timing-only proposal. Existing artwork and approvals were retained; accept revised boundaries only after checking actual audio coverage.'];
  if(alignment) {
    const speaking=shots.map((shot,index)=>({shot,index})).filter(item=>!item.shot.isPause);
    const fitPause=(from,to,start,end)=>{
      const pauses=shots.slice(from,to).filter(shot=>shot.isPause);
      if(pauses.length) {
        if(end<=start)failure('The new narration has no room for an existing pause shot. Preserve it and reconcile that hold manually.');
        const weight=pauses.reduce((sum,shot)=>sum+Number(shot.duration||0),0);let cursor=start;
        for(const [index,shot] of pauses.entries()) {
          const finish=index===pauses.length-1?end:cursor+Number(shot.duration||0)/weight*(end-start);
          Object.assign(shot,{narrationStart:round(cursor),narrationEnd:round(finish),duration:round(finish-cursor),timingConfidence:pauses.length===1?'verified_alignment':'estimated_within_alignment'});cursor=finish;
        }
      } else if(end>start+0.000001) {
        const adjacent=from>0?shots[from-1]:shots[to];
        if(!adjacent)failure('An aligned pause has no existing adjacent image requirement.');
        if(from>0)adjacent.narrationEnd=round(end);else adjacent.narrationStart=round(start);
        adjacent.duration=round(adjacent.narrationEnd-adjacent.narrationStart);
        adjacent.timingReviewNote='The changed narration includes a pause covered by this existing image; review the hold explicitly.';
        warnings.push(adjacent.timingReviewNote);
      }
    };
    for(const [index,item] of speaking.entries()) {
      const previous=speaking[index-1];
      fitPause(previous?previous.index+1:0,item.index,previous?previous.shot.narrationEnd:0,item.shot.narrationStart);
    }
    const final=speaking.at(-1);if(final)fitPause(final.index+1,shots.length,final.shot.narrationEnd,duration);
    for(const [index,shot] of shots.entries()) {
      if(shot.duration<=0||index&&Math.abs(shot.narrationStart-shots[index-1].narrationEnd)>0.00001)failure('The existing image associations need manual timing reconciliation; no overlapping or blank timeline was accepted.');
    }
  }
  return {shots,requiresCreatorReview:true,preservedShotIds:true,preservedArtwork:true,timingBasis:alignment&&shots.every(shot=>shot.timingConfidence==='verified_alignment')?'verified_alignment':alignment?'mixed_alignment_estimate':'measured_audio_estimated_alignment',warnings};
}

module.exports={buildShotPlan,validateAlignment,reconcileShotTiming,visualUnits,normalized};
