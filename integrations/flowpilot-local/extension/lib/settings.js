/* global Event */
/* DOM-based settings adapter, shared with integration tests. */
(function(root){
  "use strict";
  function create(env) {
    const {document:doc,core:C,query,click,fill,until,getSettings}=env;
    const EventCtor=doc.defaultView?.Event||Event;
    const text=el=>C.domText(el),label=el=>C.domLabel(el);
    const disabled=el=>!!el.disabled||el.getAttribute("aria-disabled")==="true"||!!el.closest('[aria-disabled="true"]');
    function groupName(el) {
      for(let p=el,n=0;p&&n<4;p=p.parentElement,n++) {
        const aria=p.getAttribute("aria-label");if(aria)return C.normalize(aria);
        const ids=p.getAttribute("aria-labelledby");
        if(ids){const val=ids.split(/\s+/).map(id=>doc.getElementById(id)?.textContent||"").join(" ");if(C.normalize(val))return C.normalize(val);}
      }
      return "";
    }
    function groups() {
      return query('[role="radiogroup"], fieldset').map(el=>({el,name:groupName(el)||C.normalize(el.querySelector('legend')?.textContent),
        options:query('[role="radio"],input[type="radio"]',el)})).filter(g=>g.name&&g.options.length);
    }
    function checked(el){return el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-pressed')==='true'||el.checked===true;}
    function fieldName(el) {
      if(el.getAttribute('aria-label'))return C.normalize(el.getAttribute('aria-label'));
      const ids=el.getAttribute('aria-labelledby');if(ids)return C.normalize(ids.split(/\s+/).map(id=>doc.getElementById(id)?.textContent||'').join(' '));
      const parent=el.closest('label');if(parent)return text(parent);
      if(el.id){const matches=[...doc.querySelectorAll('label')].filter(x=>x.getAttribute('for')===el.id);if(matches.length===1)return text(matches[0]);}
      return el.getAttribute('placeholder')||'';
    }
    function scalarControls() {
      return query('input:not([type="hidden"]):not([type="password"]):not([type="email"]):not([type="file"]):not([type="radio"]),textarea,select,[role="switch"],[role="checkbox"],[role="slider"],button[aria-pressed]')
        .filter(el=>!el.closest('[role="radiogroup"]')&&!/^(Editable text|Search|Search assets|Agent|Agent instructions|What do you want to (?:create|change)\?|Play|Disable loop|Enable loop)$/i.test(fieldName(el)||label(el)));
    }
    function menuControls(){return query('button[aria-haspopup="menu"],button[role="combobox"]').filter(el=>/default model$/i.test(label(el))||el.closest('[role="dialog"]'));}
    function readValue(el) {
      if(el.matches('input[type="checkbox"],[role="switch"],[role="checkbox"],button[aria-pressed]'))return checked(el);
      if(el.matches('[role="slider"]:not(input)'))return el.getAttribute('aria-valuenow');
      return el.value??'';
    }
    function scan() {
      const result=groups().map(g=>({name:g.name,kind:'choice',value:label(g.options.find(checked)||{})||'',
        options:g.options.map(el=>({label:label(el),value:label(el),disabled:disabled(el)}))}));
      for(const el of scalarControls()) {
        const name=fieldName(el)||label(el);if(!name||/account|password|sign in|credit card/i.test(name))continue;
        const kind=el.matches('input[type="checkbox"],[role="checkbox"],[role="switch"],button[aria-pressed]')?'boolean':el.tagName==='SELECT'?'select':el.matches('input[type="range"],input[type="number"],[role="slider"]')?'number':'text';
        result.push({name,kind,value:readValue(el),disabled:disabled(el),min:el.getAttribute('min')||el.getAttribute('aria-valuemin'),max:el.getAttribute('max')||el.getAttribute('aria-valuemax'),
          ...(kind==='select'?{options:[...el.querySelectorAll('option')].map(o=>({label:text(o),value:o.value,disabled:!!o.disabled}))}:{})});
      }
      const model=query('button[aria-label="Select model family"]');
      if(model.length===1)result.push({name:'Model',kind:'model',value:text(model[0]),options:[]});
      for(const el of menuControls()){const name=label(el);if(name==='Select model family')continue;result.push({name,kind:'menu',value:text(el),options:[],disabled:disabled(el)});}
      return result;
    }
    function findGroup(name) {
      const matches=groups().filter(g=>C.normalize(g.name).toLowerCase()===C.normalize(name).toLowerCase());
      if(matches.length!==1)throw Error(`Setting “${name}” has ${matches.length} matching groups. Read the current settings and use an exact available name.`);
      return matches[0];
    }
    async function choose(name,value) {
      const g=findGroup(name),choice=C.matchSettingOption(g.options.map(el=>({label:label(el),el})),value);
      const el=choice.el;if(disabled(el))throw Error(`Flow disabled ${name}: ${value}.`);
      if(!checked(el))await click(el,getSettings().trustedInput);
      await until(()=>{try{return findGroup(name).options.some(e=>label(e)===choice.label&&checked(e));}catch{return false;}});
      return {name,value};
    }
    async function set(name,value) {
      if(name.toLowerCase()==='model')return selectModel(value);
      if(groups().some(g=>g.name.toLowerCase()===name.toLowerCase()))return choose(name,value);
      const menus=menuControls().filter(el=>label(el).toLowerCase()===name.toLowerCase());
      if(menus.length===1)return selectMenu(menus[0],value);
      const list=scalarControls().filter(el=>(fieldName(el)||label(el)).toLowerCase()===name.toLowerCase());
      if(list.length!==1)throw Error(`Setting “${name}” has ${list.length} matching fields. Open the correct panel and scan again.`);
      const el=list[0];if(disabled(el))throw Error(`Flow disabled the ${name} setting.`);
      const isBool=el.matches('input[type="checkbox"],[role="switch"],[role="checkbox"],button[aria-pressed]');
      if(isBool) {
        const desired=C.booleanValue(value);if(readValue(el)!==desired)await click(el,getSettings().trustedInput);
        await until(()=>readValue(el)===desired);
      } else if(el.tagName==='SELECT') {
        const choices=[...el.querySelectorAll('option')],matches=choices.filter(o=>o.value===String(value)||C.optionKey(text(o))===C.optionKey(value));
        if(matches.length!==1||matches[0].disabled)throw Error(`The requested ${name} option is missing or disabled.`);
        el.value=matches[0].value;el.dispatchEvent(new EventCtor('input',{bubbles:true}));el.dispatchEvent(new EventCtor('change',{bubbles:true}));
        await until(()=>el.value===matches[0].value);
      } else {
        if(el.matches('[role="slider"]:not(input)'))throw Error('This custom slider requires trusted keyboard actions through the Agent control inspector.');
        if(el.matches('input[type="range"],input[type="number"]')) {
          const n=Number(value),lo=el.getAttribute('min'),hi=el.getAttribute('max');
          if(!Number.isFinite(n)||(lo!==null&&n<Number(lo))||(hi!==null&&n>Number(hi)))throw Error(`${name} is outside its displayed range.`);
        }
        await fill(el,String(value),getSettings().trustedInput);el.blur();
        await until(()=>String(readValue(el))===String(value));
      }
      return {name,value:readValue(el),verified:true};
    }
    const isOpen=()=>groups().some(g=>g.name==='Mode');
    async function closeModels(){if(query('button[aria-label="Select model family"][aria-expanded="true"]').length){if(!env.key)throw Error('Close the model menu before continuing.');await env.key('Escape',getSettings().trustedInput);await until(()=>!query('button[aria-label="Select model family"][aria-expanded="true"]').length);}}
    async function open() {
      if(isOpen())return;
      if(env.dismissMenus)await env.dismissMenus();
      const triggers=query(getSettings().selectors.settings);if(triggers.length!==1)throw Error('Open standard creation mode, with native Flow Agent off, to change generation settings.');
      await click(triggers[0],getSettings().trustedInput);await until(isOpen);
    }
    async function close(){if(isOpen()){const t=query(getSettings().selectors.settings);if(t.length===1)await click(t[0],getSettings().trustedInput);await until(()=>!isOpen());}}
    async function models() {
      await open();const triggers=query('button[aria-label="Select model family"]');if(triggers.length!==1)throw Error('Model selector is unavailable in this mode.');
      if(triggers[0].getAttribute('aria-expanded')!=='true')await click(triggers[0],getSettings().trustedInput);
      await until(()=>query('[role="menuitem"],[role="option"]').length>0);
      return query('[role="menuitem"],[role="option"]').map(el=>({label:label(el),disabled:disabled(el)}));
    }
    async function selectModel(requested) {
      const button=query('button[aria-label="Select model family"]')[0];
      if(button&&C.optionKey(text(button))===C.optionKey(requested))return {model:text(button),verified:true};
      const options=await models(),match=C.matchOption(options,requested,'model');
      if(match.disabled)throw Error(`Flow disabled model ${match.label}.`);
      const candidates=query('[role="menuitem"],[role="option"]').filter(el=>label(el)===match.label);
      if(candidates.length!==1)throw Error('Model menu changed. Scan it again.');
      await click(candidates[0],getSettings().trustedInput);
      await until(()=>{const b=query('button[aria-label="Select model family"]')[0];return b&&C.optionKey(text(b))===C.optionKey(match.label);});
      return {model:match.label,verified:true};
    }
    async function selectMenu(button,value) {
      if(disabled(button))throw Error('Flow disabled this selector.');
      const name=label(button);await click(button,getSettings().trustedInput);
      await until(()=>query('[role="menuitem"],[role="option"]').length>0);
      const items=query('[role="menuitem"],[role="option"]'),choice=C.matchOption(items.map(el=>({label:label(el),disabled:disabled(el),el})),value,'menu option');
      if(choice.disabled)throw Error('The requested menu option is disabled.');await click(choice.el,getSettings().trustedInput);
      await until(()=>{const now=menuControls().find(el=>label(el)===name);return now&&C.optionKey(text(now))===C.optionKey(choice.label);});
      return {name,value:choice.label,verified:true};
    }
    async function configure(job) {
      await open();
      await closeModels();
      await choose('Mode',job.mode);
      if(job.mode==='Video')await choose('Video type',job.videoType);
      // A model switch can reset ratio, duration, resolution, and output count.
      if(job.model)await selectModel(job.model);
      if(job.mode==='Video')await choose('Video type',job.videoType);
      await choose('Aspect ratio',job.ratio);
      const extras={...job.flowSettings};
      if(job.resolution)extras[job.mode==='Video'?'Video resolution':'Image resolution']=job.resolution;
      if(job.duration)extras['Video duration']=job.duration;
      for(const [name,value] of Object.entries(extras))await set(name,value);
      await choose('Output count',`x${job.outputs}`);
      const snapshot=scan();
      C.verifySettings(job,snapshot);
      await close();return {verified:true,settings:snapshot};
    }
    async function verify(job){await open();const snapshot=scan();C.verifySettings(job,snapshot);await close();return {verified:true,settings:snapshot};}
    return {open,close,scan,models,closeModels,selectModel,choose,set,configure,verify,checked,readValue};
  }
  root.FlowSettings={create};if(typeof module==='object'&&module.exports)module.exports=root.FlowSettings;
})(globalThis);
