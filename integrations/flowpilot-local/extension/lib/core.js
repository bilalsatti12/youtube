/* global structuredClone, crypto */
/* Shared deterministic logic: no network calls or Google private APIs. */
(function (root) {
  "use strict";
  const VERSION = 1;
  const ACTIVE = ["preparing", "prepared", "committing", "submitted", "renaming", "downloading", "needs_review"];
  const TERMINAL = ["complete", "generated", "skipped"];
  const DEFAULT_SELECTORS = {
    prompt: '[role="textbox"][aria-label="What do you want to create?"]',
    generate: 'button[aria-label="Start generation"]',
    settings: 'button[aria-label="Settings trigger"]',
    cards: 'flow-grid-tile-container[role="group"]',
    addReference: 'button[aria-label="Add ingredients to the prompt box"]',
    back: 'button[aria-label="Back button to go to previous page"]',
    download: 'button[aria-label="Download media"]',
    busy: '[role="progressbar"], mat-spinner, mat-progress-spinner, [aria-busy="true"]',
    errors: '[role="alert"], mat-snack-bar-container, .mat-mdc-snack-bar-container',
    referenceChip: 'button[aria-label="Ingredient"]',
    titleEditor: 'input[aria-label="Editable text"]'
  };
  const DEFAULT_SETTINGS = {
    intervalSeconds: 15, timeoutMinutes: 20, maxSubmissions: 20,
    autoDownload: true, downloadLabel: "720p Original size", imageDownloadLabel:"Original size", trustedInput: false, agentExpanded:true,
    inputMode: "Video", videoType: "Ingredients", ratio: "16:9", outputs: 1,
    model: "", downloadFolder:"FlowPilot", filenameTemplate:"{index}-{title}", requireFilenameMatch:false,
    selectors: {...DEFAULT_SELECTORS}
  };
  function initialState() {
    return {schemaVersion: VERSION, mode: "idle", bound: null, jobs: [], settings: structuredClone(DEFAULT_SETTINGS),
      logs: [], runSubmissions: 0, nextAt: 0, nativeDownload: null, lastMessage: "Connect a Flow project to begin."};
  }
  function flowURL(raw) {
    try {
      const u = new URL(raw);
      return u.protocol === "https:" && (u.hostname === "flow.google.com" ||
        (u.hostname === "labs.google" && /^\/(fx\/tools\/flow|flow)(\/|$)/.test(u.pathname)));
    } catch { return false; }
  }
  function projectID(raw) {
    if (!flowURL(raw)) return null;
    return new URL(raw).pathname.match(/\/project\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1] || null;
  }
  function sameProject(a, b) {
    return !!projectID(a) && projectID(a) === projectID(b) && new URL(a).origin === new URL(b).origin;
  }
  function normalize(v) { return String(v ?? "").replace(/\s+/g, " ").trim(); }
  function domText(el) {
    const parts=[];
    function visit(node) {
      if(node.nodeType===3){parts.push(node.textContent);return;}
      if(node.nodeType===1&&(["mat-icon","svg"].includes(node.tagName?.toLowerCase())||node.getAttribute?.("aria-hidden")==="true"))return;
      for(const child of node.childNodes||[])visit(child);
    }
    visit(el);return normalize(parts.join(" "));
  }
  function domLabel(el) {
    const aria=normalize(el.getAttribute?.('aria-label'));if(aria)return aria;
    const doc=el.ownerDocument,ids=el.getAttribute?.('aria-labelledby');
    if(ids&&doc){const value=normalize(ids.split(/\s+/).map(id=>doc.getElementById(id)?.textContent||'').join(' '));if(value)return value;}
    if(el.id&&doc&&/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName||'')){const labels=[...doc.querySelectorAll('label')].filter(l=>l.getAttribute('for')===el.id);if(labels.length)return normalize(labels.map(domText).join(' '));}
    return domText(el);
  }
  function optionKey(value){return normalize(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');}
  function matchOption(options,requested,kind='option') {
    const matches=options.filter(o=>optionKey(o.label)===optionKey(requested));
    if(matches.length!==1)throw Error(`Cannot select ${kind} “${requested}” unambiguously. Available: ${options.map(o=>o.label+(o.disabled?' (disabled)':'')).join(', ')}.`);
    return matches[0];
  }
  function booleanValue(v){if(v===true||v==='true'||v==='on')return true;if(v===false||v==='false'||v==='off')return false;throw Error('Use true/false or on/off for a toggle.');}
  function matchSettingOption(options,want) {
    let matches=options.filter(o=>optionKey(o.label)===optionKey(want));
    if(!matches.length)matches=options.filter(o=>normalize(o.label).toLowerCase().startsWith(normalize(want).toLowerCase()+' '));
    if(matches.length!==1)throw Error(`Setting option “${want}” is missing or ambiguous. Available: ${options.map(o=>o.label).join(', ')}.`);
    return matches[0];
  }
  function verifySettings(job,fields) {
    const expected={'Mode':job.mode,'Aspect ratio':job.ratio,'Output count':`x${job.outputs}`,...job.flowSettings};
    if(job.mode==='Video')expected['Video type']=job.videoType;
    if(job.model)expected.Model=job.model;
    if(job.resolution)expected[job.mode==='Video'?'Video resolution':'Image resolution']=job.resolution;
    if(job.duration)expected['Video duration']=job.duration;
    for(const [name,want] of Object.entries(expected)) {
      const list=fields.filter(f=>f.name.toLowerCase()===name.toLowerCase());
      let expectedValue=want;
      if(list.length===1&&list[0].kind==='choice'&&list[0].options?.length)expectedValue=matchSettingOption(list[0].options,want).label;
      if(list.length!==1||optionKey(list[0].value)!==optionKey(expectedValue))throw Error(`Verification failed for ${name}: expected “${want}”, observed “${list.length===1?list[0].value:'missing or ambiguous'}”. Generation was stopped.`);
    }
    return true;
  }
  function validateFlowSettings(value={}) {
    if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length>30)throw Error('Flow settings must be an object containing up to 30 exact setting names.');
    const reserved=['mode','video type','aspect ratio','output count','model'];
    for(const [k,v] of Object.entries(value)) {
      if(!k.trim()||reserved.includes(k.toLowerCase()))throw Error(`Use the main scene fields for ${k||'core settings'}.`);
      if(!['string','number','boolean'].includes(typeof v)||(typeof v==='number'&&!Number.isFinite(v))||String(v).length>500)throw Error(`Invalid value for Flow setting ${k}.`);
    }
    return {...value};
  }
  function safeStem(value) {
    // eslint-disable-next-line no-control-regex -- Original validation strips unsafe Windows filename controls.
    let s=normalize(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/[. ]+$/g,'').slice(0,130)||'scene';
    if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s='_'+s;
    return s;
  }
  function renderName(pattern,job,index=0,output=0) {
    const values={title:job.title,scene:job.title,index:String(index+1).padStart(3,'0'),output:String(output+1).padStart(2,'0'),type:job.mode.toLowerCase(),model:job.model||'current-model'};
    const rendered=String(pattern).replace(/\{([a-z]+)\}/g,(all,k)=>{if(!Object.hasOwn(values,k))throw Error(`Unknown filename token ${all}.`);return values[k];});
    return (Math.max(job.outputs,job.actualOutputCount||0)>1&&!String(pattern).includes('{output}'))?`${rendered}-${String(output+1).padStart(2,'0')}`:rendered;
  }
  function downloadPath(job,settings,index,output,ext='mp4') {
    const pattern=job.downloadName||settings.filenameTemplate||'{index}-{title}';
    const stem=safeStem(renderName(pattern,job,index,output).replace(/\.(mp4|webm|mov|gif|png|jpe?g|webp|zip)$/i,''));
    const folder=normalize(settings.downloadFolder??'FlowPilot').replaceAll('\\','/');
    // eslint-disable-next-line no-control-regex -- Original validation rejects control characters in download paths.
    if(folder.startsWith('/')||folder.split('/').some(p=>p==='..'||p==='.'||/[<>:"|?*\u0000-\u001f]/.test(p)))throw Error('Use a relative download folder without dots, drive letters, or path traversal.');
    return (folder?folder.split('/').filter(Boolean).map(safeStem).join('/')+'/':'')+stem+'.'+(/^[a-z0-9]{2,5}$/.test(ext)?ext:'mp4');
  }
  function mediaTitle(job,index=0,output=0){return job.mediaName?normalize(renderName(job.mediaName,job,index,output)):'';}
  function downloadExtension(item,mode='Video') {
    const types={'video/mp4':'mp4','video/webm':'webm','image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','application/zip':'zip','application/x-zip-compressed':'zip'};
    return types[String(item.mime||'').toLowerCase().split(';')[0]]||item.filename?.match(/\.(mp4|webm|mov|gif|png|jpe?g|webp|zip)$/i)?.[1]?.toLowerCase()||(mode==='Image'?'png':'mp4');
  }
  function downloadChoice(choices,mode,settings) {
    const requested=mode==='Image'?(settings.imageDownloadLabel||'Original size'):settings.downloadLabel;
    const matches=choices.filter(x=>mode==='Image'&&requested==='Original size'?/\bOriginal size$/i.test(normalize(x.label)):x.label===requested);
    if(matches.length!==1||matches[0].disabled)throw Error(`Download option “${requested}” is unavailable or ambiguous. Available: ${choices.filter(x=>!x.disabled).map(x=>x.label).join(', ')}. Update Settings and review this job.`);
    return matches[0];
  }
  function validateInstruction(value) {
    const title=normalize(value?.title),description=String(value?.description??'').trim(),oldTitle=normalize(value?.oldTitle);
    if(!title||title.length>120)throw Error('Use an instruction title between 1 and 120 characters.');
    if(!description||description.length>10000)throw Error('Use an instruction description between 1 and 10,000 characters.');
    if(oldTitle.length>120)throw Error('The existing instruction title is too long.');
    return {title,description,oldTitle,active:value.active!==false};
  }
  function filenameOutcome(expected,actual) {
    const norm=p=>String(p||'').replaceAll('\\','/'),want=norm(expected),got=norm(actual);
    if(got===want||got.endsWith('/'+want))return 'exact';
    const escaped=want.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),dot=escaped.lastIndexOf('\\.');
    if(dot>=0&&new RegExp('(?:^|/)'+escaped.slice(0,dot)+' \\(\\d+\\)'+escaped.slice(dot)+'$').test(got))return 'uniquified';
    return 'mismatch';
  }
  function resolveMedia(cards,result) {
    for(const [field,value] of [['mediaId',result.mediaId],['key',result.key],['src',result.src]]) {
      if(!value)continue;const matches=cards.filter(c=>c[field]===value);
      if(matches.length>1)throw Error('More than one media item matches this identity. Select the intended item again.');
      if(matches.length===1)return matches[0];
    }
    throw Error('The media identity changed. Re-select the item; the tool will not rename another item with a similar title.');
  }
  function filename(title, index = 1, ext = "mp4") {
    // eslint-disable-next-line no-control-regex -- Original safe-filename validation intentionally matches controls.
    const clean = normalize(title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/g, "").slice(0, 90) || "scene";
    const safe = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? "_" + clean : clean;
    return `FlowPilot/${String(index).padStart(3, "0")}-${safe}.${/^[a-z0-9]{2,5}$/.test(ext) ? ext : "mp4"}`;
  }
  function parseCSV(text) {
    const rows = []; let row = [], field = "", quoted = false;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted;
      } else if (c === "," && !quoted) { row.push(field); field = ""; }
      else if ((c === "\n" || c === "\r") && !quoted) {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); if (row.some(v => v.trim())) rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (quoted) throw Error("CSV contains an unclosed quoted field.");
    row.push(field); if (row.some(v => v.trim())) rows.push(row);
    if (!rows.length) return [];
    const headers = rows.shift().map(x => x.trim().toLowerCase());
    if (!headers.includes("prompt")) throw Error("CSV needs a prompt column. Optional: title, mode, videoType, ratio, model, outputs, references.");
    return rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] || ""])));
  }
  function parseImport(text, kind = "json") {
    let rows;
    if (kind === "csv") rows = parseCSV(text);
    else if (kind === "txt") rows = text.split(/^\s*---\s*$/m).map(prompt => ({prompt: prompt.trim()})).filter(x => x.prompt);
    else { const parsed = JSON.parse(text); rows = Array.isArray(parsed) ? parsed : parsed.jobs; }
    if (!Array.isArray(rows) || !rows.length) throw Error("No jobs found. Import an array, {jobs: [...]}, CSV, or prompts separated by ---.");
    if (rows.length > 500) throw Error("Import at most 500 scenes at a time.");
    return rows.map((v, i) => validateJob(v, i));
  }
  function imageBatch(text,options={}) {
    const prompts=String(text).split(/^\s*---\s*$/m).map(p=>p.trim()).filter(Boolean);
    if(!prompts.length)throw Error('Add at least one prompt. Separate different prompts with --- on its own line.');
    if(prompts.length>500)throw Error('Add at most 500 prompts per batch.');
    const seen=new Set();
    for(const prompt of prompts){const key=normalize(prompt).toLowerCase();if(seen.has(key))throw Error('This batch contains a repeated prompt. Use a different prompt for each image.');seen.add(key);}
    const flowAgent=!!options.flowAgent,prefix=normalize(options.prefix)||(flowAgent?'Agent':'Normal');
    return prompts.map((prompt,i)=>validateJob({prompt,title:`${prefix}_${String(i+1).padStart(2,'0')}`,mode:'Image',ratio:options.ratio||'1:1',model:options.model||'',outputs:1,flowAgent,mediaName:'{title}',downloadName:'{title}'},i));
  }
  function validateSteps(steps) {
    if (!Array.isArray(steps) || steps.length > 30) throw Error("A workflow can contain at most 30 steps.");
    return steps.map(s => {
      if (!s || !["click", "fill", "wait", "upload", "key"].includes(s.op)) throw Error("Workflow operations: click, fill, wait, upload, key.");
      if (s.op !== "key" && (typeof s.selector !== "string" || !s.selector.trim())) throw Error("Every workflow step needs a CSS selector.");
      if (s.op === "key" && !["Escape", "Tab", "ArrowDown", "ArrowUp"].includes(s.value)) throw Error("Unsupported workflow key. Use the queue to submit generations.");
      return {op:s.op, selector:String(s.selector || ""), value:String(s.value || ""), assetId:String(s.assetId || ""),
        timeoutMs: Math.max(500, Math.min(15000, Number(s.timeoutMs) || 6000))};
    });
  }
  function validateJob(v, index = 0) {
    if (!v || typeof v !== "object" || typeof v.prompt !== "string" || !v.prompt.trim()) throw Error(`Scene ${index+1}: prompt is required.`);
    if (v.prompt.length > 20000) throw Error(`Scene ${index+1}: prompt is longer than 20,000 characters.`);
    const outputs = Number(v.outputs==null||v.outputs===""?1:v.outputs);
    if (!Number.isInteger(outputs) || outputs < 1 || outputs > 4) throw Error("Outputs must be 1–4.");
    const mode = v.mode || v.inputMode || "Video", videoType = v.videoType || v.videotype || "Ingredients", ratio = v.ratio || "16:9";
    if (!["Video", "Image"].includes(mode)) throw Error("Mode must be Video or Image.");
    if (!["Ingredients", "Frames"].includes(videoType)) throw Error("Video type must be Ingredients or Frames.");
    if (!["16:9", "9:16", "1:1", "4:3", "3:4"].includes(ratio)) throw Error("Unsupported aspect ratio.");
    let references = v.references || [];
    if (typeof references === "string") references = references.split("|").map(x=>x.trim()).filter(Boolean);
    if (!Array.isArray(references) || references.length > 5 || references.some(x=>typeof x !== "string")) throw Error("References must be up to five exact asset names.");
    if (videoType === "Frames" && references.length > 2) throw Error("Frames mode accepts at most a start and an end frame.");
    const assetIds=Array.isArray(v.assetIds)?v.assetIds.map(String):[];
    if(assetIds.length>5||assetIds.length+references.length>5)throw Error("Attach at most five references per scene.");
    if(videoType==="Frames"&&mode==="Video"&&assetIds.length+references.length>2)throw Error("Frames mode accepts at most a start and an end frame.");
    const job={id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `job-${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
      title: normalize(v.title || `Scene ${String(index+1).padStart(3,"0")}`).slice(0, 120), prompt:v.prompt.trim(), mode, videoType, ratio, flowAgent:!!v.flowAgent, keepReferences:!!v.keepReferences,
      model:normalize(v.model), outputs, references, assetIds,
      resolution:normalize(v.resolution),duration:normalize(v.duration||'').replace(/^(\d+(?:\.\d+)?)(?:\s*(?:seconds?|s))?$/,'$1s'),
      flowSettings:validateFlowSettings(v.flowSettings||{}),mediaName:normalize(v.mediaName),downloadName:normalize(v.downloadName),
      beforeSteps: validateSteps(v.beforeSteps || []), afterSteps: validateSteps(v.afterSteps || []),
      status:"pending", createdAt:Date.now(), submittedAt:null, baseline:[], results:[], downloadIndex:0, error:null};
    if(job.mediaName.length>180||job.downloadName.length>180)throw Error('Use naming patterns up to 180 characters.');
    if(job.mediaName)renderName(job.mediaName,job,index,0);if(job.downloadName)renderName(job.downloadName,job,index,0);
    return job;
  }
  function freshResults(baseline, cards) {
    // Exclude any known label, media ID, or fingerprint, even after DOM remounts.
    const keys = new Set(baseline.map(x=>x.key)), labels = new Set(baseline.map(x=>normalize(x.label)).filter(Boolean));
    const media = new Set(baseline.map(x=>x.mediaId).filter(Boolean));
    return cards.filter(c => c.ready && !keys.has(c.key) && (c.mediaId?!media.has(c.mediaId):!labels.has(normalize(c.label))));
  }
  function completionDecision(job, observation) {
    if (observation.blocker) return {kind:"review", reason:observation.blocker};
    if(job.flowAgent&&observation.agentApproval?.pending)return {kind:'review',reason:`Flow Agent is waiting for generation approval${Number.isFinite(observation.agentApproval.credits)?` (${observation.agentApproval.credits} credits)`:''}. Review the plan in Flow, then choose Monitor existing after approving or resolving it.`};
    const fresh = freshResults(job.baseline || [], observation.cards || []).filter(c => c.type.toLowerCase() === job.mode.toLowerCase());
    if (fresh.length > job.outputs) return {kind:"review", reason:"More new results than expected. Select this job's result manually."};
    if (fresh.length === job.outputs && !observation.busy) {
      const signature = fresh.map(x=>x.key).sort().join("|");
      const stable = job.stableSignature === signature && (!job.flowAgent || Date.now()-(job.stableSince||Date.now())>=20000);
      return {kind:stable ? "complete" : "settling", signature, results:fresh};
    }
    return {kind:"wait"};
  }
  function recover(state, browserRestart = false) {
    const s = structuredClone(state);
    s.mode = "paused";
    if (browserRestart) s.bound = null;
    for (const job of s.jobs) {
      if (["preparing", "committing"].includes(job.status) || (job.status === "downloading" && job.downloadPhase === "clicking" && !s.nativeDownload?.downloadId)) {
        job.status = "needs_review";
        job.error = "The browser stopped during a UI action. Review Flow before retrying; the generation may already exist.";
      }
    }
    return s;
  }
  function matchNativeDownload(item, arm, bound, now = Date.now()) {
    const windowMs=arm?.kind==='project'?Math.max(30000,Math.min(7200000,arm.timeoutMs||120000)):30000;
    if (!arm || !bound || !item || !Number.isFinite(Date.parse(item.startTime||'')) || Date.parse(item.startTime || "") < arm.armedAt - 1000 || now - arm.armedAt > windowMs) return false;
    if (!(arm.kind==='project'?/^application\/(?:zip|x-zip-compressed|octet-stream)(?:;|$)/i:/^(video\/|image\/|application\/octet-stream)/i).test(item.mime || "")) return false;
    if(arm.observedUrls?.includes(item.url)||arm.observedUrls?.includes(item.finalUrl))return true;
    if (sameProject(item.referrer, bound.url)) return true;
    try {
      // An origin-only referrer can be correlated only when the caller verified a single Flow tab.
      const r = new URL(item.referrer);
      return !!arm.singleFlowTab && r.origin === new URL(bound.url).origin && r.pathname === "/";
    } catch { return false; }
  }
  function exportPlan(state) {
    return {schemaVersion:VERSION, exportedAt:new Date().toISOString(), settings:state.settings,
      downloads:state.jobs.filter(j=>['project_download','media_download'].includes(j.task)).map(j=>({task:j.task,title:j.title,status:j.status,results:j.results.map(({label,savedFilename,downloadState})=>({label,savedFilename,downloadState})),error:j.error})),
      jobs:state.jobs.filter(j=>!['project_download','media_download'].includes(j.task)).map(({title,prompt,mode,videoType,ratio,model,outputs,references,beforeSteps,afterSteps,status,results,error,submittedAt,flowAgent,keepReferences,resolution,duration,flowSettings,mediaName,downloadName})=>
        ({title,prompt,mode,videoType,ratio,model,outputs,references,beforeSteps,afterSteps,status,flowAgent,keepReferences,resolution,duration,flowSettings,mediaName,downloadName,
          results:results.map(({label,type,downloadId,downloadState,savedFilename,expectedFilename,filenameVerification,renameVerified,originalLabel,renamedTo})=>({label,type,downloadId,downloadState,savedFilename,expectedFilename,filenameVerification,renameVerified,originalLabel,renamedTo})),error,submittedAt}))};
  }
  const api = {VERSION,ACTIVE,TERMINAL,DEFAULT_SETTINGS,DEFAULT_SELECTORS,initialState,flowURL,projectID,sameProject,normalize,domLabel,domText,optionKey,matchOption,matchSettingOption,booleanValue,verifySettings,validateFlowSettings,safeStem,renderName,downloadPath,mediaTitle,downloadExtension,downloadChoice,validateInstruction,filenameOutcome,resolveMedia,filename,parseCSV,parseImport,imageBatch,validateJob,validateSteps,freshResults,completionDecision,recover,matchNativeDownload,exportPlan};
  root.FlowCore = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
