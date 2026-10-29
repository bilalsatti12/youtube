const express=require('express');
const {FlowPilotService}=require('./flowpilot-service');
function registerFlowPilotAPI(studio,protect) {
  const service=new FlowPilotService(studio.db,studio.scenes);studio.flowpilot=service;
  const root='/api/flowpilot',bridge=root+'/bridge';
  studio.app.use(root,(req,res,next)=>{
    const address=req.socket.remoteAddress,port=req.socket.localPort;
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)|| ![`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`].includes(req.get('host')))return res.status(403).json({error:'FlowPilot control is restricted to exact loopback host and port'});
    res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');next();
  });
  const route=handler=>async(req,res)=>{try{return res.json({success:true,result:await handler(req)});}catch(e){return res.status(e.status||400).json({error:e.message});}};
  studio.app.use(bridge,async(req,res,next)=>{
    const origin=req.get('origin');
    if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin||''))return res.status(403).json({error:'Only the paired Chrome extension may use the bridge'});
    const pairing=req.path==='/pair',restoring=['/restore-preview','/restore-connection'].includes(req.path);
    if(!pairing && (await service.pairing())?.origin!==origin)return res.status(403).json({error:'Extension origin is not paired'});
    res.set('Access-Control-Allow-Origin',origin);res.vary('Origin');
    if(req.method==='OPTIONS') {
      res.set('Access-Control-Allow-Methods','GET, POST, PUT, OPTIONS');
      res.set('Access-Control-Allow-Headers','Authorization, Content-Type, x-production-id, x-scene-id, x-target-kind, x-master-id, x-master-revision, x-reference-slot, x-contract-hash, x-extension-job-id, x-file-name, x-download-id');
      res.set('Access-Control-Allow-Private-Network','true');return res.status(204).end();
    }
    if(pairing||restoring)return next();
    try {req.flowpilotPair=await service.authenticate(String(req.get('authorization')||'').replace(/^Bearer /,''),origin);return next();}
    catch(e){return res.status(e.status||401).json({error:e.message});}
  });
  studio.app.get(root+'/local/status',protect,route(()=>service.status()));
  studio.app.post(root+'/local/pairing-code',protect,route(()=>service.pairingCode()));
  studio.app.get(root+'/local/masters/:masterId/front/readiness',protect,route(req=>service.characterReadiness(req.params.masterId)));
  studio.app.post(root+'/local/masters/:masterId/front/prepare',protect,route(req=>service.prepareCharacter(req.params.masterId,req.body)));
  studio.app.get(root+'/local/productions/:productionId/scenes/:sceneId/readiness',protect,route(req=>service.readiness(req.params.productionId,req.params.sceneId)));
  studio.app.post(root+'/local/productions/:productionId/scenes/:sceneId/prepare',protect,route(req=>service.prepare(req.params.productionId,req.params.sceneId,req.body)));
  studio.app.post(root+'/local/jobs/:id/authorize',protect,route(req=>service.authorize(req.params.id,req.body)));
  studio.app.post(root+'/local/jobs/:id/connection-recovery-code',protect,route(req=>service.connectionRecoveryCode(req.params.id,req.body)));
  studio.app.post(root+'/local/jobs/:id/cancel',protect,route(req=>service.cancel(req.params.id,req.body)));
  studio.app.post(bridge+'/pair',route(req=>service.pair(req.body,req.get('origin'))));
  studio.app.post(bridge+'/restore-preview',route(req=>service.restorePreview(req.body,req.get('origin'))));
  studio.app.post(bridge+'/restore-connection',route(req=>service.restoreConnection(req.body,req.get('origin'))));
  studio.app.post(bridge+'/poll',route(req=>service.poll(req.flowpilotPair,req.body)));
  studio.app.post(bridge+'/jobs/:id/status',route(req=>service.updateStatus(req.flowpilotPair,req.params.id,req.body)));
  studio.app.post(bridge+'/jobs/:id/renew-authorization',route(req=>service.renewAuthorization(req.flowpilotPair,req.params.id,req.body)));
  studio.app.post(bridge+'/jobs/:id/continue-preparation',route(req=>service.continuePreparation(req.flowpilotPair,req.params.id,req.body)));
  const sendReference=async(req,res)=>{
    try {const ref=await service.reference(req.flowpilotPair,req.params.id,req.params.referenceId);res.type(ref.type).send(ref.buffer);}catch(e){res.status(e.status||400).json({error:e.message});}
  };
  studio.app.get(bridge+'/jobs/:id/references/:referenceId',sendReference);
  // Privileged Chrome GETs can omit Origin. A JSON POST retains the exact paired-origin check.
  studio.app.post(bridge+'/jobs/:id/references/:referenceId',sendReference);
  studio.app.put(bridge+'/jobs/:id/result',express.raw({type:['image/png','image/jpeg','image/webp'],limit:'30mb'}),route(async req=>{
    const identity={productionId:req.get('x-production-id'),sceneId:req.get('x-scene-id'),contractHash:req.get('x-contract-hash'),extensionJobId:req.get('x-extension-job-id')};
    if(req.get('x-target-kind'))identity.target={kind:req.get('x-target-kind'),masterId:req.get('x-master-id'),masterRevision:Number(req.get('x-master-revision')),slot:req.get('x-reference-slot')};
    const result=await service.importResult(req.flowpilotPair,req.params.id,identity,
      {buffer:req.body,filename:req.get('x-file-name'),downloadId:req.get('x-download-id'),contentType:req.get('content-type')});
    if(result.targetKind!=='character_reference')await studio.refreshContentReview(result.productionId,'FlowPilot image imported; creator visual approval required');return result;
  }));
  return service;
}
module.exports={registerFlowPilotAPI};
