const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const D=require('../extension/lib/diagnostic-export');
const jobId='flowpilot_215e330b-15bd-41d7-9369-45b59bf45e1d',nativeId=`studio_${jobId}`,otherId='studio_flowpilot_other';
const contractHash='a'.repeat(64),promptHash='b'.repeat(64),referenceHash='c'.repeat(64);
const timeout='Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.';
const generic='Inspect this job in the FlowPilot queue and connected Flow tab. No automatic generation retry is allowed.';
const filename=`mdus-${jobId}.png`;

function fixture(){
  const job={id:nativeId,title:'Aru r2 front revision',prompt:'Original frozen front prompt',status:'needs_review',mode:'Image',ratio:'16:9',outputs:1,model:'Nano Banana 2.1',createdAt:1000,submittedAt:2000,baseline:[{mediaId:'r1_original'},{mediaId:'r1_uploaded'}],results:[],error:timeout,studio:{jobId,pairId:'pair-should-not-leave',contractHash,promptSha256:promptHash,target:{kind:'character_reference',masterId:'character_r2',masterRevision:2,slot:'front'}}};
  const state={mode:'paused',runSubmissions:1,jobs:[job,{id:otherId,title:'Unrelated queue job',status:'needs_review',studio:{jobId:'flowpilot_other'}}],settings:{},logs:[{at:2100,level:'info',jobId:nativeId,message:`Submitted ${job.title}; monitoring the new result.`},{at:3000,level:'warn',jobId:nativeId,message:timeout},{at:3001,level:'warn',jobId:otherId,message:'Unrelated private warning'},{at:3002,level:'info',message:'Queue paused. An already-submitted generation or download can finish monitoring.'}]};
  const pending={id:jobId,contractHash,promptSha256:promptHash,target:job.studio.target,targetSnapshotHash:'d'.repeat(64),references:[{id:'revision_source_front',sha256:referenceHash,type:'image/jpeg',size:161122,url:'http://127.0.0.1/private'}],revisionSource:{masterId:'character_r1',masterRevision:1,slot:'front',sha256:referenceHash}};
  const record={extensionJobId:nativeId,contractHash,attemptedAt:1500,imported:false,blocked:false,lastError:generic};
  return {state,job,context:{pending,record,extensionVersion:'1.3.1'}};
}
function freeze(value){if(value&&typeof value==='object'){Object.freeze(value);Object.values(value).forEach(freeze);}return value;}

test('queue diagnostics preserve the exact existing Studio/native identities and native stop reason without changing saved state',()=>{
  const f=fixture(),before=JSON.stringify(f);freeze(f);
  const out=D.queue(f.state,f.context,4000);
  assert.equal(out.uiBuild,'exports-2026-10-29');assert.equal(out.diagnosticOnly,true);assert.equal(out.restorablePlan,false);
  assert.equal(out.scope.studioJobId,jobId);assert.equal(out.scope.nativeJobId,nativeId);assert.equal(out.scope.missingNativeJob,false);assert.equal(out.jobs.length,1);
  assert.equal(out.jobs[0].status,'needs_review');assert.equal(out.jobs[0].submittedAt,2000);assert.equal(out.jobs[0].error.message,timeout);
  assert.equal(out.jobs[0].error.code,'generation_monitor_timeout');assert.equal(out.record.lastError.code,'studio_generic_review');
  assert.equal(out.jobs[0].studio.contractHash,contractHash);assert.equal(out.jobs[0].promptSha256,promptHash);assert.equal(out.jobs[0].promptSha256Source,'declared_native_studio_marker');
  assert.equal(out.pending.references[0].sha256,referenceHash);assert.equal(out.jobs[0].baselineCount,2);assert.equal(out.jobs[0].resultCount,0);
  assert.equal(out.record.attemptedAt,1500);assert.equal(out.record.attemptState,'attempted');assert.equal(out.record.imported,false);assert.equal(JSON.stringify(f),before);
});

