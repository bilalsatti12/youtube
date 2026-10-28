const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../../database/db');
const { ChannelIntelligenceService } = require('../../utils/channel-intelligence-service');
const { ScriptWriterAgent } = require('../../agents/script-writer-agent');
const { CredentialManager } = require('../../utils/credential-manager');
const { parsePublicYouTubeVideo, parseYouTubeFeed, publicYouTubeCount, extractYouTubeJSON } = require('../../utils/youtube-metadata-validator');
const { createStudioBackup } = require('../backup/studio-backup');

async function testChannelEvidence() {
  let checks = 0;
  const check = () => { checks++; };
  const channelId = 'UCaaaaaaaaaaaaaaaaaaaaaa';
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'itp-evidence-fixture-'));
  const db = new Database(); db.dbPath = path.join(root, 'isolated-fixture.sqlite');
  try {
    assert.equal(publicYouTubeCount(undefined), null); assert.equal(publicYouTubeCount(''), null);
    assert.equal(publicYouTubeCount('0'), 0); assert.equal(publicYouTubeCount('12K'), null); check();
    const player = { videoDetails: { videoId: 'abcdefghijk', channelId, title: 'FIXTURE public subject', viewCount: '0' }, playabilityStatus: { status: 'OK' }, microformat: { playerMicroformatRenderer: { isUnlisted: false, publishDate: '2026-10-01T00:00:00Z' } } };
    const html = `var ytInitialPlayerResponse = ${JSON.stringify(player)};`;
    const parsed = parsePublicYouTubeVideo(html, 'abcdefghijk', channelId);
    assert.equal(parsed.publicationStatus, 'public_published'); assert.equal(parsed.publicViews, 0); assert.equal(parsed.ctr, null); check();
    assert.equal(parsePublicYouTubeVideo(html, 'abcdefghijk', 'UCbbbbbbbbbbbbbbbbbbbbbb').identityVerified, false); check();
    player.microformat.playerMicroformatRenderer.isUnlisted = true;
    assert.equal(parsePublicYouTubeVideo(`ytInitialPlayerResponse=${JSON.stringify(player)}`, 'abcdefghijk', channelId).publicationStatus, 'unlisted'); check();
    assert.equal(parsePublicYouTubeVideo('<html>Unavailable</html>', 'abcdefghijk').title, null); check();
    assert.deepEqual(extractYouTubeJSON('marker {"text":"a } inside a string","object":{"a":1}};', 'marker'), { text: 'a } inside a string', object: { a: 1 } }); check();
    const feed = `<feed><yt:channelId>${channelId.slice(2)}</yt:channelId><entry><yt:channelId>${channelId}</yt:channelId><yt:videoId>abcdefghijk</yt:videoId><title>Fixture &amp; evidence</title><published>2026-10-01</published></entry></feed>`;
    assert.equal(parseYouTubeFeed(feed, channelId)[0].title, 'Fixture & evidence'); check();
    assert.throws(() => parseYouTubeFeed(feed, 'UCbbbbbbbbbbbbbbbbbbbbbb'), /identity/); check();
    let credentialCalls = 0;
    const credentials = new CredentialManager(); credentials.getYouTubeClient = () => { credentialCalls++; throw new Error('OAuth forbidden in this fixture'); };
    const context = await credentials.readPublicChannelContext({ channelId, videoIds: ['abcdefghijk'] }, async url => url.includes('/feeds/') ? feed : url.includes('/watch') ? html : `ytInitialData = ${JSON.stringify({ metadata: { channelMetadataRenderer: { externalId: channelId, title: 'FIXTURE channel' } } })};`);
    assert.equal(context.identityVerified, true); assert.equal(context.fullInventoryAvailable, false);
    assert.equal(context.officialMeasurements.impressions, null); assert.equal(credentialCalls, 0); check();
    await db.initialize();
    await db.saveChannelProfile({ channelName: 'Inside the Pattern', editorialDirection: 'Psychology and everyday human behavior', language: 'English' });
    const service = new ChannelIntelligenceService(db, { credentials: { readPublicChannelContext: async () => ({ ...context, videos: [
      { ...parsed, videoId: 'abcdefghijk', title: 'The Spotlight Effect', subjects: ['spotlight'], retrievedAt: new Date().toISOString() },
      { ...parsed, videoId: 'bcdefghijkl', title: 'The People Pleasing Trap: Saying No', subjects: ['boundaries'], retrievedAt: new Date().toISOString() },
      { ...parsed, videoId: 'cdefghijklm', title: 'Why Your Brain Chooses Urgent Tasks Over Important Work', subjects: ['procrastination'], retrievedAt: new Date().toISOString() }
    ] }) } });
    await service.initialize();
    await service.onboardChannel({ channelId, videos: [{ videoId: 'abcdefghijk', subject: 'Spotlight effect' }, { videoId: 'bcdefghijkl', subject: 'Saying no' }, { videoId: 'cdefghijklm', subject: 'Urgent tasks' }] });
    const initial = await service.recommendations();
    assert.equal(initial.length, 3);
    assert.deepEqual(initial.map(item => item.key), ['diffusion', 'dissonance', 'memory']); check();
    assert.ok(initial.every(item => item.exclusions.some(exclusion => exclusion.theme === 'boundaries'))); check();
    assert.equal((await db.getRow('SELECT COUNT(*) count FROM productions')).count, 0); check();
    const ref = await service.addReference({ url: 'https://youtu.be/defghijklmn', category: 'adjacent_visual', notes: 'TEST FIXTURE ONLY' });
    const stamp = new Date().toISOString();
    await db.executeQuery('UPDATE channel_references SET metadata = ?, review_states = ? WHERE id = ?', [JSON.stringify({ title: 'FIXTURE concrete weather constraint title', retrievedAt: stamp, publishedAt: '2026-07-01' }), JSON.stringify({ METADATA_INSPECTED: { at: stamp, method: 'fixture_metadata' } }), ref.id]);
    const input = { observer: 'assistant', basis: 'METADATA_INSPECTED', topic: 'diffusion of responsibility', finding: 'FIXTURE metadata names a concrete constraint.', application: 'Make an original shared problem visible.', uncertainty: 'FIXTURE only. No footage, demand or performance evidence.', creativeDecision: { targetTheme: 'diffusion', openingAction: 'Nora slides a red mug under a ceiling drip.', immediateConsequence: 'The mug overflows onto a parcel as neighbors step around it.', hook: 'Three neighbors noticed the mug. Nobody noticed the parcel beneath it.', visualBeat: 'Close on a red mug; three pairs of shoes detour around a puddle.', rationale: 'FIXTURE transfer hypothesis from concrete metadata to an original visible action.' } };
    const lesson = await service.saveLesson(ref.id, input);
    assert.equal(lesson.evidence.observer, 'assistant'); assert.equal(lesson.evidence.creatorApproved, false);
    assert.equal(lesson.evidence.inspectionMethod, 'public_metadata_text_analysis'); check();
    assert.equal((await service.getReference(ref.id)).reviewStates.FULL_VIDEO_REVIEWED, undefined); check();
    assert.equal((await service.saveLesson(ref.id, input)).id, lesson.id); check();
    const learned = (await service.recommendations()).find(item => item.key === 'diffusion');
    assert.notEqual(learned.storyDecision.openingAction, learned.storyDecision.before.openingAction);
    assert.equal(learned.storyDecision.appliedLessons[0].lessonId, lesson.id); check();
    const preview = await service.previewRecommendation(learned.id, true);
    assert.equal(preview.modelUsed, false); assert.equal(preview.creatorApproval, false);
    assert.equal(preview.scriptRequest.storyPlan.openingAction, input.creativeDecision.openingAction);
    assert.equal(preview.scriptRequest.storyPlan.visualBeats[0], input.creativeDecision.visualBeat); check();
    const stored = JSON.parse((await db.getRow('SELECT planning_context FROM content_ideas WHERE id = ?', [learned.id])).planning_context);
    assert.equal(stored.planningPreview.scriptRequest.sourceTrace[0].lessonId, lesson.id); check();
    assert.equal(ScriptWriterAgent.prepareScriptRequest({ topic: learned.title, creativeContext: { creatorReviewedCandidate: learned, storyDecision: learned.storyDecision, requiresReReview: true } }).storyPlan, null); check();
    for (const table of ['scripts', 'productions', 'generation_jobs']) assert.equal((await db.getRow(`SELECT COUNT(*) count FROM ${table}`)).count, 0); check();
    const stable = (await service.recommendations()).map(item => item.id);
    assert.deepEqual((await service.recommendations()).map(item => item.id), stable); check();
    await service.reviewRecommendation(learned.id, { decision: 'too_similar', note: 'FIXTURE creator feedback: do not repeat this mechanism.' });
    const feedbackPlan = await service.recommendations();
    assert.equal(feedbackPlan.length, 3); assert.ok(!feedbackPlan.some(item => item.key === 'diffusion')); check();
    await db.close(); await db.initialize();
    const reopened = new ChannelIntelligenceService(db);
    assert.equal((await reopened.getChannelEvidence()).channelId, channelId);
    assert.ok(!(await reopened.recommendations()).some(item => item.key === 'diffusion'));
    assert.equal((await reopened.learning.getCreativeMemory()).length, 1); check();
    const oldEnvironment = { studio: process.env.STUDIO_BACKUP_PASSPHRASE, backup: process.env.BACKUP_PASSPHRASE };
    delete process.env.STUDIO_BACKUP_PASSPHRASE; delete process.env.BACKUP_PASSPHRASE;
    try {
      const destination = path.join(root, 'must-not-exist');
      await assert.rejects(() => createStudioBackup({ destDir: destination }), /creator-provided/);
      await assert.rejects(() => fs.access(destination)); check();
    } finally {
      if (oldEnvironment.studio !== undefined) process.env.STUDIO_BACKUP_PASSPHRASE = oldEnvironment.studio;
      if (oldEnvironment.backup !== undefined) process.env.BACKUP_PASSPHRASE = oldEnvironment.backup;
    }
    console.log(`Milestone 1.5: ${checks} focused evidence/decision checks passed (isolated fixtures, no model/provider calls).`);
    return checks;
  } finally {
    if (db.db) await db.close();
    assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(root, { recursive: true, force: true });
  }
}
module.exports = { testChannelEvidence };
if (require.main === module) testChannelEvidence().catch(error => { console.error(error); process.exitCode = 1; });
