// Disposable technical fixtures only; no creator projects, artwork, narration or providers are used.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { ManualShotRenderer, validateTimeline } = require('../../utils/manual-shot-renderer');
const { VISUAL_CHECKS } = require('../../utils/visual-proof-plan');
const { AIVideoGenerator } = require('../../utils/ai-video-generator');
const { runFFmpeg, getMediaDuration } = require('../../utils/ffmpeg');
const { OperatorService } = require('../../utils/operator-service');
const { ManualProductionService } = require('../../utils/manual-production-service');

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const checks = () => Object.fromEntries(VISUAL_CHECKS.map(key => [key, true]));
function fixtureShot(index, start, end) {
  const prompt = `Original disposable coherent moment ${index}; 16:9, no text or logos.`;
  const imageHash = hash(`Disposable exact image ${index}`);
  return { id: `shot_fixture_${index}`, parentSceneId: `scene_fixture_${Math.floor(index / 5)}`, position: index,
    revision: 1, narrationStart: start, narrationEnd: end, duration: end - start,
    spokenText: `Disposable spoken segment ${index}.`, prompt, timingConfidence: 'verified',
    asset: { path: `fixture_${index}.png`, sha256: imageHash, width: 1280, height: 720 },
    approval: { status: 'approved', confirmed: true, checks: checks(), assetSha256: imageHash, promptSha256: hash(prompt), shotRevision: 1 } };
}
const narrationFixture = duration => ({ path: 'disposable-voice.wav', sha256: hash('disposable'), duration,
  timingBasis: 'verified_alignment', alignmentVerified: true, rightsConfirmed: true, technicalOnly: true });

