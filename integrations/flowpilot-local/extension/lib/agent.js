(function(root){
  "use strict";
  const norm=s=>String(s||"").replace(/\s+/g," ").trim();
  function localPlan(text,defaults={}) {
    if(!norm(text))throw Error("Write an agent task first.");
    const header=text.split(/(?:^|\n)\s*prompt\s*:/i)[0],steps=[];
    const mode=/\bvideo\b/i.test(header)?"Video":/\bimage\b|image banao/i.test(header)?"Image":defaults.inputMode||"Video";
    const config={mode,
      videoType:/frames|start frame|end frame/i.test(header)?"Frames":/ingredients?/i.test(header)?"Ingredients":(defaults.videoType||"Ingredients"),
      ratio:text.match(/\b(16:9|9:16|1:1|4:3|3:4)\b/)?.[1]||(/vertical|portrait|seedhi/i.test(text)?"9:16":defaults.ratio||"16:9"),
      outputs:Number(text.match(/(?:outputs?|variations?|x)\s*[:=]?\s*([1-4])\b/i)?.[1]||defaults.outputs||1),
      model:text.match(/(?:model\s*[:=]\s*)([^\n;]+)/i)?.[1]?.trim()||defaults.model||""};
    config.resolution=header.match(/(?:resolution|quality)\s*[:=]\s*([^\n;]+)/i)?.[1]?.trim()||'';
    config.duration=header.match(/duration\s*[:=]\s*([^\n;]+)/i)?.[1]?.trim()||'';
    const flowSettings=header.match(/flow settings\s*:\s*(\{[^\n]+\})/i)?.[1];if(flowSettings)config.flowSettings=JSON.parse(flowSettings);
    const mediaName=header.match(/media name\s*:\s*([^\n]+)/i)?.[1]?.trim()||'',downloadName=header.match(/(?:download name|file name)\s*:\s*([^\n]+)/i)?.[1]?.trim()||'';
    const nativeAgent=/native (?:flow )?agent|flow agent (?:on|mode)/i.test(text);
    const promptMatch=text.match(/(?:^|\n)\s*prompt\s*:\s*([\s\S]+)$/i);
    const prompt=promptMatch?.[1].replace(/\n\s*(?:generate|download|run)(?:\s+(?:and|then|aur)\s+download)?\s*[.!]?\s*$/i,"").trim();
    const references=[...text.matchAll(/(?:reference|add to prompt|ingredient)\s*:\s*([^\n;]+)/gi)].map(m=>m[1].replace(/^["']|["']$/g,"").trim());
    const explicit=[];
    for(const line of text.split("\n")) {
      let m;
      if((m=line.match(/^\s*click\s+["“]([^"”]+)["”]\s*$/i)))explicit.push({op:"click_label",label:m[1]});
      else if((m=line.match(/^\s*fill\s+["“]([^"”]+)["”]\s*=\s*([\s\S]+)$/i)))explicit.push({op:"fill_label",label:m[1],value:m[2]});
      else if((m=line.match(/^\s*key\s+(Escape|Tab|ArrowDown|ArrowUp)\s*$/i)))explicit.push({op:"key",value:["Escape","Tab","ArrowDown","ArrowUp"].find(k=>k.toLowerCase()===m[1].toLowerCase())});
      else if((m=line.match(/^\s*rename\s+["“]([^"”]+)["”]\s+to\s+["“]([^"”]+)["”]\s*$/i)))explicit.push({op:'rename_media',label:m[1],newName:m[2]});
      else if((m=line.match(/^\s*rename project\s+to\s+["“]([^"”]+)["”]\s*$/i)))explicit.push({op:'rename_project',newName:m[1]});
      else if((m=line.match(/^\s*setting\s+["“]([^"”]+)["”]\s*=\s*(.+)$/i)))explicit.push({op:'set_setting',name:m[1],value:['true','false'].includes(m[2].trim())?m[2].trim()==='true':m[2].trim()});
      else if((m=line.match(/^\s*wait\s+(\d+)\s*$/i)))explicit.push({op:"wait",ms:Math.min(5000,Number(m[1])*1000)});
      else if(/^\s*download project\s*$/i.test(line))explicit.push({op:'download_project'});
    }
    if(explicit.length&&!prompt)return {engine:"local",steps:explicit,summary:"Run the explicit visible-control commands in order."};
    if(!prompt&&!/set|setting|ratio|outputs?|model\s*:|video mode|image mode/i.test(text))throw Error("Local mode understands settings and explicit click/fill commands. For generation, put the scene after a new line starting Prompt:. Use AI mode for unrestricted natural-language tasks.");
    if(prompt) {
      steps.push({op:"generate",job:{title:text.match(/(?:^|\n)title\s*:\s*([^\n]+)/i)?.[1]||"Agent scene",prompt,...config,references,flowAgent:nativeAgent,mediaName,downloadName}});
    } else steps.push({op:"configure",...config});
    return {engine:"local",steps,summary:prompt?"Prepare the scene, generate it once, monitor, and download using queue settings.":"Apply these settings in the visible Flow interface."};
  }
  function validateAIAction(action) {
    if(!action||typeof action!=="object")throw Error("AI returned no action.");
    const ops=["click","fill","select","set","hover","key","scroll","wait","configure","set_setting","rename_media","rename_project","add_reference","generate","download","download_project","done"];
    if(!ops.includes(action.op))throw Error("AI returned an unsupported action.");
    if(["click","fill","select","set","hover"].includes(action.op)&&!/^c\d+$/.test(action.controlId||""))throw Error("AI must select a control from the current page snapshot.");
    if(action.op==="generate"&&(!action.job||typeof action.job.prompt!=="string"))throw Error("Generate requires a complete scene prompt.");
    if(action.op==="add_reference"&&typeof action.name!=="string")throw Error("Reference name is required.");
    if(['rename_media','rename_project'].includes(action.op)&&(!action.newName||String(action.newName).length>200))throw Error('Use a new title between 1 and 200 characters.');
    return action;
  }
  root.FlowAgent={localPlan,validateAIAction};
  if(typeof module==="object"&&module.exports)module.exports=root.FlowAgent;
})(globalThis);