test('all free text and nested secrets stay local including short unlabeled secrets and forged known-message suffixes',()=>{
  const f=fixture(),canaries=['shortpassword','pairing-token-canary','cookie-canary','oauth-canary','signed-query-canary','private-path-canary','prompt-canary','model-canary','unknown-record-canary'];
  f.job.title=canaries[0];f.job.prompt=canaries[6];f.job.model=canaries[7];f.job.error=timeout+' '+canaries[0];
  f.state.settings={apiKey:canaries[0],token:canaries[1],authorization:'Bearer '+canaries[3],cookies:canaries[2]};
  f.state.connection={token:canaries[1]};f.state.headers={Authorization:canaries[3]};
  f.job.beforeSteps=[{op:'fill',value:canaries[0]}];f.job.afterSteps=[{secret:canaries[2]}];
  f.context.pending.authorization={headers:{cookie:canaries[2]},token:canaries[1]};f.context.pending.prompt=canaries[6];
  f.context.pending.references[0].label=canaries[0];f.context.pending.references[0].url='https://example.test/image?signature='+canaries[4];
  f.context.record.token=canaries[1];f.context.record.immutableContract=canaries[8];f.context.record.lastError='Authorization: Bearer '+canaries[3];
  f.state.nativeDownload={jobId:nativeId,url:'https://example.test/signed?token='+canaries[4],filename:'C:\\Users\\'+canaries[5]+'\\file.png'};
  f.state.logs=[{at:2200,level:'info',jobId:nativeId,message:`Submitted ${f.job.title}; monitoring the new result.`,headers:{cookie:canaries[2]}},{at:3000,level:'warn',jobId:nativeId,message:canaries[0]},{at:3001,level:'warn',message:canaries[2]}];
  const queue=D.queue(f.state,f.context,4000),activity=D.activity(f.state,f.context,4000),serialized=JSON.stringify([queue,activity]);
  for(const canary of canaries)assert.equal(serialized.includes(canary),false,canary);
  for(const forbidden of ['Authorization','Bearer','https://','C:\\Users','"beforeSteps":','"afterSteps":','"pairId":','"settings":'])assert.equal(serialized.includes(forbidden),false,forbidden);
  assert.equal(queue.jobs[0].error.redacted,true);assert.equal(queue.jobs[0].modelRedacted,true);assert.equal(activity.logs[0].event,'submitted');assert.equal(activity.logs[1].redacted,true);
});

test('activity uses exact native-job correlation and labels bounded static system events separately',()=>{
  const f=fixture();f.state.logs.push({at:500,level:'info',message:'Connected to your Flow project.'});
  const out=D.activity(f.state,f.context,4000);
  assert.equal(out.logs.length,2);assert.ok(out.logs.every(log=>log.jobId===nativeId));assert.equal(out.logs[0].event,'submitted');assert.equal(out.logs[1].message,timeout);
  assert.equal(out.systemLogs.length,1);assert.equal(out.systemLogs[0].jobCorrelated,false);assert.equal(out.unrelatedLogsOmitted,2);
  f.state.logs=Array.from({length:250},(_,i)=>({at:2000+i,level:'warn',jobId:nativeId,message:timeout}));
  const bounded=D.activity(f.state,f.context,4000);assert.equal(bounded.logs.length,200);assert.equal(bounded.logsTruncated,true);
});

test('receipt metadata exposes only exact job-bound basenames and numeric download identity',()=>{
  const f=fixture();f.job.results=[{mediaId:'new_result_media',label:'shortpassword',type:'Image',downloadId:17,downloadState:'complete',savedFilename:'C:\\Users\\private-person\\Downloads\\'+filename,expectedFilename:'FlowPilot/'+filename,filenameVerification:'exact',src:'https://example.test/?token=secret'}];
  f.context.record.receipt={downloadId:17,filename:filename.replace('.png',' (2).jpg'),size:123456,url:'https://example.test/signed'};
  const out=D.queue(f.state,f.context,4000),result=out.jobs[0].results[0];
  assert.equal(result.savedFilename,filename);assert.equal(result.expectedFilename,filename);assert.equal(result.downloadId,17);assert.equal(result.downloadState,'complete');assert.equal(result.filenameVerification,'exact');assert.equal(out.record.receipt.filename,filename.replace('.png',' (2).jpg'));
  assert.equal(JSON.stringify(out).includes('private-person'),false);assert.equal(JSON.stringify(out).includes('shortpassword'),false);
  f.job.results[0].savedFilename='private-secret.png';f.context.record.receipt.filename=filename+'?token=signed-query';
  const redacted=D.queue(f.state,f.context,4000);assert.equal(redacted.jobs[0].results[0].savedFilename,null);assert.equal(redacted.jobs[0].results[0].filenameRedacted,true);assert.equal(redacted.record.receipt.filename,null);assert.equal(redacted.record.receipt.filenameRedacted,true);
});

test('missing requested native queue identity never falls back to unrelated jobs or unrelated record receipt',()=>{
  const f=fixture();f.state.jobs=f.state.jobs.filter(job=>job.id!==nativeId);f.context.record.extensionJobId=otherId;
  const out=D.queue(f.state,f.context,4000);assert.equal(out.jobs.length,0);assert.equal(out.scope.missingNativeJob,true);assert.equal(out.scope.nativeJobId,null);assert.equal(out.scope.expectedNativeJobId,nativeId);assert.equal(out.record,null);
  assert.deepEqual(D.activity(f.state,f.context,4000).logs,[]);
});

test('diagnostic export distinguishes missing attempt history from an explicitly unused record and never verifies a cached receipt',()=>{
  const f=fixture();delete f.context.record.attemptedAt;delete f.context.record.imported;
  let out=D.queue(f.state,f.context,4000);assert.equal(out.record.attemptState,'missing_or_invalid');assert.equal(out.record.imported,null);
  f.context.record.attemptedAt=null;out=D.queue(f.state,f.context,4000);assert.equal(out.record.attemptState,'never_attempted');
  assert.equal(out.record.receiptSource,'saved_studio_job_record_not_revalidated_by_export');assert.equal(out.providerAcceptance,'not_established_by_this_export');
});

