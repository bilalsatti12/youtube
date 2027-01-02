'use strict';

// This entry point must also work in a fresh checkout without node_modules.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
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

function webVttIdentifierFixture() {
  const identifiers = ['note', '2', 'style', 'region', 'Note 2', 'NOTEBOOK', 'STYLE-1', 'REGION 1'];
  const expected = [
    [0, 2, 'First'], [2, 3, 'Second'], [3, 4, 'Third'], [4, 5, 'Fourth'],
    [5, 6, 'Fifth'], [6, 7, 'Sixth'], [7, 8, 'Seventh'], [8, 9, 'Eighth']
  ];
  const blocks = expected.map(([start, end, text], i) =>
    `${identifiers[i]}\n00:00:0${start}.000 --> 00:00:0${end}.000\n${text}`
  );
  const rawText = [
    'WEBVTT', 'NOTE comment text', 'NOTE\nAnother comment', 'NOTE\tA third comment',
    'STYLE \t\n::cue { color: lime; }', 'REGION\nid:r\nwidth:40%', ...blocks
  ].join('\n\n');
  return { rawText, expected };
}

test('WebVTT cue identifiers are not case-insensitive metadata (#498)', () => {
  const { parseSubtitles } = require('../../utils/creator-studio-service');
  const { rawText, expected } = webVttIdentifierFixture();
  for (const strict of [false, true]) {
    const cues = parseSubtitles(rawText, { strict });
    assert.deepEqual(cues.map(({ start, end, text }) => [start, end, text]), expected);
  }
  assert.deepEqual(parseSubtitles('WEBVTT\n\nNOTE comment\n\nSTYLE\n::cue { color: lime; }\n\nREGION\nid:r', { strict: true }), []);
  const malformed = 'WEBVTT\n\nnote\nmissing timing\n\n2\n00:00:02.000 --> 00:00:03.000\nSecond';
  assert.deepEqual(parseSubtitles(malformed).map(c => c.text), ['Second']);
  assert.throws(() => parseSubtitles(malformed, { strict: true }), { status: 400, message: /Invalid subtitle block/ });
});

test('WebVTT save import retains complete captions (#498)', async t => {
  const { CreatorStudioService } = require('../../utils/creator-studio-service');
  const { rawText, expected } = webVttIdentifierFixture();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subtitle-import-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  let stored;
  let writes = 0;
  const db = {
    ensureCreatorStudioTables: async () => {},
    getRow: async () => null,
    executeQuery: async (sql, params) => {
      assert.match(sql, /^INSERT INTO creator_subtitle_docs/);
      writes++;
      stored = JSON.parse(params[4]);
      return { changes: 1 };
    }
  };
  const service = new CreatorStudioService(db, { dataDir });
  const result = await service.saveSubtitles('fixture-498', { rawText });
  assert.deepEqual(result.cues.map(({ start, end, text }) => [start, end, text]), expected);
  assert.deepEqual(stored, result.cues);
  assert.equal(result.revision, 1);
  const malformed = 'WEBVTT\n\nnote\nmissing timing\n\n2\n00:00:02.000 --> 00:00:03.000\nSecond';
  await assert.rejects(() => service.saveSubtitles('fixture-498', { rawText: malformed }), { status: 400, message: /Invalid subtitle block/ });
  assert.equal(writes, 1);
  assert.deepEqual(stored, result.cues);
});

test('SRT numbered cues and permissive identifiers retain text (#498)', () => {
  const { parseSubtitles } = require('../../utils/creator-studio-service');
  const numbered = '1\n00:00:00,000 --> 00:00:01,000\nNOTE\nstyle\nregion';
  assert.deepEqual(parseSubtitles(numbered, { strict: true }).map(c => c.text), ['NOTE\nstyle\nregion']);
  // The importer also accepts nonnumeric identifiers; WebVTT directives are not SRT directives.
  for (const identifier of ['NOTE', 'STYLE', 'REGION']) {
    const permissive = `${identifier}\n00:00:00,000 --> 00:00:01,000\nFirst`;
    assert.deepEqual(parseSubtitles(permissive, { strict: true }).map(c => c.text), ['First']);
  }
});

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

