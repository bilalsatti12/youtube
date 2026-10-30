const fs = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const { Logger } = require('./logger');

class OperatorService {
  constructor(db, options = {}) {
    this.db = db;
    this.dataRoot = options.dataRoot || path.resolve(__dirname, '../data');
    this.manualProofService = options.manualProofService;
    this.logger = new Logger('OperatorService');
  }

  async runQualityChecks(production, profile = {}) {
    const title = String(production.seo?.title || production.script?.title || '').trim();
    const description = String(production.seo?.description || '').trim();
    const tags = Array.isArray(production.seo?.tags) ? production.seo.tags : [];
    const script = String(production.script?.fullScript || '').trim();
    const finalVideo = production.assets?.finalVideo;
    const thumbnail = production.assets?.thumbnail;
    const bannedTopics = Array.isArray(profile.bannedTopics) ? profile.bannedTopics : [];
    const combinedText = `${title}\n${description}\n${script}`.toLowerCase();

    const checks = [
      this.check('title', title.length > 0 && title.length <= 100,
        title ? `Title is ${title.length}/100 characters` : 'A title is required'),
      this.check('description', description.length >= 50,
        description.length >= 50 ? 'Description is detailed enough' : 'Description should be at least 50 characters'),
      this.check('tags', tags.length >= 3,
        tags.length >= 3 ? `${tags.length} tags provided` : 'Add at least 3 relevant tags', false),
      this.check('script', script.length >= 200,
        script.length >= 200 ? 'Script content is present' : 'Script is missing or unusually short'),
      this.check('thumbnail', Boolean(thumbnail?.path && !thumbnail?.simulated),
        thumbnail?.simulated
          ? 'Thumbnail is a placeholder; no image was generated'
          : thumbnail?.path ? 'Thumbnail asset is present' : 'Thumbnail asset is missing', false),
      this.check('video', Boolean(finalVideo?.path && !finalVideo?.simulated),
        finalVideo?.simulated
          ? 'Only a simulated video was produced'
          : finalVideo?.path ? 'Final MP4 asset is present' : 'Final MP4 is missing')
    ];

    const topic = String(production.strategy?.topic || '').trim();
    if (topic) {
      const duplicates = await this.db.getRow(
        `SELECT COUNT(*) AS count FROM content_strategies
         WHERE lower(trim(topic)) = lower(trim(?))
         AND created_at >= datetime('now', '-90 days')`,
        [topic]
      );
      const unique = Number(duplicates?.count || 0) <= 1;
      checks.push(this.check('duplicate_topic', unique,
        unique
          ? 'No duplicate topic detected in the last 90 days'
          : 'This exact topic was already generated recently', false));
    }

    if (finalVideo?.path && !finalVideo?.simulated) {
      checks.push(this.check('video_file', await this.fileExists(finalVideo.path),
        'Final video file exists on disk'));
    }

    const audio = production.assets?.audio || {};
    const manualFlow = production.assets?.manualFlow;
    const manualRoute = manualFlow?.version === 1 && manualFlow.prepared === true;
    const intentionalSilence = audio.intentionalSilence === true &&
      String(audio.silenceReason || '').trim().length >= 10 &&
      Boolean(audio.silenceConfirmedAt);
    const productionAudioReady = !audio.simulated && await this.fileExists(audio.path);
    const scenes = production.scenes || [];
    let sceneAudioReady = false;
    if (scenes.length && !manualRoute) {
      const flowpilotUnapproved = scenes.filter(scene=>scene.flowMetadata?.flowpilot && (!scene.flowMetadata.sceneApproved || !scene.flowMetadata.visualQC));
      if(flowpilotUnapproved.length) checks.push(this.check('flowpilot_artwork',false,`${flowpilotUnapproved.length} FlowPilot scene(s) require creator visual approval`));
      const readiness = [];
      for (const scene of scenes) {
        readiness.push(scene.narrationStatus === 'intentional_silence' || (
          scene.narrationStatus === 'current' && await this.fileExists(scene.audioPath)
        ));
      }
      sceneAudioReady = readiness.every(Boolean);
    }
    const narrationReady = manualRoute
      ? manualFlow.narration?.rightsConfirmed === true && manualFlow.narration?.alignmentVerified === true && await this.fileExists(manualFlow.narration?.path)
      : intentionalSilence || productionAudioReady || sceneAudioReady;
    checks.push(this.check('narration', narrationReady,
      manualRoute
        ? narrationReady ? 'Imported narration has reviewed real alignment; exact source identity is checked with the manual output' : 'Import rights-confirmed real narration and verify its alignment before final approval'
        : intentionalSilence
        ? `Intentional silence confirmed: ${audio.silenceReason}`
        : narrationReady
          ? `Narration is ready${audio.provider ? ` via ${audio.provider}` : ''}`
          : audio.intentionalSilence
            ? 'Intentional silence requires an operator confirmation and reason of at least 10 characters'
            : 'Narration is missing or unusable; regenerate it before approval'));

    const matchedBannedTopics = bannedTopics.filter(topic =>
      topic && combinedText.includes(String(topic).toLowerCase())
    );
    checks.push(this.check('brand_policy', matchedBannedTopics.length === 0,
      matchedBannedTopics.length
        ? `Content matches blocked terms: ${matchedBannedTopics.join(', ')}`
        : 'No blocked brand topics detected'));

    const provenance = production.provenance || {};
    const provenancePassed = ['verified', 'not_required'].includes(provenance.status || 'not_required');
    const unresolved = Number(provenance.summary?.unresolvedClaims || 0);
    checks.push(this.check('provenance', provenancePassed,
      provenance.status === 'verified'
        ? `${provenance.summary?.resolvedClaims || 0} factual claims resolved against reviewed evidence`
        : provenance.status === 'not_required'
          ? 'No externally verifiable factual claims were declared'
          : `${unresolved} factual claim${unresolved === 1 ? '' : 's'} still require evidence review`));

    const discoverability = production.discoverability;
    if (discoverability) {
      const actionable = (discoverability.findings || []).filter(finding =>
        ['CRITICAL', 'HIGH'].includes(finding.severity) && finding.reviewStatus !== 'dismissed'
      );
      const available = discoverability.status !== 'unavailable';
      checks.push(this.check(
        'discoverability',
        available && actionable.length === 0,
        !available
          ? `DarkzSEO advisory audit is unavailable${discoverability.error ? `: ${discoverability.error}` : ''}`
          : actionable.length
            ? `${actionable.length} high-priority discoverability finding${actionable.length === 1 ? '' : 's'} await remediation or dismissal`
            : `${discoverability.findings?.length || 0} discoverability finding${discoverability.findings?.length === 1 ? '' : 's'} recorded; no unresolved high-priority findings`,
        false
      ));
    }

    if (scenes.length && !manualRoute) {
      const invalidScenes = scenes.filter(scene =>
        !scene.assetPath || ['missing_asset', 'failed', 'generating', 'needs_rebuild', 'visual_stale'].includes(scene.status) ||
        !['current', 'intentional_silence'].includes(scene.narrationStatus)
      );
      const unlicensedUploads = scenes.filter(scene => scene.assetOrigin === 'uploaded' && !scene.rightsConfirmed);
      checks.push(this.check('scene_integrity', invalidScenes.length === 0,
        invalidScenes.length === 0
          ? `${scenes.length} scene${scenes.length === 1 ? '' : 's'} are rebuilt and current`
          : `${invalidScenes.length} scene${invalidScenes.length === 1 ? '' : 's'} still require repair or rebuild`));
      checks.push(this.check('scene_rights', unlicensedUploads.length === 0,
        unlicensedUploads.length === 0
          ? 'Replacement scene assets have rights confirmation'
          : `${unlicensedUploads.length} uploaded scene asset${unlicensedUploads.length === 1 ? '' : 's'} lack rights confirmation`));
    }

    if (manualRoute) {
      const blockers = await this.manualFlowBlockers(production);
      checks.push(this.check('manual_flow_output', blockers.length === 0,
        blockers.length ? blockers.join('; ') : 'Exact approved shots, narration, references and render retain separate creator visual/audio approval'));
    } else if (production.assets?.visualProof) {
      const { VisualProductionService } = require('./visual-production-service');
      const proofService = new VisualProductionService(this.db);
      const blockers = await proofService.blockers(production);
      const qc = production.assets.visualProof.outputQC;
      const renderIntact = qc && await proofService.intact({ path: finalVideo?.path, sha256: qc.renderSha256 });
      checks.push(this.check('visual_proof_review', blockers.length === 0 && qc?.manualReview && !qc.technicalOnly && !qc.clippingRisk && renderIntact,
        blockers.length ? blockers.join('; ') : qc?.manualReview ? 'Actual render watched/listened and decoded timeline frames reviewed' : 'Actual render and manual output quality review required'));
    }
    const blockingFailures = checks.filter(check => check.blocking && !check.passed);
    return {
      passed: blockingFailures.length === 0,
      score: Math.round((checks.filter(check => check.passed).length / checks.length) * 100),
      blockingFailures: blockingFailures.map(check => check.id),
      checks
    };
  }

