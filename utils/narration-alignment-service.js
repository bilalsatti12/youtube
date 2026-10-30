// Offline acoustic timing proposals. No microphone, provider API, model download or word-count timing.
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {runFFmpeg,getMediaDuration}=require('./ffmpeg');
const {visualUnits,normalized}=require('./narration-shot-planner');
const execute=promisify(execFile);
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const textHash=text=>sha(normalized(text));
const METHOD='windows_sapi_constrained_recognition_v1';
const MIN_CONFIDENCE=0.70;
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const tokenize=text=>Array.from(String(text).matchAll(/[\p{L}\p{N}]+(?:['’\-‐‑][\p{L}\p{N}]+)*/gu),match=>({text:match[0],key:match[0].toLowerCase().replace(/’/g,"'").replace(/[‐‑]/g,'-'),sourceStart:match.index,sourceEnd:match.index+match[0].length}));

function makeSegments(text){return visualUnits(text).map(unit=>({id:`phrase_${sha(`${unit.start}:${unit.end}:${unit.text}`).slice(0,24)}`,text:unit.text,sourceStart:unit.start,sourceEnd:unit.end}));}
function unassigned(segments,reason){return segments.map(s=>({...s,start:null,end:null,confidence:null,needsReview:true,reviewed:false,reason}));}

function anchorRecognizedPhrases(text,phrases){
  const source=tokenize(text),output=[],starts=new Map();let cursor=0;
  for(const [index,word]of source.entries()){if(!starts.has(word.key))starts.set(word.key,[]);starts.get(word.key).push(index);}
  for(const phrase of phrases||[]){
    const tokens=tokenize(phrase.phraseText||''),words=phrase.words||[],candidates=[];
    if(!tokens.length||words.length!==tokens.length||words.some((word,index)=>tokenize(word.text).length!==1||tokenize(word.text)[0].key!==tokens[index].key))continue;
    for(const at of starts.get(tokens[0].key)||[])if(at>=cursor&&at+tokens.length<=source.length&&tokens.every((token,index)=>token.key===source[at+index].key))candidates.push(at);
    if(!candidates.length)continue;
    const start=candidates[0];cursor=start+tokens.length;
    for(const [index,word]of words.entries())output.push({...word,sourceStart:source[start+index].sourceStart,sourceEnd:source[start+index].sourceEnd,anchorVerified:true,anchorAmbiguous:candidates.length>1});
  }
  return output;
}

/** Map only recognized actual word fragments; missing words never receive interpolated timestamps. */
function mapRecognizedWords(text,segments,words,duration){
  const source=tokenize(text),recognized=Array.isArray(words)?words:[],mapped=new Map(),positions=new Map(source.map((word,index)=>[word.sourceStart,index]));let cursor=0,lastEnd=0;
  const valid=[];
  for(const word of recognized){
    const tokens=tokenize(word?.text||'');
    if(tokens.length!==1||!finite(word.start)||!finite(word.end)||word.start<0||word.end<=word.start||word.start<lastEnd-0.000001||word.end>duration+0.000001)continue;
    valid.push({...word,key:tokens[0].key});lastEnd=word.end;
  }
  const exact=valid.length===source.length&&valid.every((word,index)=>word.key===source[index].key);
  for(const word of valid){
    let at=word.anchorVerified===true?positions.get(word.sourceStart):cursor;
    if(word.anchorVerified===true){if(at===undefined||at<cursor||source[at].key!==word.key||source[at].sourceEnd!==word.sourceEnd)continue;}
    else while(at<source.length&&source[at].key!==word.key)at++;
    if(at===source.length)continue;
    mapped.set(at,{...word,sourceStart:source[at].sourceStart,sourceEnd:source[at].sourceEnd});cursor=at+1;
  }
  const output=segments.map(segment=>{
    let low=0,high=source.length;while(low<high){const middle=(low+high)>>1;if(source[middle].sourceStart<segment.sourceStart)low=middle+1;else high=middle;}
    const indexes=[];for(let at=low;at<source.length&&source[at].sourceEnd<=segment.sourceEnd;at++)indexes.push(at);
    const complete=indexes.length>0&&indexes.every(index=>mapped.has(index));
    const matching=complete?indexes.map(index=>mapped.get(index)):[];
    const confidence=complete&&matching.every(word=>finite(word.confidence))?Math.min(...matching.map(word=>word.confidence)):null;
    const safeMatch=complete&&(exact||matching.every(word=>word.anchorVerified===true&&!word.anchorAmbiguous));
    return {...segment,start:complete?matching[0].start:null,end:complete?matching.at(-1).end:null,confidence,needsReview:!safeMatch||confidence===null||confidence<MIN_CONFIDENCE,reviewed:false,
      reason:!complete?'Some exact spoken words were not recognized; mark this phrase while listening.':!safeMatch?'Recognition omitted or changed script words; check this acoustic match in context.':confidence===null||confidence<MIN_CONFIDENCE?'Low recognizer confidence; listen and confirm or correct this boundary.':null};
  });
  return {segments:output,words:Array.from(mapped.values()).map(({key:_key,...word})=>word),coverage:{complete:exact,matchedWords:mapped.size,totalWords:source.length},warnings:exact?[]:['Recognized audio does not exactly cover the approved script. No missing word was assigned an estimated time.']};
}

async function pcmDuration(filename){
  const handle=await fs.open(filename,'r');
  try{
    const header=Buffer.alloc(65536),{bytesRead}=await handle.read(header,0,header.length,0);
    if(header.toString('ascii',0,4)!=='RIFF'||header.toString('ascii',8,12)!=='WAVE')throw Error('Decoded PCM WAV header unavailable');
    let offset=12,rate=0,block=0;
    while(offset+8<=bytesRead){const kind=header.toString('ascii',offset,offset+4),length=header.readUInt32LE(offset+4);if(kind==='fmt '){rate=header.readUInt32LE(offset+12);block=header.readUInt16LE(offset+20);}if(kind==='data'&&rate&&block)return length/block/rate;offset+=8+length+(length%2);}
    throw Error('Decoded PCM sample count unavailable');
  }finally{await handle.close();}
}
async function removeControlledWork(work,root){
  const cleanup=await fs.realpath(work);
  if(!cleanup.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw Error('Refused alignment cleanup outside the controlled media root.');
  await fs.rm(cleanup,{recursive:true,force:true});
}

class NarrationAlignmentService {
  constructor(options={}){this.dataRoot=options.dataRoot||path.resolve(__dirname,'../data');this.decode=options.runFFmpeg||runFFmpeg;this.duration=options.getMediaDuration||getMediaDuration;this.recognizer=options.runRecognizer;this.probe=options.capabilities;this.cachedCapabilities=null;}
  async executable(){
    if(process.platform!=='win32')throw Error('The inspected local Windows speech recognizer is unavailable on this operating system. Use the audio playback boundary review.');
    const directory=path.resolve(__dirname,'../temp/narration-alignment-tools');await fs.mkdir(directory,{recursive:true});
    const source=path.resolve(__dirname,'../scripts/narration/WindowsSpeechAlign.cs'),identity=sha(await fs.readFile(source));
    const binary=path.join(directory,`WindowsSpeechAlign-${identity}.exe`);
    try{await fs.access(binary);return binary;}catch{ /* Compile owned source with the installed .NET compiler; never change execution policy. */ }
    const framework=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319');
    const speech=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','assembly','GAC_MSIL','System.Speech','v4.0_4.0.0.0__31bf3856ad364e35','System.Speech.dll');
    await execute(path.join(framework,'csc.exe'),['/nologo','/target:exe',`/out:${binary}`,`/r:${speech}`,'/r:System.Web.Extensions.dll',source],{windowsHide:true,timeout:30000,maxBuffer:2*1024*1024});
    return binary;
  }
  async capabilities(){
    if(this.probe)return this.probe();
    if(this.cachedCapabilities)return this.cachedCapabilities;
    try{const binary=await this.executable(),{stdout}=await execute(binary,['--capabilities'],{windowsHide:true,timeout:15000,maxBuffer:1024*1024}),result=JSON.parse(stdout.replace(/^\uFEFF/,''));
      this.cachedCapabilities={available:result.available===true,automaticAvailable:result.available===true,method:METHOD,localOnly:true,downloadBytes:0,engine:result.engines?.find(e=>e.culture==='en-US')?.id||null,blocker:result.available?null:'No installed en-US Windows speech recognizer. Use playback boundary review.'};
    }catch(error){this.cachedCapabilities={available:false,automaticAvailable:false,localOnly:true,downloadBytes:0,blocker:`Local speech alignment unavailable (${error.code||'engine startup'}). Use playback boundary review; no software or model was downloaded.`};}
    return this.cachedCapabilities;
  }
  async runRecognition(input){
    if(this.recognizer)return this.recognizer(input);
    const manifest=path.join(path.dirname(input.wavPath),'recognizer-input.json'),deadline=Math.ceil(Math.max(60,input.duration*3));
    // Recognition follows spoken sentences; image cuts can occur inside those sentences
    // and are later placed using the actual recognized word fragments.
    const phrases=Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(input.text),s=>({id:`sentence_${s.index}`,text:s.segment.trim()})).filter(s=>s.text);
    await fs.writeFile(manifest,JSON.stringify({audioPath:input.wavPath,allowedAudioRoot:path.dirname(input.wavPath),culture:'en-US',phrases,deadlineSeconds:Math.min(3600,deadline)}),{flag:'wx'});
    const binary=await this.executable(),{stdout}=await execute(binary,['--input',manifest],{windowsHide:true,timeout:(Math.min(3600,deadline)+10)*1000,maxBuffer:32*1024*1024});
    const result=JSON.parse(stdout.replace(/^\uFEFF/,''));
    return {...result,words:result.words||anchorRecognizedPhrases(input.text,result.results)};
  }
  async align({audio,text,segments=makeSegments(text)}){
    if(!normalized(text)||!segments.length)throw Object.assign(Error('Approved spoken text is required before automatic alignment.'),{status:409});
    const root=await fs.realpath(this.dataRoot),filename=await fs.realpath(audio.path);
    if(!filename.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw Object.assign(Error('Narration is outside the controlled media root.'),{status:403});
    const original=await fs.readFile(filename);if(sha(original)!==audio.sha256)throw Object.assign(Error('Narration hash changed; refresh the exact audio identity before alignment.'),{status:409});
    const work=await fs.mkdtemp(path.join(root,'alignment-work-'));
    try{
      const wavPath=path.join(work,'decoded.wav');
      await this.decode(['-y','-v','error','-xerror','-i',filename,'-map','0:a:0','-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',wavPath]);
      const duration=await pcmDuration(wavPath);if(!finite(duration)||duration<=0)throw Error('Actual narration has no decoded PCM samples.');
      const capability=await this.capabilities(),base={audioSha256:audio.sha256,sourceTextSha256:textHash(text),method:METHOD,automaticAvailable:capability.available===true||capability.automaticAvailable===true,measurement:{actualAudio:true,decodedDuration:duration,method:'decoded_pcm_sample_count',sampleRate:16000},engine:capability.engine||null};
      if(!base.automaticAvailable)return {...base,status:'unavailable',blocker:capability.blocker||capability.reason||'Local speech recognizer unavailable.',words:[],segments:unassigned(segments,'Listen to the actual narration and mark this phrase boundary.'),coverage:{complete:false,matchedWords:0,totalWords:tokenize(text).length}};
      let recognized;try{recognized=await this.runRecognition({wavPath,text,segments,duration});}catch(error){return {...base,status:'unavailable',automaticAvailable:false,blocker:`Local recognizer did not complete (${error.code||'recognition error'}). Existing artwork and timing were preserved. Use playback boundary review.`,segments:unassigned(segments,'Recognition unavailable; mark while listening.'),words:[],coverage:{complete:false,matchedWords:0,totalWords:tokenize(text).length}};}
      const mapped=mapRecognizedWords(text,segments,recognized.words,duration);
      const incomplete=recognized.timedOut||recognized.errors?.length||recognized.completed===false||recognized.inputStreamEnded===false;
      const rejected=(recognized.rejected||[]).map(item=>({start:finite(item.start)?item.start:null,end:finite(item.end)?item.end:null,reason:'Speech was not matched to the approved script; check coverage while listening.'}));
      if(incomplete)for(const segment of mapped.segments){segment.needsReview=true;segment.reason='Recognition did not complete cleanly; check this actual audio boundary before accepting.';}
      for(const interval of rejected){
        let affected=[];
        if(interval.start!==null&&interval.end!==null&&interval.end>interval.start){
          affected=mapped.segments.filter(s=>finite(s.start)&&finite(s.end)&&s.start<interval.end&&s.end>interval.start);
          if(!affected.length){const before=mapped.segments.findLastIndex(s=>finite(s.end)&&s.end<=interval.start),after=mapped.segments.findIndex(s=>finite(s.start)&&s.start>=interval.end);affected=mapped.segments.slice(Math.max(0,before),after<0?mapped.segments.length:after+1);}
        }
        if(!affected.length)affected=mapped.segments;
        for(const segment of affected){segment.needsReview=true;segment.reason=interval.reason;}
      }
      if(sha(await fs.readFile(filename))!==audio.sha256)throw Object.assign(Error('Narration changed during recognition; proposal discarded.'),{status:409});
      return {...base,...mapped,status:'review_required',engine:recognized.engineId||recognized.engine||base.engine,blocker:recognized.timedOut?'Local recognition reached its technical deadline; unmatched phrases need review.':recognized.errors?.length?'The recognizer reported an acoustic processing error; review flagged phrases.':recognized.completed===false||recognized.inputStreamEnded===false?'The recognizer stopped before the audio ended. Unmatched phrases require playback review.':rejected.length?'Some speech was not matched to the approved script. Review the flagged context and verify that the script covers the complete recording.':null,recognition:{completed:recognized.completed!==false,inputStreamEnded:recognized.inputStreamEnded!==false,rejectedCount:rejected.length,rejected,audioPositionSource:recognized.audioPositionSource||'recognizer_word_audio_offsets'},confidenceMeaning:'Recognizer-relative score, not a calibrated probability or creator approval.'};
    }finally{await removeControlledWork(work,root);}
  }
}
module.exports={NarrationAlignmentService,mapRecognizedWords,anchorRecognizedPhrases,makeSegments,MIN_CONFIDENCE,textHash,METHOD,pcmDuration};
