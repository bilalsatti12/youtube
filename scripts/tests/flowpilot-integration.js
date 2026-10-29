// Disposable offline integration fixtures only. Never imports test art into the creator's database.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const sharp = require('sharp');
const { Database } = require('../../database/db');
const { SceneRepairService } = require('../../utils/scene-repair-service');
const { MASTER_SLOTS, MASTER_CHECKS, VISUAL_CHECKS } = require('../../utils/visual-proof-plan');
const { FlowPilotService, EXTENSION_VERSION, ADAPTER_VERSION } = require('../../utils/flowpilot-service');

const allChecks = keys => Object.fromEntries(keys.map(key => [key, true]));
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function fixture() {
  const tempRoot = path.resolve(__dirname, '../../temp');
  await fs.mkdir(tempRoot, { recursive: true });
  const directory = await fs.mkdtemp(path.join(tempRoot, 'flowpilot-integration-'));
  assert.ok(directory.startsWith(tempRoot + path.sep));
  const db = new Database();
  db.dbPath = path.join(directory, 'isolated.sqlite');
  await db.initialize();
  let renderCalls = 0, now = Date.now();
  const generator = {
    isUsableAudioFile: async () => false,
    renderMediaTimeline: async () => { renderCalls++; throw new Error('Offline fixture renderer reached; no live generation exists.'); }
  };
  const scenes = new SceneRepairService(db, generator, { dataRoot: directory });
  const visuals = scenes.proofService();
  const image = async (index, width = 1280, height = 720) => sharp({ create: { width, height, channels: 3, background: { r: 20 + index * 6, g: 65 + index, b: 95 } } }).png().toBuffer();
  const proposed = await visuals.propose({ name: 'DISPOSABLE OFFLINE FLOWPILOT TEST', design: 'Original technical fixture silhouette', proportions: '5.5 head units', wardrobe: 'Clay wrap with one identifying fold', palette: 'Teal / clay under left daylight', historicalVariant: 'Illustrative unnamed-era fictional maker' });
  for (const [index, [slot]] of MASTER_SLOTS.entries()) await visuals.importMaster(proposed.id, slot, { buffer: await image(index), rightsConfirmed: true });
  const reviewedMaster = await visuals.master(proposed.id);
  const master = await visuals.approveMaster(proposed.id, { confirmed: true, checks: allChecks(MASTER_CHECKS), reviewReferenceHash: reviewedMaster.reviewReferenceHash });
  const proof = await visuals.createProof({ id: 'offline_flowpilot_candidate', key: 'birch_problem', title: 'DISPOSABLE offline connection proof', profileRevision: 2, generationId: 'offline_fixture_generation', learningIds: [], evidence: [{ sourceType: 'scholarly_research', url: 'https://example.invalid/offline-test-only' }] }, master.id);
  const legacyId = 'offline_legacy_flowpilot_fixture';
  await db.saveProductionData({ id: legacyId, status: 'awaiting_artwork', assets: {}, timeline: {}, estimatedDuration: 6, priority: 1 });
  await db.saveProductionSnapshot({ id: legacyId, strategy: {}, script: { title: 'DISPOSABLE legacy fixture' }, thumbnail: {}, seo: {} });
  await db.replaceProductionScenes(legacyId, [{ label: 'Legacy offline scene', duration: 6, prompt: 'Original 16:9 technical illustration, no paid generation.', scriptText: 'Offline fixture only.', assetType: 'missing', status: 'missing_asset', narrationStatus: 'intentional_silence', flowMetadata: { visualType: 'story_scene', characterRef: 'An original technical test figure', setting: 'Test woodland', action: 'Inspect a simple prop', emotion: 'Curiosity', propsContinuity: 'One unchanged test prop', cameraFraming: '16:9 medium shot', sceneApproved: false } }]);
  return { directory, db, scenes, visuals, master, proof, legacyId, image, clock: () => now, advance: ms => { now += ms; }, renderCalls: () => renderCalls, async close() { await db.close(); assert.ok(path.resolve(directory).startsWith(tempRoot + path.sep)); await fs.rm(directory, { recursive: true, force: true }); } };
}

