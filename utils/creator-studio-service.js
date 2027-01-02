const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { getFFmpegPath, getFFprobePath, checkFFmpeg } = require('./ffmpeg');

const execFileAsync = promisify(execFile);

const ASSET_LIMITS = {
  image: 30 * 1024 * 1024,
  thumbnail: 30 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
  voiceover: 100 * 1024 * 1024,
  video: 100 * 1024 * 1024,
  subtitle: 5 * 1024 * 1024,
  character_reference: 30 * 1024 * 1024,
  storyboard: 10 * 1024 * 1024
};

const VALID_KINDS = new Set(Object.keys(ASSET_LIMITS));

const PRESET_DIMS = {
  youtube_16_9: { width: 1280, height: 720, label: 'YouTube 16:9 (1280×720)' },
  vertical_9_16: { width: 1080, height: 1920, label: 'Vertical Shorts 9:16 (1080×1920)' },
  square_1_1: { width: 1080, height: 1080, label: 'Square 1:1 (1080×1080)' }
};

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function httpError(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

function sanitizeFileName(name, fallback = 'file') {
  const base = path.basename(String(name || fallback)).replace(/[^\w.\-\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF]+/g, '_').replace(/^\.+/, '');
  return (base || fallback).slice(0, 120);
}

function safeJsonParse(raw, fallback) {
  try { return JSON.parse(raw); } catch { return fallback; }
}

function countWords(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 0;
  // Handle CJK characters gracefully alongside whitespace-delimited languages (English, Urdu, Arabic, etc.)
  const cjk = (cleaned.match(/[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g) || []).length;
  const nonCjk = cleaned.replace(/[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g, ' ').trim();
  const spaceWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  return spaceWords + Math.round(cjk / 2);
}

function estimateDurationSec(words, paceWpm = 150) {
  const safePace = Math.max(80, Math.min(260, Number(paceWpm) || 150));
  return words > 0 ? Math.round((words / safePace) * 600) / 10 : 0;
}

function draftScope(scope) {
  if (typeof scope !== 'string' || !scope.trim() || scope.length > 120 || scope.includes('\0')) {
    throw httpError(400, 'Draft scope must contain 1 to 120 characters.');
  }
  return scope;
}

function assetSearchText(name, original, tags) {
  return [name, original, tags].join('\n').normalize('NFC').toLowerCase();
}

function detectBinaryMime(buffer, fileName = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: '.png', group: 'image' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg', group: 'image' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8') {
    return { mime: 'image/gif', ext: '.gif', group: 'image' };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp', group: 'image' };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WAVE') {
    return { mime: 'audio/wav', ext: '.wav', group: 'audio' };
  }
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) {
    return { mime: 'audio/mpeg', ext: '.mp3', group: 'audio' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mime: 'audio/ogg', ext: '.ogg', group: 'audio' };
  }
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') {
    return { mime: 'audio/flac', ext: '.flac', group: 'audio' };
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (/^M4A /i.test(brand)) return { mime: 'audio/mp4', ext: '.m4a', group: 'audio' };
    return { mime: 'video/mp4', ext: '.mp4', group: 'video' };
  }
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return { mime: 'video/webm', ext: '.webm', group: 'video' };
  }
  const lower = String(fileName || '').toLowerCase();
  if (/\.(srt|vtt|txt|json|tsv)$/.test(lower)) {
    // Ensure valid UTF-8 text without NUL bytes
    if (buffer.includes(0x00) || !require('node:buffer').isUtf8(buffer)) return null;
    if (lower.endsWith('.vtt')) return { mime: 'text/vtt', ext: '.vtt', group: 'subtitle' };
    if (lower.endsWith('.srt')) return { mime: 'application/x-subrip', ext: '.srt', group: 'subtitle' };
    if (lower.endsWith('.json')) return { mime: 'application/json', ext: '.json', group: 'storyboard' };
    if (lower.endsWith('.tsv')) return { mime: 'text/tab-separated-values', ext: '.tsv', group: 'storyboard' };
    return { mime: 'text/plain', ext: '.txt', group: 'subtitle' };
  }
  return null;
}

function parseTimestamp(value) {
  const s = String(value || '').trim().replace(',', '.');
  const m = s.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const hrs = Number(m[1] || 0);
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  const ms = Number(String(m[4] || '0').padEnd(3, '0').slice(0, 3));
  if (mins >= 60 || secs >= 60) return null;
  return hrs * 3600 + mins * 60 + secs + ms / 1000;
}

