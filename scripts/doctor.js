// Local installation checks only. Never load channel data or provider credentials.
const HELP = `Usage: node scripts/doctor.js [--health]

Run local installation checks for Node.js (>=22.9), SQLite, FFmpeg, and
Chromium image decoding. Provider credentials, optional Windows speech, live
providers, and YouTube access are not checked.

  --health    also check a running local dashboard at http://127.0.0.1:<port>/health
              (default port 3456; override with PORT)
  -h, --help  show this text

Example:
  npm run doctor
  npm run doctor -- --health`;

async function doctor() {
  const { checkFFmpeg, ffmpegInstallHint } = require('../utils/ffmpeg');
  async function check(name, probe, hint) {
    try {
      const detail = await probe();
      console.log('OK', name, detail || '');
    } catch (error) {
      console.error('FAILED', name, error.code || '', hint);
      process.exitCode = 1;
    }
  }
  await check('Node.js', () => {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 9)) throw Error();
    return process.version;
  }, 'Install a current Node.js LTS release.');
  await check('SQLite', async () => {
    const sqlite = require('sqlite3');
    const db = new sqlite.Database(':memory:');
    try {
      await new Promise((resolve, reject) => db.get('SELECT 1 AS ok', (error, row) =>
        error || row?.ok !== 1 ? reject(error || Error()) : resolve()));
    } finally {
      await new Promise((resolve, reject) => db.close(error => error ? reject(error) : resolve()));
    }
  }, 'Run npm ci with a supported Node.js version.');
  await check('FFmpeg', async () => {
    if (!await checkFFmpeg()) throw Error();
  }, ffmpegInstallHint());
  await check('Chromium image decoding', async () => {
    const png = await require('sharp')({ create: { width: 16, height: 9, channels: 3, background: '#ff7700' } }).png().toBuffer();
    const browser = await require('playwright').chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<img src="data:image/png;base64,' + png.toString('base64') + '">');
      if (!await page.locator('img').evaluate(img => img.complete && img.naturalWidth === 16 && img.naturalHeight === 9)) throw Error();
      return browser.version();
    } finally {
      await browser.close();
    }
  }, 'Run npm ci and npx playwright install chromium. Check the browser libraries on Linux.');
  if (process.argv.includes('--health')) {
    await check('Local dashboard', async () => {
      const port = Number(process.env.PORT || 3456);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error();
      const response = await fetch('http://127.0.0.1:' + port + '/health', {
        signal: AbortSignal.timeout(4000), redirect: 'error'
      });
      if (!response.ok) throw Error();
      const health = await response.json();
      const expected = health.setupRequired ? 'setup_required' : 'healthy';
      if (typeof health.setupRequired !== 'boolean' || health.status !== expected ||
        (!health.setupRequired && health.initialized !== true)) throw Error();
      return expected;
    }, 'Check the running server and PORT. Setup Mode is a valid offline state.');
  }
  console.log('Optional Windows speech, live providers and YouTube access are not checked.');
}
const args = process.argv.slice(2);
const unknown = args.find(arg => arg !== '--health');
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  console.log(HELP);
} else if (unknown !== undefined) {
  console.error('Unknown or misplaced argument: ' + unknown + '\n' + HELP.split('\n')[0]);
  process.exitCode = 1;
} else {
  doctor().catch(error => { console.error(error.message); process.exitCode = 1; });
}