test('Subtitle CLI reads a dash like a file and warns only on stderr', () => {
  const file = 'examples/train.txt';
  const cwd = path.resolve(__dirname, '../..');
  const input = fs.readFileSync(path.join(cwd, file));
  for (const flags of [[], ['115', '--vtt']]) {
    const piped = spawnSync(process.execPath, ['scripts/subtitle-drafts.js', '-', ...flags], {
      cwd, input, encoding: 'utf8', timeout: 5000
    });
    assert.equal(piped.status, 0, piped.stderr);
    assert.equal(piped.stdout, run('subtitle-drafts.js', file, ...flags));
    assert.match(piped.stderr, /Draft only/);
  }
});

test('Subtitle CLI limits stdin bytes and rejects empty or invalid text', () => {
  const read = input => spawnSync(process.execPath, ['scripts/subtitle-drafts.js', '-'], {
    cwd: path.resolve(__dirname, '../..'), input, encoding: 'utf8', timeout: 5000
  });
  const atLimit = 'é'.padEnd(128 * 1024 - 1, ' ');
  const valid = read(atLimit);
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /é/);
  for (const [input, message] of [
    [atLimit + ' ', /128 KiB/],
    [Buffer.from([0xc3, 0x28]), /utf-8/i],
    ['', /nonempty/]
  ]) {
    const bad = read(input);
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, '');
    assert.match(bad.stderr, message);
  }
});

test('Subtitle CLI rejects oversized stdin without waiting for EOF', async () => {
  const child = spawn(process.execPath, ['scripts/subtitle-drafts.js', '-'], {
    cwd: path.resolve(__dirname, '../..'), timeout: 5000
  });
  let error = '';
  child.stderr.setEncoding('utf8').on('data', data => { error += data; });
  const closed = once(child, 'close');
  child.stdin.write(Buffer.alloc(128 * 1024 + 1, 0x61)); // Intentionally keep the pipe open.
  const [status] = await closed;
  assert.equal(status, 1, error);
  assert.match(error, /128 KiB/);
});

