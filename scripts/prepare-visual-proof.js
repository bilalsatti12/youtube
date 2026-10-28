// Local planning only: no images, voice, provider calls, approvals or publication.
async function prepareVisualProof(base='http://127.0.0.1:3457') {
  const request=async(route,body)=>{
    const response=await fetch(base+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const result=await response.json();if(!response.ok) throw new Error(result.error);return result.result;
  };
  const current=await request('/api/visual-production');
  let master=current.masters.find(item=>item.spec.name==='Aru · birch connection proposal');
  if(!master) master=await request('/api/visual-production/masters',{
    name:'Aru · birch connection proposal',
    design:'Original proposed stickman maker, explicitly fictional and unnamed-era. Soft angular oval head, dark teal contour, small separated oval eyes, independent brows and restrained mouth. Slim stick limbs with readable joint bends; clear hands. No copied face, hair, silhouette or wardrobe.',
    proportions:'Head unit 1; torso about 1.8 units; total standing height about 5.5 heads. Preserve eye spacing, head outline, joint lengths and hand size across views.',
    wardrobe:'Muted clay shoulder wrap, pale birch waist tie, no jewelry or modern footwear. One simple wrap fold at the left shoulder is the identifying feature. Right-hand dominant. Clothing is illustrative, not an authenticated recovered outfit.',
    palette:'Mineral teal outline, muted clay wrap, pale birch face/body; charcoal detail, restrained amber focus. Soft daylight from camera left; consistent shadow direction.',
    historicalVariant:'Illustrative temperate birch woodland maker. No identified historical individual, exact site, date, camp architecture or climate claim. Any later setting variant needs a separate proposed master and creator approval.'
  });
  const intelligence=await request('/api/intelligence'), candidate=intelligence.recommendations.find(item=>item.key==='birch_problem');
  const proof=await request('/api/visual-production/proofs',{candidateId:candidate?.id,masterId:master.id});
  return {masterId:master.id,masterStatus:master.status,proofId:proof.id,status:proof.status,scenes:proof.scenes.length,duration:proof.scenes.reduce((sum,s)=>sum+s.duration,0),canonicalMediaCreated:false};
}
if(require.main===module) prepareVisualProof().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={prepareVisualProof};
