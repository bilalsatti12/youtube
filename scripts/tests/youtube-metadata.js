const assert = require('node:assert/strict');
const { assertValidYouTubeMetadata, normalizeTags } = require('../../utils/youtube-metadata-validator');

module.exports = function youtubeMetadataTests() {
  const title = '🎥'.repeat(100);
  const description = 'ی'.repeat(5000);
  const accepted = assertValidYouTubeMetadata({ snippet: { title, description } });
  assert.equal(accepted.value.title, title);
  assert.equal(accepted.value.description, description);
  for (const invalid of [null, { title: title + 'a' }, { title, description: description + 'a' },
    { title: 'a<b' }, { title, description: 'a>b' }]) {
    assert.throws(() => assertValidYouTubeMetadata(invalid), { code: 'INVALID_YOUTUBE_METADATA' });
  }
  const chapters = 'Intro\r\n\r\n00:00 Start\r01:30\tScene two\n02:00 End';
  assert.equal(assertValidYouTubeMetadata({ seo: { title, description: chapters } }).value.description,
    'Intro\n\n00:00 Start\n01:30 Scene two\n02:00 End');
  assert.deepEqual(normalizeTags(['x', '山', title, '#Demo', 'demo']), ['山', title, 'Demo']);
  const long = ['a', 'b', 'c', 'd'].map(letter => letter.repeat(100));
  assert.deepEqual(normalizeTags([...long, 'a '.repeat(23), 'short']), [...long, 'short']);
};