test('Subtitle CLI rejects an invalid pace before waiting for stdin', async () => {
  const cwd = path.resolve(__dirname, '../..');
  for (const pace of ['0', '401', 'fast']) {
    const child = spawn(process.execPath, ['scripts/subtitle-drafts.js', '-', pace], { cwd, timeout: 5000 });
    let stdout = '';
    let error = '';
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
    child.stderr.setEncoding('utf8').on('data', data => { error += data; });
    const closed = once(child, 'close');
    // Intentionally keep stdin open: an invalid pace must fail before EOF.
    const timer = setTimeout(() => child.kill(), 4000);
    const [status] = await closed;
    clearTimeout(timer);
    assert.equal(status, 1, error);
    assert.equal(stdout, '');
    assert.match(error, /40 and 400 words per minute/);
  }
  for (const pace of ['40', '400']) {
    const valid = spawnSync(process.execPath, ['scripts/subtitle-drafts.js', '-', pace], {
      cwd, input: 'Some narration text here.', encoding: 'utf8', timeout: 5000
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert.match(valid.stdout, /00:00:00,000/);
  }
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

test('Doctor report excludes private errors, unexpected fields and non-version details', () => {
  const { formatReport } = require('../doctor');
  const privateValue = '/private/fake-test-token';
  const safe = { name: 'Node.js', ok: true, detail: 'v24.0.0', env: privateValue };
  assert.deepEqual(formatReport([safe]), {
    ok: true, checks: [{ name: 'Node.js', ok: true, version: 'v24.0.0' }]
  });
  const report = formatReport([safe,
    { name: 'SQLite', ok: false, error: Error(privateValue), hint: privateValue },
    { name: 'Chromium image decoding', ok: true, detail: '12.3' + privateValue }
  ]);
  assert.equal(report.ok, false);
  assert.equal(report.checks.length, 3);
  assert.match(report.checks[1].hint, /npm ci/);
  assert.ok(!JSON.stringify(report).includes(privateValue));
  assert.throws(() => formatReport([{ name: privateValue, ok: false }]), /Unknown check/);
});

test('Doctor --json --health reports all checks even without FFmpeg or a valid port', () => {
  const marker = 'missing-binary-private-fixture';
  const r = spawnSync(process.execPath, [path.resolve(__dirname, '../doctor.js'), '--json', '--health'], {
    encoding: 'utf8',
    env: { ...process.env, FFMPEG_PATH: marker, PORT: marker, PLAYWRIGHT_BROWSERS_PATH: marker }
  });
  assert.equal(r.status, 1);
  assert.ok(!(r.stdout + r.stderr).includes(marker));
  const report = JSON.parse(r.stdout);
  assert.equal(report.ok, false);
  assert.deepEqual(report.checks.map(c => c.name), [
    'Node.js', 'SQLite', 'FFmpeg', 'Chromium image decoding', 'Local dashboard'
  ]);
  for (const i of [2, 4]) {
    assert.equal(report.checks[i].ok, false);
    assert.ok(report.checks[i].hint);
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

test('Doctor rejects unknown options before running diagnostics', () => {
  // Without node_modules, any diagnostic that starts prints an OK or FAILED line.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-args-'));
  try {
    const scriptsDir = path.join(dir, 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, '../doctor.js'), path.join(scriptsDir, 'doctor.js'));
    for (const args of [['--heath'], ['notes.txt'], ['--health', 'notes.txt'], ['--health', '--help']]) {
      const r = spawnSync(process.execPath, ['scripts/doctor.js', ...args], { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 1, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
      assert.match(r.stderr, /^Unknown or misplaced argument: (--heath|notes\.txt|--help)\nUsage: node scripts\/doctor\.js \[--health\] \[--json\]\n$/);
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

test('Storyboard CLI supports --pace across JSON, text and TSV while preserving scene durations', () => {
  const input = 'examples/storyboard.json';
  const defaultJson = JSON.parse(run('import-storyboard.js', input));
  const slowJson = JSON.parse(run('import-storyboard.js', input, '--pace', '120'));
  const defaultEnd = defaultJson.plan.shots.at(-1).narrationEnd;
  const slowEnd = slowJson.plan.shots.at(-1).narrationEnd;
  assert.equal(defaultEnd, 7.6);
  assert.equal(slowEnd, 9.5);
  assert.deepEqual(
    slowJson.scenes.map(scene => scene.duration),
    defaultJson.scenes.map(scene => scene.duration)
  );

  const slowText = run('import-storyboard.js', input, '--text', '--pace', '120').trimEnd().split(/\r?\n/);
  assert.match(slowText.at(-1), new RegExp(`–${slowEnd}s \\|`));
  const slowTsv = run('import-storyboard.js', input, '--tsv', '--pace=120').trimEnd().split(/\r?\n/);
  assert.equal(Number(slowTsv.at(-1).split('\t')[2]), slowEnd);

  const help = run('import-storyboard.js', '--help');
  assert.match(help, /--pace/);
  assert.match(help, /40 to 400/);

  const cwd = path.resolve(__dirname, '../..');
  for (const [args, pattern] of [
    [[input, '--pace'], /value after --pace/],
    [[input, '--pace='], /value after --pace/],
    [[input, '--pace', '120', '--pace', '130'], /--pace at most once/],
    [[input, '--text', '--text'], /--text at most once/],
    [[input, '--tsv', '--tsv'], /--tsv at most once/],
    [[input, '--pace', '39'], /between 40 and 400/],
    [[input, '--pace', '401'], /between 40 and 400/],
    [[input, '--pace', 'fast'], /between 40 and 400/]
  ]) {
    const bad = spawnSync(process.execPath, ['scripts/import-storyboard.js', ...args], {
      cwd, encoding: 'utf8'
    });
    assert.equal(bad.status, 1, args.join(' '));
    assert.equal(bad.stdout, '', args.join(' '));
    assert.match(bad.stderr, pattern, args.join(' '));
  }
});

test('storyboard check reports counts without exposing input', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'input.json');
  const run = (...args) => spawnSync(process.execPath, ['scripts/import-storyboard.js', ...args], { encoding: 'utf8' });
  const sample = 'examples/storyboard.json';
  assert.equal(run(sample, '--check').stdout.trim(), '3 scenes');
  assert.deepEqual(JSON.parse(run(sample).stdout), require('../import-storyboard')(require('../../examples/storyboard.json')));
  for (const input of ['{"marker_private":', '{"text":"marker_private"}']) {
    fs.writeFileSync(file, input);
    const result = run(file, '--check');
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /marker_private/);
  }
  for (const mode of ['--text', '--tsv']) assert.equal(run(sample, '--check', mode).status, 1);
});

test('subtitle offsets shift both ends and reject invalid input before output', () => {
  const file = path.resolve(__dirname, '../../examples/train.txt');
  const normal = run('subtitle-drafts.js', file);
  assert.equal(run('subtitle-drafts.js', file, '--offset-ms', '0'), normal);
  const shifted = run('subtitle-drafts.js', file, '150', '--offset-ms', '2500');
  assert.match(shifted, /00:00:02,500 --> 00:00:04,900/);
  const text = output => output.split('\n').filter(line => !line.includes(' --> '));
  assert.deepEqual(text(shifted), text(normal));
  assert.match(run('subtitle-drafts.js', file, '--offset-ms', '59900', '--vtt'), /00:00:59\.900 --> 00:01:02\.300/);
  for (const values of [[], ['1', '--offset-ms', '2'], ['-1'], ['1.5'], ['9007199254740992'], ['9007199254740991']]) {
    const result = spawnSync(process.execPath, [path.resolve(__dirname, '../subtitle-drafts.js'), file, '--offset-ms', ...values]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout.length, 0);
  }
});

test('report set checks every destination before writing', t => {
  const { writeReports } = require('../growth/snapshot-github');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-set-'));
  const previous = process.env.GROWTH_SNAPSHOT_REPLACE;
  delete process.env.GROWTH_SNAPSHOT_REPLACE;
  t.after(() => {
    if (previous !== undefined) process.env.GROWTH_SNAPSHOT_REPLACE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const reports = ['a', 'b', 'c', 'd'].map(name => [path.join(dir, name), name]);
  fs.writeFileSync(reports[3][0], 'prior');
  assert.throws(() => writeReports(reports), /already exists/);
  assert.deepEqual(fs.readdirSync(dir), ['d']);
  assert.equal(fs.readFileSync(reports[3][0], 'utf8'), 'prior');
  fs.unlinkSync(reports[3][0]);
  writeReports(reports);
  for (const [file, value] of reports) assert.equal(fs.readFileSync(file, 'utf8'), value);
  process.env.GROWTH_SNAPSHOT_REPLACE = '1';
  writeReports(reports);
});

test('narration output pipes directly into the caption draft', () => {
  const file = 'examples/storyboard.json';
  const text = require('../../examples/storyboard.json').shots.map(shot => shot.text).join('\n\n');
  const output = execFileSync(process.execPath, ['scripts/import-storyboard.js', file, '--narration'], { encoding: 'utf8' });
  assert.equal(output, text + '\n');
  const captions = spawnSync(process.execPath, ['scripts/subtitle-drafts.js', '-', '--vtt'], { input: output, encoding: 'utf8' });
  assert.equal(captions.status, 0);
  assert.equal(captions.stdout, require('../subtitle-drafts').draft(text, 150, true));
  for (const mode of ['--text', '--tsv', '--check', '--narration']) {
    const result = spawnSync(process.execPath, ['scripts/import-storyboard.js', file, '--narration', mode]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout.length, 0);
  }
});

test('Generation recovery uses two attempts for invalid limits and respects valid counts', async t => {
  const { GenerationRecoveryService } = require('../../utils/generation-recovery-service');
  const db = {
    getGenerationCheckpoint: async () => null,
    saveGenerationCheckpoint: async () => {}
  };
  const previous = process.env.GENERATION_STAGE_MAX_ATTEMPTS;
  t.after(() => {
    if (previous === undefined) delete process.env.GENERATION_STAGE_MAX_ATTEMPTS;
    else process.env.GENERATION_STAGE_MAX_ATTEMPTS = previous;
  });

  async function check(maxAttempts, expected) {
    const service = new GenerationRecoveryService(db, { maxAttempts, baseDelayMs: 0 });
    const failure = Object.assign(new Error('temporary failure'), { status: 503 });
    let calls = 0;
    await assert.rejects(service.run('job', 'strategy', 0, async () => {
      calls++;
      if (calls > expected) throw new Error('unexpected extra attempt');
      throw failure;
    }), error => error === failure);
    assert.equal(calls, expected);
  }

  process.env.GENERATION_STAGE_MAX_ATTEMPTS = '3';
  for (const invalid of ['invalid', 1.5, 0, -1, Infinity, true, Number.MAX_SAFE_INTEGER + 1]) {
    await check(invalid, 2);
  }
  await check(1, 1);
  await check(undefined, 3);
  process.env.GENERATION_STAGE_MAX_ATTEMPTS = 'invalid';
  await check(undefined, 2);
});
