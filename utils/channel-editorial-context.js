// Shared taxonomy and creator policy used by the existing profile, strategy, scenes and learning services.
const CONTENT_PILLARS = [
  { id: 'human_history_evolution', label: 'Human History & Evolution', topics: ['Ancient humans', 'Ice Age survival', 'Prehistoric technology', 'Human evolution', 'Archaeology', 'Early civilizations', 'Historical turning points'] },
  { id: 'psychology_behavior', label: 'Psychology & Human Behavior', topics: ['Cognitive biases', 'Overthinking', 'Procrastination', 'Decision-making', 'Social psychology', 'Everyday human behavior'] },
  { id: 'science_human_nature', label: 'Science Behind Human Nature', topics: ['Evolutionary explanations', 'Behavioral science', 'Human adaptations', 'Scientific discoveries', 'Historical and scientific connections'] }
];
const EVIDENCE_TIERS = ['established_evidence', 'scholarly_interpretation', 'uncertain_or_debated', 'dramatized_illustration'];
const NARRATIVE_MODES = ['fictional_everyday', 'evidence_grounded_reconstruction', 'scientific_explainer'];
const VISUAL_POLICY = {
  format: 'original_stickman_animation',
  direction: 'Original expressive stickman characters, rich environments, meaningful actions and props, purposeful close-ups and visual progression. No competitor artwork, scripts or identifiable compositions.',
  mainStoryScreenTimeTarget: [0.8, 0.9], targetIsFlexible: true, fixedImageQuota: false,
  preserveApprovedCharacterReferences: true, manualFlow: true, cleanFullFrame: true,
  editingDirection: 'Purposeful pacing and automatic scene assembly with continuity; supporting diagrams only where useful.'
};
const EVIDENCE_POLICY = {
  tiers: EVIDENCE_TIERS,
  rule: 'Separate established evidence, scholarly interpretation, uncertainty/debated reconstruction and clearly dramatized illustrations. No invented discoveries, dates, ancient dialogue or scientific certainty.',
  structureGuide: ['Question', 'Situation', 'Discovery / Conflict', 'Explanation', 'Consequence', 'Payoff'],
  structureIsFlexible: true
};
const CHANNEL_DESCRIPTION = `Welcome to Mind Decode US — where human history, psychology, and science come to life through original stickman-animated stories.

How did ancient humans actually survive the Ice Age? Why do we overthink, procrastinate, and make the choices we do? And what can evolution, archaeology, and modern psychology teach us about why our minds work this way?

Every video is a short animated explainer that takes one big question about human nature — from prehistoric survival to the psychology of everyday decisions — and breaks it down into a story you can actually remember.

On this channel you'll find:
- Ancient humans and human evolution, explained visually
- Why we overthink, procrastinate, and self-sabotage
- Cognitive biases and the psychology of human behavior
- The science behind human history's biggest turning points

New animated explainer every week. Subscribe and decode your mind with us.

Disclaimer: All content is for educational purposes only.`;
const DEFAULT_EDITORIAL_METADATA = {
  strategyVersion: 'mind_decode_us_v1', description: CHANNEL_DESCRIPTION,
  contentPillars: CONTENT_PILLARS.map(pillar => pillar.id), cadenceTargetPerWeek: 1, cadenceIsCreatorTarget: true,
  narrativeModes: NARRATIVE_MODES, visualPolicy: VISUAL_POLICY, evidencePolicy: EVIDENCE_POLICY,
  identityBinding: { status: 'unlinked_pending_creator_confirmation', channelId: null }
};

function inferContentPillars(value = '') {
  const result = [];
  if (/ancient|prehistor|ice age|archaeolog|civilization|human evolution|historical|paleolith/i.test(value)) result.push('human_history_evolution');
  if (/psycholog|cognitive|overthink|procrastinat|decision|social|attribution|bias|self.justif/i.test(value)) result.push('psychology_behavior');
  if (/science|scientific|adaptation|evolution|genetic|epas1|denisovan|oxygen|behavioral science/i.test(value)) result.push('science_human_nature');
  return result;
}
function editorialPillars(strategy = {}) {
  const explicit = strategy.contentPillars || strategy.pillars;
  if (Array.isArray(explicit) && explicit.length) return [...new Set(explicit.filter(id => CONTENT_PILLARS.some(pillar => pillar.id === id)))];
  if (CONTENT_PILLARS.some(pillar => pillar.id === strategy.contentPillar)) return [strategy.contentPillar];
  return inferContentPillars(`${strategy.topic || ''} ${strategy.angle || ''}`);
}
function editorialNarrativeMode(strategy = {}) {
  if (NARRATIVE_MODES.includes(strategy.narrativeMode)) return strategy.narrativeMode;
  const pillars = editorialPillars(strategy);
  if (pillars.includes('science_human_nature') && /genetic|epas1|adaptation|scientific/i.test(strategy.topic || '')) return 'scientific_explainer';
  return pillars.includes('human_history_evolution') ? 'evidence_grounded_reconstruction' : pillars.includes('science_human_nature') ? 'scientific_explainer' : 'fictional_everyday';
}
function validateEditorialMetadata(input, current = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('editorialMetadata must be an object');
  const next = { ...current };
  if (input.description !== undefined) {
    if (typeof input.description !== 'string' || input.description.length > 5000) throw new Error('Channel description must be text of 5000 characters or less');
    next.description = input.description.trim();
  }
  if (input.contentPillars !== undefined) {
    if (!Array.isArray(input.contentPillars) || !input.contentPillars.length || input.contentPillars.some(id => !CONTENT_PILLARS.some(pillar => pillar.id === id))) throw new Error('Choose one or more supported content pillars');
    next.contentPillars = [...new Set(input.contentPillars)];
  }
  if (input.cadenceTargetPerWeek !== undefined) {
    if (!Number.isInteger(input.cadenceTargetPerWeek) || input.cadenceTargetPerWeek < 1 || input.cadenceTargetPerWeek > 7) throw new Error('Weekly publication target must be 1–7');
    next.cadenceTargetPerWeek = input.cadenceTargetPerWeek;
    next.cadenceIsCreatorTarget = true;
  }
  // Policy/identity changes are explicit local creator configuration, never a YouTube write.
  for (const field of ['strategyVersion', 'narrativeModes', 'visualPolicy', 'evidencePolicy', 'identityBinding']) {
    if (input[field] !== undefined) next[field] = input[field];
  }
  if (JSON.stringify(next).length > 18000) throw new Error('Editorial metadata is too large');
  return next;
}
function learningCohort(attributes = {}) {
  if (attributes.learningCohort) return attributes.learningCohort;
  return `legacy:${attributes.pillar || 'unclassified'}:${attributes.formatFamily || attributes.format || 'unknown'}:${attributes.surface || 'long_form'}`;
}
module.exports = { CONTENT_PILLARS, EVIDENCE_TIERS, NARRATIVE_MODES, VISUAL_POLICY, EVIDENCE_POLICY, CHANNEL_DESCRIPTION, DEFAULT_EDITORIAL_METADATA, inferContentPillars, editorialPillars, editorialNarrativeMode, validateEditorialMetadata, learningCohort };
