const fs = require('node:fs');
const path = require('node:path');

const PRIVATE_CONFIG = path.join(__dirname, '..', 'config', 'channel-private.json');
const EXAMPLE_CONFIG = path.join(__dirname, '..', 'config', 'channel-private.example.json');

// A missing private file means "nothing configured"; the example is never used as real data.
function loadChannelConfig(file = PRIVATE_CONFIG) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { ownChannelId: null, competitors: [] };
    throw error;
  }
  let config;
  try {
    config = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${path.basename(file)} is not valid JSON: ${error.message}`);
  }
  const competitors = (config.competitors || []).map(item => {
    if (!/^[\w.-]{3,30}$/.test(item.handle || '') || !item.name || !item.category) throw new Error(`${path.basename(file)}: every competitor needs a handle, name and category.`);
    return { ...item, url: `https://www.youtube.com/@${item.handle}` };
  });
  return { ownChannelId: config.ownChannelId || null, competitors };
}

module.exports = { loadChannelConfig, PRIVATE_CONFIG, EXAMPLE_CONFIG };
