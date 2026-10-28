/* global FlowPilotPanel, FlowCore, FlowAssets */
(() => {
  'use strict';
  const P=FlowPilotPanel,C=FlowCore,$=id=>document.getElementById(id),esc=P.esc;
  let fields=[],media=[],instructions=[];
  function bind(id,fn){$(id).addEventListener('click',async()=>{try{await fn();}catch(e){P.notice(e.message,true);}});}
  function renderSettings(result) {
    fields=result.settings||[];
    $('flowSettingsList').classList.remove('empty');
    $('flowSettingsList').innerHTML=fields.length?fields.map((f,i)=>{
      let input;
      if(f.kind==='boolean')input=`<select data-field="${i}"><option value="true" ${f.value===true?'selected':''}>On</option><option value="false" ${f.value===false?'selected':''}>Off</option></select>`;
      else if(f.options?.length)input=`<select data-field="${i}">${f.options.map(o=>`<option value="${esc(o.value)}" ${C.optionKey(o.value)===C.optionKey(f.value)?'selected':''} ${o.disabled?'disabled':''}>${esc(o.label)}${o.disabled?' · unavailable':''}</option>`).join('')}</select>`;
      else input=`<input data-field="${i}" value="${esc(f.value)}" ${f.kind==='number'?'type="number"':'type="text"'} ${f.min!=null?`min="${esc(f.min)}"`:''} ${f.max!=null?`max="${esc(f.max)}"`:''} ${f.kind==='model'?'list="modelSuggestions"':''}>`;
      return `<div class="live-field"><label>${esc(f.name)}<small>Current: ${esc(f.value)}</small></label><div class="row">${input}<button data-apply-setting="${i}" class="secondary" ${f.disabled?'disabled':''}>Apply</button></div></div>`;
    }).join(''):'<div class="empty">No supported fields in this view. Open the desired settings panel, then scan Currently open controls.</div>';
    for(const [name,id] of [['Mode','sceneMode'],['Video type','sceneVideoType'],['Aspect ratio','sceneRatio'],['Output count','sceneOutputs'],['Model','sceneModel']]){
      const f=fields.find(x=>x.name===name);if(f)$(id).value=name==='Output count'?String(f.value).replace(/^x/,''):f.value;
    }
    for(const [name,id] of [['Video resolution','resolutionSuggestions'],['Image resolution','resolutionSuggestions'],['Video duration','durationSuggestions']]){
      const f=fields.find(x=>x.name===name);if(f)$(id).innerHTML=f.options.filter(o=>!o.disabled).map(o=>`<option value="${esc(o.value)}">`).join('');
    }
  }
  async function scan(scope=$('flowSettingsScope').value){renderSettings(await P.api('SETTINGS_SCAN',{scope}));}
  async function models(){const result=await P.api('MODELS_SCAN',{mode:$('sceneMode').value});$('modelSuggestions').innerHTML=result.models.filter(m=>!m.disabled).map(m=>`<option value="${esc(m.label)}">`).join('');P.notice(`Read ${result.models.length} current model options. Choose an enabled exact name.`);await scan('current');}
  bind('scanFlowSettings',()=>scan());bind('scanFlowModels',models);bind('readSceneModels',models);
  bind('closeFlowControls',async()=>{await P.api('CLOSE_FLOW_CONTROLS');P.notice('Returned to the media grid.');});
  $('flowSettingsList').addEventListener('click',async e=>{
    const button=e.target.closest('[data-apply-setting]');if(!button)return;
    const index=Number(button.dataset.applySetting),field=fields[index],input=$('flowSettingsList').querySelector(`[data-field="${index}"]`);
    try{button.disabled=true;const value=field.kind==='boolean'?input.value==='true':field.kind==='number'?Number(input.value):input.value;await P.api('SET_SETTING',{name:field.name,value});P.notice(`Verified ${field.name}: ${value}`);await scan($('flowSettingsScope').value==='agent'?'agent':'current');await P.refresh();}catch(err){P.notice(err.message,true);}finally{button.disabled=false;}
  });
  async function scanMedia(){
    const snapshot=await P.api('MEDIA_SCAN');media=snapshot.cards.filter(c=>c.ready);$('projectNewTitle').value=snapshot.title;
    $('flowMediaList').innerHTML=media.map((m,i)=>`<article class="media-row"><strong>${esc(m.label)}</strong><small>${esc(m.type)}</small><label>Flow title<input data-media-title="${i}" value="${esc(m.label)}"></label><button data-rename-media="${i}" class="secondary">Rename in Flow</button><label class="spaced">Download filename<input data-media-file="${i}" placeholder="${esc(C.safeStem(m.label))}.${m.type==='video'?'mp4':'png'}"></label><button data-save-media="${i}" class="secondary">Download as…</button></article>`).join('')||'<div class="empty">No ready media visible in the main grid.</div>';
  }
  bind('scanFlowMedia',scanMedia);
  bind('downloadFlowProject',async()=>{await P.api('AGENT_PROJECT_DOWNLOAD',{downloadName:$('projectZipName').value.trim()});P.show('queue');await P.refresh();P.notice('Preparing the native project media ZIP. Its download is tracked in Queue.');});
  function instructionForm(){const value=$('instructionSelect').value,item=value===''?null:instructions[Number(value)];$('instructionTitle').value=item?.title||'';$('instructionDescription').value=item?.description||'';$('instructionActive').checked=item?.active??true;}
  async function readInstructions(){const result=await P.api('INSTRUCTIONS_SCAN');instructions=result.instructions;$('instructionSelect').innerHTML='<option value="">+ New instruction</option>'+instructions.map((item,i)=>`<option value="${i}">${esc(item.title||'(untitled)')}${item.active?'':' · inactive'}</option>`).join('');$('instructionSelect').value='';instructionForm();P.notice(`Read ${instructions.length} project Agent instruction(s).`);}
  $('instructionSelect').addEventListener('change',instructionForm);
  bind('readAgentInstructions',readInstructions);
  bind('saveAgentInstruction',async()=>{
    const previous=$('instructionSelect').value===''?null:instructions[Number($('instructionSelect').value)];
    const instruction=C.validateInstruction({oldTitle:previous?.title||'',title:$('instructionTitle').value,description:$('instructionDescription').value,active:$('instructionActive').checked});
    const result=await P.api('INSTRUCTION_SAVE',{instruction});instructions=result.instructions;P.notice('Agent instruction saved and verified after reopening.');
    $('instructionSelect').innerHTML='<option value="">+ New instruction</option>'+instructions.map((item,i)=>`<option value="${i}">${esc(item.title||'(untitled)')}</option>`).join('');$('instructionSelect').value=String(instructions.findIndex(x=>x.title===instruction.title));instructionForm();
  });
  bind('renameFlowProject',async()=>{await P.api('RENAME_PROJECT',{newName:$('projectNewTitle').value});await P.refresh();P.notice('Flow project title verified.');});
  $('flowMediaList').addEventListener('click',async e=>{
    const rename=e.target.closest('[data-rename-media]'),save=e.target.closest('[data-save-media]');if(!rename&&!save)return;
    const index=Number((rename||save).dataset[rename?'renameMedia':'saveMedia']),item=media[index];
    try{
      if(rename){await P.api('RENAME_MEDIA',{key:item.key,newName:$('flowMediaList').querySelector(`[data-media-title="${index}"]`).value});await scanMedia();P.notice('Media title saved and verified in the grid.');}
      else {const name=$('flowMediaList').querySelector(`[data-media-file="${index}"]`).value.trim();if(!name)throw Error('Enter a download filename first.');await P.api('AGENT_DOWNLOAD',{key:item.key,downloadName:name});P.show('queue');P.notice('Downloading the existing result with your chosen name.');}
      await P.refresh();
    }catch(err){P.notice(err.message,true);}
  });
  $('assetList').addEventListener('click',async e=>{
    const id=e.target.closest('[data-rename-asset]')?.dataset.renameAsset;if(!id)return;
    try{
      const asset=await FlowAssets.get(id);if(!asset)return;
      const name=prompt('New upload filename (the original file on your disk is unchanged):',asset.name);if(name===null)return;
      const ext=C.downloadExtension({mime:asset.type,filename:asset.name},'Image');
      asset.name=C.safeStem(name.replace(/\.(png|jpe?g|webp)$/i,''))+'.'+ext;
      await FlowAssets.put(asset);await P.loadAssets();P.notice('Local asset name updated for future uploads.');
    }catch(err){P.notice(err.message,true);}
  });
})();
