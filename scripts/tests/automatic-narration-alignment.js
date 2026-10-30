// Disposable audio/recognizer controls only. A mocked recognizer is not live speech-alignment evidence.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');

const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function pcmFixture(seconds=4){
  const rate=16000,samples=rate*seconds,bytes=Buffer.alloc(44+samples*2);
  bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(samples*2,40);
  for(let index=0;index<samples;index++)bytes.writeInt16LE(Math.round(Math.sin(index*2*Math.PI*220/rate)*2000),44+index*2);
  return bytes;
}
function phraseSegments(phrases){let cursor=0;return phrases.map((text,index)=>{const segment={id:`phrase_${index}`,text,sourceStart:cursor,sourceEnd:cursor+text.length};cursor+=text.length+1;return segment;});}

async function automaticNarrationAlignmentTests(){
  const {NarrationAlignmentService,mapRecognizedWords,MIN_CONFIDENCE,textHash}=require('../../utils/narration-alignment-service');
  const results=[],mark=value=>results.push(value);
  const phrases=['Aru inspects the joint.','Then he drops the tool.'],text=phrases.join(' '),segments=phraseSegments(phrases);
  const tokens=['aru','inspects','the','joint','then','he','drops','the','tool'];
  const starts=[0.2,0.5,0.9,1.03,1.8,2.03,2.25,2.9,3.05],ends=[0.46,0.83,1,1.45,2,2.2,2.85,3,3.8];
  const words=tokens.map((word,index)=>({text:word,start:starts[index],end:ends[index],confidence:0.97}));
  {
    const source=JSON.stringify({segments,words});
    const mapped=mapRecognizedWords(text,segments,words,4);
    assert.equal(mapped.coverage.complete,true);assert.equal(mapped.coverage.totalWords,9);assert.equal(mapped.coverage.matchedWords,9);
    assert.deepEqual(mapped.segments.map(s=>s.id),segments.map(s=>s.id));assert.deepEqual(mapped.segments.map(s=>s.text),phrases);
    assert.equal(mapped.segments[0].start,0.2);assert.equal(mapped.segments[0].end,1.45);assert.equal(mapped.segments[1].start,1.8);assert.equal(mapped.segments[1].end,3.8);
    assert.ok(mapped.segments.every(s=>s.needsReview===false&&s.reviewed!==true));
    assert.equal(JSON.stringify({segments,words}),source);
    assert.equal(textHash('  Aru\ninspects  the joint. '),textHash('Aru inspects the joint.'));
    const compoundText='A dead‑end changes.',compound=mapRecognizedWords(compoundText,phraseSegments([compoundText]),[
      {text:'a',start:0.1,end:0.2,confidence:0.95},{text:'dead-end',start:0.3,end:0.7,confidence:0.95},{text:'changes',start:0.8,end:1.2,confidence:0.95}
    ],2);
    assert.equal(compound.coverage.complete,true);assert.equal(compound.coverage.totalWords,3);assert.equal(compound.segments[0].start,0.1);assert.equal(compound.segments[0].end,1.2);
    mark('Exact spoken source fragments and stable IDs use nonuniform recognized-word audio offsets, preserving real pauses and display punctuation without word-count interpolation or automatic creator approval.');
  }
  {
    const missing=mapRecognizedWords(text,segments,words.filter((_,index)=>index!==1),4);
    assert.equal(missing.coverage.complete,false);assert.ok(missing.coverage.matchedWords<missing.coverage.totalWords);
    assert.equal(missing.segments[0].start,null);assert.equal(missing.segments[0].end,null);assert.equal(missing.segments[0].needsReview,true);
    const mismatched=mapRecognizedWords(text,segments,words.map((word,index)=>index===1?{...word,text:'forgets'}:word),4);
    assert.equal(mismatched.coverage.complete,false);assert.equal(mismatched.segments[0].needsReview,true);
    const low=mapRecognizedWords(text,segments,words.map((word,index)=>index===6?{...word,confidence:MIN_CONFIDENCE-0.1}:word),4);
    assert.equal(low.segments[1].needsReview,true);assert.ok(low.segments.every(s=>s.reviewed!==true));
    const outsideAudio=mapRecognizedWords(text,segments,words.map((word,index)=>index===8?{...word,end:5}:word),4);
    assert.equal(outsideAudio.coverage.complete,false);assert.equal(outsideAudio.segments[1].start,null);assert.equal(outsideAudio.segments[1].needsReview,true);
    const overlapping=mapRecognizedWords(text,segments,words.map((word,index)=>index===4?{...word,start:1.2}:word),4);
    assert.equal(overlapping.coverage.complete,false);assert.equal(overlapping.segments[1].end,null);
    mark('Missing/mismatched recognized words retain null uncertain boundaries; low acoustic confidence remains visible for correction instead of becoming invented measured alignment.');
  }
  {
    const many=Array.from({length:137},()=> 'Aru turns.');
    const source=many.join(' '),requirements=phraseSegments(many);
    const recognized=Array.from({length:274},(_,index)=>({text:index%2?'turns':'aru',start:index*0.5,end:index*0.5+0.2,confidence:0.95}));
    const mapped=mapRecognizedWords(source,requirements,recognized,137);
    assert.equal(mapped.segments.length,137);assert.equal(mapped.words.length,274);assert.equal(mapped.coverage.complete,true);
    assert.equal(mapped.segments.at(-1).id,'phrase_136');assert.equal(mapped.segments.at(-1).end,136.7);
    mark('All 137 phrase requirements and 274 recognized words survive in order without a 24/50/100 alignment or storyboard cap.');
  }
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-alignment-test-'));
  const resolved=path.resolve(directory);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));
  try{
    const buffer=pcmFixture(),filename=path.join(directory,'DISPOSABLE-tone-control.wav');await fs.writeFile(filename,buffer);
    const audio={path:filename,sha256:sha(buffer),duration:4,rightsConfirmed:true};
    let recognitions=0;
    const service=new NarrationAlignmentService({dataRoot:directory,capabilities:async()=>({available:true,automaticAvailable:true,engine:'DISPOSABLE_mock_engine'}),runRecognizer:async input=>{
      recognitions++;assert.equal(input.text,text);assert.ok(Math.abs(input.duration-4)<0.01);assert.ok((await fs.stat(input.wavPath)).size>44);
      return {words,engine:'DISPOSABLE_mock_engine'};
    }});
    const aligned=await service.align({audio,text,segments});
    assert.equal(recognitions,1);assert.equal(aligned.status,'review_required');assert.equal(aligned.method,'windows_sapi_constrained_recognition_v1');
    assert.equal(aligned.audioSha256,audio.sha256);assert.equal(aligned.sourceTextSha256,textHash(text));
    assert.equal(aligned.measurement.actualAudio,true);assert.ok(Math.abs(aligned.measurement.decodedDuration-4)<0.01);
    assert.equal(aligned.segments.length,2);assert.ok(aligned.segments.every(s=>s.reviewed!==true));
    assert.equal(sha(await fs.readFile(filename)),audio.sha256);
    for(const failure of [{timedOut:true},{completed:false},{inputStreamEnded:false},{errors:['DISPOSABLE processing failure']},{rejected:[{start:null,end:null}]}]){
      const uncertain=new NarrationAlignmentService({dataRoot:directory,capabilities:async()=>({available:true}),runRecognizer:async()=>({words,...failure})});
      const candidate=await uncertain.align({audio,text,segments});
      assert.equal(candidate.status,'review_required');assert.ok(candidate.segments.every(s=>s.needsReview));assert.ok(candidate.blocker);
      assert.ok(candidate.segments.every(s=>s.reviewed===false));
    }
    const extraSpeech=new NarrationAlignmentService({dataRoot:directory,capabilities:async()=>({available:true}),runRecognizer:async()=>({words,rejected:[{start:1.5,end:1.7}]})});
    const rejected=await extraSpeech.align({audio,text,segments});assert.equal(rejected.recognition.rejected.length,1);
    assert.equal(rejected.recognition.rejected[0].start,1.5);assert.ok(rejected.segments.every(s=>s.needsReview));assert.match(rejected.blocker,/speech was not matched/);
    mark('Real PCM bytes are decoded/measured before a clearly mocked recognizer control runs; automatic proposals bind actual audio/script hashes and remain separate from human timing/artwork approval.');
    await assert.rejects(service.align({audio:{...audio,sha256:'0'.repeat(64)},text,segments}),/hash|changed|identity/i);
    assert.equal(recognitions,1);
    const restricted=path.join(directory,'restricted');await fs.mkdir(restricted);
    const restrictedService=new NarrationAlignmentService({dataRoot:restricted,runRecognizer:async()=>{throw Error('Outside-root audio must never reach recognition');}});
    await assert.rejects(restrictedService.align({audio,text,segments}),/outside|root/i);
    const changing=new NarrationAlignmentService({dataRoot:directory,capabilities:async()=>({available:true}),runRecognizer:async()=>{await fs.appendFile(filename,'DISPOSABLE changed bytes');return {words};}});
    await assert.rejects(changing.align({audio,text,segments}),/changed during|discarded|hash/i);
    await fs.writeFile(filename,buffer);
    mark('Changed audio hashes, outside-root files and narration modified during recognition cannot inherit or retain an automatic timing proposal.');
    const unavailable=new NarrationAlignmentService({dataRoot:directory,capabilities:async()=>({available:false,automaticAvailable:false,blocker:'DISPOSABLE no local recognition engine',reason:'DISPOSABLE no local recognition engine'}),runRecognizer:async()=>{throw Error('An unavailable engine must not run');}});
    const draft=await unavailable.align({audio,text,segments});
    assert.equal(draft.status,'unavailable');assert.equal(draft.automaticAvailable,false);assert.ok(draft.blocker);
    assert.equal(draft.measurement.actualAudio,true);assert.ok(draft.segments.every(s=>s.start===null&&s.end===null&&s.needsReview===true));
    mark('An unavailable local recognizer reports a precise blocker and real measured duration while leaving all phrase boundaries unassigned for the playback-review fallback.');
    return {passed:results.length,checks:results,syntheticFixturesOnly:true,recognizerMocked:true,actualSpeechAlignmentVerified:false,providerCalls:0,canonicalRecordsChanged:false};
  }finally{await fs.rm(resolved,{recursive:true,force:true});}
}
if(require.main===module)automaticNarrationAlignmentTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={automaticNarrationAlignmentTests};
