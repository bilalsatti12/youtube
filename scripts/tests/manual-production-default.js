// Offline control-path fixtures only: no configured provider or runtime database is opened.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {ProductionManagementAgent} = require('../../agents/production-management-agent');
const {scriptScenes} = require('../../utils/scene-repair-service');

function narrationFixture() {
  return {
    title: 'Original complete narration fixture',
    hook: '[In this reconstruction] an original question begins.',
    introduction: {greeting: 'Welcome back to the channel, as the approved creator narration says.', topicIntro: 'Ordinary approved context follows.'},
    mainContent: {sections: Array.from({length: 137}, (_, index) => ({title: `Original chapter ${index + 1}`, content: index === 0 ? ['[Insert a detailed example here]', '[In this hypothetical scene] the maker checks the tool.'] : [`Complete ordinary narration paragraph ${index + 1}.`]}))},
    conclusion: {recap: ['Every original paragraph remains.'], finalThought: 'The final consequence matters.'},
    callToAction: {subscribe: 'A creator-approved closing thought.', nextVideo: 'The next original topic continues the question.'}
  };
}

function fixture(profile = {}) {
  const agent = Object.create(ProductionManagementAgent.prototype);
  agent.logger = {info() {}, warn() {}, error() {}};
  agent.pipeline = [];
  agent.db = {getChannelProfile: async () => profile, saveProductionData: async () => {}, updateProductionData: async () => {}};
  agent.aiVideoGenerator = {
    isUsableAudioFile: async () => false,
    generateThumbnail: async () => {throw new Error('Unexpected image provider call');},
    generateVisualAssets: async () => {throw new Error('Unexpected scene provider call');},
    generateTTSAudio: async () => {throw new Error('Unexpected TTS provider call');}
  };
  return agent;
}

