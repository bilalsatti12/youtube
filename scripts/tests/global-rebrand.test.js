const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../../database/db');
const { ChannelIntelligenceService } = require('../../utils/channel-intelligence-service');
const { ScriptWriterAgent } = require('../../agents/script-writer-agent');
const { ContentStrategyAgent } = require('../../agents/content-strategy-agent');
const { ThumbnailDesignerAgent } = require('../../agents/thumbnail-designer-agent');
const { ChannelLearningEngine } = require('../../utils/channel-learning-engine');
const { buildFlowMetadata, scriptScenes } = require('../../utils/scene-repair-service');
const { CONTENT_PILLARS, DEFAULT_EDITORIAL_METADATA, CHANNEL_DESCRIPTION, validateEditorialMetadata, inferContentPillars, learningCohort } = require('../../utils/channel-editorial-context');

async function testGlobalRebrand() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-decode-rebrand-fixture-'));
  const db = new Database(); db.dbPath = path.join(root, 'isolated-fixture.sqlite');
  let checks = 0; const check = () => { checks++; };
  try {
    await db.initialize();
    const service = new ChannelIntelligenceService(db); await service.initialize();
    assert.equal((await db.getChannelProfile()).channel_name, 'Mind Decode US');
    assert.equal((await db.getChannelProfile()).editorialMetadata.identityBinding.channelId, null); check();
    assert.equal(CONTENT_PILLARS.length, 3);
    assert.deepEqual(inferContentPillars('human evolution and scientific adaptations'), ['human_history_evolution', 'science_human_nature']); check();
    assert.throws(() => validateEditorialMetadata({ contentPillars: ['invented'] }), /supported/);
    assert.throws(() => validateEditorialMetadata({ cadenceTargetPerWeek: 0 }), /Weekly/);
    assert.throws(() => validateEditorialMetadata({ description: 'x'.repeat(5001) }), /5000/); check();
    // Preserve an explicit historical creator profile and public-evidence record across rebrand.
    const old = await db.saveChannelProfile({ channelName: 'Inside the Pattern', editorialMetadata: { description: 'Historical creator description' } });
    const oldSnapshot = await db.getRow('SELECT profile FROM channel_profile_revisions WHERE revision = ?', [old.revision]);
    await db.setSetting('channel_public_evidence', JSON.stringify({ channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Inside the Pattern', historicalVideos: [], videos: [] }));
    const evidenceBefore = await db.getSetting('channel_public_evidence');
    const existing = await service.addReference({ url: 'https://www.youtube.com/@InkFixture', category: 'adjacent_visual', notes: 'ISOLATED FIXTURE old reference' });
    const editorial = { ...DEFAULT_EDITORIAL_METADATA, identityBinding: { status: 'creator_confirmed_rebrand', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' } };
    const profile = await db.saveChannelProfile({ expectedRevision: old.revision, channelName: 'Mind Decode US', editorialMetadata: editorial });
    assert.equal(profile.revision, old.revision + 1); assert.equal(profile.editorialMetadata.description, CHANNEL_DESCRIPTION); check();
    assert.equal((await db.getRow('SELECT profile FROM channel_profile_revisions WHERE revision = ?', [old.revision])).profile, oldSnapshot.profile);
    assert.equal(await db.getSetting('channel_public_evidence'), evidenceBefore);
    assert.equal((await service.getReference(existing.id)).category, 'adjacent_visual'); check();
    for (const category of ['human_history_evolution', 'archaeology_science']) {
      const ref = await service.addReference({ url: `https://www.youtube.com/@Fixture${category}`, category });
      assert.equal(ref.category, category); await service.updateReference(ref.id, { archived: true });
      assert.equal((await service.getReference(ref.id)).archived, true); check();
    }
    await db.setSetting('editorial_research_sources', JSON.stringify([
      { key: 'paleolithic_needles', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11212769/', title: 'ISOLATED FIXTURE source snapshot', retrievedAt: '2026-10-28', uncertainty: 'Fixture input, not a research verification result.' },
      { key: 'epas1_adaptation', url: 'https://www.nature.com/articles/nature13408', title: 'ISOLATED FIXTURE source snapshot', retrievedAt: '2026-10-28', uncertainty: 'Fixture input, not a research verification result.' }
    ]));
    const cards = await service.recommendations();
    assert.deepEqual(cards.map(card => card.key), ['paleolithic_sewing', 'altitude_adaptation', 'attribution_context']);
    assert.equal(new Set(cards.flatMap(card => card.pillars)).size, 3); check();
    assert.ok(cards[0].pillars.length > 1); assert.ok(cards[1].pillars.length > 1);
    assert.match(cards[0].label, /Provisional/); check();
    const preview = await service.previewRecommendation(cards[0].id, true);
    assert.equal(preview.scriptRequest.narrativeMode, 'evidence_grounded_reconstruction');
    assert.equal(Object.keys(preview.scriptRequest.evidenceClasses).length, 4);
    assert.equal(preview.scriptRequest.visualPolicy.fixedImageQuota, false);
    assert.equal(preview.scriptRequest.evidencePolicy.structureIsFlexible, true);
    assert.equal(preview.modelUsed, false); check();
    const stale = ScriptWriterAgent.prepareScriptRequest({ topic: cards[0].title, creativeContext: { creatorReviewedCandidate: cards[0], storyDecision: cards[0].storyDecision, requiresReReview: true } }, { preview: true });
    assert.equal(stale.storyPlan, null); assert.deepEqual(stale.researchSources, []);
    const science = await service.previewRecommendation(cards[1].id);
    const psychology = await service.previewRecommendation(cards[2].id);
    assert.equal(science.scriptRequest.narrativeMode, 'scientific_explainer');
    assert.equal(psychology.scriptRequest.narrativeMode, 'fictional_everyday'); check();
    const writer = new ScriptWriterAgent(db, {});
    const strategy = { topic: cards[0].title, contentType: 'Explainer', keywords: [], creativeContext: { editorialMetadata: editorial, creatorReviewedCandidate: cards[0], storyDecision: cards[0].storyDecision } };
    strategy.scriptRequestContext = ScriptWriterAgent.prepareScriptRequest(strategy, { preview: true });
    const source = cards[0].evidence.find(item => item.sourceType === 'scholarly_research').url;
    let capturedPrompt = '';
    writer.aiTextService = { providerName: 'ISOLATED_RESPONSE_FIXTURE', isAvailable: () => true, generateText: async prompt => {
      capturedPrompt = prompt;
      return JSON.stringify({ title: 'ISOLATED MODEL RESPONSE FIXTURE', hook: 'A fixture question?', sections: [{ title: 'Fixture interpretation', content: ['Fixture text only.'], duration: 10, evidenceTier: 'scholarly_interpretation', sourceUrls: [source, 'https://invalid.test/invented'], reconstructionNote: 'Explicit fixture reconstruction note.' }], claims: [] });
    } };
    const result = await writer.generateScriptWithAI(strategy, writer.templates.explainer);
    assert.match(capturedPrompt, /not an image-count, scene-count or editing quota/);
    assert.match(capturedPrompt, /Never invent archaeological discoveries/);
    assert.equal(result.mainContent.sections[0].evidenceStatus, 'proposed_unverified');
    assert.deepEqual(result.mainContent.sections[0].sourceUrls, [source]); check();
    const unavailableWriter = new ScriptWriterAgent(db, {});
    await assert.rejects(() => unavailableWriter.generateScript({ topic: 'Paleolithic sewing', contentType: 'Explainer', contentPillars: ['human_history_evolution'] }), /supplied scholarly sources/);
    await assert.rejects(() => unavailableWriter.generateScript(strategy), /cannot use a generic fictional template/); check();
    const flow = buildFlowMetadata({ label: 'Unapproved new scene' }, 0, 7, { visualPolicy: editorial.visualPolicy });
    assert.match(flow.characterRef, /stickman/);
    const approved = buildFlowMetadata({ characterRef: 'EXACT APPROVED LEGACY CHARACTER', sceneApproved: true }, 0, 7, { visualPolicy: editorial.visualPolicy });
    assert.equal(approved.characterRef, 'EXACT APPROVED LEGACY CHARACTER'); assert.equal(approved.sceneApproved, true); check();
    const scenes = scriptScenes({ visualPolicy: editorial.visualPolicy, scenes: Array.from({ length: 9 }, (_, i) => ({ label: `Action ${i}`, scriptText: 'Original visible action.', duration: 5 })) });
    assert.equal(scenes.length, 9); assert.ok(scenes.every(scene => scene.flowMetadata.visualType === 'story_scene')); check();
    const thumbnail = await new ThumbnailDesignerAgent(db, {}).generateConcept({ title: 'Original question', metadata: { strategy: { visualPolicy: editorial.visualPolicy } } });
    assert.equal(thumbnail.style, 'original_stickman_storytelling'); assert.equal(thumbnail.primaryText, ''); check();
    const engine = new ChannelLearningEngine(db);
    const attributes = pillars => engine.extractAttributes({ videoDetails: {} }, { strategy: { contentPillars: pillars, contentType: 'Explainer', editorialMetadata: editorial } });
    const history = attributes(['human_history_evolution']), psych = attributes(['psychology_behavior']);
    assert.notEqual(learningCohort(history), learningCohort(psych));
    assert.notEqual(learningCohort(history), learningCohort({ pillar: 'psychology_behavior', format: 'story' })); check();
    const snapshots = [history, history, psych, psych].map((contentAttributes, i) => ({ contentAttributes: { ...contentAttributes, format: i < 2 ? 'tutorial' : 'list' }, metrics: { performanceScore: i < 2 ? 90 : 40 } }));
    assert.equal(engine.buildDimensionRecommendations(snapshots).length, 0); check();
    const agent = new ContentStrategyAgent(db, {}); agent.editorialProfile = profile;
    assert.equal(agent.predictViews('human evolution'), null);
    assert.ok(agent.extractKeywords('Ice-Age Survival and human evolution').includes('ice age survival')); check();
    const lesson = await service.saveLesson(existing.id, { topic: 'Paleolithic clothing and science', finding: 'ISOLATED CREATOR NOTE FIXTURE', application: 'Fixture application only.', uncertainty: 'No reference inspection or audience outcome.', basis: 'CREATOR_NOTE' });
    assert.equal(lesson.evidence.strategyVersion, 'mind_decode_us_v1');
    assert.equal(lesson.evidence.profileRevision, profile.revision);
    assert.ok(lesson.evidence.contentPillars.includes('human_history_evolution'));
    assert.ok((await service.summary()).storyThemes.some(theme => theme.key === 'paleolithic_sewing')); check();
    for (const table of ['productions', 'scripts', 'generation_jobs']) assert.equal((await db.getRow(`SELECT COUNT(*) count FROM ${table}`)).count, 0); check();
    await db.close(); await db.initialize();
    assert.equal((await db.getChannelProfile()).editorialMetadata.description, CHANNEL_DESCRIPTION);
    assert.equal((await db.getChannelProfile()).revision, profile.revision);
    assert.equal(await db.getSetting('channel_public_evidence'), evidenceBefore); check();
    console.log(`Global rebrand: ${checks} focused checks passed (isolated fixtures; no provider generation).`);
    return checks;
  } finally {
    if (db.db) await db.close();
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(root, { recursive: true, force: true });
  }
}
module.exports = { testGlobalRebrand };
if (require.main === module) testGlobalRebrand().catch(error => { console.error(error); process.exitCode = 1; });
