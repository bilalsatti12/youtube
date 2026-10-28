/* global indexedDB, btoa */
(function(root) {
  "use strict";
  const open = () => new Promise((resolve, reject) => {
    const r = indexedDB.open("flowpilot-local", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("assets", {keyPath:"id"});
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  async function operation(mode, fn) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", mode), req = fn(tx.objectStore("assets"));
        let result; req.onsuccess = () => { result = req.result; };
        tx.oncomplete = () => resolve(result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || Error("Asset transaction aborted."));
      });
    } finally { db.close(); }
  }
  root.FlowAssets = {
    put: asset=>operation("readwrite", s=>s.put(asset)), get:id=>operation("readonly",s=>s.get(id)),
    list:()=>operation("readonly",s=>s.getAll()), remove:id=>operation("readwrite",s=>s.delete(id)),
    async pack(id) {
      const a = await this.get(id); if (!a) throw Error("This image is missing. Add it again in Assets.");
      const bytes = new Uint8Array(await a.blob.arrayBuffer()); let binary = "";
      for (let i=0; i<bytes.length; i+=32768) binary += String.fromCharCode(...bytes.subarray(i,i+32768));
      return {name:a.name,type:a.type,base64:btoa(binary)};
    }
  };
})(globalThis);
