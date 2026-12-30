'use strict';

const { TextDecoder } = require('node:util');
const fs = require('node:fs');
const { buildShotPlan } = require('../utils/narration-shot-planner');

const MAX_BYTES = 131072;

const HELP = `Usage: node scripts/subtitle-drafts.js <script.txt|-> [words-per-minute] [--vtt]

Draft SRT subtitles from a plain text script or "-" for stdin (up to 128 KiB),
timing the cues from the words. The draft goes to stdout; review it against the
audio before use.

  script.txt | -    input file path or "-" to read from standard input
  words-per-minute  narration pace, 40 to 400 (default 150)
  --vtt             write WebVTT instead of SRT
  -h, --help        show this text

Example:
  node scripts/subtitle-drafts.js examples/train.txt
  node scripts/subtitle-drafts.js - --vtt < examples/train.txt
  node scripts/subtitle-drafts.js examples/train.txt 130 --vtt`;

function timestamp(seconds, separator = ',') {
  const ms = Math.round(seconds * 1000);
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) +
    ':' + pad(Math.floor(ms / 1000) % 60) + separator + String(ms % 1000).padStart(3, '0');
}

function draft(text, wordsPerMinute = 150, webVtt = false) {
  const separator = webVtt ? '.' : ',';
  const cue = value => webVtt
    ? value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    : value;
  if (!Number.isFinite(wordsPerMinute) || wordsPerMinute < 40 || wordsPerMinute > 400) {
    throw Error('Choose a pace between 40 and 400 words per minute.');
  }
  if (!text.trim() || text.includes('\0')) throw Error('Provide a nonempty plain text script.');
  const plan = buildShotPlan([{ id: 'draft', scriptText: text }], { wordsPerMinute });
  return (webVtt ? 'WEBVTT\n\n' : '') + plan.shots.map((shot, index) => [
    index + 1,
    timestamp(shot.narrationStart, separator) + ' --> ' + timestamp(shot.narrationEnd, separator),
    cue(shot.spokenText)
  ].join('\n')).join('\n\n') + '\n';
}

function readBoundedStdin() {
  const chunks = [];
  let total = 0;
  const buf = Buffer.allocUnsafe(8192);
  while (true) {
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(0, buf, 0, buf.length, null);
    } catch (err) {
      if (err && err.code === 'EOF') break;
      throw err;
    }
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > MAX_BYTES) {
      throw Error('Choose a text file up to 128 KiB.');
    }
    chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
  }
  return Buffer.concat(chunks, total);
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
      console.log(HELP);
    } else {
      const webVtt = args.includes('--vtt');
      if (webVtt) args.splice(args.indexOf('--vtt'), 1);
      const [file, pace, extra] = args;
      if (!file || extra !== undefined) throw Error('Usage: node scripts/subtitle-drafts.js script.txt [words-per-minute] [--vtt]');
      let rawBuffer;
      if (file === '-') {
        rawBuffer = readBoundedStdin();
      } else {
        const stat = fs.statSync(file);
        if (!stat.isFile() || stat.size > MAX_BYTES) throw Error('Choose a text file up to 128 KiB.');
        rawBuffer = fs.readFileSync(file);
      }
      const text = new TextDecoder('utf-8', { fatal: true }).decode(rawBuffer);
      const output = draft(text, pace === undefined ? 150 : Number(pace), webVtt);
      console.error('Draft only. Timing is estimated from text. Review against audio before use.');
      process.stdout.write(output);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { draft, timestamp, HELP };
