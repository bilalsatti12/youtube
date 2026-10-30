const express=require('express');
const {ManualProductionService}=require('./manual-production-service');

function registerManualProductionAPI(studio,protect){
  const service=new ManualProductionService(studio.db,studio.scenes);
  studio.manualProduction=service;studio.scenes.manualProduction=service;
  const base='/api/content/:id/manual-flow';
  const route=handler=>async(req,res)=>{try{return res.json({success:true,result:await handler(req)});}catch(error){return res.status(error.status||400).json({error:error.message,code:error.code,blockers:error.blockers});}};
  const file=req=>({buffer:req.body,fileName:req.get('x-file-name'),rightsConfirmed:req.get('x-rights-confirmed')==='true',expectedRevision:Number(req.get('x-shot-revision'))});
  const send=handler=>async(req,res)=>{try{const filename=await handler(req);if(!filename)return res.status(404).json({error:'Exact imported media is unavailable'});return res.sendFile(await service.safePath(filename));}catch(error){return res.status(error.status||404).json({error:error.message});}};
  studio.app.get(base,route(req=>service.status(req.params.id,req.query)));
  studio.app.get(`${base}/manifest`,route(async req=>{
    const detail=await service.status(req.params.id),shots=await service.shots(req.params.id);
    return {...detail,shots:shots.map(shot=>({...shot,asset:shot.asset?{sha256:shot.asset.sha256,width:shot.asset.width,height:shot.asset.height,url:`/api/content/${encodeURIComponent(req.params.id)}/manual-flow/shots/${encodeURIComponent(shot.id)}/asset`}:null,assetHistory:undefined}))};
  }));
  for(const [suffix,method] of [['prepare','prepare'],['approve-storyboard','approveStoryboard'],['identity-policy','identityPolicy'],['progress','progress'],['alignment','alignment'],['reconcile','reconcile'],['render','render'],['output-review','outputReview']])studio.app.post(`${base}/${suffix}`,protect,route(req=>service[method](req.params.id,req.body)));
  studio.app.post(`${base}/alignment/automatic`,protect,route(req=>service.automaticAlignment(req.params.id,req.body)));
  studio.app.post(`${base}/alignment/draft`,protect,route(req=>service.automaticAlignment(req.params.id,req.body,true)));
  studio.app.post(`${base}/alignment/review`,protect,route(req=>service.reviewAlignment(req.params.id,req.body)));
  studio.app.patch(`${base}/shots/:shotId`,protect,route(req=>service.update(req.params.id,req.params.shotId,req.body)));
  studio.app.put(`${base}/shots/:shotId/asset`,protect,express.raw({type:'image/*',limit:'30mb'}),route(req=>service.importImage(req.params.id,req.params.shotId,file(req))));
  studio.app.get(`${base}/shots/:shotId/asset`,send(async req=>(await service.shot(req.params.id,req.params.shotId)).asset?.path));
  studio.app.post(`${base}/shots/:shotId/review`,protect,route(req=>service.review(req.params.id,req.params.shotId,req.body)));
  for(const kind of ['split','merge'])studio.app.post(`${base}/${kind}`,protect,route(req=>service.restructure(req.params.id,req.body,kind)));
  studio.app.post(`${base}/shots/:shotId/move`,protect,route(req=>service.restructure(req.params.id,{...req.body,shotId:req.params.shotId},'move')));
  studio.app.put(`${base}/narration`,protect,express.raw({type:['audio/*','application/octet-stream'],limit:'100mb'}),route(req=>service.importNarration(req.params.id,file(req))));
  studio.app.get(`${base}/narration`,send(async req=>service.state(await service.bundle(req.params.id)).narration?.path));
  studio.app.get(`${base}/output`,send(async req=>service.state(await service.bundle(req.params.id)).output?.path));
  return service;
}
module.exports={registerManualProductionAPI};