test('default scope uses one unresolved Studio job and refuses ambiguous Studio selections',()=>{
  const f=fixture();let out=D.queue(f.state,{},4000);assert.equal(out.scope.ambiguous,true);assert.equal(out.jobs.length,0);
  f.state.jobs.pop();out=D.queue(f.state,{},4000);assert.equal(out.scope.studioJobId,jobId);assert.equal(out.jobs.length,1);
  const generic=D.queue({jobs:[{id:'plain_queue_job',status:'pending',title:'secret',prompt:'secret',results:[]}],logs:[],mode:'idle'},{preview:true,extensionVersion:'Bearer secret',extensionId:'secret'},4000);
  assert.equal(generic.scope.kind,'queue');assert.equal(generic.source,'offline_ui_preview');assert.equal(generic.preview,true);assert.equal(generic.extensionVersion,null);assert.equal(generic.extensionId,null);assert.equal(JSON.stringify(generic).includes('secret'),false);
  const installed=D.queue(f.state,{extensionId:'a'.repeat(32)},4000);assert.equal(installed.extensionId,'a'.repeat(32));assert.equal(installed.preview,false);
});

test('browser module loads without Chrome, network, storage or queue mutation dependencies',()=>{
  const script=fs.readFileSync(path.join(__dirname,'../extension/lib/diagnostic-export.js'),'utf8');
  const context=vm.createContext({});vm.runInContext(script,context,{filename:'diagnostic-export.js'});
  assert.equal(context.FlowDiagnosticExport.UI_BUILD,D.UI_BUILD);assert.equal(context.FlowDiagnosticExport.queue({jobs:[],logs:[]},{},4000).jobs.length,0);
});

test('status diagnostics preserve the native timeout, last stage and scoped timestamps without mutating the queue',()=>{
  const f=fixture(),before=JSON.stringify(f);freeze(f);
  const out=D.nativeDiagnostic(f.state,{...f.context,verifiedReceipt:null},4000);
  assert.equal(out.studioJobId,jobId);assert.equal(out.nativeJobId,nativeId);
  assert.equal(out.error.code,'generation_monitor_timeout');assert.equal(out.error.message,timeout);
  assert.equal(out.stage,'needs_review');assert.equal(out.lastKnownStage,'monitoring_completion');
  assert.equal(out.submittedAt,2000);assert.equal(out.lastEventAt,3000);assert.equal(out.completedAt,null);
  assert.equal(out.resultCount,0);assert.equal(out.nativeDownloadArmed,false);assert.equal(out.downloadStatus,'not_started');
  assert.equal(out.receiptAvailable,false);assert.equal(out.cachedReceiptPresent,false);assert.equal(out.submissionOutcome,'unconfirmed');
  assert.equal(JSON.stringify(f),before);
});

test('status diagnostic privacy canonicalizes known codes and never treats a cached receipt as verified',()=>{
  const f=fixture();f.context.record.receipt={downloadId:9,filename:'secret'};
  f.job.error='Cookie: private; Authorization: Bearer secret https://private.invalid/?sig=secret';
  const out=D.nativeDiagnostic(f.state,f.context,4000);
  assert.equal(out.error.redacted,true);assert.equal(out.receiptAvailable,null);assert.equal(out.cachedReceiptPresent,true);
  const forged=D.sanitizeNativeDiagnostic({...out,error:{present:true,code:'generation_monitor_timeout',message:'private',redacted:false},cookies:'private'});
  assert.equal(forged.error.message,timeout);assert.equal(JSON.stringify([out,forged]).includes('private'),false);
  assert.equal(D.sanitizeNativeDiagnostic({...out,studioJobId:'Bearer secret'}),null);
});

test('missing or ambiguous native records remain unknown and cannot replace a previous exact error',()=>{
  const f=fixture();f.context.record.nativeDiagnostic=D.nativeDiagnostic(f.state,f.context,4000);
  f.job.error=generic;
  assert.equal(D.nativeDiagnostic(f.state,f.context,5000).error.code,'generation_monitor_timeout');
  f.state.jobs=f.state.jobs.filter(job=>job.id!==nativeId);
  const missing=D.nativeDiagnostic(f.state,f.context,5000);assert.equal(missing.stage,'missing');assert.equal(missing.resultCount,null);assert.equal(missing.receiptAvailable,null);
  f.state.jobs.push({...f.job},{...f.job});assert.equal(D.nativeDiagnostic(f.state,f.context,5000),null);
  f.state.jobs=[{...f.job,studio:{...f.job.studio,contractHash:'f'.repeat(64)}}];assert.equal(D.nativeDiagnostic(f.state,f.context,5000),null);
});
