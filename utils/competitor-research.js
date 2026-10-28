const crypto = require('node:crypto');
const { extractYouTubeJSON, parsePublicYouTubeVideo } = require('./youtube-metadata-validator');

const APPROVED_COMPETITORS = [
  { handle: 'ExampleChannel1', name: 'Example Channel 1', category: 'direct_psychology', role: 'Psychology topics, curiosity, explanatory framing and packaging', priority: 2 },
  { handle: 'ExampleChannel2', name: 'Example Channel 2', category: 'adjacent_visual', role: 'Primary Creative Benchmark', priority: 1 },
  { handle: 'ExampleChannel3', name: 'ExampleChannel3', category: 'direct_psychology', role: 'Emotional relatability, accessible psychology, character expression and narration tone', priority: 2 },
  { handle: 'ExampleChannel4', name: 'Example Channel 4', category: 'direct_psychology', role: 'Curiosity, specific micro-behaviors, surprising questions and philosophical psychology', priority: 2 }
].map(item => ({ ...item, url: `https://www.youtube.com/@${item.handle}` }));
const COVERAGE_STATES = ['METADATA_INSPECTED', 'THUMBNAIL_VISUALLY_INSPECTED', 'VIDEO_VISUALLY_REVIEWED', 'AUDIO_NARRATION_REVIEWED', 'SCRIPT_STRUCTURE_REVIEWED', 'CREATIVE_LESSON_VERIFIED'];
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text = value => value?.simpleText || value?.runs?.map(run => run.text).join('') || '';
const timestamp = () => new Date().toISOString();
function displayedCount(value) {
  const match = String(value).replaceAll(',', '').match(/^(\d+(?:\.\d+)?)\s*([KMB]|thousand|million|billion)?(?:\s|$)/i);
  if (!match) return null;
  return Math.round(Number(match[1]) * ({ k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 }[match[2]?.toLowerCase()] || 1));
}