  /** Versioned manual production replaces only parent-scene/proof-specific checks. */
  async manualFlowBlockers(production) {
    const blockers = [], digest = value => crypto.createHash('sha256').update(value).digest('hex');
    try {
      const { ManualProductionService, inputIdentity, requiredReferenceIdentity } = require('./manual-production-service');
      const { VisualProductionService } = require('./visual-production-service');
      const { validateTimeline } = require('./manual-shot-renderer');
      const proof = this.manualProofService || new VisualProductionService(this.db, null, { dataRoot: this.dataRoot });
      const service = new ManualProductionService(this.db, { dataRoot: this.dataRoot, proofService: () => proof });
      const current = await service.bundle(production.id);
      const state = current.assets?.manualFlow, output = state?.output, finalVideo = current.assets?.finalVideo;
      if(state?.narration?.alignmentDraft&&state.narration.alignmentDraft.status!=='accepted')blockers.push('Current narration playback review is unfinished; previous timestamps cannot authorize this output');
      if (state?.version !== 1 || state.prepared !== true) return ['Current manual storyboard is unavailable'];
      const shots = await service.shots(current.id), scenes = current.scenes || await this.db.listProductionScenes(current.id);
      const identity = inputIdentity(state, shots, scenes);
      const { planHash, sourceHash, identityPolicyHash, imageManifestHash, narrationSha256 } = identity;
      const shotManifest = shots.map(shot => ({ id: shot.id, revision: shot.revision, assetSha256: shot.asset?.sha256 }));
      const inputHash = digest(JSON.stringify(identity));
      const timeline = validateTimeline(shots, state.narration);
      if (!timeline.ok) blockers.push(...timeline.blockers);
      if (!state.storyboard?.approved || state.storyboard.planHash !== planHash) blockers.push('Current complete storyboard needs creator approval');
      if (state.sourceHash !== sourceHash) blockers.push('Parent narration or scene source changed; reconcile the preserved storyboard');
      if (state.narration?.rightsConfirmed !== true || !await service.intact(state.narration)) blockers.push('Exact rights-confirmed narration is missing or changed');
      for (const shot of shots) {
        if (shot.asset?.rightsConfirmed !== true || !await service.intact(shot.asset)) blockers.push(`${shot.id}: approved original image is missing, changed or lacks confirmed rights`);
        if (shot.approval?.identityPolicyHash !== identityPolicyHash) blockers.push(`${shot.id}: identity reference policy changed after review`);
        const references = await service.references(current, shot, shots);
        if (references.some(reference => reference.required && !reference.ready)) blockers.push(`${shot.id}: required current identity references need approval`);
        if(JSON.stringify(requiredReferenceIdentity(references))!==JSON.stringify(shot.approval?.references||[]))blockers.push(`${shot.id}: required reference image identity changed after artwork review`);
      }
      if (!output || output.planHash !== planHash || output.sourceHash !== sourceHash || output.identityPolicyHash !== identityPolicyHash || output.imageManifestHash !== imageManifestHash || output.inputHash !== inputHash || output.narrationSha256 !== narrationSha256 || JSON.stringify(output.shotManifest) !== JSON.stringify(shotManifest)) blockers.push('Rendered output does not bind the exact current shot, narration and reference inventory');
      if (output?.stale === true || finalVideo?.stale === true || finalVideo?.creatorReviewRequired === true) blockers.push('Current render remains stale or awaits its separate creator review');
      if (!output || JSON.stringify(output.timeline) !== JSON.stringify(timeline.timeline) || !Number.isFinite(output.duration) || Math.abs(output.duration - (state.narration?.duration || 0)) > 0.15) blockers.push('Decoded output coverage no longer matches the complete narration timeline');
      const qc = output?.technicalQC;
      if (qc?.decode !== true || qc.audioPresent !== true || qc.width !== 1920 || qc.height !== 1080 || qc.fps !== 30 || qc.technicalOnly === true || qc.clippingRisk !== false) blockers.push('Real decoded audio/video quality checks are incomplete or identify clipping risk');
      if (finalVideo?.simulated || finalVideo?.path !== output?.path || production.assets?.finalVideo?.path !== finalVideo?.path || !await service.intact({ path: finalVideo?.path, sha256: output?.renderSha256 })) blockers.push('Exact reviewed final MP4 is missing, changed or simulated');
      const review = output?.creatorVisualAudioReview;
      if (review?.confirmed !== true || !['visual', 'audio', 'coverage'].every(key => review.checks?.[key] === true) || review.renderSha256 !== output?.renderSha256 || review.planHash !== planHash || review.narrationSha256 !== narrationSha256 || typeof review.at !== 'string' || !Number.isFinite(Date.parse(review.at))) blockers.push('Creator must separately watch and listen to this exact current render and confirm visual, audio and coverage review');
    } catch (_error) {
      blockers.push('Current manual production identity could not be verified; preserve assets and review before publishing');
    }
    return [...new Set(blockers)];
  }

  check(id, passed, message, blocking = true) {
    return { id, passed: Boolean(passed), blocking, message };
  }

  async fileExists(filePath) {
    try {
      const stats = await fs.stat(filePath);
      return stats.isFile() && stats.size > 0;
    } catch (_error) {
      return false;
    }
  }

  async notify(notification) {
    const enabled = await this.db.getSetting('notification_enabled');
    if (enabled === 'false') return null;

    const id = await this.db.createNotification(notification);
    const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
    if (webhookUrl) {
      try {
        await axios.post(webhookUrl, {
          text: `${notification.title}: ${notification.message}`,
          content: `${notification.title}: ${notification.message}`,
          ...notification
        }, { timeout: 5000 });
      } catch (error) {
        this.logger.warn(`Notification webhook failed: ${error.message}`);
      }
    }
    return id;
  }
}

module.exports = { OperatorService };
