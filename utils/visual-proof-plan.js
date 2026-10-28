const { composeFlowPrompt } = require('./scene-repair-service');

const MASTER_SLOTS = [
  ['front','Front view','Neutral front view, full body and clear proportions'],
  ['three_quarter','Three-quarter view','Three-quarter view showing the same face, body proportions and clothing'],
  ['side','Side view','True side view; keep eye, head, shoulder and limb geometry consistent'],
  ['curiosity','Curiosity','Raised independent brow, forward lean and a purposeful glance'],
  ['frustration','Frustration','Compressed posture, lowered shoulder and restrained mouth; hands visible'],
  ['uncertainty','Uncertainty','Interrupted hand action, glance sideways and an uncertain brow'],
  ['relief','Relief','Released shoulders and an open stance; no exaggerated victory pose'],
  ['effort','Physical effort','Bent elbows and knees, readable contact with a neutral wooden prop'],
  ['pointing','Explaining / pointing','One hand indicates a small prop while the other steadies it']
];
const VISUAL_CHECKS = ['action_readable','expression_readable','character_consistent','prop_geometry','historical_setting','composition','environment_relevant','scale_legible','no_unexpected_text','distinct_scene','anatomy_objects','no_logo_or_copied_art','framing_16_9','evidence_boundary'];
const MASTER_CHECKS = ['proportions','turnaround_consistency','expressions','wardrobe_props','color_lighting','originality'];
const THUMBNAIL_CHECKS = ['readable_at_160','original_composition','character_props_consistent','truthful_promise','title_complementarity'];
const NEGATIVE = 'No modern metal/plastic tools, anachronistic architecture, copied characters, logos, watermark, writing, captions, giant text, extra fingers, duplicated props, distorted anatomy or dark scrim. Do not substitute a generic unrelated background.';