function channelIdentity(html, approved) {
  const data = extractYouTubeJSON(html, 'ytInitialData =') || extractYouTubeJSON(html, 'ytInitialData=');
  const info = data?.metadata?.channelMetadataRenderer;
  const vanity = info?.vanityChannelUrl;
  if (!/^UC[\w-]{22}$/.test(info?.externalId || '') || !vanity || new URL(vanity).pathname.toLowerCase() !== `/@${approved.handle}`.toLowerCase()) throw new Error(`Exact handle identity could not be verified: ${approved.handle}`);
  return { title: info.title, verifiedChannelId: info.externalId, verifiedHandle: approved.handle, identityVerified: true,
    description: String(info.description || '').slice(0, 6000), sourceUrl: approved.url, retrievedAt: timestamp(),
    identityMethod: 'Public channel metadata externalId and vanityChannelUrl match the exact creator-submitted handle',
    creatorConfirmation: { confirmed: true, method: 'explicit_four_channel_creator_directive' } };
}
function catalogFromPage(html, channelId, sourceUrl) {
  const data = extractYouTubeJSON(html, 'ytInitialData =') || extractYouTubeJSON(html, 'ytInitialData=');
  const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
  const selected = tabs.find(tab => tab.tabRenderer?.selected)?.tabRenderer;
  const found = new Map();
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (value.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
      const v = value.lockupViewModel, meta = v.metadata?.lockupMetadataViewModel;
      const parts = meta?.metadata?.contentMetadataViewModel?.metadataRows?.flatMap(row => row.metadataParts || []) || [];
      const viewsText = parts[0]?.text?.content || '';
      if (/^[\w-]{11}$/.test(v.contentId)) found.set(v.contentId, {
        videoId: v.contentId, channelId, title: meta?.title?.content || '', url: `https://www.youtube.com/watch?v=${v.contentId}`,
        durationText: v.contentImage?.thumbnailViewModel?.overlays?.flatMap(o => o.thumbnailBottomOverlayViewModel?.badges || []).map(b => b.thumbnailBadgeViewModel?.text).find(Boolean) || null,
        publicViews: displayedCount(viewsText), publicViewsText: viewsText, countPrecision: /[KMB]|thousand|million/i.test(viewsText) ? 'rounded_public_display' : 'public_display',
        publishedRelative: parts[1]?.text?.content || null, publishedAt: null,
        thumbnailUrl: v.contentImage?.thumbnailViewModel?.image?.sources?.at(-1)?.url || null,
        format: 'long_form_listing', sourceUrl, retrievedAt: timestamp(),
        coverage: { METADATA_INSPECTED: { method: 'public_channel_videos_listing', at: timestamp() } },
        impressions: null, ctr: null, retention: null, watchTime: null, revenue: null
      });
      return;
    }
    if (value.videoRenderer?.videoId) {
      const v = value.videoRenderer;
      found.set(v.videoId, { videoId: v.videoId, channelId, title: text(v.title), url: `https://www.youtube.com/watch?v=${v.videoId}`,
        durationText: text(v.lengthText) || null, publicViews: displayedCount(text(v.viewCountText)), publicViewsText: text(v.viewCountText),
        countPrecision: /[KMB]/i.test(text(v.viewCountText)) ? 'rounded_public_display' : 'public_display',
        publishedRelative: text(v.publishedTimeText) || null, publishedAt: null,
        thumbnailUrl: v.thumbnail?.thumbnails?.at(-1)?.url || null, format: 'long_form_listing', sourceUrl, retrievedAt: timestamp(),
        coverage: { METADATA_INSPECTED: { method: 'public_channel_videos_listing', at: timestamp() } },
        impressions: null, ctr: null, retention: null, watchTime: null, revenue: null });
    }
    for (const child of Object.values(value)) if (typeof child === 'object') Array.isArray(child) ? child.forEach(walk) : walk(child);
  }
  walk(selected?.content);
  return [...found.values()];
}
function enrichVideo(html, video, channelId) {
  const verified = parsePublicYouTubeVideo(html, video.videoId, channelId);
  if (!verified.identityVerified) throw new Error('Video owner did not match the approved channel');
  const player = extractYouTubeJSON(html, 'ytInitialPlayerResponse =') || extractYouTubeJSON(html, 'ytInitialPlayerResponse=');
  return { ...video, title: verified.title || video.title, publishedAt: verified.publishedAt,
    publicViews: verified.publicViews ?? video.publicViews, countPrecision: verified.publicViews === null ? video.countPrecision : 'exact_public_page_counter',
    publicViewsSourceUrl: verified.publicViews === null ? video.publicViewsSourceUrl || video.sourceUrl : video.url,
    durationSeconds: Number(player?.videoDetails?.lengthSeconds) || null,
    thumbnailUrl: player?.videoDetails?.thumbnail?.thumbnails?.at(-1)?.url || video.thumbnailUrl,
    sourceUrl: video.url, retrievedAt: timestamp(), metadataMethod: 'Public watch-page metadata; no footage or audio downloaded',
    coverage: { ...video.coverage, METADATA_INSPECTED: { method: 'public_watch_page_owner_verified', at: timestamp() } } };
}
function comparison(videos) {
  // Views accumulate over time. Only exact counters within a broad common age window
  // and the same Videos-tab surface enter a descriptive, non-causal comparison.
  const rows = videos.filter(v => Number.isFinite(v.publicViews) && v.countPrecision === 'exact_public_page_counter' && v.publishedAt && v.durationSeconds && v.format === 'long_form_listing');
  const age = v => (Date.now() - Date.parse(v.publishedAt)) / 86400000;
  const buckets = [[0, 7], [7, 30], [30, 90], [90, 180], [180, 3650]].flatMap(([min, max]) => [[0,480],[480,1200],[1200,86400]].map(([low,high]) => {
    const peers = rows.filter(v => age(v) >= min && age(v) < max && v.durationSeconds >= low && v.durationSeconds < high);
    const sorted = peers.map(v => v.publicViews).sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length ? sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2 : null;
    return { ageDays: [min, max], durationSeconds: [low,high], sampleSize: peers.length, medianPublicViews: peers.length >= 3 ? median : null,
      videos: peers.map(v => ({ videoId: v.videoId, publicViews: v.publicViews, relativeToSampleMedian: peers.length >= 3 && median > 0 ? Number((v.publicViews / median).toFixed(2)) : null })) };
  }));
  return { scope: 'Available sample only; same channel, Videos-tab format, duration band and publication-age bucket. Descriptive public counters, not CTR, retention, demand or causality.', buckets };
}
function catalogFindings(videos) {
  const groups = { 'Ancient life and survival': /ancient|early human|prehistor|surviv|human progress|clothes/i, 'Cognition and capability': /intellig|memory|learn|problem solv|dopamine|ikea/i, 'Relationships and social behavior': /social|conversation|thank|chair|kind|disrespect|people|intimacy|betray/i, 'Emotions and self-perception': /feel|burnout|cry|trauma|identity|confidence|self|thought|doomscroll/i, 'Animals and adaptation': /animal|evol|species|predator/i };
  const structures = { 'Psychology of…': /^psychology of/i, 'Why…': /^why\b/i, 'How…': /^how\b/i, 'What…': /^what\b/i, 'When…': /^when\b/i, 'Numbered premise': /^(?:the\s+)?\d+\b/i };
  const summarize = entries => Object.entries(entries).map(([label, pattern]) => ({ label, count: videos.filter(v => pattern.test(v.title)).length, videoIds: videos.filter(v => pattern.test(v.title)).map(v => v.videoId) })).filter(row => row.count);
  return { method: 'Descriptive title-text grouping; overlapping topics; not a video-content or audience-demand finding', topics: summarize(groups), titleStructures: summarize(structures) };
}

