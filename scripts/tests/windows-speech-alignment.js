// Real installed-engine integration, using disposable offline speech only.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {NarrationAlignmentService,makeSegments}=require('../../utils/narration-alignment-service');
const {runFFmpeg,getDecodedAudioDuration}=require('../../utils/ffmpeg');
const execute=promisify(execFile);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

async function compileOfflineNarrator(directory){
  const windows=process.env.WINDIR||'C:\\Windows';
  const compiler=path.join(windows,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const speech=path.join(windows,'Microsoft.NET','assembly','GAC_MSIL','System.Speech','v4.0_4.0.0.0__31bf3856ad364e35','System.Speech.dll');
  const source=path.resolve(__dirname,'helpers/OfflineNarrationFixture.cs'),binary=path.join(directory,'OfflineNarrationFixture.exe');
  await execute(compiler,['/nologo','/target:exe',`/out:${binary}`,`/r:${speech}`,'/r:System.Web.Extensions.dll',source],{windowsHide:true,timeout:30000,maxBuffer:2*1024*1024});
  return binary;
}

async function createOfflineNarrationFixture(directory,text){
  const binary=await compileOfflineNarrator(directory),textFile=path.join(directory,'DISPOSABLE-spoken-source.txt'),audioPath=path.join(directory,'DISPOSABLE-voice.wav');
  await fs.writeFile(textFile,text,{flag:'wx'});
  const {stdout}=await execute(binary,['--root',directory,'--text',textFile,'--output',audioPath],{windowsHide:true,timeout:120000,maxBuffer:2*1024*1024});
  const result=JSON.parse(stdout.replace(/^\uFEFF/,''));assert.equal(result.ok,true);assert.equal(result.fixtureOnly,true);
  return {path:audioPath,sha256:hash(await fs.readFile(audioPath)),rightsConfirmed:true,fixtureOnly:true};
}

async function windowsSpeechAlignmentTests(){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-speech-'));
  assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));
  const checks=[];
  try{
    const service=new NarrationAlignmentService({dataRoot:directory});
    const capability=await service.capabilities();
    if(!capability.available){
      assert.equal(capability.automaticAvailable,false);assert.ok(capability.blocker);assert.equal(capability.downloadBytes,0);
      return {passed:1,checks:['Unavailable local recognizer is reported honestly with a playback-review fallback and no download.'],skipped:['Actual Windows speech integration: '+capability.blocker],syntheticFixturesOnly:true,providerCalls:0};
    }
    assert.equal(process.platform,'win32');assert.equal(capability.localOnly,true);assert.equal(capability.downloadBytes,0);assert.ok(capability.engine);
    const binary=await compileOfflineNarrator(directory);
    const voice=JSON.parse((await execute(binary,['--capabilities'],{windowsHide:true,timeout:15000,maxBuffer:1024*1024})).stdout.replace(/^\uFEFF/,''));
    if(!voice.available)return {passed:1,checks:['Installed acoustic recognizer was verified without downloading a model.'],skipped:['Disposable integration narration: Microsoft David Desktop is not installed.'],syntheticFixturesOnly:true,providerCalls:0};
    const text='Aru inspects the loose stone joint. Then he drops the tool and frowns.';
    // Use the already compiled test-only narrator, with no production or provider calls.
    const textFile=path.join(directory,'DISPOSABLE-spoken-source.txt'),audioPath=path.join(directory,'DISPOSABLE-voice.wav');await fs.writeFile(textFile,text,{flag:'wx'});
    const made=JSON.parse((await execute(binary,['--root',directory,'--text',textFile,'--output',audioPath],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout.replace(/^\uFEFF/,''));assert.equal(made.fixtureOnly,true);assert.equal(made.ok,true);
    const audio={path:audioPath,sha256:hash(await fs.readFile(audioPath)),rightsConfirmed:true};
    const candidate=await service.align({audio,text});
    assert.equal(candidate.status,'review_required');assert.equal(candidate.coverage.complete,true);assert.equal(candidate.coverage.matchedWords,13);assert.equal(candidate.coverage.totalWords,13);
    assert.equal(candidate.measurement.method,'decoded_pcm_sample_count');assert.equal(candidate.measurement.actualAudio,true);assert.ok(candidate.measurement.decodedDuration>3);
    assert.equal(candidate.recognition.completed,true);assert.equal(candidate.recognition.inputStreamEnded,true);
    assert.equal(candidate.words.length,13);assert.ok(candidate.words.every(word=>Number.isFinite(word.start)&&word.end>word.start&&word.confidence>=0&&word.confidence<=1));
    assert.deepEqual(candidate.words.map(word=>text.slice(word.sourceStart,word.sourceEnd)),candidate.words.map(word=>word.text.replace(/[.!?,;:]+$/g,'')));
    assert.equal(candidate.segments.length,makeSegments(text).length);assert.ok(candidate.segments.length>2,'Distinct action cuts inside a sentence must remain possible');
    assert.ok(candidate.segments.every(segment=>segment.reviewed===false));assert.equal(candidate.alignmentVerified,undefined);
    checks.push('An ordinary compiled installed-engine adapter recognizes all 13 exact words from real disposable spoken audio, returns actual word-fragment positions and keeps creator review pending.');
    const shiftedPath=path.join(directory,'DISPOSABLE-shifted.wav');
    await runFFmpeg(['-y','-i',audioPath,'-af','adelay=1000:all=1','-ac','1','-ar','16000','-c:a','pcm_s16le',shiftedPath]);
    const shiftedAudio={path:shiftedPath,sha256:hash(await fs.readFile(shiftedPath)),rightsConfirmed:true};
    const shifted=await service.align({audio:shiftedAudio,text});
    assert.equal(shifted.coverage.complete,true);assert.equal(shifted.words.length,candidate.words.length);assert.equal(shifted.sourceTextSha256,candidate.sourceTextSha256);assert.notEqual(shifted.audioSha256,candidate.audioSha256);
    const delta=shifted.words[0].start-candidate.words[0].start;
    assert.ok(Math.abs(delta-1)<0.1,`Actual leading silence must shift acoustic positions by approximately one second, observed ${delta}`);
    assert.ok(Math.abs(shifted.measurement.decodedDuration-candidate.measurement.decodedDuration-1)<0.01);
    const pcm=await getDecodedAudioDuration(shiftedPath);assert.equal(pcm.decodedDuration,shifted.measurement.decodedDuration);
    checks.push('Prepending one actual second of silence shifts recognition timestamps by one second while preserving the exact script and matching the independently counted PCM clock.');
    const wrong=await service.align({audio,text:'Purple elephants orbit Jupiter beyond the purple horizon.'});
    assert.equal(wrong.coverage.complete,false);assert.equal(wrong.words.length,0);
    assert.ok(wrong.segments.every(segment=>segment.start===null&&segment.end===null&&segment.needsReview===true));
    assert.equal(wrong.status,'review_required');
    checks.push('Unrelated speech and script do not become forced invented timestamps; missing acoustic matches stay unassigned and require playback review.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,providerCalls:0,actualInstalledRecognizer:true,evidence:{decodedDuration:candidate.measurement.decodedDuration,matchedWords:13,measuredLeadingSilenceShift:delta,visualSegments:candidate.segments.length}};
  }finally{await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module)windowsSpeechAlignmentTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={windowsSpeechAlignmentTests,compileOfflineNarrator,createOfflineNarrationFixture};
