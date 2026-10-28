const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../../database/db');
const { ChannelIntelligenceService, parseYouTubeReference, safeThumbnail } = require('../../utils/channel-intelligence-service');
const { ContentStrategyAgent } = require('../../agents/content-strategy-agent');
const { ChannelLearningEngine } = require('../../utils/channel-learning-engine');
const { YouTubeAutomationAgent } = require('../../index');

async function testChannelIntelligence() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'itp-intelligence-test-'));
  const db = new Database(); db.dbPath = path.join(root, 'isolated-test.sqlite');
  let server;
  let checks = 0;
  const check = () => { checks++; };
  try {
    await db.initialize();
    await db.saveChannelProfile({ channelName: 'Inside the Pattern', editorialDirection: 'Psychology and everyday human behavior', language: 'English' });
    const requested = [];
    let unavailable = false;
    const service = new ChannelIntelligenceService(db, { fetch: async (url, options) => {
      requested.push({ url, options });
      if (unavailable) throw new Error('Network intentionally unavailable');
      if (url.includes('/oembed')) return new Response(JSON.stringify({
        provider_name: 'YouTube', title: 'FIXTURE: A small moment of self consciousness',
        author_name: 'Test creator', author_url: 'https://www.youtube.com/@fixture',
        thumbnail_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg'
      }));
      return new Response('<meta property="og:title" content="FIXTURE: public channel"><meta property="og:description" content="A fixture description"><script>{"externalId":"UCaaaaaaaaaaaaaaaaaaaaaa"}</script>');
    } });
    await service.initialize();
    assert.equal((await db.getChannelProfile()).channel_name, 'Inside the Pattern'); check();
    for (const url of ['http://youtube.com/watch?v=abcdefghijk', 'https://youtube.com.evil.test/watch?v=abcdefghijk', 'https://www.youtube.com@127.0.0.1/watch?v=abcdefghijk', 'https://youtu.be:444/abcdefghijk', 'file:///test', 'https://youtube.com/redirect?q=https://localhost', 'https://localhost', 'https://youtu.be/not-valid', 'UCshort']) {
      assert.throws(() => parseYouTubeReference(url)); check();
    }
    for (const url of ['https://youtu.be/abcdefghijk?t=2', 'https://www.youtube.com/shorts/abcdefghijk', 'https://m.youtube.com/watch?v=abcdefghijk&list=other']) {
      assert.equal(parseYouTubeReference(url).url, 'https://www.youtube.com/watch?v=abcdefghijk'); check();
    }
    assert.equal(safeThumbnail('https://127.0.0.1/private.png'), null);
    assert.equal(safeThumbnail('javascript:alert(1)'), null); check();

    const video = await service.addReference({ url: 'https://youtu.be/abcdefghijk', category: 'direct_psychology', notes: 'LOCAL TEST FIXTURE' });
    const duplicate = await service.addReference({ url: 'https://www.youtube.com/watch?v=abcdefghijk&t=7', category: 'adjacent_visual' });
    assert.equal(video.id, duplicate.id); assert.equal((await service.listReferences()).length, 1); check();
    await service.updateReference(video.id, { category: 'adjacent_visual', notes: 'Edited fixture' });
    assert.equal((await service.getReference(video.id)).category, 'adjacent_visual'); check();
    const inspected = await service.inspectMetadata(video.id);
    assert.equal(inspected.metadata.title, 'FIXTURE: A small moment of self consciousness');
    assert.equal(inspected.metadata.description, null);
    assert.ok(inspected.reviewStates.METADATA_INSPECTED);
    assert.equal(inspected.reviewStates.FULL_VIDEO_REVIEWED, undefined);
    assert.equal(inspected.reviewStates.THUMBNAIL_INSPECTED, undefined);
    assert.equal(requested[0].options.redirect, 'error'); check();
    await assert.rejects(() => service.recordReview(video.id, { state: 'FULL_VIDEO_REVIEWED', note: 'Claim without confirmation' }), /confirmation/); check();
    await service.recordReview(video.id, { state: 'THUMBNAIL_INSPECTED', note: 'FIXTURE creator attestation: tiny character and large spotlight', confirmed: true });
    assert.equal((await service.getReference(video.id)).reviewStates.FULL_VIDEO_REVIEWED, undefined); check();
    await service.recordReview(video.id, { state: 'FULL_VIDEO_REVIEWED', note: 'TEST FIXTURE only: explicit review attestation', confirmed: true });
    assert.ok((await service.getReference(video.id)).reviewStates.FULL_VIDEO_REVIEWED); check();
    const channel = await service.addReference({ url: 'UCaaaaaaaaaaaaaaaaaaaaaa', category: 'direct_psychology' });
    await service.inspectMetadata(channel.id);
    assert.equal((await service.getReference(channel.id)).metadata.description, 'A fixture description');
    await assert.rejects(() => service.recordReview(channel.id, { state: 'FULL_VIDEO_REVIEWED', note: 'Invalid', confirmed: true }), /individual video/); check();
    await service.updateReference(video.id, { archived: true });
    await assert.rejects(() => service.inspectMetadata(video.id), /Restore/);
    await service.updateReference(video.id, { archived: false }); check();
    unavailable = true;
    await assert.rejects(() => service.inspectMetadata(video.id), /could not be reached/);
    const retained = await service.getReference(video.id);
    assert.equal(retained.metadata.title, inspected.metadata.title); assert.ok(retained.last_error); check();

    const before = await service.recommendations();
    assert.equal(before.length, 3); assert.equal(new Set(before.map(item => item.topic)).size, 3);
    for (const candidate of before) {
      assert.ok(candidate.premise && candidate.conflict && candidate.hook && candidate.payoff && candidate.packaging);
      assert.ok(candidate.evidence.length && candidate.evidence[0].retrievedAt);
      assert.match(candidate.label, /Provisional/); assert.ok(candidate.uncertainty.length);
    } check();
    const unchanged = await service.recommendations();
    assert.deepEqual(before.map(item => item.id), unchanged.map(item => item.id));
    assert.deepEqual(before.map(item => item.createdAt), unchanged.map(item => item.createdAt)); check();
    const lessonInput = {
      finding: 'A tiny character against a large spotlight makes self consciousness visible.',
      application: 'Use an original office and new character to contrast imagined attention with ordinary reactions.',
      uncertainty: 'No evidence that this visual improves retention; fixture inspection only.',
      basis: 'THUMBNAIL_INSPECTED', topic: 'spotlight effect'
    };
    const lesson = await service.saveLesson(video.id, lessonInput);
    assert.equal(lesson.evidence.measuredAudienceResult, false);
    assert.equal(lesson.evidence.channelId, 'default');
    assert.ok(lesson.evidence.referenceRevision && lesson.evidence.sourceUrl && lesson.evidence.observedAt); check();
    const sameLesson = await service.saveLesson(video.id, lessonInput);
    assert.equal(lesson.id, sameLesson.id);
    assert.equal((await service.learning.getCreativeMemory()).length, 1); check();
    const after = await service.recommendations();
    assert.notEqual(after[0].id, before[0].id);
    assert.equal(after[1].id, before[1].id);
    assert.equal(after[2].id, before[2].id);
    assert.ok(after[0].evidence.some(source => source.lessonId === lesson.id)); check();
    await assert.rejects(() => service.reviewRecommendation(before[0].id), /changed/); check();
    const jobCount = (await db.getRow('SELECT COUNT(*) count FROM generation_jobs')).count;
    await service.reviewRecommendation(after[0].id, { note: 'Explore this premise. Factual research still needed.' });
    assert.equal((await db.getRow('SELECT COUNT(*) count FROM generation_jobs')).count, jobCount);
    const planning = await service.getPlanningContext(after[0].title);
    assert.equal(planning.creatorReviewedCandidate.creatorReview.productionAuthorized, false);
    assert.equal(planning.creatorReviewedCandidate.evidence[1].lessonId, lesson.id); check();
    assert.equal((await new ChannelLearningEngine(db).getSummary()).measuredVideos, 0);
    assert.equal((await new ChannelLearningEngine(db).getSummary()).recommendations.length, 0); check();

    const strategy = new ContentStrategyAgent(db, {});
    assert.deepEqual(strategy.extractKeywords('Sunk-cost fallacy, SUNK COST FALLACY!'), ['sunk cost fallacy']);
    assert.deepEqual(strategy.extractKeywords('Social anxiety and people-pleasing'), ['social anxiety', 'people pleasing']);
    assert.deepEqual(strategy.extractKeywords('The psychology of learned helplessness'), ['learned helplessness']);
    assert.deepEqual(strategy.extractKeywords('FOCUS focus focus'), ['focus']); check();
    strategy.trendingTopics = strategy.mergeTrendData([{ title: 'Why the sunk cost fallacy keeps us trapped', viewCount: 40, url: video.canonical_url, retrievedAt: '2026-10-27T00:00:00.000Z' }], []);
    strategy.getRecentTopics = () => [];
    assert.equal(strategy.selectOptimalTopic().topic, 'sunk cost fallacy');
    assert.equal(strategy.trendingTopics[0].evidence[0].retrievedAt, '2026-10-27T00:00:00.000Z'); check();

    const profile = await db.getChannelProfile();
    await db.saveChannelProfile({ creativePreferences: 'Original muted illustrations; specific character continuity.', expectedRevision: profile.revision });
    const changed = await db.getChannelProfile();
    assert.equal(changed.revision, profile.revision + 1);
    await db.saveChannelProfile({ creativePreferences: changed.creative_preferences });
    assert.equal((await db.getChannelProfile()).revision, changed.revision); check();
    await assert.rejects(() => db.saveChannelProfile({ language: 'English', expectedRevision: profile.revision }), /changed/); check();
    const simultaneous = await Promise.allSettled([
      db.saveChannelProfile({ brandVoice: 'Warm illustrated stories', expectedRevision: changed.revision }),
      db.saveChannelProfile({ brandVoice: 'A conflicting edit', expectedRevision: changed.revision })
    ]);
    assert.equal(simultaneous.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(simultaneous.find(result => result.status === 'rejected').reason.status, 409);
    const atomicProfile = await db.getChannelProfile();
    const atomicSnapshot = await db.getRow('SELECT * FROM channel_profile_revisions WHERE channel_id = ? AND revision = ?', ['default', atomicProfile.revision]);
    assert.equal(JSON.parse(atomicSnapshot.profile).brand_voice, atomicProfile.brand_voice); check();
    await db.close(); await db.initialize();
    const reopened = new ChannelIntelligenceService(db); await reopened.initialize();
    assert.equal((await db.getChannelProfile()).creative_preferences, changed.creative_preferences);
    assert.equal((await reopened.getReference(video.id)).notes, 'Edited fixture');
    assert.equal((await reopened.learning.getCreativeMemory()).length, 1);
    assert.ok((await reopened.getPlanningContext(after[0].title)).creatorReviewedCandidate); check();

    const agent = new YouTubeAutomationAgent();
    agent.db = db; agent.setupRequired = true; agent.isInitialized = true;
    agent.intelligence = reopened; agent.intelligenceReady = Promise.resolve();
    agent.setupAPI();
    server = await new Promise(resolve => { const listening = agent.app.listen(0, '127.0.0.1', () => resolve(listening)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const endpoint of ['/generate', '/publish/test', '/api/ideas/test/generate', '/api/content/test/publish-now', '/api/content/test/scenes/scene/narration', '/api/content/test/scenes/scene/regenerate', '/api/operator/start', '/api/readiness/run', '/api/automation/resume']) {
      const response = await fetch(base + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(response.status, 409, endpoint); check();
    }
    const response = await fetch(base + '/api/references', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.test' }, body: JSON.stringify({ url: video.canonical_url, category: 'direct_psychology' }) });
    assert.equal(response.status, 403); check();
    const latest = await reopened.recommendations();
    const reviewResponse = await fetch(base + `/api/recommendations/${latest[0].id}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: 'Safe local planning review.' }) });
    assert.equal(reviewResponse.status, 200);
    assert.equal((await reviewResponse.json()).result.productionAuthorized, false);
    assert.equal((await db.getRow('SELECT COUNT(*) count FROM generation_jobs')).count, jobCount); check();
    console.log(`Channel intelligence: ${checks} focused checks passed (isolated fixtures; no external providers).`);
    return checks;
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (db.db) await db.close();
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(root, { recursive: true, force: true });
  }
}

module.exports = { testChannelIntelligence };
if (require.main === module) testChannelIntelligence().catch(error => { console.error(error); process.exitCode = 1; });