function masterPrompt(master, slot) {
  const spec = master.spec;
  const request = MASTER_SLOTS.find(([key]) => key === slot);
  if (!request) throw new Error('Unknown Character Master view/pose');
  const continuity=`Face identity: preserve the same head shape, eyes, independent brows and mouth from the attached front. Silhouette: preserve the same readable outer shape and distinctive styling; do not redesign the character between poses. Body proportions: ${spec.proportions}. Outfit: ${spec.wardrobe}. Shoulder-wrap orientation: preserve the character-left/right orientation and distinctive folds of the attached front, never mirror or swap shoulders. Colors: ${spec.palette}. Lighting conventions: preserve the approved front's light direction and shadow convention; no lighting reversal. Distinctive styling: ${spec.design}. Change only the requested view, expression or body language.`;
  const reference=slot==='front'
    ? (master.assets?.front ? 'This existing front image is preserved. Do not regenerate or overwrite it; an explicit separate revision proposal is required.' : `Create the front proposal first; the creator must choose and import it.${spec.lineage?` Requested separate revision: ${spec.lineage.reason}. Preserve the earlier proposal; do not overwrite its file or approval.`:' No existing project reference may be redesigned.'}`)
    : `REQUIRED IMAGE REFERENCE: attach this proposal's creator-approved imported FRONT image in Google Flow. Front SHA-256: ${master.assets?.front?.sha256||'not imported; preparation blocked'}. Use the approved front as the identity reference, not a new character description. ${continuity}`;
  return `Mind Decode US ORIGINAL CHARACTER PROPOSAL ${master.id}, revision ${master.revision}. ${request[2]}. ${spec.design}. Proportions: ${spec.proportions}. Clothing/features: ${spec.wardrobe}. Palette/light: ${spec.palette}. Setting variant: ${spec.historicalVariant}. Clean neutral reference-sheet background; one requested view or expression, full silhouette and hands visible, no text or watermark. ${reference} Do not copy any reference channel's characters or artwork. Original expressive charming stickman illustration with clear body language and a readable small-size silhouette. This is a draft until the creator reviews all nine imported references. No live generation is authorized by this prompt.`;
}
function proofPlan(candidate, master, approvedLessons = []) {
  const continuity = 'P1 pale birch-bark strip; P2 irregular dark stone point; P3 light wooden handle with one visible notch; P4 russet work mat. Same notch, stone orientation, hand dominance, prop positions and light direction. Garment and woodland are illustrative, not an authenticated site reconstruction.';
  const sourceUrls = candidate.evidence.filter(source => source.sourceType === 'scholarly_research').map(source => source.url);
  const specs = [
    ['Establish the work area',6,'establishing','Wide layered woodland composition: pale trunks frame a low work mat and an original maker approaching it. Show useful depth and a clear work space.','Curiosity through a forward lean','Wide establishing view','slow_push_in'],
    ['The physical action fails',8,'physical_action','At work-mat height, the maker seats the stone point in the notch, lifts the handle, and catches the slipping point safely over the mat.','Restrained frustration through a lowered shoulder','Medium side-on action, both hands and falling point readable','none'],
    ['A readable reaction',5,'emotional_reaction','Close on the maker’s face and lowered hands; a brief glance returns to the two disconnected parts. Do not repeat the preceding wide stance.','Uncertainty in separate brows, eyes and shoulder angle','Face-and-hands close-up','none'],
    ['Inspect the actual gap',7,'prop_closeup','Extreme close-up of the same notch and stone base over the mat. Pale bark enters from one edge; the connection, not sharpness, is the visual question.','Careful inspection expressed by steady hands','Macro prop close-up, uncluttered causal detail','slow_push_in'],
    ['Cause and consequence',8,'consequence','An explicitly illustrative before/after arrangement contrasts the loose joint with a proposed dark adhesive connection. Keep the identical stone and notch; do not depict a recovered personal invention.','Purposeful cautious testing','Matched object orientation across two clearly distinct states','none'],
    ['What the evidence can show',8,'evidence_explanation','Original sparse evidence diagram separates two artifact silhouettes from modern reference-tar comparisons. Leave small label space for editing; do not invent measurements or copy a published figure.','Neutral explanation','Clean orthographic evidence view; no character','none'],
    ['Return to the story',12,'payoff','Return to the same mat and light. The maker gently checks the illustrative joint, then the framing widens to the woodland. Leave room for a restrained reconstruction/source caption in editing.','Released shoulders and cautious relief','Medium-to-wide payoff; preserve screen direction','slow_pull_out']
  ];
  const characterRef = `Character Master ${master.id} (required). ${master.spec.design} ${master.spec.wardrobe}`;
  const scenes = specs.map(([label,duration,requirement,action,emotion,cameraFraming,motion],index) => {
    const diagram = index === 5;
    const flow = { visualProof: true, visualQCRequired: true, visualType: diagram ? 'supporting_diagram' : 'story_scene',
      characterMasterId: diagram ? null : master.id, characterMasterRevision: null,
      characterRef: diagram ? 'No character; original evidence diagram' : characterRef,
      setting: diagram ? 'Own pale-slate evidence canvas' : 'Illustrative temperate birch woodland work area; no specific camp, era date, climate event or excavation claim',
      action,emotion,propsContinuity:continuity,cameraFraming,lighting:'Soft daylight from camera left, restrained amber focus; consistent shadow direction',
      evidenceTier: diagram ? 'scholarly_interpretation' : 'dramatized_illustration',
      reconstructionNote: diagram ? 'Proposed interpretation from supplied research; factual review required.' : 'Original illustrative reconstruction, not a recovered historical episode; no ancient dialogue or first-invention claim.',
      evidenceSourceUrls:sourceUrls, negativeConstraints:NEGATIVE, motion, sceneApproved:false,
      approvedLessonIds:approvedLessons.map(lesson=>lesson.id), requirement };
    const reference = diagram ? 'No Character Master image is required for the diagram.' : `REQUIRED GOOGLE FLOW IMAGE REFERENCES: attach the approved, locked FRONT and THREE-QUARTER images for Character Master ${master.id}; attach the approved expression/pose closest to this beat. A textual character description alone is not sufficient. Do not generate a new identity.`;
    const prompt = `${composeFlowPrompt(flow,label,'')} ${diagram ? reference : ''} 16:9 clean full-frame original illustration, preferably 1920×1080. No automatic Google Flow action.`;
    return {position:index,label,duration,scriptText:'',prompt,assetType:'missing',assetOrigin:'manual_flow',status:'missing_asset',narrationStatus:'unavailable',rightsConfirmed:false,flowMetadata:{...flow,flowPrompt:prompt},revision:1};
  });
  const thumbnails = [
    {id:'physical_problem',label:'Physical problem / tension',question:'Why will two useful parts not stay together?',composition:'An original separated stone point and notched handle with one legible gap; keep the maker small and inspecting, not in a copied reference pose.',characterProps:'Same Character Master and P2/P3 geometry; P1 bark is a secondary clue.',contrast:'Pale wood against dark stone; one restrained amber focal accent.',background:'Quiet mineral-teal woodland depth, simplified behind the gap.',text:'Optional: THE GAP',complementarity:'The image shows the connection problem; the provisional title raises the material mystery.'},
    {id:'action_emotion',label:'Character action / emotion',question:'What failed in this attempt?',composition:'Three-quarter low work-mat view, hands safely catching a slipping point; a restrained frustrated glance connects face and prop.',characterProps:'Exact approved face, clothing, hand dominance and P2/P3/P4.',contrast:'Clear face/hands silhouette against pale birch; clay wardrobe accent.',background:'Rich but restrained original work area; readable without headline text.',text:'No text preferred',complementarity:'Show an observable action rather than restating the provisional title.'},
    {id:'evidence_mystery',label:'Mystery / evidence-based reveal',question:'What could bark and a dark residue have in common?',composition:'Original close arrangement of a pale bark strip and a small dark adhesive swatch beside the unchanged tool joint; no copied artifact photograph or published figure.',characterProps:'Character optional; same P1/P2/P3 shapes, no invented specimen label.',contrast:'Pale birch, charcoal residue and one teal field.',background:'Own clean evidence surface with subtle material texture.',text:'Optional: FROM BARK?',complementarity:'Offer a clue without claiming the first discovery, an identified maker or certainty about a disputed process.'}
  ].map(brief=>({...brief,palette:'Mineral teal, clay, pale birch, charcoal; restrained amber focus',status:'asset_required',flowPrompt:`Create an ORIGINAL Mind Decode US thumbnail, 16:9. ${brief.composition} Character/props: ${brief.characterProps} Focal contrast: ${brief.contrast} Background: ${brief.background} Palette: mineral teal, clay, pale birch, charcoal. Attach approved Character Master references whenever the character appears. Render no text; any optional minimal wording is added only after creator review. No copied compositions, artwork, logo, watermark or false historical/scientific claim.`}));
  return {scenes,thumbnails,continuity,totalDuration:54,storyDuration:46,topic:candidate.title,titleStatus:'provisional_not_episode_approved',sourceUrls};
}
module.exports={MASTER_SLOTS,VISUAL_CHECKS,MASTER_CHECKS,THUMBNAIL_CHECKS,masterPrompt,proofPlan};