async function flowpilotIntegrationTests() {
  const f = await fixture(), checks = [];
  const mark = text => checks.push(text);
  const service = new FlowPilotService(f.db, f.scenes, { dataRoot: f.directory, clock: f.clock });
  const version = { version: EXTENSION_VERSION, adapterVersion: ADAPTER_VERSION };
  const origin = `chrome-extension://${'a'.repeat(32)}`;
  const consent = { requirementsApproved: true, rightsConfirmed: true };
  const creditConsent = { ...consent, confirmCredits: true };
  const identity = job => ({ productionId: job.productionId, sceneId: job.sceneId, contractHash: job.contractHash, extensionJobId: `offline_${job.id}` });
  const complete = async (pair, job, filename, downloadId = 17) => {
    await service.updateStatus(pair, job.id, { ...identity(job), status: 'received' });
    await service.updateStatus(pair, job.id, { ...identity(job), status: 'running' });
    return service.updateStatus(pair, job.id, { ...identity(job), status: 'completed', receipt: { filename, downloadId } });
  };
  try {
    await assert.rejects(async () => service.prepare(f.proof.id, f.proof.scenes[0].id, {}), /requirements|rights|review/i);
    const first = await service.prepare(f.proof.id, f.proof.scenes[0].id, consent);
    assert.equal(first.state, 'prepared');
    assert.equal(first.contract.prompt, f.proof.scenes[0].prompt);
    assert.equal(first.contract.promptSha256, digest(first.contract.prompt));
    assert.equal(first.contract.authorization.generation, false);
    assert.equal(first.contract.ratio, '16:9'); assert.equal(first.contract.outputs, 1);
    assert.equal(first.contract.references.length, 3);
    assert.ok(first.contract.references.every(ref => !('path' in ref) && ref.sha256 && ref.url.includes(first.id)));
    assert.ok(!JSON.stringify(first).includes(f.directory));
    mark('Preparation snapshots the exact saved scene, direction, reference hashes and one 16:9 image without authorizing generation or exporting local paths.');
    await assert.rejects(async () => service.authorize(first.id, consent), /credit|authorization/i);
    await assert.rejects(async () => service.authorize(first.id, creditConsent), /pair|connected/i);
    mark('Live queue authorization requires explicit credit/requirements/rights consent and a connected paired extension.');

    let challenge = await service.pairingCode();
    await assert.rejects(async () => service.pair({ ...version, code: challenge.code }, 'https://example.invalid'), /origin/i);
    await assert.rejects(async () => service.pair({ ...version, version: 'not-audited', code: challenge.code }, origin), /audited/i);
    f.advance(300001);
    await assert.rejects(async () => service.pair({ ...version, code: challenge.code }, origin), /expired/i);
    challenge = await service.pairingCode();
    const credentials = await service.pair({ ...version, code: challenge.code }, origin);
    const pair = await service.authenticate(credentials.token, origin);
    assert.equal(pair.id, credentials.pairId);
    assert.ok(!JSON.stringify(await service.pairing()).includes(credentials.token));
    await assert.rejects(async () => service.authenticate('incorrect-token', origin), /authentication/i);
    await assert.rejects(async () => service.authenticate(credentials.token, `chrome-extension://${'b'.repeat(32)}`), /authentication/i);
    await assert.rejects(async () => service.pair({ ...version, code: challenge.code }, origin), /invalid|expired/i);
    mark('Pairing enforces audited versions, extension origins, expiring one-use codes and token hashes; wrong tokens/origins fail.');

    const authorized = await service.authorize(first.id, creditConsent);
    assert.equal(authorized.state, 'queued'); assert.equal(authorized.contract.authorization.generation, true);
    const second = await service.prepare(f.proof.id, f.proof.scenes[1].id, consent);
    await assert.rejects(async () => service.authorize(second.id, creditConsent), /one job|current FlowPilot/i);
    await assert.rejects(async () => service.authorize(first.id, creditConsent), /prepared|resubmitted/i);
    const recovered = new FlowPilotService(f.db, f.scenes, { dataRoot: f.directory, clock: f.clock });
    assert.equal((await recovered.getJob(first.id)).scene_id, f.proof.scenes[0].id);
    const polled = await recovered.poll(pair, version);
    assert.equal(polled.job.id, first.id); assert.equal(polled.job.contractHash, authorized.contractHash);
    mark('A durable scene/job identity survives service restart; one global active job and no reauthorization prevent silent bulk/retry generation.');

    const reference = await service.reference(pair, first.id, authorized.contract.references[0].id);
    assert.equal(digest(reference.buffer), authorized.contract.references[0].sha256);
    await assert.rejects(async () => service.reference({ ...pair, id: 'wrong-pair' }, first.id, 'master_front'), /paired active/i);
    await assert.rejects(async () => service.reference(pair, first.id, '../../private-file'), /not found/i);
    await assert.rejects(async () => service.updateStatus(pair, first.id, { ...identity(authorized), sceneId: second.sceneId, status: 'received' }), /match/i);
    await assert.rejects(async () => service.updateStatus(pair, first.id, { ...identity(authorized), contractHash: '0'.repeat(64), status: 'received' }), /match/i);
    await service.updateStatus(pair, first.id, { ...identity(authorized), status: 'received' });
    await assert.rejects(async () => service.updateStatus(pair, first.id, { ...identity(authorized), extensionJobId: 'different_native_job', status: 'running' }), /different FlowPilot job/i);
    mark('Scoped reference bytes and status messages reject wrong pair, cross-scene identity, stale contract hash and another extension job.');

    const buffer = await f.image(15), filename = `${authorized.contract.downloadName}.png`;
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer, filename, downloadId: 17, contentType: 'image/png' }), /completed/i);
    await assert.rejects(async () => service.updateStatus(pair, first.id, { ...identity(authorized), status: 'completed', receipt: { filename: 'unrelated.png', downloadId: 17 } }), /exact image download receipt/i);
    await complete(pair, authorized, filename);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer, filename: 'different.png', downloadId: 17, contentType: 'image/png' }), /exact download receipt/i);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer, filename, downloadId: 999, contentType: 'image/png' }), /exact download receipt/i);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer, filename, downloadId: 17, contentType: 'video/mp4' }), /content type/i);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer: Buffer.from('not an image'), filename, downloadId: 17, contentType: 'image/png' }), /decode|image/i);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer: await f.image(15, 640, 480), filename, downloadId: 17, contentType: 'image/png' }), /16:9|1280/i);
    mark('Result import requires completion plus the exact native download receipt and validates MIME, actual image decoding and dimensions.');

    const imported = await service.importResult(pair, first.id, identity(authorized), { buffer, filename, downloadId: 17, contentType: 'image/png' });
    assert.equal(imported.state, 'imported_pending_review');
    assert.equal(imported.result.sha256, digest(buffer)); assert.equal(imported.result.sceneId, first.sceneId);
    const scene = await f.db.getProductionScene(f.proof.id, first.sceneId);
    assert.equal(scene.flowMetadata.sceneApproved, false); assert.equal(scene.flowMetadata.visualQC, null);
    assert.equal(scene.flowMetadata.flowpilot.jobId, first.id);
    assert.equal(scene.flowMetadata.flowpilot.extensionJobId, identity(authorized).extensionJobId);
    assert.equal(digest(await fs.readFile(scene.assetPath)), digest(buffer));
    const duplicate = await service.importResult(pair, first.id, identity(authorized), { buffer, filename, downloadId: 17, contentType: 'image/png' });
    assert.equal(duplicate.result.sceneRevision, imported.result.sceneRevision);
    await assert.rejects(async () => service.importResult(pair, first.id, identity(authorized), { buffer: await f.image(16), filename, downloadId: 17, contentType: 'image/png' }), /different image/i);
    await assert.rejects(async () => f.scenes.updateScene(f.proof.id, first.sceneId, { sceneApproved: true }), /14 visual/i);
    await f.scenes.updateScene(f.proof.id, first.sceneId, { sceneApproved: true, visualConfirmed: true, visualChecks: allChecks(VISUAL_CHECKS) });
    await assert.rejects(async () => service.prepare(f.proof.id, first.sceneId, consent), /approved|protected/i);
    assert.equal(digest(await fs.readFile(scene.assetPath)), digest(buffer));
    mark('Image bytes enter the existing scene asset store with job/hash evidence, remain unapproved, import idempotently and require all 14 personal QC checks.');

    const continuity = await service.prepare(f.proof.id, f.proof.scenes[1].id, { ...consent, previousSceneId: first.sceneId });
    assert.equal(continuity.contract.references.length, 4);
    assert.equal(continuity.contract.references.at(-1).sha256, digest(buffer));
    await assert.rejects(async () => service.prepare(f.proof.id, f.proof.scenes[2].id, { ...consent, previousSceneId: f.proof.scenes[1].id }), /earlier approved/i);
    mark('Previous-scene continuity only transfers an earlier approved original image and its exact hash.');

    const stale = await service.authorize(continuity.id, creditConsent);
    await complete(pair, stale, `${stale.contract.downloadName}.png`, 19);
    await f.scenes.updateScene(f.proof.id, stale.sceneId, { flowPrompt: stale.contract.prompt + ' Changed offline staging.' });
    await assert.rejects(async () => service.importResult(pair, stale.id, identity(stale), { buffer: await f.image(17), filename: `${stale.contract.downloadName}.png`, downloadId: 19, contentType: 'image/png' }), /Scene changed/i);
    await service.cancel(stale.id, { confirmResolved: true });
    const changedReference = await service.prepare(f.proof.id, f.proof.scenes[2].id, consent);
    await service.authorize(changedReference.id, creditConsent);
    const frontPath = f.master.assets.front.path, front = await fs.readFile(frontPath);
    try { await fs.writeFile(frontPath, await f.image(18)); await assert.rejects(async () => service.reference(pair, changedReference.id, 'master_front'), /reference changed|reference.*missing/i); }
    finally { await fs.writeFile(frontPath, front); }
    await service.cancel(changedReference.id);
    mark('Changed scene requests or modified locked references cannot accept a result; cancellation never regenerates a scene.');

    const legacyScene = (await f.db.listProductionScenes(f.legacyId))[0];
    const legacy = await service.prepare(f.legacyId, legacyScene.id, consent);
    const legacyAuthorized = await service.authorize(legacy.id, creditConsent);
    const legacyName = `${legacy.contract.downloadName}.png`;
    await complete(pair, legacyAuthorized, legacyName, 20);
    await service.importResult(pair, legacy.id, identity(legacyAuthorized), { buffer: await f.image(19), filename: legacyName, downloadId: 20, contentType: 'image/png' });
    assert.equal((await f.db.getProductionScene(f.legacyId, legacyScene.id)).flowMetadata.sceneApproved, false);
    await assert.rejects(async () => f.scenes.rebuild(f.legacyId), /approv|review/i);
    assert.equal(f.renderCalls(), 0);
    await f.scenes.updateScene(f.legacyId, legacyScene.id, { sceneApproved: true, visualConfirmed: true, visualChecks: allChecks(VISUAL_CHECKS) });
    await assert.rejects(async () => f.scenes.rebuild(f.legacyId), /Offline fixture renderer reached/);
    assert.equal(f.renderCalls(), 1);
    mark('Legacy FlowPilot imports also stay pending and cannot reach the renderer before personal artwork approval.');

    f.advance(31000); assert.equal((await service.status()).connected, false);
    await assert.rejects(async () => service.authorize(second.id, creditConsent), /heartbeat|connected/i);
    await service.poll(pair, version); assert.equal((await service.status()).connected, true);
    f.advance(31 * 86400000);
    await assert.rejects(async () => service.authenticate(credentials.token, origin), /authentication/i);
    mark('A stale heartbeat disables new queue authorization, polling restores liveness, and expired pairing tokens fail.');

    await apiAndExtensionChecks(f, checks);
    return { passed: checks.length, checks, syntheticFixturesOnly: true, liveGoogleFlowGeneration: false, canonicalAssetsImported: 0 };
  } finally { await f.close(); }
}