async function manualProductionDefaultTests() {
  const checks = [];
  const policy = {format: 'original_stickman_animation'};
  {
    const agent = fixture({editorialMetadata: {visualPolicy: policy}});
    assert.equal(await agent.resolveProductionRoute({}), true);
    assert.equal(await fixture().resolveProductionRoute({strategy: {visualPolicy: policy}}), true);
    assert.equal(await fixture().resolveProductionRoute({script: {metadata: {strategy: {visualPolicy: policy}}}}), true);
    for (const content of [
      {manualFlowStage: false},
      {productionRoute: 'legacy_ai'},
      {script: {manualFlowStage: false}},
      {strategy: {productionRoute: 'existing_explicit_route'}},
      {strategy: {visualPolicy: {format: 'live_action'}}}
    ]) assert.equal(await agent.resolveProductionRoute(content), false);
    assert.equal(await fixture().resolveProductionRoute({}), false);
    assert.equal(await agent.resolveProductionRoute({manualFlowStage: false, script: {manualFlowStage: true}}), false);
    checks.push('Original stickman strategy/channel defaults to Manual Flow; other formats and explicit legacy choices retain their routes.');
  }
  {
    const agent = fixture({editorialMetadata: {visualPolicy: policy}});
    agent.setupDirectories = async () => {};
    agent.processScript = async (_script, options) => {assert.equal(options.manualFlowStage, true); return {ttsPath: 'unused-no-file.txt'};};
    agent.generateCaptions = async () => {};
    agent.sceneRepair = {initializeProduction: async () => [{status: 'missing_asset', assetPath: null}]};
    agent.simulateVideoAssembly = async data => {data.assets.finalVideo = {simulated: true};};
    const production = await agent.processContent({id: 'disposable_manual_control', script: {title: 'Original illustrative test', duration: 8, scenes: [{scriptText: 'A character examines an original tool.', duration: 8}]}, strategy: {visualPolicy: policy}});
    assert.equal(production.manualFlowStage, true);
    assert.equal(production.assets.productionRoute, 'manual_google_flow');
    assert.equal(production.assets.flowpilotRequired, false);
    assert.equal(Object.hasOwn(production.assets, 'manualFlow'), false);
    assert.deepEqual(production.assets.video.visualAssets, []);
    assert.equal(production.assets.thumbnail.status, 'awaiting_manual_image');
    assert.equal(production.assets.audio.status, 'awaiting_narration');
    assert.equal(production.assets.audio.path, null);
    assert.equal(production.timeline.audioGenerated, null);
    assert.equal(production.status, 'awaiting_artwork');
    checks.push('Actual processContent staging makes no image/TTS calls and records the manual route without overwriting the shot service state.');
  }
  {
    const agent = fixture(), script = narrationFixture();
    const parents = scriptScenes(script), expected = parents.map(scene => scene.scriptText).join('\n\n');
    const spoken = agent.formatScriptForTTS(script, {preserveApprovedNarration: true});
    assert.equal(spoken, expected);
    assert.ok(spoken.includes('[In this reconstruction]'));
    assert.ok(spoken.includes('[In this hypothetical scene]'));
    assert.ok(spoken.includes(script.introduction.greeting));
    assert.ok(spoken.includes('Complete ordinary narration paragraph 137.'));
    assert.ok(spoken.includes(script.callToAction.nextVideo));
    assert.ok(!spoken.includes('[Insert a detailed example here]'));
    assert.ok(parents.some(scene => scene.flowMetadata.narrationWarnings.some(message => message.includes('[Insert a detailed example here]'))));
    const explicit = {scenes: Array.from({length: 137}, (_, index) => ({scriptText: `[An original moment ${index + 1}] all narration is retained.`}))};
    assert.equal(agent.formatScriptForTTS(explicit, {preserveApprovedNarration: true}), scriptScenes(explicit).map(scene => scene.scriptText).join('\n\n'));
    assert.ok(agent.formatScriptForTTS(explicit, {preserveApprovedNarration: true}).includes('moment 137'));
    assert.ok(!agent.formatScriptForTTS(script).includes(script.introduction.greeting));
    checks.push('Manual narration exactly matches all shared parent scenes, retaining ordinary bracketed paragraphs, approved intro, next-video CTA and 137 sections; known template instructions remain warned and unspoken, while legacy formatting stays compatible.');
  }
  {
    const agent = fixture();
    const id = 'synthetic_import_control';
    const importedPath = path.resolve(__dirname, '../../data/audio', `${id}_narration.mp3`);
    agent.aiVideoGenerator.isUsableAudioFile = async candidate => candidate === importedPath;
    const production = {id, manualFlowStage: true, preGeneratedAudioPath: importedPath, importedAudioMetadata: {duration: 11.25, provider: 'creator-recorded', model: null, cost: {billed: false}}, estimatedDuration: 8, assets: {}, timeline: {audioGenerated: null}};
    // Same destination prevents filesystem copying; usability is an explicitly stubbed fixture.
    assert.equal(await agent.generateAudioNarration(production), importedPath);
    assert.equal(production.assets.audio.generatedWith, 'creator-imported');
    assert.equal(production.assets.audio.provider, 'creator-recorded');
    assert.equal(production.assets.audio.duration, 11.25);
    assert.equal(production.assets.audio.status, 'ready');
    assert.ok(production.timeline.audioGenerated);
    checks.push('A usable pre-generated import is retained before the TTS authorization gate, without fabricated Windows TTS provenance.');
  }
  {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-decode-tts-control-'));
    try {
      const scriptPath = path.join(temp, 'approved-spoken-text.txt');
      const agent = fixture();
      const script = narrationFixture(), expectedNarration = scriptScenes(script).map(scene => scene.scriptText).join('\n\n');
      await fs.writeFile(scriptPath, agent.formatScriptForTTS(script, {preserveApprovedNarration: true}));
      let calls = 0;
      agent.aiVideoGenerator.generateTTSAudio = async text => {calls++; assert.equal(text, expectedNarration); return 'synthetic-authorized-audio.mp3';};
      agent.aiVideoGenerator.isUsableAudioFile = async () => true;
      agent.aiVideoGenerator.lastNarrationResult = {provider: 'synthetic-approved-provider', model: 'synthetic', cost: {billed: false}};
      const base = {id: 'synthetic_tts_control', manualFlowStage: true, estimatedDuration: 8, assets: {script: {ttsPath: scriptPath}}, timeline: {audioGenerated: null}};
      for (const invalid of [undefined, false, 'true', 1]) {
        const production = {...base, assets: {...base.assets}, timeline: {...base.timeline}, authorizeNarrationCredits: invalid};
        await agent.generateAudioNarration(production);
        assert.equal(production.assets.audio.status, 'awaiting_narration');
      }
      assert.equal(calls, 0);
      const authorized = {...base, assets: {...base.assets}, timeline: {...base.timeline}, authorizeNarrationCredits: true};
      await agent.generateAudioNarration(authorized);
      assert.equal(calls, 1);
      assert.equal(authorized.assets.audio.status, 'ready');
      assert.equal(authorized.assets.audio.provider, 'synthetic-approved-provider');
      checks.push('Only explicit boolean credit authorization reaches configured TTS; the isolated provider stub receives the complete narration once.');
    } finally {
      const absolute = path.resolve(temp);
      assert.ok(absolute.startsWith(path.resolve(os.tmpdir()) + path.sep));
      await fs.rm(absolute, {recursive: true, force: true});
    }
  }
  return {passed: checks.length, checks, syntheticFixturesOnly: true, providerCalls: 0};
}

if (require.main === module) manualProductionDefaultTests().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {console.error(error); process.exitCode = 1;});
module.exports = {manualProductionDefaultTests};
