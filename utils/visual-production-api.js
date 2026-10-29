const express = require('express');
const path = require('path');

function registerVisualProductionAPI(studio, protect) {
  const service=studio.scenes.proofService();
  const route=handler=>async(req,res)=>{try {res.json({success:true,result:await handler(req)});} catch(error) {res.status(error.status||400).json({error:error.message,code:error.code});}};
  const file=req=>({buffer:req.body,rightsConfirmed:req.get('x-rights-confirmed')==='true',technicalOnly:req.get('x-technical-only')==='true'});
  const send=handler=>async(req,res)=>{try {
    const filename=await handler(req), root=path.resolve(service.dataRoot);
    if (!filename || !path.resolve(filename).startsWith(root+path.sep)) return res.status(404).json({error:'Asset unavailable'});
    return res.sendFile(path.resolve(filename));
  } catch(error) {return res.status(error.status||404).json({error:error.message});}};
  studio.app.get('/api/visual-production',route(()=>service.summary()));
  studio.app.post('/api/visual-production/masters',protect,route(req=>service.propose(req.body)));
  studio.app.post('/api/visual-production/masters/:id/design-review',protect,route(req=>service.reviewDesign(req.params.id,req.body)));
  studio.app.post('/api/visual-production/masters/:id/revisions',protect,route(req=>service.reviseMaster(req.params.id,req.body)));
  studio.app.get('/api/visual-production/masters/:id/front-plan',protect,route(req=>service.characterFrontPlan(req.params.id)));
  studio.app.get('/api/visual-production/masters/:id/revision-reference',protect,send(req=>service.revisionReference(req.params.id)));
  studio.app.get('/api/visual-production/masters/:id/reference-plan/:slot',route(req=>service.referencePlan(req.params.id,req.params.slot)));
  studio.app.post('/api/visual-production/masters/:id/review',protect,route(req=>service.approveMaster(req.params.id,req.body)));
  studio.app.put('/api/visual-production/masters/:id/assets/:slot',protect,express.raw({type:'image/*',limit:'30mb'}),route(req=>service.importMaster(req.params.id,req.params.slot,file(req))));
  studio.app.get('/api/visual-production/masters/:id/assets/:slot',send(async req=>(await service.master(req.params.id))?.assets[req.params.slot]?.path));
  studio.app.post('/api/visual-production/proofs',protect,route(async req=>{
    const candidates=await (await studio.getChannelIntelligence()).recommendations();
    return service.createProof(candidates.find(item=>item.id===req.body.candidateId),req.body.masterId);
  }));
  studio.app.get('/api/visual-production/proofs/:id',route(req=>service.detail(req.params.id)));
  studio.app.post('/api/visual-production/proofs/:id/editorial-review',protect,route(req=>service.editorial(req.params.id,req.body)));
  studio.app.post('/api/visual-production/proofs/:id/lessons',protect,route(req=>service.attachLessons(req.params.id,req.body)));
  studio.app.put('/api/visual-production/proofs/:id/scenes/:sceneId/audio-import',protect,express.raw({type:['audio/*','application/octet-stream'],limit:'30mb'}),route(req=>service.importNarration(req.params.id,req.params.sceneId,file(req))));
  studio.app.put('/api/visual-production/proofs/:id/thumbnails/:briefId',protect,express.raw({type:'image/*',limit:'30mb'}),route(req=>service.importThumbnail(req.params.id,req.params.briefId,file(req))));
  studio.app.get('/api/visual-production/proofs/:id/thumbnails/:briefId',send(async req=>(await service.bundle(req.params.id)).assets.visualProof.thumbnails.find(item=>item.id===req.params.briefId)?.asset?.path));
  studio.app.post('/api/visual-production/proofs/:id/thumbnails/:briefId/select',protect,route(req=>service.selectThumbnail(req.params.id,req.params.briefId,req.body)));
  studio.app.get('/api/visual-production/proofs/:id/frames/:index',send(async req=>(await service.bundle(req.params.id)).assets.visualProof.outputQC?.frames[Number(req.params.index)]?.path));
  studio.app.post('/api/visual-production/proofs/:id/output-review',protect,route(req=>service.approveOutput(req.params.id,req.body)));
}
module.exports={registerVisualProductionAPI};
