const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const sqlite3 = require('sqlite3');
const { Database } = require('../../database/db');
const { ChannelIntelligenceService } = require('../../utils/channel-intelligence-service');
const { ScriptWriterAgent } = require('../../agents/script-writer-agent');

// Read actual persisted evidence; copy only selected non-secret planning records into an isolated
// in-memory database. No OAuth, model call, canonical script or production project is created.
async function verifySavedLearning({ output = path.resolve(__dirname, '../../reports/inside-the-pattern/milestone-1.5-learning-proof.json') } = {}) {
  const source = new sqlite3.Database(path.resolve(__dirname, '../../data/youtube_automation.db'), sqlite3.OPEN_READONLY);
  const rows = (sql, params = []) => new Promise((resolve, reject) => source.all(sql, params, (error, result) => error ? reject(error) : resolve(result)));
  const isolated = new Database(); isolated.dbPath = ':memory:';
  try {
    const [profile] = await rows("SELECT * FROM channel_profiles WHERE id = 'default'");
    const settings = await rows("SELECT * FROM settings WHERE key IN ('channel_public_evidence', 'channel_editorial_feedback')");
    const references = await rows("SELECT * FROM channel_references WHERE archived = 0");
    const lessons = await rows("SELECT * FROM learning_recommendations WHERE category = 'creative_observation' AND status = 'approved'");
    const ideas = await rows("SELECT * FROM content_ideas WHERE recommendation_key IS NOT NULL");
    const revisions = await rows("SELECT * FROM channel_profile_revisions WHERE channel_id = 'default' AND revision = ?", [profile.revision]);
    await isolated.initialize();
    async function copy(table, records) {
      const allowed = new Set(['channel_profiles', 'settings', 'channel_references', 'learning_recommendations', 'content_ideas', 'channel_profile_revisions']);
      assert.ok(allowed.has(table));
      for (const row of records) {
        const columns = Object.keys(row); assert.ok(columns.every(column => /^[a-z_]+$/.test(column)));
        await isolated.executeQuery(`INSERT OR REPLACE INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`, Object.values(row));
      }
    }
    await copy('channel_profiles', [profile]); await copy('settings', settings);
    await copy('channel_references', references); await copy('learning_recommendations', lessons);
    await copy('content_ideas', ideas); await copy('channel_profile_revisions', revisions);
    const service = new ChannelIntelligenceService(isolated);
    const candidate = (await service.recommendations()).find(item => item.storyDecision?.appliedLessons?.length);
    assert.ok(candidate, 'A current real saved observation with a concrete decision is required.');
    const trace = candidate.storyDecision.appliedLessons[0];
    const lesson = await isolated.getLearningRecommendation(trace.lessonId);
    const reference = await service.getReference(lesson.evidence.referenceId);
    assert.equal(lesson.evidence.sourceUrl, reference.canonical_url);
    assert.ok(reference.reviewStates.METADATA_INSPECTED);
    assert.equal(reference.reviewStates.FULL_VIDEO_REVIEWED, undefined);
    const preview = await service.previewRecommendation(candidate.id, true);
    const saved = JSON.parse((await isolated.getRow('SELECT planning_context FROM content_ideas WHERE id = ?', [candidate.id])).planning_context);
    assert.equal(saved.planningPreview.scriptRequest.storyPlan.openingAction, candidate.storyDecision.openingAction);
    assert.notEqual(preview.scriptRequest.storyPlan.openingAction, candidate.storyDecision.before.openingAction);
    assert.notEqual(preview.scriptRequest.storyPlan.openingHook, candidate.storyDecision.before.hook);
    // Exercise the same consumer in normal reviewed-planning mode inside this isolated scenario.
    await service.reviewRecommendation(candidate.id, { note: 'ISOLATED VERIFICATION SCENARIO — not human approval or a canonical project.' });
    const planning = await service.getPlanningContext(candidate.title);
    const request = ScriptWriterAgent.prepareScriptRequest({ topic: candidate.title, contentType: 'Story', creativeContext: planning });
    assert.deepEqual(request.storyPlan.visualBeats, preview.scriptRequest.storyPlan.visualBeats);
    assert.equal(request.sourceTrace[0].lessonId, lesson.id);
    for (const table of ['productions', 'scripts', 'generation_jobs']) assert.equal((await isolated.getRow(`SELECT COUNT(*) count FROM ${table}`)).count, 0);
    const result = {
      verifiedAt: new Date().toISOString(), scenario: 'Actual saved public evidence copied to isolated in-memory planning verification',
      source: { url: reference.canonical_url, title: reference.metadata.title, publishedAt: reference.metadata.publishedAt || null,
        retrievedAt: lesson.evidence.retrievedAt, inspectionMethod: lesson.evidence.inspectionMethod, fullVideoReviewed: false },
      lesson: { id: lesson.id, observation: lesson.title, creativeHypothesis: lesson.rationale, uncertainty: lesson.evidence.uncertainty, observer: lesson.evidence.observer, creatorApproved: false },
      recommendation: { id: candidate.id, title: candidate.title, topic: candidate.topic, status: 'PROVISIONAL', reasons: candidate.selectionReasons },
      before: candidate.storyDecision.before,
      after: { openingAction: request.storyPlan.openingAction, openingHook: request.storyPlan.openingHook, immediateConsequence: request.storyPlan.immediateConsequence, firstVisualBeat: request.storyPlan.visualBeats[0] },
      savedPlanningContextVerified: true, actualConsumer: 'ScriptWriterAgent.prepareScriptRequest (also called by generateScript)',
      consumerSourceTrace: request.sourceTrace, modelUsed: false, modelResponse: null, fixtureResponseUsed: false,
      isolatedReviewIsHumanApproval: false, canonicalProjectsCreated: 0, scriptsCreated: 0, productionAuthorized: false,
      openingConceptForCreatorReview: preview.openingConcept
    };
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ proof: output, actualConsumer: result.actualConsumer, before: result.before.openingAction, after: result.after.openingAction, modelUsed: false, canonicalProjectsCreated: 0 }));
    return result;
  } finally {
    await new Promise(resolve => source.close(resolve));
    if (isolated.db) await isolated.close();
  }
}
module.exports = { verifySavedLearning };
if (require.main === module) verifySavedLearning().catch(error => { console.error(error); process.exitCode = 1; });