class CompetitorResearch {
  constructor(db, readPublic) { this.db = db; this.readPublic = readPublic; }
  async generation() { const raw = await this.db.getSetting('competitor_learning_generation'); return raw ? JSON.parse(raw) : null; }
  async recordReview(reference, input) {
    const video = reference.metadata.catalog?.find(v => v.videoId === input.videoId);
    const generation = await this.generation();
    if (!video || reference.archived || reference.metadata.generationId !== generation?.id) throw new Error('Review must belong to the active approved catalog generation');
    if (input.observer === 'creator' && input.confirmed !== true) throw new Error('Creator inspection requires explicit personal confirmation');
    const fingerprint = digest(input);
    const duplicate = video?.reviews?.find(review => review.fingerprint === fingerprint);
    if (duplicate) return duplicate;
    const allowed = ['THUMBNAIL_VISUALLY_INSPECTED', 'VIDEO_VISUALLY_REVIEWED', 'AUDIO_NARRATION_REVIEWED', 'SCRIPT_STRUCTURE_REVIEWED'];
    if (!input.states?.length || input.states.some(state => !allowed.includes(state))) throw new Error('Choose actual material inspection states');
    if (!input.observation || input.observation.length > 6000 || !input.method || !input.scope) throw new Error('Actual observation, inspection method and scope are required');
    if (input.states.includes('VIDEO_VISUALLY_REVIEWED') && (!input.moments?.length || input.method !== 'normal_youtube_playback')) throw new Error('Video review requires normal-playback frame timestamps');
    if (input.states.includes('SCRIPT_STRUCTURE_REVIEWED') && !input.transcriptHash) throw new Error('Script review requires a reviewed transcript fingerprint');
    if (input.states.includes('AUDIO_NARRATION_REVIEWED') && input.audioActuallyHeard !== true) throw new Error('Captions or silent frames cannot earn audio review');
    if (input.fullVideoWatched === true && (input.observer !== 'creator' || input.confirmed !== true || !input.states.includes('VIDEO_VISUALLY_REVIEWED') || input.moments.length < 3 || input.moments[0].seconds > 15 || !video.durationSeconds || input.moments.at(-1).seconds < video.durationSeconds - 30)) throw new Error('Full-watch attestation needs personal creator confirmation and opening/middle/ending timestamps');
    if (input.fullVideoWatched === true && !input.moments.some(moment=>moment.seconds>=video.durationSeconds*0.25 && moment.seconds<=video.durationSeconds*0.75)) throw new Error('Include an actual middle-of-video observation for a full-watch attestation');
    if (input.audioActuallyHeard === true && (!input.narrationDelivery?.trim() || !input.transitions?.trim())) throw new Error('Audio review needs actual narration-delivery and transition observations');
    if (input.states.includes('THUMBNAIL_VISUALLY_INSPECTED') && !input.thumbnailObservation) throw new Error('Thumbnail inspection needs a specific visual observation');
    for (const moment of input.moments || []) if (!Number.isFinite(moment.seconds) || moment.seconds < 0 || (video.durationSeconds && moment.seconds > video.durationSeconds) || !moment.observation) throw new Error('Invalid inspected timestamp');
    const review = { ...input, fingerprint, at: timestamp(), sourceUrl: video.url, sourceRetrievedAt: video.retrievedAt, generationId: generation.id, observer: input.observer === 'creator' ? 'creator' : 'assistant', humanApproval: 'pending', fullVideoWatched: input.fullVideoWatched === true };
    const catalog = reference.metadata.catalog.map(v => v.videoId !== video.videoId ? v : { ...v, reviews: [...(v.reviews || []), review],
      coverage: { ...v.coverage, ...Object.fromEntries(input.states.map(state => [state, { at: review.at, method: state === 'SCRIPT_STRUCTURE_REVIEWED' ? 'exported_public_auto_caption_excerpts' : state === 'THUMBNAIL_VISUALLY_INSPECTED' ? 'public_youtube_thumbnail_visual_inspection' : input.method, scope: input.scope, fullVideoWatched: review.fullVideoWatched }])) } });
    await this.db.executeQuery('UPDATE channel_references SET metadata=?,revision=revision+1,updated_at=? WHERE id=?', [JSON.stringify({ ...reference.metadata, catalog }), review.at, reference.id]);
    return review;
  }
  async saveLesson(reference, videoId, input) {
    const video = reference.metadata.catalog?.find(v => v.videoId === videoId);
    const generation = await this.generation();
    if (!video || reference.metadata.generationId !== generation?.id) throw new Error('Lesson source is outside the current approved generation');
    if (!input.basis?.length || input.basis.some(state => !video.coverage?.[state])) throw new Error('A lesson can cite only genuinely inspected material');
    for (const field of ['observation', 'interpretation', 'hypothesis', 'implementation', 'uncertainty', 'originality']) if (typeof input[field] !== 'string' || !input[field].trim() || input[field].length > 2500) throw new Error(`Lesson needs ${field}`);
    if (!Array.isArray(input.contentPillars) || !input.contentPillars.length) throw new Error('Applicable content pillars are required');
    const profile = await this.db.getChannelProfile();
    const fingerprint = 'competitor_' + digest([generation.id, reference.metadata.verifiedChannelId, videoId, input]);
    const { ChannelLearningEngine } = require('./channel-learning-engine');
    const lesson = await new ChannelLearningEngine(this.db).saveCreativeObservation({ fingerprint, title: input.observation, rationale: input.implementation,
      evidence: { channelId: 'default', generationId: generation.id, referenceId: reference.id, referenceRevision: reference.revision,
        competitorChannelId: reference.metadata.verifiedChannelId, sourceUrl: video.url, sourceTitle: video.title,
        sourceRetrievedAt: video.retrievedAt, retrievedAt: video.retrievedAt, observedAt: video.reviews?.at(-1)?.observedAt || timestamp(), observationTimePrecision: video.reviews?.at(-1)?.observationTimePrecision || 'recorded_time', basis: input.basis[0], inspectedMaterials: input.basis,
        inspectionMethod: input.basis.map(state => video.coverage[state].method).join('; '),
        observation: input.observation, interpretation: input.interpretation, hypothesis: input.hypothesis, uncertainty: input.uncertainty,
        contentPillars: input.contentPillars, topic: input.topic || input.contentPillars.join(' '), originality: input.originality,
        observer: 'assistant', kind: 'assistant_material_observation', humanApproval: 'pending', creatorApproved: false, measuredAudienceResult: false,
        profileRevision: profile.revision, strategyVersion: profile.editorialMetadata?.strategyVersion || 'legacy',
        reviewMoments: (video.reviews || []).flatMap(review => review.moments || []), publishedAt: video.publishedAt },
      proposedChange: { target: 'script_planning', application: input.implementation, creativeDecision: input.creativeDecision || null, autoApply: false } });
    const catalog = reference.metadata.catalog.map(v => v.videoId !== videoId ? v : { ...v, coverage: { ...v.coverage, CREATIVE_LESSON_VERIFIED: { at: timestamp(), method: 'Observation linked to genuinely inspected material; creative hypothesis unproven', scope: 'human approval pending', lessonId: lesson.id } } });
    await this.db.executeQuery('UPDATE channel_references SET metadata=?,revision=revision+1,updated_at=? WHERE id=?', [JSON.stringify({ ...reference.metadata, catalog }), timestamp(), reference.id]);
    return lesson;
  }
  async resetApprovedSet({ identities, expectedReferenceIds, generationId }) {
    if (!generationId || identities.length !== 4 || identities.some(i => !/^UC[\w-]{22}$/.test(i.verifiedChannelId || '')) || new Set(identities.map(i => i.verifiedChannelId)).size !== 4 || APPROVED_COMPETITORS.some(a => !identities.some(i => i.verifiedHandle === a.handle && i.identityVerified))) throw new Error('Four distinct exact approved identities are required before reset');
    await this.db.executeQuery('BEGIN IMMEDIATE');
    try {
      const current = await this.db.getAllRows("SELECT * FROM channel_references WHERE channel_id = 'default' ORDER BY id");
      if (digest(current.map(row => row.id).sort()) !== digest([...expectedReferenceIds].sort())) throw new Error('Reference set changed; reset rolled back');
      const protectedTables = ['productions', 'scripts', 'production_scenes', 'channel_profile_revisions', 'analytics_snapshots'];
      const protectedRows = async () => {
        const result = { publicEvidence: await this.db.getSetting('channel_public_evidence'), profile: await this.db.getChannelProfile() };
        for (const table of protectedTables) if (await this.db.getRow("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) result[table] = await this.db.getAllRows(`SELECT * FROM ${table} ORDER BY rowid`);
        return result;
      };
      const beforeProtected = digest(await protectedRows());
      const fkBefore = await this.db.getAllRows('PRAGMA foreign_key_check');
      const lessons = await this.db.getAllRows('SELECT * FROM learning_recommendations');
      const oldIds = new Set(current.map(row => row.id));
      const oldChannels = new Set(current.map(row => JSON.parse(row.metadata || '{}').verifiedChannelId).filter(Boolean));
      const oldSourceUrls = new Set(current.flatMap(row => { const metadata = JSON.parse(row.metadata || '{}'); return [row.canonical_url, ...(metadata.catalog || []).map(video => video.url), ...(metadata.recentVideos || []).map(video => `https://www.youtube.com/watch?v=${video.videoId}`)]; }));
      let removedLessons = 0;
      for (const lesson of lessons) {
        const evidence = JSON.parse(lesson.evidence || '{}');
        if (oldIds.has(evidence.referenceId) || oldChannels.has(evidence.competitorChannelId) || (lesson.category === 'creative_observation' && evidence.channelId === 'default' && evidence.firstParty !== true && oldSourceUrls.has(evidence.sourceUrl))) removedLessons += (await this.db.executeQuery('DELETE FROM learning_recommendations WHERE id = ?', [lesson.id])).changes;
      }
      const ideas = await this.db.executeQuery("UPDATE content_ideas SET status='invalidated', planning_context=NULL, recommendation_key=NULL WHERE recommendation_key IS NOT NULL");
      await this.db.executeQuery("DELETE FROM channel_references WHERE channel_id='default'");
      await this.db.executeQuery("DELETE FROM settings WHERE key IN ('channel_editorial_feedback', 'competitor_research_cache')");
      const createdAt = timestamp();
      for (const approved of APPROVED_COMPETITORS) {
        const identity = identities.find(i => i.verifiedHandle === approved.handle);
        const id = `reference_${digest([generationId, identity.verifiedChannelId]).slice(0, 24)}`;
        const metadata = { ...identity, generationId, approvedSource: approved.url, role: approved.role, priority: approved.priority,
          primaryCreativeBenchmark: approved.priority === 1, preferenceBasis: 'Creator instruction, not measured superiority', catalog: [], researchErrors: [] };
        await this.db.executeQuery('INSERT INTO channel_references (id,channel_id,kind,canonical_url,external_id,category,notes,metadata,review_states,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
          [id, 'default', 'channel', approved.url, identity.verifiedChannelId, approved.category, approved.role, JSON.stringify(metadata), JSON.stringify({ METADATA_INSPECTED: { at: identity.retrievedAt, method: identity.identityMethod } }), createdAt, createdAt]);
      }
      const audit = { generationId, createdAt, oldReferencesRemoved: current.length, oldCreativeLessonsRemoved: removedLessons, oldRecommendationContextsInvalidated: ideas.changes,
        activeChannels: 4, protectedBeforeHash: beforeProtected, protectedAfterHash: digest(await protectedRows()), foreignKeyViolationsBefore: fkBefore.length, foreignKeyViolationsAfter: (await this.db.getAllRows('PRAGMA foreign_key_check')).length };
      if (audit.protectedAfterHash !== audit.protectedBeforeHash || audit.foreignKeyViolationsAfter !== audit.foreignKeyViolationsBefore) throw new Error('Protected rows or foreign keys changed; reset rolled back');
      await this.db.setSetting('competitor_learning_generation', JSON.stringify({ id: generationId, createdAt, approvedOnly: true }));
      await this.db.setSetting('competitor_reset_audit', JSON.stringify(audit));
      await this.db.executeQuery('COMMIT');
      return audit;
    } catch (error) { await this.db.executeQuery('ROLLBACK'); throw error; }
  }
  async refresh(reference) {
    const approved = APPROVED_COMPETITORS.find(a => a.url === reference.canonical_url);
    if (!approved || reference.archived || !reference.metadata.generationId) throw new Error('Refresh requires an active creator-approved channel');
    const url = approved.url + '/videos?hl=en';
    const html = await this.readPublic(url);
    const identity = channelIdentity(html, approved);
    if (identity.verifiedChannelId !== reference.metadata.verifiedChannelId) throw new Error('Immutable approved channel identity changed');
    const listed = catalogFromPage(html, identity.verifiedChannelId, url);
    if (!listed.length) throw new Error('Videos-tab catalog parsing returned no entries; previous evidence retained');
    const recent = listed.slice(0, 15), popular = [...listed].filter(v => v.publicViews !== null).sort((a, b) => b.publicViews - a.publicViews).slice(0, 10), lower = [...listed].filter(v => v.publicViews !== null).sort((a, b) => a.publicViews - b.publicViews).slice(0, 5);
    const selected = [...new Map([...recent, ...popular, ...lower].map(v => [v.videoId, v])).values()];
    const catalog = [], errors = [];
    for (let i = 0; i < selected.length; i += 4) {
      const batch = await Promise.all(selected.slice(i, i + 4).map(async video => {
        try { return enrichVideo(await this.readPublic(video.url), video, identity.verifiedChannelId); }
        catch (error) { errors.push({ videoId: video.videoId, message: error.message }); return { ...video, metadataError: error.message }; }
      })); catalog.push(...batch);
    }
    const prior = new Map((reference.metadata.catalog || []).map(v => [v.videoId, v]));
    const merged = catalog.map(video => {
      const previous = prior.get(video.videoId);
      return { ...(video.metadataError && previous ? { ...previous, listingLastAttemptAt: video.retrievedAt, metadataError: video.metadataError } : video), reviews: previous?.reviews || [], coverage: { ...previous?.coverage, ...video.coverage } };
    });
    // Retain actually reviewed examples if they fall outside a later recent listing.
    for (const video of prior.values()) if (video.reviews?.length && !merged.some(v => v.videoId === video.videoId)) merged.push({ ...video, outsideCurrentListing: true });
    const metadata = { ...reference.metadata, ...identity, catalog: merged, discoveredCount: listed.length,
      catalogRetrievedAt: timestamp(), researchErrors: errors, comparison: comparison(merged), catalogFindings: catalogFindings(merged),
      samplePolicy: { recent: recent.length, highPublicView: popular.length, lowerPublicView: lower.length, unique: catalog.length,
        scope: 'Initial public Videos-tab listing only; high/lower examples are relative to available listing, not an all-time channel census. Shorts excluded by listing surface. No private metrics.' } };
    await this.db.executeQuery('UPDATE channel_references SET metadata=?, revision=revision+1, updated_at=? WHERE id=?', [JSON.stringify(metadata), timestamp(), reference.id]);
    return metadata;
  }
}
module.exports = { CompetitorResearch, APPROVED_COMPETITORS, COVERAGE_STATES, channelIdentity, catalogFromPage, enrichVideo, comparison, catalogFindings };
