const { buildFlowMetadata } = require('./scene-repair-service');

function buildOriginalStoryboard(candidate, lessons) {
  if (candidate.key !== 'birch_problem') return null;
  const character = 'NEW ORIGINAL PROPOSED CHARACTER, not approved: Aru, an explicitly fictional unnamed-era maker; soft angular oval head, dark teal contour, small separated oval eyes and independent brows, slim stick limbs with clear joint bends, muted clay shoulder wrap and no copied hair/face/wardrobe. Preserve every previously approved project character reference.';
  const continuity = 'P1 pale strip of birch bark; P2 dark irregular stone point; P3 light wooden handle with a visible notch; P4 russet work mat. Same notch, stone orientation, hand dominance and prop positions across beats. Garments and camp are illustrative, not verified site reconstruction.';
  const trace = lessons.map(lesson => ({ lessonId: lesson.id, sourceUrl: lesson.evidence.sourceUrl, competitorChannelId: lesson.evidence.competitorChannelId,
    observation: lesson.title, principle: lesson.evidence.hypothesis, originalDecision: lesson.rationale,
    humanApproval: lesson.status === 'approved' ? 'approved' : 'pending', generationId: lesson.evidence.generationId }));
  const specs = [
    ['The joint fails', 18, 'Medium shot from work-mat height: the maker presses the stone into the handle, lifts it, and catches the slipping point safely over the mat.', 'Frustration shown through a lowered shoulder and tightened brow; no dialogue.', 'Illustrative woodland work area, pale birch trunks in soft depth; no named camp or date.'],
    ['Find the actual problem', 30, 'Extreme close-up of the unchanged notch, stone base and gap; bark enters from one side. The problem is the connection, not a new sharper point.', 'Pause the hand so the viewer can inspect the gap.', 'Same mat and daylight direction; background simplified for legibility.'],
    ['An invisible process', 45, 'Wide-to-medium illustrative progression: bark, a covered earth hollow and a waiting maker. Show uncertainty with a small reconstruction label; omit recipes, exact temperatures and invented first discovery.', 'Curiosity and waiting replace frantic movement.', 'The same woodland; earth cross-section is clearly illustrative, not a photographed excavation.'],
    ['What the study compared', 24, 'A supporting diagram separates two artifact silhouettes from modern reference-tar comparisons. Use empty label space for the editor; do not invent measurements.', 'Neutral factual explanation; classify inference separately.', 'Original pale slate evidence canvas; no competitor artwork or published figure copied.'],
    ['Return to the same connection', 40, 'Close-up returns to the exact notch and stone orientation; an illustrative dark adhesive joint now holds during a gentle lift. No claim this depicts a documented individual repair.', 'Relief through open posture, not exaggerated victory.', 'Same mat, same lighting, same bark strip remains at frame edge.'],
    ['The honest payoff', 20, 'Widen from the original tool to the landscape, then leave room for a small evidence/interpretation/dramatization boundary card added in editing.', 'A completed physical question with an unresolved historical person.', 'Quiet wide woodland composition; no portrait of a real ancient individual.']
  ];
  const beats = specs.map(([label, duration, action, emotion, setting], index) => {
    const factual = index === 3;
    const flow = buildFlowMetadata({ label, duration, action, emotion, setting, characterRef: factual ? 'No character; original evidence diagram' : character,
      propsContinuity: continuity, cameraFraming: index === 1 || index === 4 ? 'Purposeful close-up, clear prop silhouette, 16:9' : '16:9 cinematic framing with a readable action and layered depth',
      visualType: factual ? 'supporting_diagram' : 'story_scene', evidenceTier: factual ? 'scholarly_interpretation' : 'dramatized_illustration',
      reconstructionNote: factual ? 'The study interpretation requires factual review; no universal cognition or first-invention claim.' : 'Clearly labelled original illustrative reconstruction; no ancient dialogue or asserted event.',
      sourceUrls: candidate.evidence.filter(source => source.sourceType === 'scholarly_research').map(source => source.url) }, index, specs.length, { visualPolicy: candidate.visualPolicy });
    return { number: index + 1, label, duration, action, emotion, setting, ...flow, informedByLessonIds: trace.map(item => item.lessonId) };
  });
  return { status: 'provisional_for_creator_review', productionAuthorized: false, paidGeneration: false, generationId: candidate.generationId,
    researchedQuestion: candidate.audienceProblem, openingAction: beats[0].action, characters: [character], continuity,
    outline: ['A loose physical connection', 'Bark is not ready-made glue', 'Illustrative process versus archaeological evidence', 'Compare what the study found', 'Return to the same joint', 'Separate evidence from the invented maker'],
    trace, beats, screenTime: { total: 177, mainStory: 153, ratio: 153 / 177, preferenceIsFlexible: true },
    thumbnail: { focalPoint: 'One visible gap between an original stone point and handle; maker’s inspecting eyes sit above it.',
      palette: 'Own mineral teal, clay, pale birch and charcoal palette', text: 'Optional 0–3 original words after small-size review',
      originality: 'No competitor face, pose, exact frame, lettering or thumbnail layout reused.' },
    reviewChecklist: ['Factual claims checked against supplied study', 'Dramatization labelled', 'New character design approved', 'Prop positions consistent', 'Action readable without captions', 'No copied visual assets', 'Manual Flow import and clean render review required'],
    limitations: ['Sampled competitor frames do not establish camera motion, edit timing, audio quality or retention effects.', 'New creative hypotheses and character design await human approval. No script, media or episode has been generated.'] };
}
module.exports = { buildOriginalStoryboard };
