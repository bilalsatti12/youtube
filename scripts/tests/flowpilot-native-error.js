// Disposable, offline ledger fixtures. No provider, browser or creator records are accessed.
const assert = require('node:assert/strict');
const { Database } = require('../../database/db');
const { FlowPilotService } = require('../../utils/flowpilot-service');

const timeoutReason='Generation monitoring timed out. Check Flow; the tool will not submit it again automatically.';
const genericReason='Inspect this job in the FlowPilot queue and connected Flow tab. No automatic generation retry is allowed.';
const id='flowpilot_offline_native_error',external=`studio_${id}`,at=1793278800000;
const target={kind:'character_reference',masterId:'offline_native_master',masterRevision:2,slot:'front'};
const diagnostic=()=>({version:1,studioJobId:id,nativeJobId:external,error:{present:true,code:'generation_monitor_timeout',message:timeoutReason,redacted:false},stage:'needs_review',lastKnownStage:'monitoring_completion',observedAt:at+1200000,submittedAt:at,completedAt:null,lastEventAt:at+1200000,resultCount:0,nativeDownloadArmed:false,downloadStatus:'not_started',receiptAvailable:false,cachedReceiptPresent:false,submissionOutcome:'unconfirmed'});

async function flowpilotNativeErrorTests() {
  const db=new Database(),checks=[];
  db.dbPath=':memory:';
  await db.initialize();
  const mark=text=>checks.push(text),pair={id:'offline_pair',origin:`chrome-extension://${'a'.repeat(32)}`,tokenHash:'b'.repeat(64),expiresAt:new Date(at+86400000).toISOString()};
  const contract={id,contractHash:'c'.repeat(64),target,downloadName:`mdus-${id}`,authorization:{generation:true,attemptHistory:[{reservedAt:at-1000}]},references:[{id:'offline_r1',sha256:'d'.repeat(64)}]};
  const identity={extensionJobId:external,contractHash:contract.contractHash,target};
  try {
    await db.setSetting('flowpilot_pairing',JSON.stringify(pair),'Disposable offline fixture');
    await db.executeQuery('INSERT INTO character_masters (id,revision,status,spec,assets,approval,created_at,updated_at) VALUES (?,2,\'proposed\',\'{}\',\'{}\',\'{}\',?,?)',[target.masterId,new Date(at).toISOString(),new Date(at).toISOString()]);
    await db.executeQuery('INSERT INTO flowpilot_jobs (id,target_kind,master_id,master_revision,reference_slot,state,prompt_hash,contract_hash,pair_id,contract,reference_files,extension_job_id,receipt,result,last_error,created_at,updated_at) VALUES (?,\'character_reference\',?,2,\'front\',\'needs_review\',?,?,?,?,\'[]\',?,\'{}\',\'{}\',?,?,?)',[id,target.masterId,'e'.repeat(64),contract.contractHash,pair.id,JSON.stringify(contract),external,genericReason,new Date(at).toISOString(),new Date(at).toISOString()]);
    const service=new FlowPilotService(db,{dataRoot:'unused-offline-fixture'},{clock:()=>at+1200000});
    const before=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);
    const updated=await service.updateStatus(pair,id,{...identity,status:'needs_review',error:genericReason,nativeDiagnostic:diagnostic()});
    assert.equal(updated.lastError,timeoutReason);
    assert.deepEqual(updated.nativeDiagnostic,diagnostic());
    const after=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);
    for(const key of Object.keys(before).filter(key=>!['native_diagnostic','last_error','updated_at'].includes(key)))assert.deepEqual(after[key],before[key],`${key} must remain unchanged`);
    assert.equal(updated.state,'needs_review');assert.deepEqual(updated.receipt,{});assert.deepEqual(updated.result,{});
    const observation=await service.updateStatus(pair,id,{...identity,status:'needs_review',nativeDiagnostic:{...diagnostic(),stage:'complete',lastKnownStage:'complete',resultCount:1,downloadStatus:'complete',receiptAvailable:true}});
    assert.equal(observation.state,'needs_review');assert.deepEqual(observation.receipt,{});assert.deepEqual(observation.result,{});
    await service.updateStatus(pair,id,{...identity,status:'needs_review',nativeDiagnostic:diagnostic()});
    mark('A same-state native timeout synchronization preserves every frozen identity/hash/attempt, receipt and result, and never marks completion.');

    const legacy=await service.updateStatus(pair,id,{...identity,status:'needs_review',error:genericReason});
    assert.equal(legacy.lastError,timeoutReason);assert.deepEqual(legacy.nativeDiagnostic,diagnostic());
    const generic={...diagnostic(),error:{present:true,code:'studio_generic_review',message:genericReason,redacted:false}};
    const refreshed=await service.updateStatus(pair,id,{...identity,status:'needs_review',nativeDiagnostic:generic});
    assert.equal(refreshed.nativeDiagnostic.error.code,'generation_monitor_timeout');assert.equal(refreshed.lastError,timeoutReason);
    mark('Legacy and generic refreshes cannot erase the previously preserved exact native error.');

    for(const wrong of [{studioJobId:'another_job'},{nativeJobId:'another_native_job'},{version:2},{stage:'https://private.invalid'},{lastKnownStage:'anything'},{submittedAt:'2026-10-29'},{resultCount:-1},{receiptAvailable:'true'},{submissionOutcome:'accepted'}]) {
      await assert.rejects(service.updateStatus(pair,id,{...identity,status:'needs_review',nativeDiagnostic:{...diagnostic(),...wrong}}),/native diagnostic|Native diagnostics/i);
    }
    assert.equal((await db.getRow('SELECT native_diagnostic FROM flowpilot_jobs WHERE id=?',[id])).native_diagnostic,after.native_diagnostic);
    mark('Mismatched jobs, unsupported stages, invalid types and invented provider acceptance are rejected without changing the ledger.');

    const unsafe={...diagnostic(),error:{present:true,code:'not_in_catalog',message:'Cookie: session=short; Authorization: Bearer secret https://private.invalid/?token=secret',redacted:false},cookies:'secret',authorization:'Bearer secret',signedUrl:'https://private.invalid/?token=secret'};
    // Test a fresh native error independently; preserving a prior known error must not mask sanitization assertions.
    await db.executeQuery('UPDATE flowpilot_jobs SET native_diagnostic=NULL WHERE id=?',[id]);
    const safe=await service.updateStatus(pair,id,{...identity,status:'needs_review',nativeDiagnostic:unsafe});
    assert.equal(safe.nativeDiagnostic.error.code,'unrecognized_native_error');assert.equal(safe.nativeDiagnostic.error.redacted,true);
    assert.equal(safe.nativeDiagnostic.error.message,'[redacted free text]');
    const publicText=JSON.stringify(safe),storedText=(await db.getRow('SELECT native_diagnostic,last_error FROM flowpilot_jobs WHERE id=?',[id]));
    assert.ok(!/Cookie|Authorization|Bearer|private\.invalid|short|signedUrl|secret/.test(publicText+JSON.stringify(storedText)));
    assert.ok(!Object.prototype.hasOwnProperty.call(safe.nativeDiagnostic,'cookies'));
    mark('Only the canonical error catalog and allowlisted metadata leave the native boundary; unknown free text and private fields are discarded.');

    await db.executeQuery("UPDATE flowpilot_jobs SET native_diagnostic='not json' WHERE id=?",[id]);
    assert.equal((await service.getJob(id)).nativeDiagnostic,null);
    await db.executeQuery('UPDATE flowpilot_jobs SET native_diagnostic=? WHERE id=?',[JSON.stringify({...diagnostic(),studioJobId:'other_job'}),id]);
    assert.equal((await service.getJob(id)).nativeDiagnostic,null);
    await db.executeQuery('UPDATE flowpilot_jobs SET native_diagnostic=NULL,last_error=? WHERE id=?',['Cookie: session=short; Authorization: Bearer secret https://private.invalid/?token=secret',id]);
    assert.equal(service.publicJob(await service.getJob(id)).lastError,'[redacted free text]');
    mark('Malformed or differently bound stored diagnostics never become public job evidence.');

    const preserved=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);
    // Model a prior typed ledger missing only the new nullable column.
    await db.executeQuery('ALTER TABLE flowpilot_jobs DROP COLUMN native_diagnostic');
    await db.ensureFlowpilotLedger();
    const migrated=await db.getRow('SELECT * FROM flowpilot_jobs WHERE id=?',[id]);
    for(const key of Object.keys(migrated).filter(key=>key!=='native_diagnostic'))assert.deepEqual(migrated[key],preserved[key]);
    assert.equal(migrated.native_diagnostic,null);
    mark('The additive existing-ledger migration preserves the unresolved job and all prior durable data.');
    return {passed:checks.length,checks,syntheticFixturesOnly:true,liveGenerations:0,creatorRecordsChanged:false};
  } finally {await db.close();}
}
if(require.main===module)flowpilotNativeErrorTests().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={flowpilotNativeErrorTests};
