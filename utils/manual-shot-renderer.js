const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { getMediaDuration, getDecodedAudioDuration, runFFmpeg } = require('./ffmpeg');
const { VISUAL_CHECKS } = require('./visual-proof-plan');

const FPS = 30;
const EPSILON = 0.001;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const fingerprint = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);

function renderBlocked(blockers) {
  return Object.assign(new Error(`Manual Flow render blocked: ${blockers.join('; ')}`), {
    status: 409, code: 'MANUAL_SHOT_RENDER_BLOCKED', blockers, details: { blockers }
  });
}

async function fileHash(filename) {
  const digest = crypto.createHash('sha256');
  for await (const chunk of createReadStream(filename)) digest.update(chunk);
  return digest.digest('hex');
}

function approvedPauseHold(shot, adjacent, direction = 'previous') {
  const boundDirection = direction === 'next'
    ? shot?.holdNext === true && shot.holdPrevious !== true
    : direction === 'previous' && shot?.holdPrevious === true && shot.holdNext !== true;
  return shot?.requiresNewImage === false && shot.isPause === true && boundDirection
    && typeof shot.holdReason === 'string' && shot.holdReason.trim().length > 0
    && typeof adjacent?.asset?.sha256 === 'string' && adjacent.asset.sha256 === shot.asset?.sha256;
}

/** Validates the complete ordered timeline; the technical batch size is not an image quota. */
function validateTimeline(shots, narration = {}) {
  const blockers = [], timeline = [], seenIds = new Set(), seenImages = new Set();
  const duration = narration.duration;
  if (!Array.isArray(shots) || !shots.length) blockers.push('No image shots have been planned');
  if (!finite(duration) || duration <= 0) blockers.push('Measure the real narration duration first');
  if (narration.timingBasis !== 'verified_alignment' || narration.alignmentVerified !== true) {
    blockers.push('Verified narration alignment is required; estimated text or duration-only timings cannot authorize a final render');
  }
  const totalFrames = finite(duration) && duration > 0 ? Math.ceil(duration * FPS - 1e-7) : 0;
  if (!Number.isSafeInteger(totalFrames) || totalFrames < 1) blockers.push('Narration duration cannot be represented safely at the output frame rate');
  let end = 0, frameCursor = 0;
  for (const [index, shot] of (Array.isArray(shots) ? shots : []).entries()) {
    const label = `Shot ${index + 1}${shot?.id ? ` (${shot.id})` : ''}`;
    if (!shot || typeof shot !== 'object') { blockers.push(`${label}: invalid image requirement`); continue; }
    if (typeof shot.id !== 'string' || !shot.id || seenIds.has(shot.id)) blockers.push(`${label}: a unique stable shot ID is required`);
    seenIds.add(shot.id);
    if (typeof shot.parentSceneId !== 'string' || !shot.parentSceneId) blockers.push(`${label}: parent scene identity is missing`);
    if (shot.position !== index) blockers.push(`${label}: stored shot order does not match the requested timeline`);
    const start = shot.narrationStart, stop = shot.narrationEnd;
    if (!finite(start) || !finite(stop) || start < 0 || stop <= start) blockers.push(`${label}: invalid narration boundaries`);
    else {
      if (Math.abs(start - end) > EPSILON) blockers.push(`${label}: narration coverage has ${start > end ? 'a gap' : 'an overlap'} at ${end.toFixed(3)}s`);
      if (!finite(shot.duration) || Math.abs(shot.duration - (stop - start)) > EPSILON) blockers.push(`${label}: rendering duration differs from its narration coverage`);
      const endFrame = index === shots.length - 1 ? totalFrames : Math.round(stop * FPS);
      const frames = endFrame - frameCursor;
      if (!Number.isSafeInteger(frames) || frames < 1) blockers.push(`${label}: image moment is shorter than one output frame; revise its boundary explicitly`);
      timeline.push({ shotId: shot.id, parentSceneId: shot.parentSceneId, position: index,
        narrationStart: start, narrationEnd: stop, duration: stop - start,
        startFrame: frameCursor, endFrame, frameCount: frames, renderedDuration: frames / FPS });
      frameCursor = endFrame;
      end = stop;
    }
    if (shot.timingConfidence !== 'verified') blockers.push(`${label}: narration boundary is estimated or uncertain`);
    const asset = shot.asset, approval = shot.approval;
    if (!asset || typeof asset.path !== 'string' || !asset.path || !fingerprint(asset.sha256)) blockers.push(`${label}: exact imported image is missing`);
    if (approval?.status !== 'approved' || approval.confirmed !== true || !VISUAL_CHECKS.every(key => approval.checks?.[key] === true)) blockers.push(`${label}: all personal image-review checks must be approved`);
    if (!asset || approval?.assetSha256 !== asset.sha256) blockers.push(`${label}: approval does not bind this exact imported image`);
    if (approval?.promptSha256 !== undefined && approval.promptSha256 !== sha(String(shot.prompt || ''))) blockers.push(`${label}: prompt changed after image approval`);
    if (approval?.shotRevision !== undefined && approval.shotRevision !== shot.revision) blockers.push(`${label}: shot changed after image approval`);
    const pauseHold = shot.isPause === true || shot.requiresNewImage === false || shot.holdPrevious === true || shot.holdNext === true;
    if (pauseHold && !approvedPauseHold(shot, shots[index - 1]) && !approvedPauseHold(shot, shots[index + 1], 'next')) blockers.push(`${label}: pause hold no longer binds its exact approved adjacent image`);
    if (asset?.sha256) {
      const adjacentHold = approvedPauseHold(shot, shots[index - 1]) || approvedPauseHold(shots[index - 1], shot, 'next');
      if (seenImages.has(asset.sha256) && !adjacentHold) blockers.push(`${label}: repeated artwork needs a reviewed meaningful pause hold; missing shots cannot use fallback art`);
      seenImages.add(asset.sha256);
    }
  }
  if (finite(duration) && Math.abs(end - duration) > EPSILON) blockers.push(`Shot timeline ends at ${end.toFixed(3)}s but narration lasts ${duration.toFixed(3)}s`);
  return { ok: blockers.length === 0, valid: blockers.length === 0, blockers, duration, totalFrames, fps: FPS, timeline };
}

