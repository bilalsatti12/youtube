const assert = require('node:assert/strict');
const { PublishingSchedulingAgent } = require('../../agents/publishing-scheduling-agent');

module.exports = async function uploadReceiptTests() {
  for (const id of [undefined, '', '   ', 123, 'bad id']) {
    const saved = [];
    // Expected failures should not flood the system test log.
    const agent = new PublishingSchedulingAgent({
      updateScheduleEntry: async entry => saved.push({ ...entry })
    }, {});
    agent.logger = { info() {}, warn() {}, error() {}, success() {} };
    const entry = {
      id: 'schedule-fixture', productionId: 'upload-fixture', status: 'scheduled',
      publishTime: new Date().toISOString(),
      metadata: {
        audio: { intentionalSilence: true, silenceReason: 'Silent demonstration', silenceConfirmedAt: new Date().toISOString() },
        seo: { title: 'Upload receipt test' }, video: { path: 'fixture.mp4' }
      }
    };
    agent.publishQueue = [entry];
    agent.getVideoStream = async () => ({ fixture: true });
    let requests = 0;
    agent.youtube = { videos: { insert: async () => {
      requests++;
      return { data: { id } };
    } } };
    await assert.rejects(agent.publishContent(entry.productionId), { code: 'UPLOAD_OUTCOME_UNKNOWN' });
    assert.equal(saved.at(-1).status, 'reconciliation_required');
    assert.ok(saved.every(row => !row.youtubeId && !row.youtubeUrl && !row.publishedAt));
    await assert.rejects(agent.publishContent(entry.productionId), { code: 'UPLOAD_OUTCOME_UNKNOWN' });
    assert.equal(requests, 1);
  }
};
