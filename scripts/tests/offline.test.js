'use strict';

// This entry point must also work in a fresh checkout without node_modules.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('Storyboard validation and shot lists', require('./storyboard-import'));
test('GitHub stars fill UTC days across month boundaries', () => {
  // The snapshot module captures the current date when first loaded.
  const result = execFileSync(process.execPath, ['-e', `
    const RealDate = Date;
    global.Date = class extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : ['2026-03-02T00:15:00Z']));
      }
    };
    const { groupStarsByDay } = require('./scripts/growth/snapshot-github');
    const events = [
      '2026-03-01T00:00:00Z',
      '2026-02-27T23:59:59Z',
      '2026-02-28T00:00:00Z',
      '2026-02-28T23:59:59Z'
    ].map(starred_at => ({ starred_at }));
    console.log(JSON.stringify(groupStarsByDay(events, 3)));
  `], { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result), [
    { date: '2026-02-28', stars: 2 },
    { date: '2026-03-01', stars: 1 },
    { date: '2026-03-02', stars: 0 }
  ]);
});

test('Subtitle timing and multilingual text', require('./subtitle-drafts'));

function run(script, ...args) {
  return execFileSync(process.execPath, ['scripts/' + script, ...args], {
    cwd: path.resolve(__dirname, '../..'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

test('Storyboard CLI rejects invalid UTF-8 but accepts a BOM and encoded replacement characters', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-encoding-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'input.json');
  const sample = fs.readFileSync(path.resolve(__dirname, '../../examples/storyboard.json'));
  const offset = sample.indexOf('midnight');
  assert.ok(offset >= 0);
  const damaged = Buffer.from(sample);
  damaged[offset] = 0xff;
  fs.writeFileSync(file, damaged);
  const bad = spawnSync(process.execPath, [path.resolve(__dirname, '../import-storyboard.js'), file, '--text'], {
    encoding: 'utf8'
  });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /UTF-8/i);
  assert.doesNotMatch(bad.stderr, /idnight/);

  fs.writeFileSync(file, Buffer.concat([Buffer.from('\uFEFF'), sample]));
  assert.match(run('import-storyboard.js', file, '--text'), /midnight/);
  fs.writeFileSync(file, sample.toString('utf8').replace('midnight', '\uFFFDidnight'));
  assert.match(run('import-storyboard.js', file, '--text'), /\uFFFDidnight/);
});

test('Sample storyboard produces readable JSON and a numbered list', () => {
  const input = 'examples/storyboard.json';
  const { scenes, plan } = JSON.parse(run('import-storyboard.js', input));
  assert.equal(scenes.length, require('../../examples/storyboard.json').totalShots);
  const rows = run('import-storyboard.js', input, '--text').trimEnd().split(/\r?\n/).slice(1);
  assert.equal(rows.length, plan.shots.length);
  plan.shots.forEach((shot, index) => {
    assert.ok(rows[index].startsWith((index + 1) + ' | '));
    assert.ok(rows[index].endsWith(' | ' + shot.spokenText));
  });
});

test('Subtitle CLI keeps warnings out of both caption formats', () => {
  const input = 'examples/train.txt';
  const srt = run('subtitle-drafts.js', input);
  const vtt = run('subtitle-drafts.js', input, '--vtt');
  assert.match(srt, /^1\n00:00:00,000 --> /);
  assert.match(vtt, /^WEBVTT\n\n1\n00:00:00\.000 --> /);
  assert.doesNotMatch(srt + vtt, /Draft only/);
});

test('Subtitle CLI reads stdin only for an explicit dash argument', () => {
  const cwd = path.resolve(__dirname, '../..');
  const scriptPath = 'scripts/subtitle-drafts.js';
  const sampleBuf = fs.readFileSync(path.join(cwd, 'examples/train.txt'));

  const fileSrt = run('subtitle-drafts.js', 'examples/train.txt');
  const fileVtt = run('subtitle-drafts.js', 'examples/train.txt', '--vtt');

  const pipeSrt = spawnSync(process.execPath, [scriptPath, '-'], { cwd, input: sampleBuf, encoding: 'utf8' });
  assert.equal(pipeSrt.status, 0);
  assert.equal(pipeSrt.stdout, fileSrt);
  assert.match(pipeSrt.stderr, /Draft only/);

  const pipeVtt = spawnSync(process.execPath, [scriptPath, '-', '--vtt'], { cwd, input: sampleBuf, encoding: 'utf8' });
  assert.equal(pipeVtt.status, 0);
  assert.equal(pipeVtt.stdout, fileVtt);

  // Oversized stdin (> 128 KiB) stops reading and exits 1
  const oversized = Buffer.alloc(131073, 'a');
  const overRes = spawnSync(process.execPath, [scriptPath, '-'], { cwd, input: oversized, encoding: 'utf8' });
  assert.equal(overRes.status, 1);
  assert.equal(overRes.stdout, '');
  assert.match(overRes.stderr, /128 KiB/);

  // Invalid UTF-8 bytes
  const invalidUtf8 = Buffer.from([0x68, 0x65, 0xff, 0x6c]);
  const badRes = spawnSync(process.execPath, [scriptPath, '-'], { cwd, input: invalidUtf8, encoding: 'utf8' });
  assert.equal(badRes.status, 1);
  assert.equal(badRes.stdout, '');

  // Empty stdin
  const emptyRes = spawnSync(process.execPath, [scriptPath, '-'], { cwd, input: '   \n', encoding: 'utf8' });
  assert.equal(emptyRes.status, 1);
  assert.equal(emptyRes.stdout, '');
  assert.match(emptyRes.stderr, /nonempty plain text/);

  // Missing arguments must not wait for input
  const noArgRes = spawnSync(process.execPath, [scriptPath], { cwd, input: sampleBuf, encoding: 'utf8' });
  assert.equal(noArgRes.status, 1);
  assert.match(noArgRes.stderr, /Usage:/);
});

test('Both offline commands print --help and -h without a sample file', () => {
  const cases = [
    ['subtitle-drafts.js', /words-per-minute/, /--vtt/, /examples\/train\.txt/],
    ['import-storyboard.js', /--text/, /shot list/, /examples\/storyboard\.json/]
  ];
  for (const [script, ...patterns] of cases) {
    for (const flag of ['--help', '-h']) {
      const r = spawnSync(process.execPath, ['scripts/' + script, flag], {
        cwd: path.resolve(__dirname, '../..'), encoding: 'utf8'
      });
      assert.equal(r.status, 0, script + ' ' + flag + ': ' + r.stderr);
      assert.equal(r.stderr, '');
      assert.match(r.stdout, new RegExp('Usage: node scripts/' + script.replace('.', '\\.')));
      for (const pattern of patterns) assert.match(r.stdout, pattern);
    }
    const invalid = spawnSync(process.execPath, ['scripts/' + script, 'no-such-file'], {
      cwd: path.resolve(__dirname, '../..'), encoding: 'utf8'
    });
    assert.notEqual(invalid.status, 0, script + ' should still reject a missing file');
  }
});

test('Doctor prints --help and -h without installed dependencies', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-help-'));
  try {
    const scriptsDir = path.join(dir, 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, '../doctor.js'), path.join(scriptsDir, 'doctor.js'));
    for (const flag of ['--help', '-h']) {
      const r = spawnSync(process.execPath, ['scripts/doctor.js', flag], {
        cwd: dir, encoding: 'utf8'
      });
      assert.equal(r.status, 0, 'doctor.js ' + flag + ': ' + r.stderr);
      assert.equal(r.stderr, '');
      assert.match(r.stdout, /^Usage: node scripts\/doctor\.js/);
      for (const pattern of [
        /Node\.js/, /SQLite/, /FFmpeg/, /Chromium/,
        /npm run doctor -- --health/, /3456/, /\bPORT\b/,
        /provider credentials.*not checked/is, /-h, --help/
      ]) {
        assert.match(r.stdout, pattern);
      }
      assert.doesNotMatch(r.stdout, /^(OK|FAILED)\b/m);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('TSV keeps imported text in literal cells and rejects conflicting options', () => {
  const { tsvPlan } = require('../import-storyboard');
  for (const prefix of ['=', '+', '-', '@']) {
    const output = tsvPlan({
      scenes: [{ id: 1, frameKind: '  ' + prefix + 'A\tB' }],
      plan: { shots: [{ parentSceneId: 1, narrationStart: 0, narrationEnd: 2, spokenText: prefix + 'آج | 月\r\nC' }] }
    });
    assert.deepEqual(output.split('\n'), ['shot\tstart_seconds\tend_seconds\tframe_kind\tspoken_text',
      "1\t0\t2\t'  " + prefix + "A B\t'" + prefix + 'آج | 月 C']);
  }
  const file = path.resolve(__dirname, '../../examples/storyboard.json');
  assert.equal(run('import-storyboard.js', file, '--tsv').trim().split('\n').length, 4);
  const conflict = spawnSync(process.execPath, [path.resolve(__dirname, '../import-storyboard.js'), file, '--tsv', '--text']);
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr.toString(), /either --text or --tsv/);
});