async function apiAndExtensionChecks(f, checks) {
  const { YouTubeAutomationAgent } = require('../../index');
  const studio = new YouTubeAutomationAgent(), localKey = crypto.randomBytes(16).toString('hex');
  studio.db = f.db; studio.scenes = f.scenes; studio.setupRequired = true;
  studio.requireAPIKey = () => (req, res, next) => req.get('x-offline-fixture-key') === localKey ? next() : res.status(401).json({ error: 'Offline fixture creator authentication required' });
  studio.refreshContentReview = async () => {};
  studio.setupAPI();
  const server = await new Promise(resolve => { const listener = studio.app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const base = `http://127.0.0.1:${server.address().port}`, prefix = '/api/flowpilot';
  const request = (route, options = {}) => fetch(base + prefix + route, options);
  const json = value => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'x-offline-fixture-key': localKey }, body: JSON.stringify(value) });
  const origin = `chrome-extension://${'c'.repeat(32)}`;
  try {
    assert.equal((await request('/local/status')).status, 401);
    const wrongHostStatus = await new Promise((resolve, reject) => {
      const call = http.get(base + prefix + '/local/status', { headers: { 'x-offline-fixture-key': localKey, Host: 'not-local.example' } }, response => { response.resume(); resolve(response.statusCode); });
      call.on('error', reject);
    });
    assert.equal(wrongHostStatus, 403);
    assert.equal((await request('/local/pairing-code', { ...json({}), headers: { ...json({}).headers, origin: 'https://unrelated.example' } })).status, 403);
    assert.equal((await request('/bridge/pair', { ...json({}), headers: { 'Content-Type': 'application/json', origin: 'https://unrelated.example' } })).status, 403);
    checks.push('Real Express middleware rejects unprotected creator control, wrong Host and unrelated web origins.');

    const FlowStudio = require('../../integrations/flowpilot-local/extension/lib/studio');
    const { create } = require('../../integrations/flowpilot-local/extension/studio-background');
    const core = require('../../integrations/flowpilot-local/extension/lib/core');
    const storage = {}, queue = { jobs: [], mode: 'idle' }, assets = [], requests = [], downloads = [];
    let queueSubmissions = 0, helperProbes = 0;
    const bridgeFetch = async (url, options = {}) => {
      const target = new URL(url); assert.equal(target.origin, FlowStudio.BASE);
      assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      requests.push({ path: target.pathname, method: options.method || 'GET' });
      return fetch(base + target.pathname, { ...options, headers: { ...options.headers, origin } });
    };
    const chrome = { storage: { local: {
      get: async key => ({ [key]: storage[key] }),
      set: async values => { Object.assign(storage, values); },
      remove: async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete storage[key]; }
    } }, downloads: { search: async query => downloads.filter(item => item.id === query.id) } };
    const bridge = create({ chrome, fetch: bridgeFetch, crypto: crypto.webcrypto, assets: { put: async asset => { assets.push(asset); } }, core, studio: FlowStudio,
      getState: () => queue, assertTarget: async () => {}, preflight: async () => { helperProbes++; assert.equal(storage[FlowStudio.JOBS]?.[storage[FlowStudio.PENDING]?.id]?.attemptedAt, null); }, enqueueSingle: async job => { queueSubmissions++; queue.jobs.push(job); }, tick: async () => {} });
    const challenge = await studio.flowpilot.pairingCode();
    await bridge.pair(challenge.code);
    const connection = storage[FlowStudio.CONNECTION];
    assert.ok(connection.pairId && connection.token);
    assert.equal((await request('/bridge/poll', { ...json({ version: EXTENSION_VERSION, adapterVersion: ADAPTER_VERSION }), headers: { 'Content-Type': 'application/json', origin, authorization: 'Bearer incorrect' } })).status, 401);
    const preflight = await request('/bridge/poll', { method: 'OPTIONS', headers: { origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'Authorization, Content-Type' } });
    assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.notEqual(preflight.headers.get('access-control-allow-origin'), '*');
    checks.push('The actual extension adapter pairs through exact-origin CORS and dedicated bearer authentication; requests omit cookies and credentials.');

    const diagram = f.proof.scenes[5];
    const prepared = await studio.flowpilot.prepare(f.proof.id, diagram.id, { requirementsApproved: true, rightsConfirmed: true });
    const authorized = await studio.flowpilot.authorize(prepared.id, { requirementsApproved: true, rightsConfirmed: true, confirmCredits: true });
    const received = await bridge.poll();
    assert.equal(received.scene.id, diagram.id); assert.equal(received.status, 'received');
    assert.equal(queueSubmissions, 0); assert.equal((await studio.flowpilot.getJob(prepared.id)).state, 'received');
    await bridge.generate(prepared.id);
    await bridge.generate(prepared.id);
    assert.equal(queueSubmissions, 1);
    assert.equal(helperProbes, 1, 'Only the first reservation probes the helper; an attempted job is never re-reserved');
    assert.equal(queue.jobs[0].prompt, authorized.contract.prompt);
    assert.equal(queue.jobs[0].ratio, '16:9'); assert.equal(queue.jobs[0].outputs, 1);
    assert.equal(queue.jobs[0].studio.sceneId, diagram.id);
    checks.push('The shipped adapter receives a real Studio contract without generation, then hands exactly one explicit offline job to the original FlowPilot job validator/queue seam.');

    const bytes = await f.image(21), filename = `${authorized.contract.downloadName}.png`;
    queue.jobs[0].status = 'complete';
    queue.jobs[0].results = [{ downloadId: 61, downloadState: 'complete', savedFilename: filename }];
    downloads.push({ id: 61, state: 'complete', filename: `C:\\Downloads\\${filename}`, fileSize: bytes.length });
    await bridge.sync();
    await bridge.importResult({ studioJobId: prepared.id, type: 'image/png', filename, size: bytes.length, base64: bytes.toString('base64') });
    const imported = await f.db.getProductionScene(f.proof.id, diagram.id);
    assert.equal(imported.flowMetadata.sceneApproved, false);
    assert.equal(imported.flowMetadata.flowpilot.jobId, prepared.id);
    assert.equal(digest(await fs.readFile(imported.assetPath)), digest(bytes));
    assert.equal((await studio.flowpilot.getJob(prepared.id)).state, 'imported_pending_review');
    assert.equal(assets.length, 0, 'The supporting diagram has no character references');
    assert.ok(requests.every(item => item.path.startsWith('/api/flowpilot/bridge/')));
    await f.scenes.updateScene(f.proof.id, diagram.id, { sceneApproved: true, visualConfirmed: true, visualChecks: allChecks(VISUAL_CHECKS), continuityNote: 'Disposable technical diagram differs from the other fixture scenes.' });
    assert.equal((await f.db.getProductionScene(f.proof.id, diagram.id)).flowMetadata.sceneApproved, true);
    checks.push('Actual adapter byte transport plus native-download receipt reaches the existing scene import and subsequent personal approval, using synthetic offline data only.');

    const characterScene = f.proof.scenes[3];
    const withReferences = await studio.flowpilot.prepare(f.proof.id, characterScene.id, { requirementsApproved: true, rightsConfirmed: true });
    await studio.flowpilot.authorize(withReferences.id, { requirementsApproved: true, rightsConfirmed: true, confirmCredits: true });
    await bridge.poll();
    await bridge.generate(withReferences.id);
    assert.equal(queueSubmissions, 2);
    assert.equal(assets.length, 3);
    assert.equal(queue.jobs[1].assetIds.length, 3);
    assert.ok(queue.jobs[1].assetIds.every(assetId => assets.some(asset => asset.id === assetId)));
    for (const asset of assets) {
      const reference = withReferences.contract.references.find(item => item.id === asset.studioReference.referenceId);
      assert.ok(reference);
      assert.equal(asset.studioReference.jobId, withReferences.id);
      assert.equal(digest(Buffer.from(await asset.blob.arrayBuffer())), reference.sha256);
    }
    await studio.flowpilot.cancel(withReferences.id, { confirmResolved: true });
    checks.push('Approved front/three-quarter/expression bytes cross the scoped bridge with verified hashes and enter the existing queue as exact reference asset IDs.');
  } finally { await new Promise(resolve => server.close(resolve)); }
}

if (require.main === module) flowpilotIntegrationTests().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { flowpilotIntegrationTests };
