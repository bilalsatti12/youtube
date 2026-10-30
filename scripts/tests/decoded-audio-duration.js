// Disposable local codec fixtures only; no speech provider, models or creator data.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {runFFmpeg,getMediaDuration,getDecodedAudioDuration}=require('../../utils/ffmpeg');
const {ManualShotRenderer}=require('../../utils/manual-shot-renderer');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

function wavSampleClock(bytes){
  assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');
  let sampleRate=0,block=0;
  for(let at=12;at+8<=bytes.length;){
    const kind=bytes.toString('ascii',at,at+4),size=bytes.readUInt32LE(at+4);
    if(kind==='fmt '){sampleRate=bytes.readUInt32LE(at+12);block=bytes.readUInt16LE(at+20);}
    if(kind==='data'){assert.ok(sampleRate>0&&block>0);return {sampleCount:size/block,sampleRate,decodedDuration:size/block/sampleRate};}
    at+=8+size+size%2;
  }
  throw Error('Actual decoded WAV has no sample data');
}

async function decodedAudioDurationTests(){
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'mind-decode-pcm-clock-'));
  assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));
  const checks=[];
  try{
    const source=path.join(directory,'DISPOSABLE-source.wav'),mp3=path.join(directory,'DISPOSABLE-encoded.mp3'),decoded=path.join(directory,'DISPOSABLE-decoded.wav');
    await runFFmpeg(['-y','-f','lavfi','-i','sine=frequency=330:sample_rate=16000:duration=1.313','-c:a','pcm_s16le',source]);
    await runFFmpeg(['-y','-i',source,'-c:a','libmp3lame',mp3]);
    await runFFmpeg(['-y','-i',mp3,'-map','0:a:0','-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',decoded]);
    const actual=wavSampleClock(await fs.readFile(decoded)),measurement=await getDecodedAudioDuration(mp3);
    assert.equal(measurement.method,'decoded_pcm_sample_count');assert.equal(measurement.sampleRate,actual.sampleRate);
    assert.equal(measurement.sampleCount,actual.sampleCount);assert.equal(measurement.decodedDuration,actual.decodedDuration);
    assert.equal(measurement.sampleFormat,'s16le');assert.equal(measurement.channels,1);
    checks.push('Streaming FFmpeg sample counts exactly match an independently decoded PCM WAV header for a real MP3 codec fixture.');
    const containerDuration=await getMediaDuration(mp3);
    assert.ok(Math.abs(containerDuration-measurement.decodedDuration)>0.03,'Fixture must expose real encoder padding/container duration difference');
    const narration={path:mp3,sha256:hash(await fs.readFile(mp3)),rightsConfirmed:true,duration:measurement.decodedDuration,durationMeasurement:measurement};
    const renderer=new ManualShotRenderer(null,{dataRoot:directory});
    await renderer.inspectInputs([],narration);
    await assert.rejects(renderer.inspectInputs([],{...narration,durationMeasurement:undefined}),/Stored narration duration differs/);
    await assert.rejects(renderer.inspectInputs([],{...narration,durationMeasurement:{...measurement,sampleCount:measurement.sampleCount+1}}),/sample clock changed/);
    checks.push('Aligned narration uses its actual decoded clock while legacy container-based imports keep their original guard; stale sample identity is refused.');
    const invalid=path.join(directory,'invalid.wav');await fs.writeFile(invalid,'Not audio');
    await assert.rejects(getDecodedAudioDuration(invalid));
    checks.push('Undecodable input cannot receive a fabricated sample count or fallback duration.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,providerCalls:0};
  }finally{await fs.rm(directory,{recursive:true,force:true});}
}
if(require.main===module)decodedAudioDurationTests().then(value=>console.log(JSON.stringify(value,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={decodedAudioDurationTests};