class ManualShotRenderer {
  constructor(videoGenerator, options = {}) {
    this.videoGenerator = videoGenerator;
    this.dataRoot = options.dataRoot || path.join(__dirname, '..', 'data');
    this.getMediaDuration = options.getMediaDuration || getMediaDuration;
    this.getDecodedAudioDuration = options.getDecodedAudioDuration || getDecodedAudioDuration;
    this.runFFmpeg = options.runFFmpeg || runFFmpeg;
    // A per-process input bound prevents command-line/filter-graph exhaustion, without limiting the project.
    this.chunkSize = Number.isSafeInteger(options.chunkSize) && options.chunkSize > 0 ? Math.min(options.chunkSize, 32) : 12;
  }

  validateTimeline(shots, narration) { return validateTimeline(shots, narration); }

  async inspectInputs(shots, narration) {
    const blockers = [];
    if (narration.rightsConfirmed !== true || typeof narration.path !== 'string' || !fingerprint(narration.sha256)) blockers.push('Original, rights-confirmed imported narration bytes are required');
    else {
      try {
        if (await fileHash(narration.path) !== narration.sha256) blockers.push('Narration bytes changed after their timing review');
        const pcmClock = narration.durationMeasurement?.method === 'decoded_pcm_sample_count';
        const decoded = pcmClock ? await this.getDecodedAudioDuration(narration.path) : null;
        const measured = decoded ? decoded.decodedDuration : await this.getMediaDuration(narration.path);
        if (pcmClock && (narration.durationMeasurement.sampleRate !== decoded.sampleRate ||
          narration.durationMeasurement.sampleCount !== undefined && narration.durationMeasurement.sampleCount !== decoded.sampleCount ||
          Math.abs(narration.durationMeasurement.decodedDuration - narration.duration) > 1 / decoded.sampleRate)) blockers.push('Stored decoded narration sample clock changed after alignment');
        if (!finite(measured) || measured <= 0 || Math.abs(measured - narration.duration) > 0.03) blockers.push('Stored narration duration differs from the actual measured audio');
        await this.runFFmpeg(['-v', 'error', '-xerror', '-i', narration.path, '-map', '0:a:0', '-vn', '-f', 'null', '-']);
      } catch (_error) { blockers.push('Narration file is missing or cannot be decoded as real audio'); }
    }
    for (const shot of shots) {
      try {
        if (await fileHash(shot.asset.path) !== shot.asset.sha256) { blockers.push(`${shot.id}: approved image bytes changed`); continue; }
        const image = sharp(shot.asset.path, { limitInputPixels: 40000000 });
        const info = await image.metadata();
        if (!info.width || !info.height || info.width < 1280 || info.height < 720 || Math.abs(info.width / info.height - 16 / 9) > 0.025) blockers.push(`${shot.id}: approved image must retain usable full-frame 16:9 dimensions`);
        if ((shot.asset.width !== undefined && shot.asset.width !== info.width) || (shot.asset.height !== undefined && shot.asset.height !== info.height)) blockers.push(`${shot.id}: imported image dimensions changed`);
        await image.resize({ width: 32 }).raw().toBuffer();
      } catch (_error) { blockers.push(`${shot.id}: approved image is missing or cannot be decoded`); }
    }
    if (blockers.length) throw renderBlocked(blockers);
  }

