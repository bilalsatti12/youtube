/* global chrome, FlowCore, getComputedStyle, KeyboardEvent, HTMLTextAreaElement, HTMLInputElement, Event, FlowSettings, File, atob, DataTransfer, CSS, HTMLSelectElement */
/* Visible-DOM adapter. No cookies, session tokens, network interception, or private endpoints. */
(() => {
  "use strict";
  const release='1.3.1';
  let runtimeId;try{runtimeId=chrome.runtime.id;}catch{return;}
  if(!runtimeId)return;
  const previous=globalThis.__flowpilotInstalled;
  let previousAlive=false;try{previousAlive=previous?.isAlive?.()===true;}catch{/* Invalidated contexts must not prevent a fresh helper. */}
  if(previous?.release===release&&previous.runtimeId===runtimeId&&previousAlive)return;
  try{previous?.dispose?.();}catch{/* An invalidated helper may no longer have its old runtime. */}
  const C = FlowCore;
  let interrupted = false, pickerCleanup = null, recording = false, recorded = [], controlsMap = new Map(), alive=true, heartbeatTimer=null;
  globalThis.__flowpilotInstalled={release,runtimeId,isAlive:currentRuntime,dispose:deactivate};
  function deactivate(){
    if(!alive)return;alive=false;interrupted=true;recording=false;
    if(heartbeatTimer!==null)clearInterval(heartbeatTimer);
    pickerCleanup?.();document.removeEventListener('click',recordClick,true);document.removeEventListener('input',recordInput,true);
    try{chrome.runtime.onMessage.removeListener(onMessage);}catch{/* The old extension context may already be gone. */}
    if(globalThis.__flowpilotInstalled?.dispose===deactivate)delete globalThis.__flowpilotInstalled;
  }
  function currentRuntime(){try{return alive&&chrome.runtime.id===runtimeId&&chrome.runtime.getManifest()?.version===release;}catch{return false;}}
  async function runtimeMessage(message){
    if(!currentRuntime()){deactivate();throw Error('FlowPilot was updated or reloaded. Refresh this Flow tab, then reconnect.');}
    try{return await chrome.runtime.sendMessage(message);}
    catch(error){if(/extension context invalidated/i.test(String(error?.message||error))){deactivate();throw Error('FlowPilot was updated or reloaded. Refresh this Flow tab, then reconnect.');}throw error;}
  }
  const delay = ms => new Promise(r=>setTimeout(r,ms));
  function visible(el) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest('[aria-hidden="true"], [hidden]');
  }
  function label(el) {
    return C.domLabel(el);
  }
  function query(selector, scope = document, includeHidden = false) {
    try { return [...scope.querySelectorAll(selector)].filter(e=>includeHidden || visible(e)); }
    catch { throw Error(`Invalid CSS selector: ${selector}`); }
  }
  function one(selector, scope = document, includeHidden = false) {
    const els = query(selector,scope,includeHidden);
    if (els.length !== 1) throw Error(`Expected one element for ${selector}; found ${els.length}. Use Diagnose → selector repair.`);
    return els[0];
  }
  function referenceChips(settings){
    const editor=query(settings.selectors.prompt),scope=editor.length===1?editor[0].closest('flow-base-prompt-box'):null;
    return query(settings.selectors.referenceChip,scope||document);
  }
  async function until(fn, timeout = 7000) {
    const end = Date.now()+timeout;
    while (Date.now()<end) { check(); const v=fn(); if(v) return v; await delay(100); }
    throw Error("A Flow control did not appear. Check the page, dismiss a dialog, or repair its selector.");
  }
  function check() { if(!currentRuntime()){deactivate();throw Error('FlowPilot was updated or reloaded. Refresh this Flow tab, then reconnect.');}if (interrupted) throw Error("Paused by user."); }
  function allowedElement(el) {
    const text = label(el);
    if (el.matches('input[type="password"],input[type="email"]') || /^(delete|move to trash|share|upgrade|buy|purchase|sign in|google account|account details)(\b|$)/i.test(text)) {
      throw Error(`This workflow cannot operate the account, purchase, sharing, or delete control: ${text}`);
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") throw Error(`Flow disabled this control: ${text}`);
  }
  async function click(el, trusted = false) {
    check(); allowedElement(el); el.scrollIntoView({block:"center",inline:"nearest"});
    const box=el.getBoundingClientRect(),cover=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
    const component=el.matches('input[type="radio"],input[type="checkbox"]')?el.closest('mat-radio-button,mat-checkbox,label'):null;
    const associated=!!component&&component.contains(cover);
    if(!(cover===el||el.contains(cover)||associated))throw Error("Another Flow dialog covers this control. Close it and review the action.");
    if (trusted) {
      const r=el.getBoundingClientRect(), top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if (!(top===el || el.contains(top)||associated)) throw Error("Another Flow dialog covers this control.");
      const out = await runtimeMessage({type:"TRUSTED_CLICK",x:r.x+r.width/2,y:r.y+r.height/2});
      if (!out?.ok) throw Error(out?.error || "Trusted click unavailable.");
    } else el.click();
    await delay(170); check();
  }
  function named(role, text, scope=document) {
    const selector = role === "button" ? 'button,[role="button"]' : `[role="${role}"]`;
    const matches=query(selector,scope).filter(el=>label(el)===text);
    if(matches.length!==1) throw Error(`Expected one ${role} named “${text}”; found ${matches.length}.`);
    return matches[0];
  }
  async function namedWait(role,text,scope=document) { return until(()=>{try{return named(role,text,scope);}catch{return null;}}); }
  async function key(value, trusted=false) {
    check();
    if(trusted) {
      const out=await runtimeMessage({type:"TRUSTED_KEY",value}); if(!out?.ok)throw Error(out?.error || "Keyboard unavailable.");
    } else {
      const el=document.activeElement || document.body;
      const codes={Escape:27,Tab:9,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Home:36,End:35};
      for(const type of ["keydown","keyup"]) el.dispatchEvent(new KeyboardEvent(type,{key:value,code:value,keyCode:codes[value]||0,which:codes[value]||0,bubbles:true,cancelable:true}));
    }
    await delay(120);
  }
  async function fill(el,value,trusted=false) {
    check(); allowedElement(el); el.scrollIntoView({block:"center"}); el.focus();
    if (trusted) {
      const r=await runtimeMessage({type:"TRUSTED_FILL",value}); if(!r?.ok)throw Error(r?.error || "Trusted typing unavailable.");
    } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);
      el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true}));
    } else if (el.isContentEditable) {
      const selection=window.getSelection(),range=document.createRange(); range.selectNodeContents(el);selection.removeAllRanges();selection.addRange(range);
      // execCommand inserts via the editor's native input path and retains ProseMirror state.
      if(!document.execCommand("insertText",false,value)) throw Error("This editor rejected typing. Enable Trusted input in Settings.");
    } else throw Error("The prompt selector must point to an input, textarea, or editable textbox.");
    await delay(180);
    const actual=el.matches("input,textarea")?el.value:el.innerText;
    if(C.normalize(actual)!==C.normalize(value)) throw Error("Prompt text did not match after typing. Nothing was submitted.");
  }
  function blocker(settings) {
    const dialogs=query('[role="alertdialog"], [role="dialog"]');
    if(dialogs.some(el=>/verify|captcha|unusual traffic|sign in|upgrade|credits/i.test(label(el))))return "Flow needs attention: verification, sign-in, credits, or an account dialog.";
    // Flow can render this provider warning outside its alert/snackbar components.
    const recaptchaWarning="Could not connect to the reCAPTCHA service. Please check your internet connection and reload to get a reCAPTCHA challenge.";
    const authoredText='input,textarea,[contenteditable],[role="textbox"],[role="listbox"],[role="option"],flow-base-prompt-box,flow-grid-tile-container,[data-media-id],pre,code';
    if(query('div,span,p,[role="alert"],[role="status"]').some(el=>C.normalize(el.innerText)===recaptchaWarning&&!el.closest(authoredText)&&!el.querySelector(authoredText)))return "Flow needs attention: could not connect to the reCAPTCHA service. Inspect Flow; no automatic resubmission is allowed.";
    const errors=query(settings.selectors.errors).map(e=>C.normalize(e.innerText)).filter(Boolean);
    return errors.find(t=>/too many|rate limit|try again|failed|unable|went wrong|not allowed|policy|credits|quota|unusual traffic/i.test(t)) || null;
  }
  function cards(settings) {
    return query(settings.selectors.cards).map(el=>{
      const img=el.querySelector("img"),video=el.querySelector("video"),name=el.getAttribute("aria-label")||label(el);
      const mediaId=el.querySelector("[data-media-id]")?.getAttribute("data-media-id")||"";
      const src=img?.getAttribute("src")||video?.getAttribute("src")||"";
      const type=el.querySelector("flow-video-tile") || /video/i.test(img?.alt||"") || video ? "video" : "image";
      const key=[name,mediaId||src].join("::");
      const text=C.normalize(el.innerText);
      const busy=!!el.querySelector('[role="progressbar"],mat-spinner,mat-progress-spinner') || (!src&&/\b\d{1,3}%/.test(text)) || /^(generating|queued|processing)(?:\W|$)/i.test(name);
      const failed=/generation failed|couldn.t generate|policy violation|try again|unable to generate/i.test(text);
      return {key,label:name,mediaId,type,src,busy,failed,ready:!!src&&!busy&&!failed};
    });
  }
  function observe(settings) {
    const list=cards(settings);
    return {url:location.href,title:query(settings.selectors.titleEditor)[0]?.value||document.querySelector("h1")?.innerText||document.title,cards:list,
      agentActive:agentView().active,agentExpanded:agentView().expanded,agentApproval:agentApproval(),
      promptFound:query(settings.selectors.prompt).length===1,generateFound:query(settings.selectors.generate).length===1,
      prompt:query(settings.selectors.prompt)[0]?.innerText||query(settings.selectors.prompt)[0]?.value||"",
      busy:list.some(c=>c.busy)||query(settings.selectors.busy).length>0||query('button').some(el=>label(el)==='Stop'),
      agentBusy:query('button').some(el=>label(el)==='Stop'),blocker:blocker(settings),settingsSummary:query(settings.selectors.settings)[0]?.innerText||""};
  }
  function settingsAdapter(settings){return FlowSettings.create({document,core:C,query,click,fill,until,key,dismissMenus:async()=>{if(query('[role="menu"]').length)await key('Escape',settings.trustedInput);},getSettings:()=>settings});}
  async function settingsFor(job,settings) {return settingsAdapter(settings).configure(job);}
  function agentView() {
    const buttons=query('button'),find=name=>buttons.filter(el=>label(el)===name);
    const expanded=find('Open session history').length===1&&find('Start new session').length===1;
    const toggles=find('Agent');
    return {expanded,active:expanded||(toggles.length===1&&toggles[0].getAttribute('aria-pressed')==='true'),toggles};
  }
  function agentApproval(){
    const pending=query('[role="radiogroup"][aria-label="Permission options"]').filter(g=>query('[role="radio"]',g).some(el=>label(el)==='Approve'&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'));
    if(!pending.length)return null;
    const message=C.domText(pending[0].closest('flow-permission-message')||pending[0].parentElement).slice(0,1200),credits=message.match(/(?:costing|costs?)\s+([\d,.]+)\s+credits?/i)?.[1];
    return {pending:true,message,credits:credits?Number(credits.replaceAll(',','')):null};
  }
  async function creationMode(native,settings) {
    if(query('button').some(el=>label(el)==='Stop'))throw Error('Wait for the current Agent task to finish before changing creation mode.');
    const wantExpanded=native&&settings.agentExpanded!==false;
    if(agentView().expanded&&!wantExpanded){await click(named('button','Close'),settings.trustedInput);await until(()=>!agentView().expanded);}
    let view=agentView();
    if(view.active!==native){
      if(view.toggles.length!==1)throw Error('The Flow Agent mode control is missing or ambiguous. Return to the media grid.');
      await click(view.toggles[0],settings.trustedInput);await until(()=>agentView().active===native);
    }
    if(wantExpanded&&!agentView().expanded){await click(named('button','Expand'),settings.trustedInput);await until(()=>agentView().expanded);}
    view=agentView();if(view.active!==native||view.expanded!==wantExpanded)throw Error('Flow did not retain the requested creation view.');
    return view;
  }
  async function nativeSettingsFor(job,settings,verifyOnly=false) {
    async function openNative(){
      await creationMode(true,settings);
      const buttons=query('button').filter(el=>label(el)==='Settings'&&[...el.querySelectorAll('mat-icon')].some(n=>n.textContent.trim()==='tune'));
      if(buttons.length!==1)throw Error('Native Agent settings are unavailable in this view.');await click(buttons[0],settings.trustedInput);
      await until(()=>query('h2').some(el=>label(el)==='Agent settings'));
    }
    await openNative();const a=settingsAdapter(settings),prefix=job.mode==='Image'?'Image generation default':'Video generation default';
    if(!verifyOnly){if(job.model)await a.set(prefix+' model',job.model);
      await a.choose(prefix+' aspect ratio',job.ratio);await a.choose(prefix+' output count',`x${job.outputs}`);}
    const requested={...job.flowSettings};
    if(job.resolution){const field=a.scan().find(f=>f.name.toLowerCase().includes('resolution')&&f.name.toLowerCase().includes(job.mode.toLowerCase()));if(!field)throw Error('This native Agent profile does not expose the requested resolution setting.');requested[field.name]=job.resolution;}
    if(job.duration){const field=a.scan().find(f=>f.name.toLowerCase().includes('duration'));if(!field)throw Error('This native Agent profile does not expose the requested duration setting.');requested[field.name]=job.duration;}
    if(!verifyOnly)for(const [name,value]of Object.entries(requested))await a.set(name,value);
    function verifyProfile(fields){
      const expected={[prefix+' aspect ratio']:job.ratio,[prefix+' output count']:`x${job.outputs}`,...requested};if(job.model)expected[prefix+' model']=job.model;
      for(const [name,value]of Object.entries(expected)){
        const rows=fields.filter(f=>f.name===name);if(rows.length!==1)throw Error(`Native Agent setting ${name} is missing or ambiguous.`);
        const want=rows[0].kind==='choice'?C.matchSettingOption(rows[0].options,value).label:value;
        if(C.optionKey(rows[0].value)!==C.optionKey(want))throw Error(`Native Agent did not retain ${name}.`);
      }
    }
    if(verifyOnly){const saved=a.scan();verifyProfile(saved);await click(named('button','Back'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);await creationMode(true,settings);return {verified:true,settings:saved};}
    verifyProfile(a.scan());const save=named('button','Save');if(!save.disabled&&save.getAttribute('aria-disabled')!=='true')await click(save,settings.trustedInput);await returnToGrid(settings);
    await openNative();const saved=a.scan();verifyProfile(saved);await click(named('button','Back'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);
    await creationMode(true,settings);
    return {verified:true,settings:saved};
  }
  async function addReference(name,index,job,settings) {
    const trusted=settings.trustedInput;
    if(job.videoType==="Frames"&&job.mode==="Video"&&!agentView().active)await click(named("button",index===0?"Start":"End"),trusted);
    else await click(one(settings.selectors.addReference),trusted);
    const search=await until(()=>query('input[aria-label="Search assets"], [role="textbox"][aria-label="Search assets"], input[placeholder="Search assets"]')[0]);
    await fill(search,name,trusted);
    const option=await until(()=>assetOption(name));
    await click(option,trusted);
    await finishAssetSelection(settings);
  }
  async function finishAssetSelection(settings) {
    await until(()=>query('[role="listbox"][aria-label="Asset list"]').length===0||query('button').some(el=>label(el)==='Add to prompt'));
    if(query('[role="listbox"][aria-label="Asset list"]').length)await click(named('button','Add to prompt'),settings.trustedInput);
    await until(()=>query('[role="listbox"][aria-label="Asset list"]').length===0);
    await until(()=>referenceChips(settings).every(el=>el.getAttribute('aria-busy')!=='true'),60000);
  }
  function assetOption(name) {
    const matches=query('[role="listbox"][aria-label="Asset list"] [role="option"]').filter(el=>[name,`${name} Image`,`${name} Video`].includes(label(el)));
    if(matches.length>1)throw Error(`More than one asset is named “${name}”. Rename the intended asset or select it manually before continuing.`);
    return matches[0]||null;
  }
  async function recipe(steps,settings,assetMap) {
    for (const step of steps) {
      check();
      if(step.op==="key") { await key(step.value,settings.trustedInput);continue; }
      if(step.op==="upload") {
        const el=one(step.selector,document,true),asset=assetMap?.[step.assetId];
        if(!asset||!(el instanceof HTMLInputElement)||el.type!=="file")throw Error("Upload workflow step needs an image asset and an input[type=file] selector.");
        const file=new File([Uint8Array.from(atob(asset.base64),c=>c.charCodeAt(0))],asset.name,{type:asset.type});
        const transfer=new DataTransfer();transfer.items.add(file);el.files=transfer.files;el.dispatchEvent(new Event("change",{bubbles:true}));
        continue;
      }
      const el=await until(()=>{const found=query(step.selector);return found.length===1?found[0]:null;},step.timeoutMs);
      if(step.op==="click") {
        // The queue alone owns the commit boundary; a workflow must never press Generate.
        if(el.matches(settings.selectors.generate)||/^(start generation|generate|generate image|generate video)$/i.test(label(el)))throw Error("Workflow steps cannot submit a generation. Use the queue's Generate step.");
        await click(el,settings.trustedInput);
      }
      if(step.op==="fill")await fill(el,step.value,settings.trustedInput);
    }
  }
  async function prepare(job,settings,assetMap,previousPrompt='') {
    check();
    if(query('h2').some(el=>['Agent settings','Agent instructions','Session history'].includes(label(el))))await returnToGrid(settings);
    const state=observe(settings);if(state.blocker)throw Error(state.blocker);
    if(state.agentApproval?.pending)throw Error('Resolve the pending Flow Agent generation approval before preparing another prompt.');
    if(state.busy)throw Error('Wait for the current Flow generation to finish before preparing another prompt.');
    if(!state.promptFound)throw Error("Open the project's main media grid first. The tool will not type into a scene-edit prompt accidentally.");
    // Flow can retain a submitted prompt. Only replace the exact draft of this job
    // or the last completed job in this same project; preserve unrelated edits.
    function checkDraft(value){if(C.normalize(value)&&![job.prompt,previousPrompt].some(p=>C.normalize(p)===C.normalize(value)))throw Error("The Flow editor contains a draft. Save or clear that draft, then retry preparation.");}
    checkDraft(state.prompt);
    if(!job.keepReferences&&referenceChips(settings).length)throw Error("The editor has attached ingredients. Save or clear that draft before preparing a new scene.");
    await creationMode(!!job.flowAgent,settings);
    const retainedRefs=referenceChips(settings).length;
    const applied=job.flowAgent?await nativeSettingsFor(job,settings):await settingsFor(job,settings);
    if(job.keepReferences&&referenceChips(settings).length!==retainedRefs)throw Error('The settings change altered the attached references. Reattach the intended images before submitting.');
    await recipe(job.beforeSteps,settings,assetMap);
    const referenceJob=job.flowAgent?{...job,videoType:'Ingredients'}:job;
    for(let i=0;i<job.references.length;i++)await addReference(job.references[i],i,referenceJob,settings);
    for(let i=0;i<job.assetIds.length;i++) {
      const index=job.references.length+i;
      if(!job.flowAgent&&job.videoType==="Frames"&&job.mode==="Video")await click(named("button",index===0?"Start":"End"),settings.trustedInput);
      else await click(one(settings.selectors.addReference),settings.trustedInput);
      await namedWait("button","Upload media");
      const res=await runtimeMessage({type:"UPLOAD_IMAGE",assetId:job.assetIds[i]});
      if(!res?.ok)throw Error(res?.error||"Image upload failed.");
      const name=res.data.name;
      const option=await until(()=>assetOption(name),60000);
      await click(option,settings.trustedInput);await finishAssetSelection(settings);
    }
    const editor=one(settings.selectors.prompt);checkDraft(editor.innerText||editor.value||'');
    await fill(editor,job.prompt,settings.trustedInput);
    return {...observe(settings),appliedSettings:applied.settings};
  }
  async function submit(job,settings) {
    const snap=observe(settings);if(snap.blocker)throw Error(snap.blocker);
    if(C.normalize(snap.prompt)!==C.normalize(job.prompt))throw Error("The prepared prompt changed. Submission was stopped.");
    if(snap.busy)throw Error("Another generation is already in progress.");
    if(!job.flowAgent)await settingsAdapter(settings).verify(job);
    else {
      if(!agentView().active)throw Error('Native Flow Agent was switched off after preparation.');
      await nativeSettingsFor(job,settings,true);
    }
    const current=one(settings.selectors.prompt);
    if(C.normalize(current.innerText||current.value)!==C.normalize(job.prompt))throw Error('The prompt changed during settings verification.');
    const button=one(settings.selectors.generate);
    await click(button,settings.trustedInput);
    return {clicked:true};
  }
  async function returnToGrid(settings) {
    if(query('h2').some(el=>label(el)==='Session history')&&query('button').some(el=>label(el)==='Create new session')){await click(named('button','Back'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);return {ok:true};}
    if(query('h2').some(el=>label(el)==='Agent instructions')){await click(named('button','Done'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);return {ok:true};}
    if(query('h2').some(el=>label(el)==='Agent settings')){await click(named('button','Back'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);return {ok:true};}
    const a=settingsAdapter(settings);await a.closeModels();if(query('[role="menu"]').length)await key('Escape',settings.trustedInput);await a.close();
    if(query(settings.selectors.prompt).length===1)return {ok:true};
    const back=query(settings.selectors.back);if(back.length!==1)throw Error("Return to the project's media grid, then resume.");
    await click(back[0],settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);
    return {ok:true};
  }
  async function openResult(result,settings) {
    await returnToGrid(settings);
    const list=cards(settings),match=C.resolveMedia(list,result),index=list.indexOf(match);
    await click(query(settings.selectors.cards)[index],settings.trustedInput);
    await until(()=>query(settings.selectors.download).length===1);
    return {ok:true};
  }
  async function renameResult(result,newName,settings) {
    if(!C.normalize(newName)||newName.length>200)throw Error('Use a media title between 1 and 200 characters.');
    await openResult(result,settings);
    const input=one(settings.selectors.titleEditor),oldName=input.value;
    if(C.normalize(oldName)!==C.normalize(newName)) {
      await fill(input,newName,settings.trustedInput);await commitTitle(input,settings);await delay(450);
    }
    if(blocker(settings))throw Error(blocker(settings));
    await returnToGrid(settings);
    const updated=await until(()=>{try{const item=C.resolveMedia(cards(settings),result);return C.normalize(item.label)===C.normalize(newName)?item:null;}catch{return null;}});
    await delay(250);
    const stable=C.resolveMedia(cards(settings),updated);
    if(C.normalize(stable.label)!==C.normalize(newName))throw Error('Flow did not persist the new media title.');
    return {result:stable,oldName,newName,verified:true};
  }
  async function renameProject(newName,settings) {
    await returnToGrid(settings);const input=one(settings.selectors.titleEditor),oldName=input.value;
    await fill(input,newName,settings.trustedInput);await commitTitle(input,settings);await delay(450);
    if(blocker(settings)||C.normalize(input.value)!==C.normalize(newName))throw Error('Flow did not retain the requested project title.');
    return {oldName,newName,verified:true};
  }
  async function commitTitle(input,settings) {
    input.focus();
    if(settings.trustedInput)await key('Enter',true);
    else for(const type of ['keydown','keyup'])input.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
  }
  async function hover(el,settings) {
    el.scrollIntoView({block:'center',inline:'nearest'});check();
    if(!settings.trustedInput)throw Error('Enable Trusted input to move the pointer and reveal hover menus accurately.');
    const r=el.getBoundingClientRect(),out=await runtimeMessage({type:'TRUSTED_MOVE',x:r.x+r.width/2,y:r.y+r.height/2});
    if(!out?.ok)throw Error(out?.error||'Pointer movement failed.');await delay(250);return {hovered:true};
  }
  async function downloadMenu(settings) {
    const trigger=one(settings.selectors.download);
    if(!trigger.hasAttribute("aria-haspopup"))return {direct:true,choices:[]};
    await click(trigger,settings.trustedInput);
    const choices=query('[role="menuitem"]').map(el=>({label:label(el),disabled:el.disabled||el.getAttribute("aria-disabled")==="true"}));
    return {choices};
  }
  async function downloadClick(settings,choice) {
    const trigger=query(settings.selectors.download)[0];
    if(trigger&&!trigger.hasAttribute("aria-haspopup")){await click(trigger,settings.trustedInput);return {clicked:true};}
    const item=await namedWait("menuitem",choice||settings.downloadLabel);await click(item,settings.trustedInput);return {clicked:true};
  }
  function projectDownloadDialog(){
    const matches=query('[role="dialog"]').filter(el=>query('h2',el).some(h=>label(h)==='Download project?'));
    if(matches.length!==1)throw Error('The native Download project confirmation is missing or ambiguous.');return matches[0];
  }
  async function prepareProjectDownload(settings){
    await returnToGrid(settings);const snap=observe(settings);if(snap.busy||snap.blocker)throw Error(snap.blocker||'Wait for current generation to finish before downloading the project.');
    if(query('[role="menu"]').length)await key('Escape',settings.trustedInput);
    await click(named('button','More options'),settings.trustedInput);await click(await namedWait('menuitem','Download project'),settings.trustedInput);
    const dialog=await until(()=>{try{return projectDownloadDialog();}catch{return null;}}),description=query('p',dialog).map(el=>el.innerText).join(' '),items=Number(description.match(/\b(\d+)\s+items?\b/i)?.[1]);
    if(!items)throw Error('Flow did not report any downloadable project items.');
    return {description,items};
  }
  async function clickProjectDownload(settings,description){
    const dialog=projectDownloadDialog(),current=query('p',dialog).map(el=>el.innerText).join(' ');
    if(C.normalize(current)!==C.normalize(description))throw Error('The project download preview changed. Review it before starting the ZIP.');
    await click(named('button','Download',dialog),settings.trustedInput);return {clicked:true};
  }
  function instructionRows(){
    return query('flow-agent-instruction-card').map(el=>{
      const title=el.querySelector('input[placeholder="Instruction title"]'),description=el.querySelector('textarea[aria-label="Instruction description"]'),toggle=el.querySelector('[role="switch"][aria-label="Toggle instruction active"]');
      if(!title||!description||!toggle)throw Error('A native Agent instruction card changed. Inspect it before editing.');
      return {el,title:title.value,description:description.value,active:toggle.getAttribute('aria-checked')==='true'};
    });
  }
  const publicInstructions=()=>instructionRows().map(({el:_el,...row})=>row);
  async function openInstructions(settings){
    if(query('h2').some(el=>label(el)==='Agent instructions'))return;
    await returnToGrid(settings);await creationMode(true,settings);await click(named('button','Agent instructions'),settings.trustedInput);await until(()=>query('h2').some(el=>label(el)==='Agent instructions'));
  }
  async function saveInstruction(value,settings){
    const instruction=C.validateInstruction(value);await openInstructions(settings);
    let rows=instructionRows(),matches=rows.filter(r=>r.title===(instruction.oldTitle||instruction.title));
    if(matches.length>1)throw Error('More than one instruction has this title. Rename it manually before editing.');
    if(instruction.oldTitle&&!matches.length)throw Error('The instruction to edit no longer exists. Read instructions again.');
    if(rows.some(r=>r.title===instruction.title&&r!==matches[0]))throw Error('Another instruction already uses the requested title.');
    let row=matches[0];
    if(!row){const before=new Set(rows.map(r=>r.el));await click(named('button','Add instruction'),settings.trustedInput);row=await until(()=>{const added=instructionRows().filter(r=>!before.has(r.el));return added.length===1?added[0]:null;});}
    const title=row.el.querySelector('input[placeholder="Instruction title"]');
    if(title.value!==instruction.title){await fill(title,instruction.title,settings.trustedInput);await commitTitle(title,settings);}
    const description=row.el.querySelector('textarea[aria-label="Instruction description"]');await fill(description,instruction.description,settings.trustedInput);description.blur();
    const toggle=row.el.querySelector('[role="switch"][aria-label="Toggle instruction active"]');if((toggle.getAttribute('aria-checked')==='true')!==instruction.active)await click(toggle,settings.trustedInput);
    await click(named('button','Done'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);await openInstructions(settings);
    const saved=instructionRows().filter(r=>r.title===instruction.title);
    if(saved.length!==1||C.normalize(saved[0].description)!==C.normalize(instruction.description)||saved[0].active!==instruction.active)throw Error('Flow did not retain this instruction. Read its current value before retrying.');
    const instructions=publicInstructions();await click(named('button','Done'),settings.trustedInput);await until(()=>query(settings.selectors.prompt).length===1);await creationMode(true,settings);
    return {verified:true,instructions};
  }
  function cssPath(el) {
    const esc=CSS.escape;
    if(el.id&&!/^mat-|^cdk-|^radix-/.test(el.id))return `#${esc(el.id)}`;
    for(const attr of ["data-testid","aria-label","placeholder"]) {
      const val=el.getAttribute(attr);if(val){const q=`${el.tagName.toLowerCase()}[${attr}=${JSON.stringify(val)}]`;if(query(q).length===1)return q;}
    }
    const parts=[];
    while(el&&el!==document.body&&parts.length<6) {
      const tag=el.tagName.toLowerCase(),siblings=[...el.parentElement.children].filter(n=>n.tagName===el.tagName);
      parts.unshift(`${tag}${siblings.length>1?`:nth-of-type(${siblings.indexOf(el)+1})`:""}`);el=el.parentElement;
    }
    return parts.join(" > ");
  }
  function pick(field) {
    pickerCleanup?.();
    const overlay=document.createElement("div");overlay.id="flowpilot-picker-banner";
    overlay.textContent=`FlowPilot: click the ${field} control to map it. Escape cancels.`;
    overlay.style.cssText="position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#13302e;color:white;padding:14px 20px;border:2px solid #50dfc3;border-radius:12px;font:14px system-ui;pointer-events:none;box-shadow:0 8px 40px #0008";
    document.documentElement.append(overlay);
    let outlined=null;
    const move=e=>{if(outlined)outlined.style.outline="";outlined=e.target;outlined.style.outline="3px solid #50dfc3";};
    const clean=()=>{outlined&&(outlined.style.outline="");overlay.remove();document.removeEventListener("mousemove",move,true);document.removeEventListener("click",choose,true);document.removeEventListener("keydown",cancel,true);pickerCleanup=null;};
    const choose=e=>{
      e.preventDefault();e.stopImmediatePropagation();
      const el=e.target.closest('button,[role="textbox"],textarea,input,[role="group"],flow-grid-tile-container')||e.target;
      const selector=cssPath(el);clean();runtimeMessage({type:"PICK_RESULT",field,selector}).catch(()=>{});
    };
    const cancel=e=>{if(e.key==="Escape"){e.preventDefault();clean();}};
    document.addEventListener("mousemove",move,true);document.addEventListener("click",choose,true);document.addEventListener("keydown",cancel,true);pickerCleanup=clean;
    return {started:true};
  }
  function controlSnapshot() {
    controlsMap=new Map();
    const controls=query('button,[role="radio"],[role="menuitem"],[role="option"],[role="tab"],[role="combobox"],[role="textbox"],[role="switch"],[role="checkbox"],[role="slider"],textarea,input,select,a[href],flow-grid-tile-container').filter(el=>
      !el.matches('input[type="password"],input[type="email"],input[type="hidden"],input[type="file"]')&&!/account|sign in|upgrade|google account/i.test(label(el)));
    const rows=controls.slice(0,180).map((el,i)=>{
      const id=`c${i+1}`;controlsMap.set(id,{el,name:label(el)});
      return {id,label:label(el)||el.placeholder||el.tagName.toLowerCase(),role:el.getAttribute("role")||el.tagName.toLowerCase(),
        selector:cssPath(el),disabled:!!el.disabled||el.getAttribute("aria-disabled")==="true",checked:el.getAttribute("aria-checked")||el.getAttribute("aria-pressed")||(el.matches('input[type="checkbox"],input[type="radio"]')?String(el.checked):null),
        text:C.domText(el).slice(0,160),...(el.matches('input[type="range"],input[type="number"],[role="slider"]')?{value:el.value||el.getAttribute('aria-valuenow'),min:el.getAttribute('min')||el.getAttribute('aria-valuemin'),max:el.getAttribute('max')||el.getAttribute('aria-valuemax')}:{}) ,
        ...(el instanceof HTMLSelectElement?{options:[...el.options].map(o=>({label:o.text,value:o.value}))}:{})};
    });
    return {url:location.origin+location.pathname,title:query(C.DEFAULT_SELECTORS.titleEditor)[0]?.value||document.querySelector("h1")?.innerText||"Flow",controls:rows,
      settings:settingsAdapter({...C.DEFAULT_SETTINGS}).scan().filter(f=>f.kind!=='text')};
  }
  async function agentAction(action,settings) {
    check();
    if(action.op==="wait"){await delay(Math.max(100,Math.min(5000,Number(action.ms)||1000)));return {done:true};}
    if(action.op==="scroll"){window.scrollBy({top:Math.max(-1000,Math.min(1000,Number(action.y)||500)),behavior:"instant"});return {done:true};}
    if(action.op==="key"){if(!["Escape","Tab","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End"].includes(action.value))throw Error("Agent Enter is reserved for the queue's generation boundary.");await key(action.value,settings.trustedInput);return {done:true};}
    const entry=controlsMap.get(action.controlId),el=entry?.el;
    if(!el?.isConnected||!visible(el)||label(el)!==entry.name)throw Error("This control changed. Inspect the page again before continuing.");
    allowedElement(el);
    if(action.op==='hover')return hover(el,settings);
    if(action.op==='set') {
      if(label(el)==='Agent instructions')throw Error('Agent instructions opens an editor. Use the instruction editor rather than treating this button as an on/off switch.');
      if(el.matches('[role="slider"]:not(input)')) {
        const desired=Number(action.value),lo=Number(el.getAttribute('aria-valuemin')),hi=Number(el.getAttribute('aria-valuemax'));
        if(!Number.isFinite(desired)||desired<lo||desired>hi)throw Error('Slider value is outside the displayed range.');el.focus();
        for(let i=0;i<200;i++){check();const before=Number(el.getAttribute('aria-valuenow'));if(before===desired)return {verified:true,value:before};await key(desired>before?'ArrowRight':'ArrowLeft',settings.trustedInput);if(Number(el.getAttribute('aria-valuenow'))===before)throw Error('The slider did not respond. Enable Trusted input or choose its visible value directly.');}
        throw Error('Slider step limit reached; inspect its current value before continuing.');
      }
      if(el.matches('[role="radio"],input[type="radio"]')) {if(!C.booleanValue(action.value))throw Error('Select another radio option instead of switching one off.');await click(el,settings.trustedInput);await until(()=>el.getAttribute('aria-checked')==='true'||el.checked===true);return {verified:true};}
      if(el.matches('input[type="checkbox"],[role="switch"],[role="checkbox"],button[aria-pressed]')) {
        const want=C.booleanValue(action.value),read=()=>el.checked===true||el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true';
        if(read()!==want)await click(el,settings.trustedInput);await until(()=>read()===want);return {verified:true,value:want};
      }
      await fill(el,String(action.value),el.matches('input[type="range"]')?false:settings.trustedInput);el.blur();return {verified:true,value:el.value??el.innerText};
    }
    if(action.op==="click") {
      if(el.matches(settings.selectors.generate)||/^(start generation|generate|generate image|generate video)$/i.test(label(el)))throw Error("Use the Generate queue action so interrupted submissions cannot be replayed.");
      const before=el.getAttribute('aria-pressed')??el.getAttribute('aria-checked');
      await click(el,settings.trustedInput);
      if(el.isConnected&&el.getAttribute('role')==='radio')await until(()=>el.getAttribute('aria-checked')==='true');
      else if(el.isConnected&&['true','false'].includes(before)&&el.matches('[role="switch"],[role="checkbox"],button[aria-pressed]'))await until(()=>(el.getAttribute('aria-pressed')??el.getAttribute('aria-checked'))!==before);
    } else if(action.op==="fill")await fill(el,String(action.value||""),settings.trustedInput);
    else if(action.op==="select") {
      if(!(el instanceof HTMLSelectElement))throw Error("This is not a native select. Click the combobox and then its visible option.");
      const option=[...el.options].find(o=>o.value===action.value||o.text===action.value);if(!option)throw Error("Selection option not found.");
      el.value=option.value;el.dispatchEvent(new Event("change",{bubbles:true}));
    } else throw Error("Unknown agent action.");
    return {done:true};
  }
  function recordClick(e) {
    if(!recording)return;
    const el=e.target.closest('button,[role="radio"],[role="menuitem"],[role="option"],[role="tab"],a[href]');if(!el)return;
    try{allowedElement(el);}catch{return;}
    if(el.matches(C.DEFAULT_SELECTORS.generate)) {
      e.preventDefault();e.stopImmediatePropagation();
      runtimeMessage({type:"RECORDER_NOTE",message:"Generate was captured as a handoff. It was not clicked; use a queued scene to submit."}).catch(()=>{});return;
    }
    if(recorded.length<100)recorded.push({op:"click",selector:cssPath(el),label:label(el)});
  }
  function recordInput(e) {
    if(!recording)return;const el=e.target;
    if(!el.matches('textarea,input:not([type="file"]):not([type="password"]):not([type="email"]),[contenteditable="true"]'))return;
    const selector=cssPath(el),value=el.value??el.innerText;
    if(value.length>20000)return;
    const last=recorded.at(-1);
    if(last?.op==="fill"&&last.selector===selector)last.value=value;
    else if(recorded.length<100)recorded.push({op:"fill",selector,value});
  }
  document.addEventListener("click",recordClick,true);document.addEventListener("input",recordInput,true);
  function onMessage(message,_sender,sendResponse){
    if(!currentRuntime()){deactivate();return;}
    const respond=value=>{try{if(currentRuntime())sendResponse(value);else deactivate();}catch{deactivate();}};
    if(message.channel!=="FLOWPILOT")return;
    if(message.command==="INTERRUPT"){interrupted=true;respond({ok:true});return;}
    const handlers={
      PING:()=>({version:1,release,url:location.href}), OBSERVE:()=>observe(message.settings),
      RESET_INTERRUPT:()=>{interrupted=false;return {done:true};},
      PREPARE:()=>{interrupted=false;return prepare(message.job,message.settings,message.assetMap,message.previousPrompt);},
      SUBMIT:()=>submit(message.job,message.settings), BACK:()=>returnToGrid(message.settings),
      OPEN_RESULT:()=>openResult(message.result,message.settings), DOWNLOAD_MENU:()=>downloadMenu(message.settings),
      DOWNLOAD_CLICK:()=>downloadClick(message.settings,message.choice), AFTER:()=>recipe(message.job.afterSteps,message.settings,message.assetMap),
      PROJECT_DOWNLOAD_PREPARE:()=>prepareProjectDownload(message.settings),PROJECT_DOWNLOAD_CLICK:()=>clickProjectDownload(message.settings,message.description),
      INSTRUCTIONS_SCAN:async()=>{await openInstructions(message.settings);return {instructions:publicInstructions()};},INSTRUCTION_SAVE:()=>saveInstruction(message.instruction,message.settings),
      PICK:()=>pick(message.field),
      SELECTOR_TEST:()=>({count:query(message.selector).length,labels:query(message.selector).slice(0,8).map(label)}),
      CONTROLS:()=>query('button,[role="radio"],[role="menuitem"],[role="textbox"],textarea,input').slice(0,150).map(el=>({label:label(el)||el.placeholder||"",role:el.getAttribute("role")||el.tagName.toLowerCase(),selector:cssPath(el),disabled:!!el.disabled}))
      ,AGENT_SNAPSHOT:()=>controlSnapshot(), AGENT_ACTION:()=>agentAction(message.action,message.settings),
      AGENT_CONFIGURE:async()=>{await returnToGrid(message.settings);await creationMode(false,message.settings);return settingsFor(message.job,message.settings);},
      SETTINGS_SCAN:async()=>{
        const a=settingsAdapter(message.settings),scope=message.scope||'generation';
        if(scope==='agent'&&query('h2').some(el=>label(el)==='Agent settings'))return {settings:a.scan()};
        if(scope==='preferences'||scope==='agent') {
          await returnToGrid(message.settings);
          await a.closeModels();await a.close();if(query('[role="menu"]').length)await key('Escape',message.settings.trustedInput);
          if(scope==='agent')await creationMode(true,message.settings);
          const icon=scope==='preferences'?'settings_2':'tune',buttons=query('button').filter(el=>label(el)==='Settings'&&[...el.querySelectorAll('mat-icon')].some(n=>n.textContent.trim()===icon));
          if(buttons.length!==1)throw Error(`The ${scope} settings control is unavailable in this view.`);
          await click(buttons[0],message.settings.trustedInput);
        }else if(scope!=='current'){await returnToGrid(message.settings);await creationMode(false,message.settings);await a.open();}
        return {settings:a.scan()};
      },
      MODELS_SCAN:async()=>{await returnToGrid(message.settings);await creationMode(false,message.settings);const a=settingsAdapter(message.settings);await a.open();await a.closeModels();if(message.mode)await a.choose('Mode',message.mode);const models=await a.models();await a.closeModels();return {models};},
      SET_SETTING:async()=>{
        const a=settingsAdapter(message.settings),agentPage=query('h2').some(el=>label(el)==='Agent settings'),result=await a.set(message.name,message.value);
        if(agentPage){const save=named('button','Save');if(!save.disabled)await click(save,message.settings.trustedInput);result.saved=true;}
        return result;
      },
      RENAME_RESULT:()=>renameResult(message.result,message.newName,message.settings),
      RENAME_PROJECT:()=>renameProject(message.newName,message.settings),
      AGENT_REFERENCE:()=>addReference(message.name,message.index||0,message.job,message.settings),
      RECORD_START:()=>{recorded=[];recording=true;return {recording:true};},
      RECORD_STOP:()=>{recording=false;return {steps:recorded};},
      REPLAY:()=>{interrupted=false;return recipe(message.steps,message.settings,message.assetMap);},
      NEW_PROJECT:()=>click(named("button","New project"),false)
    };
    if(!handlers[message.command]){respond({ok:false,error:"Unknown page command."});return;}
    Promise.resolve().then(handlers[message.command]).then(data=>respond({ok:true,data}),e=>respond({ok:false,error:e.message}));
    return true;
  }
  chrome.runtime.onMessage.addListener(onMessage);
  // A heartbeat wakes the service worker; chrome.alarms provides the backup when this tab is throttled.
  heartbeatTimer=setInterval(()=>runtimeMessage({type:"HEARTBEAT"}).catch(()=>{}),3000);
})();