async function manualShotRendererTests() {
  const results = [], mark = value => results.push(value);
  const many = Array.from({ length: 137 }, (_, index) => fixtureShot(index, index * 0.073, (index + 1) * 0.073));
  const plan = validateTimeline(many, narrationFixture(137 * 0.073));
  assert.equal(plan.ok, true, plan.blockers.join('; ')); assert.equal(plan.timeline.length, 137);
  assert.equal(plan.timeline.reduce((sum, row) => sum + row.frameCount, 0), Math.ceil(137 * 0.073 * 30));
  assert.equal(plan.timeline[0].startFrame, 0); assert.equal(plan.timeline.at(-1).endFrame, plan.totalFrames);
  for (let index = 1; index < plan.timeline.length; index++) assert.equal(plan.timeline[index].startFrame, plan.timeline[index - 1].endFrame);
  assert.ok(plan.timeline.every(row => row.duration < 1 && row.frameCount > 0));
  mark('137 fractional short image moments survive intact with exact cumulative frame coverage, no two-second floor and no overall image quota.');

  const valid = [fixtureShot(0, 0, 0.4), fixtureShot(1, 0.4, 1.1)];
  const mutations = [
    shots => { shots[1].narrationStart = 0.5; shots[1].duration = 0.6; },
    shots => { shots[1].narrationStart = 0.3; shots[1].duration = 0.8; },
    shots => { shots[1].narrationEnd = 1; shots[1].duration = 0.6; },
    shots => { shots[1].id = shots[0].id; },
    shots => { shots[1].position = 0; },
    shots => { shots[1].asset = null; },
    shots => { shots[1].approval.status = 'rejected'; },
    shots => { shots[1].approval.checks.character_consistent = false; },
    shots => { shots[1].prompt += ' Changed.'; },
    shots => { shots[1].revision++; },
    shots => { shots[1].timingConfidence = 'estimated'; }
  ];
  for (const mutate of mutations) { const shots = JSON.parse(JSON.stringify(valid)); mutate(shots); assert.equal(validateTimeline(shots, narrationFixture(1.1)).ok, false); }
  assert.equal(validateTimeline(valid, { ...narrationFixture(1.1), timingBasis: 'estimated' }).ok, false);
  assert.equal(validateTimeline(valid, { ...narrationFixture(1.1), alignmentVerified: false }).ok, false);
  const tooShort = [fixtureShot(0, 0, 0.001), fixtureShot(1, 0.001, 1.1)];
  assert.ok(validateTimeline(tooShort, narrationFixture(1.1)).blockers.some(text => /one output frame/.test(text)));
  mark('Missing/rejected/stale art, incomplete QC, revised prompts, estimated alignment, gaps, overlaps, invalid order and unrepresentable sub-frame moments fail closed.');

  const hold = JSON.parse(JSON.stringify(valid));
  hold[1].asset = { ...hold[0].asset }; hold[1].approval.assetSha256 = hold[0].asset.sha256;
  assert.equal(validateTimeline(hold, narrationFixture(1.1)).ok, false);
  Object.assign(hold[1], { isPause: true, requiresNewImage: false, holdPrevious: true, holdReason: 'Creator-reviewed deliberate emotional pause.' });
  assert.equal(validateTimeline(hold, narrationFixture(1.1)).ok, true);
  hold[1].holdReason = ''; assert.equal(validateTimeline(hold, narrationFixture(1.1)).ok, false);
  const surrounding = [fixtureShot(0, 0, 0.2), fixtureShot(1, 0.2, 0.8), fixtureShot(2, 0.8, 1.1)];
  for (const shot of [surrounding[0], surrounding[2]]) {
    shot.asset = { ...surrounding[1].asset }; shot.approval.assetSha256 = shot.asset.sha256;
    Object.assign(shot, { isPause: true, requiresNewImage: false, holdReason: 'Explicitly reviewed opening or closing emotional pause.' });
  }
  surrounding[0].holdNext = true; surrounding[2].holdPrevious = true;
  assert.equal(validateTimeline(surrounding, narrationFixture(1.1)).ok, true);
  surrounding[0].holdPrevious = true;
  assert.equal(validateTimeline(surrounding, narrationFixture(1.1)).ok, false, 'An ambiguous direction cannot authorize repeated artwork');
  delete surrounding[0].holdPrevious;
  surrounding[2].isPause = false;
  assert.equal(validateTimeline(surrounding, narrationFixture(1.1)).ok, false, 'An unrelated later repeat cannot inherit an opening-pause exception');
  const detached = JSON.parse(JSON.stringify(valid));
  Object.assign(detached[0], { isPause: true, requiresNewImage: false, holdNext: true, holdReason: 'Previously approved opening pause.' });
  assert.ok(validateTimeline(detached, narrationFixture(1.1)).blockers.some(text => /no longer binds/.test(text)), 'Replacing adjacent art invalidates an old pause hold even when its old image is now unique');
  mark('A missing shot cannot use repeated fallback art; only an explicitly reviewed, explained adjacent opening or trailing pause may share its exact approved image.');

  const tempRoot = path.resolve(__dirname, '../../temp');
  await fs.mkdir(tempRoot, { recursive: true });
  const directory = await fs.mkdtemp(path.join(tempRoot, 'manual-shot-render-test-'));
  const resolved = path.resolve(directory);
  assert.ok(resolved.startsWith(tempRoot + path.sep), 'Disposable test cleanup must remain inside its intended temp directory');
  const calls = [];
  const generator = { renderMediaTimeline: async (segments, output) => {
    calls.push(segments.map(item => ({ frameCount: item.frameCount, duration: item.duration, path: item.path })));
    return AIVideoGenerator.prototype.renderMediaTimeline(segments, output);
  } };
  const renderer = new ManualShotRenderer(generator, { dataRoot: directory, chunkSize: 2 });
  try {
    const boundaries = [0, 0.233, 0.39, 0.601, 0.9, 1.313];
    const actual = [];
    for (let index = 0; index < boundaries.length - 1; index++) {
      const shot = fixtureShot(index, boundaries[index], boundaries[index + 1]);
      const bytes = await sharp({ create: { width: 1280, height: 720, channels: 3, background: { r: 25 + index * 35, g: 60 + index * 8, b: 130 - index * 12 } } }).png().toBuffer();
      shot.asset.path = path.join(directory, `technical-${index}.png`); await fs.writeFile(shot.asset.path, bytes);
      shot.asset.sha256 = shot.approval.assetSha256 = hash(bytes); actual.push(shot);
    }
    const audioPath = path.join(directory, 'DISPOSABLE-tone.wav');
    await runFFmpeg(['-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1.313', '-c:a', 'pcm_s16le', audioPath]);
    const narration = { ...narrationFixture(await getMediaDuration(audioPath)), path: audioPath, sha256: hash(await fs.readFile(audioPath)) };
    actual.at(-1).narrationEnd = narration.duration;
    actual.at(-1).duration = narration.duration - actual.at(-1).narrationStart;
    const before = JSON.stringify(actual);
    await assert.rejects(renderer.render({ productionId: 'fixture', shots: actual, narration: { ...narration, timingBasis: 'estimated' } }), /Verified narration alignment/);
    await assert.rejects(renderer.render({ productionId: '../escape', shots: actual, narration }), /stable production identity/);
    const changed = JSON.parse(JSON.stringify(actual)); changed[1].asset.sha256 = changed[1].approval.assetSha256 = hash('Changed bytes');
    await assert.rejects(renderer.render({ productionId: 'fixture', shots: changed, narration }), /approved image bytes changed/);
    const changedAudio = { ...narration, sha256: hash('Changed narration bytes') };
    await assert.rejects(renderer.render({ productionId: 'fixture', shots: actual, narration: changedAudio }), /Narration bytes changed/);
    assert.equal(calls.length, 0);
    mark('Actual file hashes and decoded image/audio inputs are checked before local rendering; changed bytes cannot become approved output.');

    const output = await renderer.render({ productionId: 'DISPOSABLE_manual_shots', shots: actual, narration });
    assert.equal(calls.length, 3); assert.ok(calls.every(chunk => chunk.length <= 2)); assert.equal(calls.flat().length, actual.length);
    assert.equal(calls.flat().reduce((sum, row) => sum + row.frameCount, 0), Math.ceil(narration.duration * 30));
    const { stdout } = await runFFmpeg(['-v', 'error', '-i', output.path, '-map', '0:v:0',
      '-an', '-vsync', '0', '-progress', 'pipe:1', '-f', 'null', '-']);
    const frames = [...stdout.matchAll(/^frame=(\d+)/gm)].at(-1);
    assert.equal(Number(frames?.[1]), Math.ceil(narration.duration * 30), 'Decoded frame count must match the planned timeline');
    assert.equal(output.shotCount, 5); assert.equal(output.technicalQC.decode, true); assert.equal(output.technicalQC.audioPresent, true);
    assert.equal(output.technicalQC.width, 1920); assert.equal(output.technicalQC.height, 1080); assert.equal(output.technicalQC.fps, 30);
    assert.equal(output.technicalQC.manualReview, null); assert.equal(output.technicalQC.technicalOnly, true); assert.equal(output.technicalQC.clippingRisk, false);
    assert.ok(Math.abs(output.duration - narration.duration) < 0.15); assert.ok(output.fileSize > 0); assert.equal(output.technicalQC.frames.length, 3);
    assert.equal(JSON.stringify(actual), before);
    assert.equal(output.renderSha256, hash(await fs.readFile(output.path)));
    assert.ok((await fs.readdir(path.dirname(output.path))).every(filename => !/^(chunk_|chunks\.ffconcat|visual\.mp4)/.test(filename)));
    mark('Real disposable FFmpeg output preserves all five fractional shots across three bounded batches, contains decoded narration/video and three actual sample frames, and remains pending personal A/V review.');

    // Disposable gate fixtures simulate trusted persisted review state; no real record is approved or published.
    let storedShots = JSON.parse(JSON.stringify(actual));
    const scene = { id: actual[0].parentSceneId, scriptText: storedShots.map(shot => shot.spokenText).join(' '), prompt: 'Disposable parent scene.', status: 'missing_asset', narrationStatus: 'missing', flowMetadata: { flowpilot: { historical: true } } };
    let production = { id: 'DISPOSABLE_quality_gate', script: { title: 'Disposable quality fixture', fullScript: 'Original disposable narration for a local regression fixture. '.repeat(8) }, seo: { title: 'Disposable quality fixture', description: 'This disposable local fixture verifies the versioned quality gate without publishing anything.', tags: ['fixture', 'local', 'test'] },
      scenes: [scene], assets: { finalVideo: { path: output.path, simulated: false }, visualProof: { historical: true } } };
    const db = { getProductionBundle: async () => production, getAllRows: async () => storedShots.map(shot => ({ id: shot.id, scene_id: shot.parentSceneId, position: shot.position, revision: shot.revision, data: JSON.stringify(shot) })), listProductionScenes: async () => production.scenes };
    const proof = { master: async () => null };
    const authority = new ManualProductionService(db, { dataRoot: directory, proofService: () => proof });
    const policy = { version: 'manual_identity_v1', creatorApproved: false };
    const identityPolicyHash = hash(JSON.stringify(policy));
    for (const shot of storedShots) { shot.characterImportance = 'none'; shot.visualType = 'supporting_diagram'; shot.asset.rightsConfirmed = true; shot.approval.identityPolicyHash = identityPolicyHash; }
    const planHash = authority.planHash(storedShots), sourceHash = authority.sourceHash(production.scenes);
    const imageManifestHash = hash(JSON.stringify(storedShots.map(shot => [shot.id, shot.revision, shot.asset.sha256])));
    const shotManifest = storedShots.map(shot => ({ id: shot.id, revision: shot.revision, assetSha256: shot.asset.sha256 }));
    const rendered = { ...output, planHash, sourceHash, identityPolicyHash, imageManifestHash, shotManifest,
      inputHash: hash(JSON.stringify({ planHash, sourceHash, identityPolicyHash, imageManifestHash, narrationSha256: narration.sha256 })),
      technicalQC: { ...output.technicalQC, technicalOnly: false }, creatorVisualAudioReview: { confirmed: true, checks: { visual: true, audio: true, coverage: true }, renderSha256: output.renderSha256, planHash, narrationSha256: narration.sha256, at: new Date().toISOString() } };
    production.assets.manualFlow = { version: 1, prepared: true, policy, narration: { ...narration, technicalOnly: false }, sourceHash, storyboard: { approved: true, planHash }, output: rendered };
    const operator = new OperatorService(db, { dataRoot: directory, manualProofService: proof });
    assert.deepEqual(await operator.manualFlowBlockers(production), []);
    const quality = await operator.runQualityChecks(production);
    assert.equal(quality.passed, true, JSON.stringify(quality.blockingFailures));
    assert.ok(quality.checks.some(check => check.id === 'manual_flow_output' && check.passed));
    assert.ok(!quality.checks.some(check => ['flowpilot_artwork', 'scene_integrity', 'scene_rights', 'visual_proof_review'].includes(check.id)), 'Versioned approved manual shots replace only unrelated legacy scene/proof media gates');
    const approvedProduction = JSON.stringify(production), approvedShots = JSON.stringify(storedShots);
    const failChanges = [
      () => { production.assets.manualFlow.output.creatorVisualAudioReview = null; },
      () => { production.assets.manualFlow.output.creatorVisualAudioReview.checks.audio = false; },
      () => { production.assets.manualFlow.output.creatorVisualAudioReview.renderSha256 = hash('different output'); },
      () => { production.assets.manualFlow.output.technicalQC.clippingRisk = true; },
      () => { production.assets.manualFlow.output.technicalQC.technicalOnly = true; },
      () => { production.assets.manualFlow.output.stale = true; },
      () => { production.assets.finalVideo.creatorReviewRequired = true; },
      () => { production.assets.manualFlow.narration.alignmentVerified = false; },
      () => { production.assets.manualFlow.narration.sha256 = hash('different voice'); },
      () => { production.assets.manualFlow.policy.creatorApproved = true; },
      () => { production.scenes[0].scriptText += ' Changed voice text.'; },
      () => { storedShots[0].approval.status = 'rejected'; },
      () => { storedShots[0].prompt += ' Changed visual direction.'; },
      () => { storedShots[0].asset.rightsConfirmed = false; },
      () => { production.assets.manualFlow.output.shotManifest[0].assetSha256 = hash('other image'); }
    ];
    for (const mutate of failChanges) {
      production = JSON.parse(approvedProduction); storedShots = JSON.parse(approvedShots); mutate();
      assert.ok((await operator.manualFlowBlockers(production)).length > 0, 'Changed or unreviewed output cannot pass publishing quality checks');
    }
    production = JSON.parse(approvedProduction); storedShots = JSON.parse(approvedShots);
    const originalVideo = await fs.readFile(output.path);
    await fs.appendFile(output.path, Buffer.from('DISPOSABLE changed bytes'));
    assert.ok((await operator.manualFlowBlockers(production)).some(text => /MP4/.test(text)));
    await fs.writeFile(output.path, originalVideo);
    delete production.assets.manualFlow; delete production.assets.visualProof;
    const legacy = await operator.runQualityChecks(production);
    assert.ok(legacy.checks.some(check => check.id === 'flowpilot_artwork' && !check.passed));
    assert.ok(legacy.checks.some(check => check.id === 'scene_integrity' && !check.passed));
    mark('The versioned manual publish gate requires exact current media, timing, policy and render hashes plus separate A/V approval; stale or rejected inputs fail, disconnected historical FlowPilot is irrelevant, and legacy scene safety remains intact.');
    return { passed: results.length, checks: results, syntheticFixturesOnly: true, liveGenerations: 0, creatorRecordsChanged: false };
  } finally {
    await fs.rm(resolved, { recursive: true, force: true });
  }
}

if (require.main === module) manualShotRendererTests().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { manualShotRendererTests };