  async render({ productionId, shots, narration }) {
    if (typeof productionId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(productionId)) throw renderBlocked(['A stable production identity is required']);
    const plan = validateTimeline(shots, narration);
    if (!plan.ok) throw renderBlocked(plan.blockers);
    if (typeof this.videoGenerator?.renderMediaTimeline !== 'function') throw renderBlocked(['The existing local timeline renderer is unavailable']);
    await this.inspectInputs(shots, narration);
    const directory = path.join(this.dataRoot, 'videos', 'manual-flow', productionId, crypto.randomUUID());
    await fs.mkdir(directory, { recursive: true });
    const output = path.join(directory, 'review.mp4'), visual = path.join(directory, 'visual.mp4'), concat = path.join(directory, 'chunks.ffconcat');
    const chunks = [];
    try {
      for (let offset = 0; offset < shots.length; offset += this.chunkSize) {
        const selected = shots.slice(offset, offset + this.chunkSize);
        const chunk = path.join(directory, `chunk_${chunks.length}.mp4`);
        chunks.push(chunk);
        await this.videoGenerator.renderMediaTimeline(selected.map((shot, index) => ({
          type: 'image', path: shot.asset.path, duration: plan.timeline[offset + index].renderedDuration,
          frameCount: plan.timeline[offset + index].frameCount,
          motion: ['slow_push_in', 'slow_pull_out'].includes(shot.motion) ? shot.motion : 'none'
        })), chunk);
      }
      const quote = filename => filename.replace(/\\/g, '/').replace(/'/g, "'\\''");
      await fs.writeFile(concat, chunks.map(filename => `file '${quote(filename)}'`).join('\n') + '\n');
      await this.runFFmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', concat, '-c:v', 'copy', '-an', visual]);
      // The visual track already covers every real narration sample. Never use -shortest to hide an early visual cut.
      await this.runFFmpeg(['-y', '-i', visual, '-i', narration.path, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', output]);
      await this.runFFmpeg(['-v', 'error', '-xerror', '-i', output, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-']);
      const duration = await this.getMediaDuration(output);
      const { stderr } = await this.runFFmpeg(['-i', output, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
      const video = stderr.match(/Video:.*?\b(\d{3,5})x(\d{3,5})\b[^\n]*?([\d.]+) fps/), peak = stderr.match(/max_volume:\s*([\d.-]+) dB/);
      if (!video || Number(video[1]) !== 1920 || Number(video[2]) !== 1080 || Number(video[3]) !== FPS || Math.abs(duration - narration.duration) > 0.15) throw renderBlocked(['Decoded output failed resolution, frame-rate or narration-coverage checks']);
      const frames = [];
      for (const fraction of [0.1, 0.5, 0.9]) {
        const seconds = Math.min(narration.duration - 0.001, narration.duration * fraction), framePath = path.join(directory, `review_${fraction}.jpg`);
        await this.runFFmpeg(['-y', '-ss', seconds.toFixed(4), '-i', output, '-frames:v', '1', '-update', '1', framePath]);
        frames.push({ seconds, path: framePath, source: 'decoded_render_sample' });
      }
      // Recheck source identity before returning an authoritative result to the production's compare-and-set write.
      if (await fileHash(narration.path) !== narration.sha256) throw renderBlocked(['Narration changed while rendering; keep the previous approved associations']);
      for (const shot of shots) if (await fileHash(shot.asset.path) !== shot.asset.sha256) throw renderBlocked([`${shot.id}: artwork changed while rendering`]);
      const stats = await fs.stat(output), renderSha256 = await fileHash(output);
      return { path: output, fileSize: stats.size, duration, shotCount: shots.length, renderSha256,
        narrationSha256: narration.sha256, timeline: plan.timeline, totalFrames: plan.totalFrames,
        technicalQC: { decode: true, audioPresent: true, width: 1920, height: 1080, fps: FPS, duration,
          peakDb: peak ? Number(peak[1]) : null, clippingRisk: !peak || Number(peak[1]) >= -0.1,
          frames, technicalOnly: narration.technicalOnly === true, manualReview: null,
          reviewRequired: 'Creator must watch and listen to the actual video; successful decoding does not establish creative quality.' } };
    } catch (error) {
      await fs.unlink(output).catch(() => {});
      throw error;
    } finally {
      for (const filename of [...chunks, concat, visual]) await fs.unlink(filename).catch(() => {});
    }
  }
}

module.exports = { ManualShotRenderer, validateTimeline, approvedPauseHold, fileHash };