function formatTimestamp(seconds, separator = '.') {
  const safe = Math.max(0, Number(seconds) || 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}${separator}${String(ms).padStart(3, '0')}`;
}

// A WebVTT player reads cue text as markup, so "<name>" and "-->" vanish unless escaped.
function escapeVttText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const VTT_ENTITIES = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };

// Reads WebVTT cue text as a player shows it. Anything that is not a WebVTT tag stays,
// so files exported before "<name>" was escaped still import in full.
function decodeVttText(text) {
  return text
    .replace(/<\/?(?:c|i|b|u|ruby|rt|v|lang)(?:\.[^\s<>]*)?(?:[ \t][^<>]*)?>|<[\d:]+\.\d{3}>/g, '')
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => VTT_ENTITIES[name]);
}

function parseSubtitles(rawText, { strict = false } = {}) {
  const normalized = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const isVtt = /^WEBVTT\b/i.test(normalized);
  const stripped = normalized.replace(/^WEBVTT[^\n]*\n+/i, '').trim();
  if (!stripped) return [];
  const blocks = stripped.split(/\n(?:[ \t]*\n)+/);
  function malformed() {
    if (strict) throw httpError(400, `Invalid subtitle block after ${cues.length} readable cues. Check text and timestamps.`);
  }
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trimEnd());
    if (!lines.length || (isVtt && /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[0]))) continue;
    let timeIdx = 0;
    if (!lines[0].includes('-->') && lines[1]?.includes('-->')) timeIdx = 1;
    const match = (lines[timeIdx] || '').match(/^([0-9:,.]+)\s*-->\s*([0-9:,.]+)/);
    if (!match) { malformed(); continue; }
    const start = parseTimestamp(match[1]);
    const end = parseTimestamp(match[2]);
    const raw = lines.slice(timeIdx + 1).join('\n').trim();
    if (start === null || end === null || !raw || (strict && /(?:^|\n)[\d:,.]+\s*-->/.test(raw))) {
      malformed();
      continue;
    }
    const text = isVtt ? decodeVttText(raw).trim() : raw;
    if (!text) continue; // Only markup or "&nbsp;": a player shows nothing here.
    cues.push({ id: makeId('cue'), start, end, text });
  }
  return cues;
}

const cueSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function parseNumericTime(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function getCueTimestampError(cue, index = 0) {
  const label = `Cue ${index + 1}`;
  const start = parseNumericTime(cue?.start);
  const end = parseNumericTime(cue?.end);
  if (start === null || end === null) {
    return `${label}: invalid timestamps (start and end must be finite numbers).`;
  }
  if (start < 0 || end < 0) {
    return `${label}: invalid timestamps (timestamps cannot be negative).`;
  }
  if (end < start) {
    return `${label}: invalid timestamps (end time must be after start time; reversed).`;
  }
  if (end === start) {
    return `${label}: invalid timestamps (end time must be after start time; equal).`;
  }
  if (Math.round(end * 1000) <= Math.round(start * 1000)) {
    return `${label}: invalid timestamps (end must be after start; timestamps collapse to the same millisecond in SRT/VTT export).`;
  }
  return null;
}

function validateCues(cues = []) {
  const issues = [];
  const validEntries = [];
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    const blockingMessage = getCueTimestampError(cue, i);
    if (blockingMessage) {
      issues.push({ index: i, cueId: cue?.id, severity: 'error', type: 'invalid_timestamp', message: blockingMessage });
      continue;
    }
    validEntries.push({
      originalIndex: i,
      cue,
      start: parseNumericTime(cue.start),
      end: parseNumericTime(cue.end)
    });
  }
  const sorted = [...validEntries].sort((a, b) => a.start - b.start);
  let furthestEnd = -Infinity;
  for (const entry of sorted) {
    const { originalIndex, cue, start, end } = entry;
    const text = String(cue.text || '');
    const dur = end - start;
    const cps = Array.from(cueSegmenter.segment(text.replace(/\s+/g, ''))).length / dur;
    if (cps > 22) {
      issues.push({ index: originalIndex, cueId: cue.id, severity: 'warning', type: 'high_cps', message: `Cue ${originalIndex + 1} reading speed is ${cps.toFixed(1)} chars/s (> 22).` });
    }
    if (start < furthestEnd - 0.001) {
      issues.push({ index: originalIndex, cueId: cue.id, severity: 'warning', type: 'overlap', message: `Cue ${originalIndex + 1} overlaps an earlier cue by ${(furthestEnd - start).toFixed(2)}s.` });
    }
    furthestEnd = Math.max(furthestEnd, end);
  }
  return issues;
}

function assertExportableCues(cues = [], { checkText = true } = {}) {
  const errors = [];
  for (let i = 0; i < cues.length; i += 1) {
    const message = getCueTimestampError(cues[i], i);
    if (!message && checkText) {
      const text = String(cues[i].text || '').trim().replace(/\r\n?/g, '\n');
      if (!text || /\n[ \t]*\n/.test(text)) {
        throw httpError(400, `Cue ${i + 1}: enter text and remove empty lines before export.`);
      }
    }
    if (message) errors.push({ index: i, cueId: cues[i]?.id, type: 'invalid_timestamp', message });
  }
  if (errors.length) {
    throw httpError(400, errors.map(e => e.message).join(' '), {
      code: 'invalid_subtitle_timestamps',
      issues: errors
    });
  }
}

function formatSRT(cues = []) {
  assertExportableCues(cues);
  return cues.map((cue, idx) => `${idx + 1}\n${formatTimestamp(cue.start, ',')} --> ${formatTimestamp(cue.end, ',')}\n${String(cue.text || '').trim()}\n`).join('\n');
}

function formatVTT(cues = [], style = {}) {
  assertExportableCues(cues);
  const safeStyle = style && typeof style === 'object' ? style : {};
  const declarations = [];
  const size = safeStyle.fontSize;
  const numeric = typeof size === 'number' || (typeof size === 'string' && size.trim() !== '');
  if (numeric && Number.isFinite(Number(size))) {
    declarations.push(`  font-size: ${Math.max(12, Math.min(72, Number(size)))}px;`);
  }
  if (/^#[0-9a-fA-F]{6}$/.test(safeStyle.textColor || '')) declarations.push(`  color: ${safeStyle.textColor};`);
  if (/^#[0-9a-fA-F]{6}$/.test(safeStyle.backgroundColor || '')) {
    declarations.push(`  background-color: ${safeStyle.backgroundColor};`);
  }
  const styleBlock = declarations.length ? `STYLE\n::cue {\n${declarations.join('\n')}\n}\n\n` : '';
  const align = ['start', 'center', 'end'].includes(safeStyle.align) ? ` align:${safeStyle.align}` : '';
  const line = safeStyle.position === 'top' ? ' line:8%' : safeStyle.position === 'middle' ? ' line:50%' : '';
  const settings = `${align}${line}`;
  const body = cues.map((cue, idx) => `${idx + 1}\n${formatTimestamp(cue.start, '.')} --> ${formatTimestamp(cue.end, '.')}${settings}\n${escapeVttText(String(cue.text || '').trim())}\n`).join('\n');
  return `WEBVTT\n\n${styleBlock}${body}`;
}

function formatShotListTSV(scenes = []) {
  const header = ['index', 'id', 'label', 'duration_sec', 'spoken_text', 'prompt', 'status'].join('\t');
  const esc = v => String(v ?? '').replace(/[\t\r\n\u2028\u2029]+/g, ' ').trim();
  const rows = scenes.map((scene, idx) => [
    idx + 1,
    esc(scene.id),
    esc(scene.label || scene.title || `Scene ${idx + 1}`),
    Number(scene.duration || scene.duration_sec || 0).toFixed(2),
    esc(scene.spokenText || scene.narration || ''),
    esc(scene.prompt || scene.visualPrompt || ''),
    esc(scene.status || scene.approval?.status || 'pending')
  ].join('\t'));
  return [header, ...rows].join('\n') + '\n';
}

class CreatorStudioService {
  constructor(db, options = {}) {
    this.db = db;
    this.baseDir = path.resolve(options.dataDir || path.join(__dirname, '..', 'data'));
    this.assetsDir = path.join(this.baseDir, 'creator-assets');
    this.exportsDir = path.join(this.baseDir, 'creator-exports');
    this.ensureDirs();
  }

  ensureDirs() {
    fs.mkdirSync(this.assetsDir, { recursive: true });
    fs.mkdirSync(this.exportsDir, { recursive: true });
  }

  safePath(relativePath, rootDir = this.assetsDir) {
    const cleanRoot = path.resolve(rootDir);
    if (!relativePath || typeof relativePath !== 'string' || relativePath.includes('\0')) {
      throw httpError(400, 'Invalid file path');
    }
    const resolved = path.resolve(cleanRoot, relativePath);
    if (!resolved.startsWith(cleanRoot + path.sep)) {
      throw httpError(403, 'Access outside studio directory is blocked');
    }
    return resolved;
  }

  async ensureTables() {
    // Share one initialization across simultaneous requests. Retry a failed migration.
    this.tablesReady ??= this.db.ensureCreatorStudioTables?.().catch(error => {
      this.tablesReady = null;
      throw error;
    });
    await this.tablesReady;
  }

  async getCapabilities(setupRequired = true) {
    const ffmpegAvailable = await checkFFmpeg();
    const env = process.env;
    return {
      setupMode: Boolean(setupRequired),
      localEngine: {
        ffmpeg: ffmpegAvailable,
        windowsSpeech: process.platform === 'win32',
        sqlite: true,
        canvasThumbnailEditor: true,
        subtitleEditor: true
      },
      matrix: [
        { feature: 'Script editor, versioning & TXT import/export', mode: 'Offline / Free', internet: false, account: false, credentials: false, cost: 'None', manual: false },
        { feature: 'Thumbnail Studio (HTML5 Canvas, PNG/JPEG export)', mode: 'Offline / Free', internet: false, account: false, credentials: false, cost: 'None', manual: false },
        { feature: 'Centralized Asset Library & duplicate detection', mode: 'Offline / Free', internet: false, account: false, credentials: false, cost: 'None', manual: false },
        { feature: 'Subtitle Editor (SRT / WebVTT import, edit, export)', mode: 'Offline / Free', internet: false, account: false, credentials: false, cost: 'None', manual: false },
        { feature: 'Audio preview & waveform decoding', mode: 'Offline / Free', internet: false, account: false, credentials: false, cost: 'None', manual: false },
        { feature: 'Local FFmpeg MP4 assembly & media inspection', mode: ffmpegAvailable ? 'Offline / Free' : 'Requires FFmpeg', internet: false, account: false, credentials: false, cost: 'None', manual: true },
        { feature: 'Windows System.Speech narration alignment', mode: process.platform === 'win32' ? 'Offline / Free (Windows)' : 'Unavailable on Linux', internet: false, account: false, credentials: false, cost: 'None', manual: true },
        { feature: 'Manual Google Flow artwork creation', mode: 'Manual External Tool', internet: true, account: true, credentials: false, cost: 'Depends on Flow plan', manual: true },
        { feature: 'AI script / image / video generation APIs', mode: env.OPENAI_API_KEY || env.GEMINI_API_KEY || env.REPLICATE_API_TOKEN ? 'Configured (Paid/Quota)' : 'Not configured', internet: true, account: true, credentials: true, cost: 'Provider usage charges', manual: true },
        { feature: 'YouTube upload, Analytics & comment sync', mode: 'OAuth Required', internet: true, account: true, credentials: true, cost: 'None (API quota applies)', manual: true }
      ]
    };
  }

  async listProjects() {
    await this.ensureTables();
    const rows = await this.db.getAllRows(
      `SELECT p.id, COALESCE(s.title, st.topic, p.id) AS title, COALESCE(st.topic, '') AS topic, p.status, p.created_at
       FROM productions p
       LEFT JOIN scripts s ON s.id = p.script_id
       LEFT JOIN content_strategies st ON st.id = p.strategy_id
       ORDER BY p.created_at DESC LIMIT 500`
    ).catch(() => []);
    const scriptRows = await this.db.getAllRows(
      'SELECT production_id, MAX(revision) AS rev, COUNT(*) AS cnt FROM creator_script_revisions GROUP BY production_id'
    ).catch(() => []);
    const subRows = await this.db.getAllRows(
      'SELECT production_id, revision, cues_json FROM creator_subtitle_docs'
    ).catch(() => []);
    const scriptMap = new Map(scriptRows.map(r => [r.production_id, r]));
    const subMap = new Map(subRows.map(r => [r.production_id, { revision: r.revision, cueCount: safeJsonParse(r.cues_json, []).length }]));
    return rows.map(row => ({
      id: row.id,
      title: row.title || row.topic || row.id,
      topic: row.topic || '',
      status: row.status || 'draft',
      createdAt: row.created_at,
      scriptRevision: scriptMap.get(row.id)?.rev || 0,
      scriptCount: scriptMap.get(row.id)?.cnt || 0,
      subtitleRevision: subMap.get(row.id)?.revision || 0,
      subtitleCount: subMap.get(row.id)?.cueCount || 0
    }));
  }

  async getScripts(productionId) {
    await this.ensureTables();
    if (!productionId) throw httpError(400, 'Production ID is required');
    const revisions = await this.db.getAllRows(
      'SELECT * FROM creator_script_revisions WHERE production_id = ? ORDER BY revision DESC LIMIT 100',
      [productionId]
    );
    if (revisions.length) {
      return {
        productionId,
        latestRevision: revisions[0].revision,
        approvedRevision: revisions.find(r => r.is_approved)?.revision ?? (revisions.length === 100
          ? (await this.db.getRow('SELECT MAX(revision) AS rev FROM creator_script_revisions WHERE production_id = ? AND is_approved = 1', [productionId])).rev
          : null),
        revisions: revisions.map(r => ({
          id: r.id,
          productionId: r.production_id,
          revision: r.revision,
          title: r.title,
          body: r.body,
          language: r.language,
          direction: r.direction,
          paceWpm: r.pace_wpm,
          wordCount: r.word_count,
          charCount: r.char_count,
          estDurationSec: r.est_duration_sec,
          sha256: r.content_sha256,
          isApproved: Boolean(r.is_approved),
          isDraft: Boolean(r.is_draft),
          authorNote: r.author_note,
          createdAt: r.created_at
        }))
      };
    }
    // Seed read-only view from legacy scripts table if available without mutating it
    const legacy = await this.db.getRow(
      'SELECT s.id, s.title, s.full_script, s.created_at FROM productions p LEFT JOIN scripts s ON s.id = p.script_id WHERE p.id = ?',
      [productionId]
    ).catch(() => null);
    const body = legacy?.full_script ? String(legacy.full_script) : '';
    const words = countWords(body);
    return {
      productionId,
      latestRevision: 0,
      approvedRevision: null,
      legacySeed: body ? {
        title: legacy.title || '',
        body,
        wordCount: words,
        charCount: [...body].length,
        estDurationSec: estimateDurationSec(words, 150)
      } : null,
      revisions: []
    };
  }

  async saveScriptRevision(productionId, input = {}) {
    await this.ensureTables();
    if (!productionId || typeof productionId !== 'string') throw httpError(400, 'Production ID is required');
    const rawBody = typeof input.body === 'string' ? input.body : '';
    const body = rawBody.normalize('NFC');
    if (body.length > 500000) throw httpError(413, 'Script exceeds 500,000 character limit');
    const title = String(input.title || '').normalize('NFC').slice(0, 300).replace(/[\uD800-\uDBFF]$/, '');
    const language = String(input.language || 'en').slice(0, 24);
    const direction = ['auto', 'ltr', 'rtl'].includes(input.direction) ? input.direction : 'auto';
    const paceWpm = Math.max(80, Math.min(260, Number(input.paceWpm) || 150));
    const authorNote = String(input.authorNote || '').slice(0, 400);
    const isDraft = input.isDraft !== false;
    const isApproved = input.isApproved === true && !isDraft;

    const latest = await this.db.getRow(
      'SELECT revision FROM creator_script_revisions WHERE production_id = ? ORDER BY revision DESC LIMIT 1',
      [productionId]
    );
    const currentRev = latest?.revision || 0;
    if (input.baseRevision !== undefined && input.baseRevision !== null && Number(input.baseRevision) !== currentRev) {
      throw httpError(409, `Script changed on the server (expected revision ${input.baseRevision}, found ${currentRev}). Reload or compare before saving.`, { currentRevision: currentRev });
    }
    const nextRev = currentRev + 1;
    const words = countWords(body);
    const chars = [...body].length;
    const estDurationSec = estimateDurationSec(words, paceWpm);
    const hash = sha256Buffer(Buffer.from(body, 'utf8'));
    const id = makeId('scr');
    const createdAt = new Date().toISOString();
    const inserted = await this.db.executeQuery(
      `INSERT INTO creator_script_revisions
        (id, production_id, revision, title, body, language, direction, pace_wpm, word_count, char_count, est_duration_sec, content_sha256, is_approved, is_draft, author_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(production_id, revision) DO NOTHING`,
      [id, productionId, nextRev, title, body, language, direction, paceWpm, words, chars, estDurationSec, hash, isApproved ? 1 : 0, isDraft ? 1 : 0, authorNote, createdAt]
    );
    if (inserted.changes !== 1) {
      const row = await this.db.getRow('SELECT MAX(revision) AS revision FROM creator_script_revisions WHERE production_id = ?', [productionId]);
      throw httpError(409, 'Script changed in another session. Compare before saving.', { currentRevision: row.revision });
    }
    return {
      id, productionId, revision: nextRev, title, body, language, direction, paceWpm,
      wordCount: words, charCount: chars, estDurationSec, sha256: hash,
      isApproved, isDraft, authorNote, createdAt
    };
  }

  async restoreScriptRevision(productionId, revision) {
    await this.ensureTables();
    const row = await this.db.getRow(
      'SELECT * FROM creator_script_revisions WHERE production_id = ? AND revision = ?',
      [productionId, Number(revision)]
    );
    if (!row) throw httpError(404, 'Script revision not found');
    return this.saveScriptRevision(productionId, {
      title: row.title,
      body: row.body,
      language: row.language,
      direction: row.direction,
      paceWpm: row.pace_wpm,
      isDraft: true,
      allowApprovedEdit: true,
      authorNote: `Restored from revision ${row.revision}`
    });
  }

  async probeMediaFile(filePath) {
    const info = { width: null, height: null, durationSec: null, streams: [], verified: false, method: 'unavailable' };
    try {
      const { stdout } = await execFileAsync(getFFprobePath(), [
        '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath
      ], { timeout: 15000 });
      const parsed = JSON.parse(stdout);
      const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
      const video = streams.find(s => s.codec_type === 'video');
      if (video) {
        info.width = Number(video.width) || null;
        info.height = Number(video.height) || null;
      }
      const dur = Number(parsed.format?.duration);
      if (Number.isFinite(dur) && dur > 0) info.durationSec = Math.round(dur * 1000) / 1000;
      info.streams = streams.map(s => ({ type: s.codec_type, codec: s.codec_name }));
      info.verified = streams.length > 0;
      info.method = 'ffprobe';
      return info;
    } catch {
      // Fallback: parse FFmpeg metadata stderr when standalone ffprobe is absent
      try {
        await execFileAsync(getFFmpegPath(), ['-hide_banner', '-i', filePath], { timeout: 15000 });
      } catch (err) {
        const stderr = String(err.stderr || '');
        const dm = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
        if (dm) info.durationSec = Math.round((Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3])) * 1000) / 1000;
        const vm = stderr.match(/Video:.*?(\d{2,5})x(\d{2,5})/i);
        if (vm) { info.width = Number(vm[1]); info.height = Number(vm[2]); info.streams.push({ type: 'video' }); }
        if (/Audio:/i.test(stderr)) info.streams.push({ type: 'audio' });
        info.verified = info.streams.length > 0;
        info.method = 'ffmpeg_stderr';
      }
      return info;
    }
  }

  async listAssets(query = {}) {
    await this.ensureTables();
    const requestedLimit = Number(query.limit);
    const requestedOffset = Number(query.offset);
    const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0 ? Math.min(200, requestedLimit) : 60;
    const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
    const kind = query.kind && VALID_KINDS.has(query.kind) ? query.kind : null;
    const search = String(query.search || '').trim().normalize('NFC').toLowerCase();
    const favOnly = query.favorite === '1' || query.favorite === 'true';

    const where = [];
    const params = [];
    if (kind) { where.push('kind = ?'); params.push(kind); }
    if (favOnly) { where.push('favorite = 1'); }
    if (search) {
      // SQLite LOWER is ASCII-only. Backfill older workspaces in bounded batches.
      for (;;) {
        const pending = await this.db.getAllRows('SELECT id, name, original_name, tags_json FROM creator_assets WHERE search_text IS NULL LIMIT 100');
        if (!pending.length) break;
        for (const row of pending) {
          await this.db.executeQuery('UPDATE creator_assets SET search_text = ? WHERE id = ? AND search_text IS NULL',
            [assetSearchText(row.name, row.original_name, row.tags_json), row.id]);
        }
      }
      where.push('instr(search_text, ?) > 0');
      params.push(search);
    }
    const whereSQL = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderMap = {
      newest: 'created_at DESC',
      oldest: 'created_at ASC',
      name: 'LOWER(name) ASC',
      size: 'size_bytes DESC'
    };
    const orderSQL = orderMap[query.sort] || orderMap.newest;
    const totalRow = await this.db.getRow(`SELECT COUNT(*) AS cnt FROM creator_assets ${whereSQL}`, params);
    const rows = await this.db.getAllRows(
      `SELECT * FROM creator_assets ${whereSQL} ORDER BY ${orderSQL} LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const shaCountsRows = await this.db.getAllRows('SELECT sha256, COUNT(*) AS cnt FROM creator_assets GROUP BY sha256 HAVING COUNT(*) > 1');
    const dupSet = new Set(shaCountsRows.map(r => r.sha256));
    return {
      total: totalRow?.cnt || 0,
      limit,
      offset,
      items: rows.map(row => {
        let missing = false;
        try { missing = !fs.existsSync(this.safePath(row.relative_path)); } catch { missing = true; }
        return {
          id: row.id,
          kind: row.kind,
          name: row.name,
          originalName: row.original_name,
          mimeType: row.mime_type,
          sizeBytes: row.size_bytes,
          width: row.width,
          height: row.height,
          durationSec: row.duration_sec,
          sha256: row.sha256,
          duplicate: dupSet.has(row.sha256),
          favorite: Boolean(row.favorite),
          rightsStatus: row.rights_status,
          provenanceNote: row.provenance_note,
          tags: safeJsonParse(row.tags_json, []),
          linkedProductions: safeJsonParse(row.linked_productions_json, []),
          approvalStatus: row.approval_status,
          missing,
          url: `/api/studio/assets/${encodeURIComponent(row.id)}/file`,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        };
      })
    };
  }

  async uploadAsset(buffer, meta = {}) {
    await this.ensureTables();
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, 'Uploaded file is empty');
    const kind = VALID_KINDS.has(meta.kind) ? meta.kind : 'image';
    const maxBytes = ASSET_LIMITS[kind] || 30 * 1024 * 1024;
    if (buffer.length > maxBytes) throw httpError(413, `File exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit for ${kind}`);
    const detected = detectBinaryMime(buffer, meta.fileName);
    if (!detected) throw httpError(415, 'Unsupported or unrecognized file format (magic-byte check failed)');
    const group = { thumbnail: 'image', character_reference: 'image', voiceover: 'audio' }[kind] || kind;
    if (group !== detected.group) throw httpError(415, `Select a ${group} file for this asset type.`);
    const hash = sha256Buffer(buffer);
    const id = makeId('ast');
    const originalName = sanitizeFileName(meta.fileName || `asset${detected.ext}`);
    const relName = `${id}${detected.ext}`;
    const fullPath = this.safePath(relName);
    try {
      await fsp.writeFile(fullPath, buffer);
      let width = null, height = null, durationSec = null;
      if (detected.group === 'image' || detected.group === 'video' || detected.group === 'audio') {
        const probe = await this.probeMediaFile(fullPath);
        width = probe.width;
        height = probe.height;
        durationSec = probe.durationSec;
      }
      const existingDup = await this.db.getRow('SELECT id, name FROM creator_assets WHERE sha256 = ? LIMIT 1', [hash]);
      const linked = meta.productionId ? [String(meta.productionId)] : [];
      const now = new Date().toISOString();
      const displayName = String(meta.name || originalName).slice(0, 160);
      const rights = String(meta.rightsStatus || 'creator_supplied').slice(0, 60);
      const provenance = String(meta.provenanceNote || '').slice(0, 500);
      const tags = JSON.stringify(Array.isArray(meta.tags) ? meta.tags.slice(0, 20) : []);
      await this.db.executeQuery(
        `INSERT INTO creator_assets
          (id, kind, name, original_name, mime_type, relative_path, size_bytes, width, height, duration_sec, sha256, favorite, rights_status, provenance_note, tags_json, linked_productions_json, approval_status, created_at, updated_at, search_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        [id, kind, displayName, originalName, detected.mime, relName, buffer.length, width, height, durationSec, hash, rights, provenance, tags, JSON.stringify(linked), now, now, assetSearchText(displayName, originalName, tags)]
      );
      return {
        id, kind, name: displayName, originalName, mimeType: detected.mime,
        sizeBytes: buffer.length, width, height, durationSec, sha256: hash,
        duplicateOf: existingDup ? { id: existingDup.id, name: existingDup.name } : null,
        linkedProductions: linked, url: `/api/studio/assets/${encodeURIComponent(id)}/file`,
        createdAt: now
      };
    } catch (error) {
      await fsp.unlink(fullPath).catch(() => {});
      throw error;
    }
  }

  async getAssetRow(assetId) {
    await this.ensureTables();
    const row = await this.db.getRow('SELECT * FROM creator_assets WHERE id = ?', [assetId]);
    if (!row) throw httpError(404, 'Asset not found');
    return row;
  }

  async updateAsset(assetId, input = {}) {
    const row = await this.getAssetRow(assetId);
    const name = input.name !== undefined ? String(input.name).slice(0, 160) : row.name;
    const favorite = input.favorite !== undefined ? (input.favorite ? 1 : 0) : row.favorite;
    const rights = input.rightsStatus !== undefined ? String(input.rightsStatus).slice(0, 60) : row.rights_status;
    const provenance = input.provenanceNote !== undefined ? String(input.provenanceNote).slice(0, 500) : row.provenance_note;
    const tags = Array.isArray(input.tags) ? JSON.stringify(input.tags.map(t => String(t).slice(0, 40)).slice(0, 20)) : row.tags_json;
    const now = new Date().toISOString();
    await this.db.executeQuery(
      'UPDATE creator_assets SET name = ?, favorite = ?, rights_status = ?, provenance_note = ?, tags_json = ?, search_text = ?, updated_at = ? WHERE id = ?',
      [name, favorite, rights, provenance, tags, assetSearchText(name, row.original_name, tags), now, assetId]
    );
    return { id: assetId, name, favorite: Boolean(favorite), rightsStatus: rights, provenanceNote: provenance, tags: safeJsonParse(tags, []), updatedAt: now };
  }

  async reuseAssetInProject(assetId, productionId) {
    await this.ensureTables();
    if (!productionId || typeof productionId !== 'string') throw httpError(400, 'Target production ID is required');
    await this.linkAsset(assetId, productionId);
    const row = await this.getAssetRow(assetId);
    return { id: assetId, linkedProductions: JSON.parse(row.linked_productions_json), updatedAt: row.updated_at };
  }

  async linkAsset(assetId, productionId) {
    await this.db.executeQuery(
      `UPDATE creator_assets SET linked_productions_json = json_insert(linked_productions_json, '$[#]', ?), updated_at = ?
       WHERE id = ? AND NOT EXISTS (SELECT 1 FROM json_each(linked_productions_json) WHERE value = ?)`,
      [productionId, new Date().toISOString(), assetId, productionId]
    );
  }

  async deleteAsset(assetId, options = {}) {
    const row = await this.getAssetRow(assetId);
    const linked = safeJsonParse(row.linked_productions_json, []);
    if (linked.length > 0 && !options.forceUnlink) {
      throw httpError(409, `Asset is linked to ${linked.length} active project(s) and cannot be deleted.`, { linkedProductions: linked });
    }
    const fullPath = this.safePath(row.relative_path);
    const deleted = await this.db.executeQuery(
      'DELETE FROM creator_assets WHERE id = ? AND (? = 1 OR json_array_length(linked_productions_json) = 0)',
      [assetId, Number(options.forceUnlink === true)]
    );
    if (!deleted.changes) throw httpError(409, 'Asset changed. Refresh before deleting.');
    if (fs.existsSync(fullPath)) await fsp.unlink(fullPath).catch(() => {});
    return { deleted: true, id: assetId };
  }

  async computeWaveform(assetId, bins = 200) {
    const row = await this.getAssetRow(assetId);
    const fullPath = this.safePath(row.relative_path);
    if (!fs.existsSync(fullPath)) throw httpError(404, 'Audio file is missing on disk');
    const targetBins = Math.max(40, Math.min(480, Math.trunc(Number(bins)) || 200));
    try {
      const { stdout } = await execFileAsync(getFFmpegPath(), [
        '-nostdin', '-v', 'error', '-i', fullPath,
        '-map', '0:a:0', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'
      ], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 25000 });
      const sampleCount = Math.floor(stdout.length / 2);
      if (sampleCount <= 0) return { peaks: [], durationSec: 0, source: 'empty' };
      const peaks = [];
      for (let i = 0; i < targetBins; i += 1) {
        const start = Math.floor(i * sampleCount / targetBins);
        const end = Math.floor((i + 1) * sampleCount / targetBins);
        let max = 0;
        for (let s = start; s < end; s += 1) {
          const val = Math.abs(stdout.readInt16LE(s * 2)) / 32768;
          if (val > max) max = val;
        }
        peaks.push(Math.round(max * 1000) / 1000);
      }
      return { peaks, durationSec: Math.round((sampleCount / 8000) * 1000) / 1000, source: 'decoded_pcm_ffmpeg' };
    } catch (err) {
      return { peaks: [], durationSec: row.duration_sec || 0, source: 'unavailable', reason: 'Audio decode unavailable locally; use browser Web Audio preview.' };
    }
  }

  async listThumbnails(query = {}) {
    await this.ensureTables();
    let rows;
    if (query && Object.prototype.hasOwnProperty.call(query, 'productionId') && query.productionId !== undefined && query.productionId !== '') {
      const normalized = query.productionId === 'local_workspace' || query.productionId === 'null' ? null : String(query.productionId);
      rows = normalized === null
        ? await this.db.getAllRows('SELECT * FROM creator_thumbnail_projects WHERE production_id IS NULL ORDER BY updated_at DESC LIMIT 100')
        : await this.db.getAllRows('SELECT * FROM creator_thumbnail_projects WHERE production_id = ? ORDER BY updated_at DESC LIMIT 100', [normalized]);
    } else {
      rows = await this.db.getAllRows('SELECT * FROM creator_thumbnail_projects ORDER BY updated_at DESC LIMIT 100');
    }
    return rows.map(r => ({
      id: r.id,
      productionId: r.production_id,
      title: r.title,
      preset: r.preset,
      width: r.width,
      height: r.height,
      revision: r.revision,
      state: safeJsonParse(r.state_json, {}),
      exportedAssetId: r.exported_asset_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  async linkThumbnailAssets(layers = [], ownerProductionId = null) {
    const linkKey = ownerProductionId || 'local_workspace';
    const seen = new Set();
    for (const layer of layers) {
      if (layer?.type !== 'image' || !layer.assetId || typeof layer.assetId !== 'string') continue;
      if (seen.has(layer.assetId)) continue;
      seen.add(layer.assetId);
      await this.linkAsset(layer.assetId, linkKey);
    }
  }

  async saveThumbnailProject(input = {}, options = {}) {
    await this.ensureTables();
    const id = input.id && typeof input.id === 'string' ? input.id : makeId('thm');
    const preset = PRESET_DIMS[input.preset] ? input.preset : 'youtube_16_9';
    const dims = PRESET_DIMS[preset];
    const title = String(input.title || 'Untitled thumbnail').slice(0, 160);
    const productionId = input.productionId && input.productionId !== 'local_workspace'
      ? String(input.productionId)
      : null;

    if (input.state !== undefined && (!input.state || typeof input.state !== 'object' || Array.isArray(input.state))) {
      throw httpError(400, 'Thumbnail state must be an object.');
    }
    const rawState = input.state || {};
    const rawLayers = Array.isArray(rawState.layers) ? rawState.layers : [];
    const layers = rawLayers.map(layer => {
      if (!layer || typeof layer !== 'object') return layer;
      if (typeof layer.src === 'string' && /^\s*data:/i.test(layer.src)) {
        throw httpError(400, 'Inline base64 images are not allowed in thumbnail state. Upload the image as a local asset first.', {
          code: 'inline_image_rejected'
        });
      }
      if (layer.type === 'image') {
        const clean = { ...layer };
        if (clean.assetId) {
          clean.assetId = String(clean.assetId);
          clean.src = `/api/studio/assets/${encodeURIComponent(clean.assetId)}/file`;
        } else if (typeof clean.src === 'string' && clean.src.trim()) {
          if (!/^\/api\/studio\/assets\//.test(clean.src.trim())) {
            throw httpError(400, 'Image layers must reference a durable local studio asset.', {
              code: 'invalid_image_reference'
            });
          }
          clean.src = clean.src.trim();
        }
        return clean;
      }
      return { ...layer };
    });

    const normalizedState = {
      ...rawState,
      bgColor: typeof rawState.bgColor === 'string' ? rawState.bgColor : '#13141A',
      layers,
      blank: Boolean(rawState.blank || layers.length === 0)
    };
    const stateJson = JSON.stringify(normalizedState);
    if (stateJson.length > 900000) throw httpError(413, 'Thumbnail project state exceeds size limit');
    const now = new Date().toISOString();

    const hasBaseRev = input.baseRevision !== undefined && input.baseRevision !== null;
    if (hasBaseRev) {
      const parsedRev = Number(input.baseRevision);
      if (!Number.isSafeInteger(parsedRev) || parsedRev < 0) {
        throw httpError(400, 'Invalid thumbnail baseRevision.');
      }
    }

    const existing = await this.db.getRow(
      'SELECT id, production_id, revision, created_at, exported_asset_id FROM creator_thumbnail_projects WHERE id = ?',
      [id]
    );
    if (existing) {
      const existingOwner = existing.production_id || null;
      if (existingOwner !== productionId) {
        throw httpError(
          409,
          'This thumbnail belongs to a different project. Create a copy in the current project before saving.',
          { code: 'ownership_mismatch', ownerProductionId: existingOwner }
        );
      }
      if (options.requireBaseRevision && !hasBaseRev) {
        throw httpError(
          409,
          'Missing thumbnail baseRevision. Reload the thumbnail before saving.',
          { code: 'revision_required', currentRevision: existing.revision }
        );
      }
      const expectedRev = hasBaseRev ? Number(input.baseRevision) : existing.revision;
      if (expectedRev !== existing.revision) {
        throw httpError(
          409,
          `Thumbnail changed in another editor (expected v${expectedRev}, found v${existing.revision}). Keep your local edits, reload latest, or save a copy.`,
          { code: 'revision_conflict', currentRevision: existing.revision }
        );
      }
      const nextRev = existing.revision + 1;
      const result = await this.db.executeQuery(
        `UPDATE creator_thumbnail_projects
         SET title = ?, preset = ?, width = ?, height = ?, revision = ?, state_json = ?, updated_at = ?
         WHERE id = ? AND revision = ? AND COALESCE(production_id, '') = COALESCE(?, '')`,
        [title, preset, dims.width, dims.height, nextRev, stateJson, now, id, expectedRev, productionId]
      );
      if (result.changes !== 1) {
        const latest = await this.db.getRow('SELECT revision, production_id FROM creator_thumbnail_projects WHERE id = ?', [id]);
        throw httpError(
          409,
          'Thumbnail changed in another editor. Keep your local edits, reload latest, or save a copy.',
          { code: 'revision_conflict', currentRevision: latest?.revision ?? null, ownerProductionId: latest?.production_id || null }
        );
      }
      await this.linkThumbnailAssets(layers, productionId);
      return {
        id, productionId, title, preset, width: dims.width, height: dims.height,
        revision: nextRev, state: normalizedState, exportedAssetId: existing.exported_asset_id,
        createdAt: existing.created_at, updatedAt: now
      };
    }

    if (hasBaseRev && Number(input.baseRevision) !== 0) {
      throw httpError(
        409,
        `Thumbnail no longer exists at revision v${input.baseRevision}. Reload or save a new copy.`,
        { code: 'revision_conflict', currentRevision: 0 }
      );
    }
    const inserted = await this.db.executeQuery(
      `INSERT INTO creator_thumbnail_projects
        (id, production_id, title, preset, width, height, revision, state_json, exported_asset_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
      [id, productionId, title, preset, dims.width, dims.height, stateJson, now, now]
    );
    if (inserted.changes !== 1) {
      const latest = await this.db.getRow('SELECT revision, production_id FROM creator_thumbnail_projects WHERE id = ?', [id]);
      throw httpError(
        409,
        'Thumbnail was created or modified in another editor. Reload or save a copy.',
        { code: 'revision_conflict', currentRevision: latest?.revision ?? null, ownerProductionId: latest?.production_id || null }
      );
    }
    await this.linkThumbnailAssets(layers, productionId);
    return {
      id, productionId, title, preset, width: dims.width, height: dims.height,
      revision: 1, state: normalizedState, exportedAssetId: null,
      createdAt: now, updatedAt: now
    };
  }

  async exportThumbnailImage(thumbId, buffer, format = 'png', options = {}) {
    await this.ensureTables();
    const exists = await this.db.getRow('SELECT id, production_id FROM creator_thumbnail_projects WHERE id = ?', [thumbId]);
    if (!exists) throw httpError(404, 'Thumbnail design not found. Save the project before exporting.');
    if (options.productionId !== undefined) {
      const reqOwner = options.productionId && options.productionId !== 'local_workspace' ? String(options.productionId) : null;
      const existingOwner = exists.production_id || null;
      if (existingOwner !== reqOwner) {
        throw httpError(409, 'This thumbnail belongs to a different project. Create a copy before exporting to this project.', {
          code: 'ownership_mismatch',
          ownerProductionId: existingOwner
        });
      }
    }
    const ext = format === 'jpeg' || format === 'jpg' ? 'jpg' : 'png';
    const ownerLink = exists.production_id || 'local_workspace';
    const uploaded = await this.uploadAsset(buffer, {
      kind: 'thumbnail',
      name: `thumbnail_${thumbId}.${ext}`,
      fileName: `thumbnail_${thumbId}.${ext}`,
      productionId: ownerLink,
      rightsStatus: 'creator_created'
    });
    await this.db.executeQuery('UPDATE creator_thumbnail_projects SET exported_asset_id = ?, updated_at = ? WHERE id = ?', [uploaded.id, new Date().toISOString(), thumbId]);
    return uploaded;
  }

  async getSubtitles(productionId) {
    await this.ensureTables();
    const row = await this.db.getRow('SELECT * FROM creator_subtitle_docs WHERE production_id = ?', [productionId]);
    if (!row) return { productionId, revision: 0, language: 'en', cues: [], style: { fontSize: 28, textColor: '#FFFFFF', backgroundColor: '#000000', outline: true, position: 'bottom', align: 'center' }, timingSource: 'estimated', issues: [] };
    const cues = safeJsonParse(row.cues_json, []);
    return {
      id: row.id,
      productionId: row.production_id,
      language: row.language,
      revision: row.revision,
      cues,
      style: safeJsonParse(row.style_json, {}),
      timingSource: row.timing_source,
      issues: validateCues(cues),
      updatedAt: row.updated_at
    };
  }

  async saveSubtitles(productionId, input = {}) {
    await this.ensureTables();
    const importing = Object.hasOwn(input, 'rawText');
    if (importing ? typeof input.rawText !== 'string' : !Array.isArray(input.cues)) {
      throw httpError(400, 'Provide subtitle text or an explicit cues array.');
    }
    const cuesInput = importing ? parseSubtitles(input.rawText, { strict: true }) : input.cues;
    if (importing && !cuesInput.length) throw httpError(400, 'No readable subtitle cues. The saved transcript was preserved.');
    if (cuesInput.length > 5000) throw httpError(413, 'Subtitles support at most 5,000 cues.');
    assertExportableCues(cuesInput, { checkText: false });
    const ids = new Set();
    for (const cue of cuesInput) {
      if (!cue.id) continue;
      if (typeof cue.id !== 'string' || ids.has(cue.id)) throw httpError(400, 'Cue IDs must be unique strings.');
      ids.add(cue.id);
    }
    const cues = cuesInput.map(c => ({
      id: c.id || makeId('cue'),
      start: parseNumericTime(c.start),
      end: parseNumericTime(c.end),
      text: String(c.text || '').normalize('NFC')
    }));
    const style = input.style && typeof input.style === 'object' ? {
      fontSize: Math.max(12, Math.min(72, Number(input.style.fontSize) || 28)),
      textColor: /^#[0-9a-fA-F]{6}$/.test(input.style.textColor || '') ? input.style.textColor : '#FFFFFF',
      backgroundColor: /^#[0-9a-fA-F]{6}$/.test(input.style.backgroundColor || '') ? input.style.backgroundColor : '#000000',
      outline: Boolean(input.style.outline),
      position: ['top', 'middle', 'bottom'].includes(input.style.position) ? input.style.position : 'bottom',
      align: ['start', 'center', 'end'].includes(input.style.align) ? input.style.align : 'center'
    } : {};
    const existing = await this.db.getRow('SELECT id, revision FROM creator_subtitle_docs WHERE production_id = ?', [productionId]);
    const baseRevision = input.baseRevision ?? (existing?.revision || 0);
    if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) throw httpError(400, 'Invalid subtitle revision.');
    if (baseRevision !== (existing?.revision || 0)) {
      throw httpError(409, 'Subtitles changed in another editor. Copy your edits before reloading.');
    }
    const nextRev = (existing?.revision || 0) + 1;
    const timingSource = ['measured', 'estimated'].includes(input.timingSource) ? input.timingSource : 'estimated';
    const language = String(input.language || 'en').slice(0, 24);
    const now = new Date().toISOString();
    let saved;
    if (existing) {
      saved = await this.db.executeQuery(
        'UPDATE creator_subtitle_docs SET language = ?, revision = ?, cues_json = ?, style_json = ?, timing_source = ?, updated_at = ? WHERE production_id = ? AND revision = ?',
        [language, nextRev, JSON.stringify(cues), JSON.stringify(style), timingSource, now, productionId, baseRevision]
      );
    } else {
      saved = await this.db.executeQuery(
        'INSERT INTO creator_subtitle_docs (id, production_id, language, revision, cues_json, style_json, timing_source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(production_id) DO NOTHING',
        [makeId('sub'), productionId, language, nextRev, JSON.stringify(cues), JSON.stringify(style), timingSource, now]
      );
    }
    if (saved.changes !== 1) {
      throw httpError(409, 'Subtitles changed in another editor. Copy your edits before reloading.');
    }
    return { productionId, language, revision: nextRev, cues, style, timingSource, issues: validateCues(cues), updatedAt: now };
  }

  exportFileStatus(row) {
    try {
      const stat = fs.statSync(this.safePath(row.relative_path, this.exportsDir));
      return stat.isFile() && stat.size > 0 && stat.size === row.size_bytes ? 'available' : 'damaged';
    } catch { return 'missing'; }
  }

  async listExports(limit = 50) {
    await this.ensureTables();
    const rows = await this.db.getAllRows('SELECT * FROM creator_exports ORDER BY created_at DESC LIMIT ?', [Math.max(1, Math.min(200, Math.trunc(Number(limit)) || 50))]);
    return rows.map(r => {
      const status = this.exportFileStatus(r);
      const available = status === 'available';
      return {
        id: r.id,
        productionId: r.production_id,
        exportKind: r.export_kind,
        preset: r.preset,
        fileName: r.file_name,
        sizeBytes: r.size_bytes,
        width: r.width,
        height: r.height,
        durationSec: r.duration_sec,
        sha256: r.sha256,
        status: available ? r.status : status,
        verification: available ? safeJsonParse(r.verification_json, {}) : { verified: false, reason: status },
        errorMessage: r.error_message,
        downloadUrl: available ? `/api/studio/exports/${encodeURIComponent(r.id)}/download` : null,
        createdAt: r.created_at
      };
    });
  }

  async createExport(input = {}) {
    await this.ensureTables();
    const kind = String(input.exportKind || '').toLowerCase();
    const productionId = input.productionId ? String(input.productionId) : null;
    const preset = String(input.preset || 'standard').slice(0, 40);
    const id = makeId('exp');
    let contentBuf = null;
    let fileName = '';
    let verification = { verified: false, method: 'byte_check' };
    let width = null, height = null, durationSec = null;

    if (kind === 'script_txt') {
      const scripts = productionId ? await this.getScripts(productionId) : { revisions: [] };
      const body = input.body !== undefined ? String(input.body) : (scripts.revisions[0]?.body || scripts.legacySeed?.body || '');
      if (!body.trim()) throw httpError(400, 'No script text available to export');
      contentBuf = Buffer.from(body, 'utf8');
      fileName = `${sanitizeFileName(productionId || 'script')}.txt`;
      verification = { verified: contentBuf.length > 0, method: 'utf8_text', chars: [...body].length, words: countWords(body) };
    } else if (kind === 'subtitles_srt' || kind === 'subtitles_vtt') {
      const subDoc = productionId ? await this.getSubtitles(productionId) : { cues: [], style: {} };
      const cues = Array.isArray(input.cues) ? input.cues : subDoc.cues;
      if (!cues.length) throw httpError(400, 'No subtitle cues available to export');
      const formatted = kind === 'subtitles_srt' ? formatSRT(cues) : formatVTT(cues, input.style || subDoc.style);
      const cueIssues = validateCues(cues);
      const warningCount = cueIssues.filter(i => i.severity === 'warning').length;
      contentBuf = Buffer.from(formatted, 'utf8');
      fileName = `${sanitizeFileName(productionId || 'subtitles')}.${kind === 'subtitles_srt' ? 'srt' : 'vtt'}`;
      verification = {
        verified: contentBuf.length > 0,
        method: 'subtitle_formatter',
        cueCount: cues.length,
        errors: 0,
        warnings: warningCount,
        issues: cueIssues.length,
        styleEmbedded: kind === 'subtitles_vtt'
      };
    } else if (kind === 'storyboard_json') {
      let scenes;
      if (productionId) {
        try {
          scenes = await this.db.getAllRows('SELECT * FROM production_scenes WHERE production_id = ? ORDER BY position ASC', [productionId]);
        } catch (err) {
          throw httpError(500, 'Failed to load storyboard scenes from database.', { code: 'scenes_lookup_failed', cause: err.message });
        }
      } else {
        scenes = Array.isArray(input.scenes) ? input.scenes : [];
      }
      if (!Array.isArray(scenes) || scenes.length === 0) {
        throw httpError(400, 'No scenes available to export storyboard JSON.', { code: 'empty_storyboard' });
      }
      const payload = JSON.stringify({ exportedAt: new Date().toISOString(), productionId, preset, scenes }, null, 2);
      contentBuf = Buffer.from(payload, 'utf8');
      const parsed = JSON.parse(contentBuf.toString('utf8'));
      const verified = Array.isArray(parsed.scenes) && parsed.scenes.length === scenes.length && parsed.scenes.length > 0;
      fileName = `${sanitizeFileName(productionId || 'storyboard')}.json`;
      verification = { verified, method: 'json_parse_check', sceneCount: scenes.length };
    } else if (kind === 'shotlist_tsv') {
      let scenes;
      if (productionId) {
        try {
          scenes = await this.db.getAllRows('SELECT * FROM production_scenes WHERE production_id = ? ORDER BY position ASC', [productionId]);
        } catch (err) {
          throw httpError(500, 'Failed to load shot list scenes from database.', { code: 'scenes_lookup_failed', cause: err.message });
        }
      } else {
        scenes = Array.isArray(input.scenes) ? input.scenes : [];
      }
      if (!Array.isArray(scenes) || scenes.length === 0) {
        throw httpError(400, 'No scenes available to export shot list TSV.', { code: 'empty_shotlist' });
      }
      const tsv = formatShotListTSV(scenes.map(sc => ({ ...sc, spokenText: sc.script_text || sc.spokenText })));
      const lines = tsv.trimEnd().split('\n');
      contentBuf = Buffer.from(tsv, 'utf8');
      fileName = `${sanitizeFileName(productionId || 'shotlist')}.tsv`;
      verification = { verified: lines.length === scenes.length + 1 && scenes.length > 0, method: 'tsv_check', rowCount: scenes.length };
    } else if (kind === 'metadata_json') {
      let prod = null;
      if (productionId) {
        try {
          prod = await this.db.getRow(
            `SELECT p.id, COALESCE(s.title, st.topic, p.id) AS title, COALESCE(st.topic, '') AS topic, p.status, p.created_at
             FROM productions p
             LEFT JOIN scripts s ON s.id = p.script_id
             LEFT JOIN content_strategies st ON st.id = p.strategy_id
             WHERE p.id = ?`,
            [productionId]
          );
        } catch (err) {
          throw httpError(500, 'Failed to load production metadata from database.', { code: 'metadata_lookup_failed', cause: err.message });
        }
      }
      const explicitMeta = input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata) && Object.keys(input.metadata).length > 0
        ? input.metadata
        : null;
      if (!prod && !explicitMeta) {
        if (productionId) {
          throw httpError(404, `Production record "${productionId}" was not found for metadata export.`, { code: 'production_not_found' });
        }
        throw httpError(400, 'No production record or valid metadata object provided for export.', { code: 'metadata_missing' });
      }
      const meta = { exportedAt: new Date().toISOString(), preset, production: prod || explicitMeta };
      contentBuf = Buffer.from(JSON.stringify(meta, null, 2), 'utf8');
      const parsed = JSON.parse(contentBuf.toString('utf8'));
      const verified = Boolean(parsed.production && typeof parsed.production === 'object' && Object.keys(parsed.production).length > 0);
      fileName = `${sanitizeFileName(productionId || 'metadata')}_meta.json`;
      verification = { verified, method: 'json_parse_check', source: prod ? 'production_record' : 'explicit_metadata' };
    } else if (kind === 'asset_copy') {
      const row = await this.getAssetRow(input.assetId);
      const src = this.safePath(row.relative_path);
      if (!fs.existsSync(src)) throw httpError(404, 'Source asset file is missing');
      contentBuf = await fsp.readFile(src);
      fileName = sanitizeFileName(row.original_name || row.name);
      const probe = await this.probeMediaFile(src);
      width = probe.width;
      height = probe.height;
      durationSec = probe.durationSec;
      verification = probe;
    } else {
      throw httpError(400, `Unsupported export kind: ${kind}`);
    }

    const relPath = `${id}_${fileName}`;
    const fullPath = this.safePath(relPath, this.exportsDir);
    await fsp.writeFile(fullPath, contentBuf);
    const stat = await fsp.stat(fullPath);
    if (stat.size <= 0) throw httpError(500, 'Export produced an empty file');
    const hash = sha256Buffer(contentBuf);
    const now = new Date().toISOString();
    await this.db.executeQuery(
      `INSERT INTO creator_exports
        (id, production_id, export_kind, preset, file_name, relative_path, size_bytes, width, height, duration_sec, sha256, status, verification_json, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, NULL, ?)`,
      [id, productionId, kind, preset, fileName, relPath, stat.size, width, height, durationSec, hash, JSON.stringify(verification), now]
    );
    return {
      id, productionId, exportKind: kind, preset, fileName,
      sizeBytes: stat.size, width, height, durationSec, sha256: hash,
      status: 'completed', verification,
      downloadUrl: `/api/studio/exports/${encodeURIComponent(id)}/download`,
      createdAt: now
    };
  }

  async getExportRow(exportId) {
    await this.ensureTables();
    const row = await this.db.getRow('SELECT * FROM creator_exports WHERE id = ?', [exportId]);
    if (!row) throw httpError(404, 'Export record not found');
    return row;
  }

  async getDraft(scope) {
    await this.ensureTables();
    const row = await this.db.getRow('SELECT * FROM creator_autosave_drafts WHERE scope = ?', [draftScope(scope)]);
    if (!row) return null;
    return {
      scope: row.scope,
      productionId: row.production_id,
      revision: row.revision,
      baseRevision: row.base_revision,
      payload: safeJsonParse(row.payload_json, {}),
      updatedAt: row.updated_at
    };
  }

  async saveDraft(scope, input = {}) {
    await this.ensureTables();
    const safeScope = draftScope(scope);
    const payloadJson = JSON.stringify(input.payload || {});
    if (payloadJson.length > 600000) throw httpError(413, 'Draft exceeds 600 KB limit');
    const existing = await this.db.getRow('SELECT revision FROM creator_autosave_drafts WHERE scope = ?', [safeScope]);
    const currentRev = existing?.revision || 0;
    if (input.expectedRevision !== undefined && input.expectedRevision !== null && Number(input.expectedRevision) !== currentRev) {
      throw httpError(409, 'A newer draft exists in another tab or session.', { currentRevision: currentRev });
    }
    const nextRev = currentRev + 1;
    const now = new Date().toISOString();
    const saved = existing
      ? await this.db.executeQuery(
        'UPDATE creator_autosave_drafts SET production_id = ?, revision = ?, base_revision = ?, payload_json = ?, updated_at = ? WHERE scope = ? AND revision = ?',
        [input.productionId || null, nextRev, input.baseRevision ?? null, payloadJson, now, safeScope, currentRev])
      : await this.db.executeQuery(
        'INSERT INTO creator_autosave_drafts (scope, production_id, revision, base_revision, payload_json, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(scope) DO NOTHING',
        [safeScope, input.productionId || null, nextRev, input.baseRevision ?? null, payloadJson, now]);
    if (!saved.changes) {
      const latest = await this.getDraft(safeScope);
      throw httpError(409, 'A newer draft exists in another tab or session.', { currentRevision: latest?.revision || 0 });
    }
    // Prune oldest drafts beyond 100 entries for bounded retention
    await this.db.executeQuery(
      'DELETE FROM creator_autosave_drafts WHERE scope NOT IN (SELECT scope FROM creator_autosave_drafts ORDER BY updated_at DESC LIMIT 100)'
    ).catch(() => {});
    return { scope: safeScope, revision: nextRev, updatedAt: now };
  }

  async deleteDraft(scope) {
    await this.ensureTables();
    await this.db.executeQuery('DELETE FROM creator_autosave_drafts WHERE scope = ?', [draftScope(scope)]);
    return { deleted: true };
  }
}

module.exports = {
  CreatorStudioService,
  countWords,
  estimateDurationSec,
  detectBinaryMime,
  parseTimestamp,
  formatTimestamp,
  parseSubtitles,
  validateCues,
  formatSRT,
  formatVTT,
  formatShotListTSV,
  PRESET_DIMS
};
