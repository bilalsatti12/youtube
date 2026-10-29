// Actual content-script messages against a visible-DOM fixture; no browser or provider calls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const C=require('../extension/lib/core');
const script=fs.readFileSync(path.join(__dirname,'../extension/content.js'),'utf8');
const warning='Could not connect to the reCAPTCHA service. Please check your internet connection and reload to get a reCAPTCHA challenge.';
const candidates='div,span,p,[role="alert"],[role="status"]';

function node(text,options={}){
  return {innerText:text,hidden:false,display:'block',visibility:'visible',...options,
    getBoundingClientRect(){return {width:this.zeroSize?0:100,height:20};},
    closest(selector){return selector==='[aria-hidden="true"], [hidden]'?(this.hidden?this:null):(this.authored&&selector.split(',').includes(this.authored)?this:null);},
    querySelector(selector){return this.authoredChild&&selector.split(',').includes(this.authoredChild)?this:null;}};
}
function fixture(nodes){
  let listener,clicks=0;const sent=[];
  const iframe={get contentDocument(){throw Error('Frames must not be inspected.');}};
  const document={title:'Flow',addEventListener(){},removeEventListener(){},querySelector:()=>null,
    querySelectorAll(selector){
      if(selector===candidates)return nodes;
      if(selector==='iframe')return [iframe];
      if(selector===C.DEFAULT_SELECTORS.prompt)return [node('Aru front prompt',{authored:'[role="textbox"]'})];
      if(selector===C.DEFAULT_SELECTORS.generate)return [{...node('Start generation'),click(){clicks++;}}];
      return [];
    }};
  const runtime={id:'a'.repeat(32),getManifest:()=>({version:'1.3.1'}),onMessage:{addListener:fn=>{listener=fn;},removeListener(){}},sendMessage:async message=>{sent.push(message);return {ok:true};}};
  const context=vm.createContext({chrome:{runtime},FlowCore:C,document,location:{href:'https://flow.google.com/project/11111111-2222-4333-8444-555555555555'},getComputedStyle:el=>({display:el.display,visibility:el.visibility}),setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout});
  vm.runInContext(script,context,{filename:'content.js'});
  const command=(command,extra={})=>new Promise(resolve=>listener({channel:'FLOWPILOT',command,settings:C.DEFAULT_SETTINGS,...extra},{},resolve));
  return {command,sent,get clicks(){return clicks;}};
}

test('standalone visible provider service warning is observed and pauses an already submitted job without resubmission',async()=>{
  const h=fixture([node(warning.replaceAll(' ','\n '))]);
  const observed=await h.command('OBSERVE');assert.equal(observed.ok,true);assert.match(observed.data.blocker,/reCAPTCHA service/);
  const job={id:'existing-reserved-job',status:'submitted',submittedAt:1234,baseline:[],results:[],outputs:1,mode:'Image',prompt:'Aru front prompt'};
  const decision=C.completionDecision(job,observed.data);assert.equal(decision.kind,'review');assert.match(decision.reason,/no automatic resubmission/);
  const submitted=await h.command('SUBMIT',{job});assert.equal(submitted.ok,false);assert.match(submitted.error,/reCAPTCHA service/);
  assert.equal(h.clicks,0);assert.deepEqual(h.sent,[]);assert.equal(job.submittedAt,1234);assert.equal(job.status,'submitted');
});

test('hidden warning copies and normal reCAPTCHA badges do not become provider errors',async()=>{
  for(const candidate of [node(warning,{hidden:true}),node(warning,{zeroSize:true}),node(warning,{display:'none'}),node(warning,{visibility:'hidden'}),node('protected by reCAPTCHA'),node('reCAPTCHA Privacy - Terms'),node('Could not connect to another service.')]){
    const observed=await fixture([candidate]).command('OBSERVE');assert.equal(observed.ok,true);assert.equal(observed.data.blocker,null);
  }
});

test('quoted warning text in prompts, media captions or their wrappers does not pause the job',async()=>{
  const containers=['input','textarea','[contenteditable]','[role="textbox"]','[role="listbox"]','[role="option"]','flow-base-prompt-box','flow-grid-tile-container','[data-media-id]','pre','code'];
  const copies=containers.flatMap(selector=>[node(warning,{authored:selector}),node(warning,{authoredChild:selector})]);
  for(const candidate of [...copies,node(`Render the words: ${warning}`)]){
    const observed=await fixture([candidate]).command('OBSERVE');assert.equal(observed.ok,true);assert.equal(observed.data.blocker,null);
  }
});
