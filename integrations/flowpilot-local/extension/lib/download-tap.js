/* global HTMLAnchorElement */
/* Observe a native DOM download initiated by the selected Flow tab. */
(function(root){
  "use strict";
  function install(nonce) {
    window.__flowpilotDownloadTap?.cleanup?.();
    const original=HTMLAnchorElement.prototype.click,urls=[];
    const tap={nonce,urls,expires:Date.now()+30000,cleanup:null};
    const capture=a=>{
      if(Date.now()>tap.expires||!a?.hasAttribute?.('download'))return;
      const href=a.href;if(!/^(https:\/\/|blob:)/.test(href))return;
      if(!urls.includes(href))urls.push(href);
    };
    function wrapper(...args){capture(this);return original.apply(this,args);}
    function listener(event){const a=event.target?.closest?.('a[download]');if(a)capture(a);}
    tap.cleanup=()=>{document.removeEventListener('click',listener,true);if(HTMLAnchorElement.prototype.click===wrapper)HTMLAnchorElement.prototype.click=original;};
    HTMLAnchorElement.prototype.click=wrapper;document.addEventListener('click',listener,true);window.__flowpilotDownloadTap=tap;
    setTimeout(()=>{tap.cleanup();if(window.__flowpilotDownloadTap===tap)setTimeout(()=>{if(window.__flowpilotDownloadTap===tap)delete window.__flowpilotDownloadTap;},30000);},30000);
    return {armed:true};
  }
  function read(nonce){const tap=window.__flowpilotDownloadTap;return tap?.nonce===nonce?{urls:[...tap.urls]}:{urls:[]};}
  root.FlowDownloadTap={install,read};if(typeof module==='object'&&module.exports)module.exports=root.FlowDownloadTap;
})(globalThis);
