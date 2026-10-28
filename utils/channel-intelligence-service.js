const crypto = require('crypto');
const { ChannelLearningEngine } = require('./channel-learning-engine');
const { ContentStrategyAgent } = require('../agents/content-strategy-agent');
const { CredentialManager } = require('./credential-manager');
const { parseYouTubeFeed } = require('./youtube-metadata-validator');
const { ScriptWriterAgent } = require('../agents/script-writer-agent');
const { CONTENT_PILLARS, DEFAULT_EDITORIAL_METADATA, EVIDENCE_POLICY, inferContentPillars } = require('./channel-editorial-context');
const { CompetitorResearch, APPROVED_COMPETITORS } = require('./competitor-research');
const { buildOriginalStoryboard } = require('./original-storyboard');

const CHANNEL = 'default';
const CATEGORIES = ['direct_psychology', 'human_history_evolution', 'archaeology_science', 'adjacent_visual'];
const REVIEW_STATES = ['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED', 'CREATIVE_LESSON_SAVED'];
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
function fail(message, status = 400) { const error = new Error(message); error.status = status; throw error; }
function text(value, max, name) {
  if (typeof value !== 'string' || value.trim().length > max) fail(`${name} must be text of ${max} characters or less`);
  return value.trim();
}

function parseYouTubeReference(input) {
  const raw = text(input, 500, 'YouTube URL or channel ID');
  if (/^UC[\w-]{22}$/.test(raw)) return { kind: 'channel', externalId: raw, url: `https://www.youtube.com/channel/${raw}` };
  let url;
  try { url = new URL(raw); } catch { fail('Enter an HTTPS YouTube channel/video URL or a valid UC channel ID.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'].includes(url.hostname)) {
    fail('Only HTTPS YouTube URLs without credentials or custom ports are accepted.');
  }
  let parts;
  try { parts = decodeURIComponent(url.pathname).split('/').filter(Boolean); } catch { fail('Malformed URL path'); }
  let videoId;
  if (url.hostname.endsWith('youtu.be') && parts.length === 1) videoId = parts[0];
  else if (url.pathname === '/watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'live', 'embed'].includes(parts[0]) && parts.length === 2) videoId = parts[1];
  if (videoId && /^[\w-]{11}$/.test(videoId)) return { kind: 'video', externalId: videoId, url: `https://www.youtube.com/watch?v=${videoId}` };
  if (!url.hostname.endsWith('youtu.be')) {
    if (parts.length === 2 && parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1])) return { kind: 'channel', externalId: parts[1], url: `https://www.youtube.com/channel/${parts[1]}` };
    if ((parts.length === 1 && /^@[\p{L}\p{N}_.-]{3,30}$/u.test(parts[0])) || (parts.length === 2 && ['c', 'user'].includes(parts[0]) && /^[\w.-]{1,100}$/.test(parts[1]))) {
      return { kind: 'channel', externalId: parts.join('/'), url: `https://www.youtube.com/${parts.join('/')}` };
    }
  }
  fail('This URL does not identify a supported YouTube channel or an 11-character video ID.');
}

function safeThumbnail(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      ['i.ytimg.com', 'img.youtube.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com'].includes(url.hostname) ? url.href : null;
  } catch { return null; }
}

function decode(value = '') {
  return value.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function meta(html, property) {
  for (const tag of html.match(/<meta\s[^>]*>/gi) || []) {
    const attrs = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(match => [match[1].toLowerCase(), decode(match[2])]));
    if (attrs.property === property || attrs.name === property) return attrs.content || null;
  }
  return null;
}

// These are original editorial story seeds, not provider trends or measured predictions.
const STORY_SEEDS = [
  {
    key: 'spotlight', topic: 'spotlight effect', title: 'The Message You Rewrote Eleven Times',
    audienceProblem: 'Why does one ordinary message feel like a public performance?',
    premise: 'Jonah spends his lunch break rewriting a two-line team message. When he finally sends it, his colleagues are busy wrestling with their own small worries.',
    hook: 'Eleven drafts. Two sentences. Jonah is certain everyone will notice the one word he gets wrong.',
    conflict: 'Jonah wants to sound effortless, but his fear of being judged makes him disappear from the conversation.',
    payoff: 'He sends one imperfect question and learns what his colleagues were actually thinking about.',
    scenes: ['A blinking cursor and untouched sandwich', 'Imagined spotlights over an ordinary office', 'Split frames showing colleagues preoccupied with their own mistakes', 'Jonah closes the drafts and joins the conversation'],
    packaging: 'One tiny message bubble facing an oversized imagined spotlight; title promises the everyday story, without diagnosing the viewer.',
    terms: ['spotlight effect', 'social anxiety', 'self consciousness', 'judgment', 'attention']
  },
  {
    key: 'boundaries', topic: 'people pleasing and boundaries', title: 'The Favor That Ate Maya’s Saturday',
    audienceProblem: 'Why can a tiny favor feel impossible to refuse even when it costs the whole day?',
    premise: 'Maya agrees to collect one parcel. A chain of extra requests swallows the afternoon she promised herself, until she must tell a friend what she can actually offer.',
    hook: 'The favor was supposed to take ten minutes. At sunset, Maya still has not reached her own front door.',
    conflict: 'Maya wants to be dependable, but each automatic yes turns into quiet resentment toward someone who never heard her limits.',
    payoff: 'She offers one concrete alternative and discovers that a clear boundary can preserve the friendship.',
    scenes: ['A calendar with one protected afternoon', 'A parcel becomes a stack of errands', 'Maya waits at a bus stop holding someone else’s bags', 'Two friends negotiate a smaller favor at the doorstep'],
    packaging: 'A small parcel casting the shadow of a whole day; focus on the cost of one yes, without villainizing the friend.',
    terms: ['people pleasing', 'boundaries', 'conflict avoidance', 'reciprocity', 'resentment']
  },
  {
    key: 'procrastination', topic: 'procrastination and emotion regulation', title: 'Why Jonah Cleans His Desk Instead of Starting',
    audienceProblem: 'Why do useful little tasks become so attractive just before meaningful work?',
    premise: 'Facing the first page of a personal project, Jonah organizes every pencil instead. A missed deadline forces him to notice the uncomfortable feeling hidden beneath his busy afternoon.',
    hook: 'His desk is perfect. The page is empty. Somehow, Jonah has worked all day without beginning.',
    conflict: 'Jonah wants proof that his idea is good before risking the first imperfect attempt.',
    payoff: 'He trades a perfect workspace for a deliberately rough first paragraph and a small next action.',
    scenes: ['A spotless desk surrounding a blank page', 'Pencils aligned while the clock advances', 'An unopened reminder beside a mountain of tiny chores', 'A messy first paragraph replaces the blank page'],
    packaging: 'A polished desk with one glaring blank page; contrast visible busyness with the unfinished first step.',
    terms: ['procrastination', 'emotion regulation', 'perfectionism', 'avoidance', 'starting']
  }
];

STORY_SEEDS.push(
  { key: 'diffusion', topic: 'diffusion of responsibility and the bystander effect', title: 'The Spill Everyone Stepped Around',
    audienceProblem: 'Why can an obvious shared problem grow while everyone assumes someone else will handle it?',
    premise: 'Nora notices a ceiling leak in her apartment lobby. Neighbors keep stepping around the same mug until a parcel is soaked. She must turn a vague shared worry into one clear request.',
    hook: 'Everyone had noticed the leak. Nobody thought it was their turn.',
    conflict: 'Nora expects the building to act as one person; each neighbor expects someone else to have reported the problem.',
    payoff: 'A named request and a concrete next step finally replace the silent assumption.',
    openingAction: 'Nora considers whether somebody has reported the leak.',
    consequence: 'An unopened parcel gets soaked while responsibility remains unnamed.',
    scenes: ['Nora hesitates beside a leak in the lobby', 'Three pairs of shoes take the same detour', 'Water spreads beneath a parcel', 'One neighbor makes a named request while another calls the manager'],
    packaging: 'A small red mug surrounded by three retreating pairs of shoes; a visible shared problem without blaming an entire personality type.',
    terms: ['diffusion of responsibility', 'bystander effect', 'shared responsibility'], lessonKeys: ['diffusion'] },
  { key: 'dissonance', topic: 'cognitive dissonance and self justification', title: 'The Apology That Turned Into an Argument',
    audienceProblem: 'Why does a small mistake become harder to admit after we start explaining it?',
    premise: 'Lena knocks over a borrowed plant, then spends a dinner defending why the pot was in the wrong place. Her attempt to protect her self-image costs more trust than the original accident.',
    hook: 'The plant fell in one second. Lena spent the next hour making the accident harder to forgive.',
    conflict: 'Lena wants to remain the considerate friend in her own story, so every explanation pushes her friend further away.',
    payoff: 'She stops defending the accident, names its cost, and offers a concrete repair without demanding immediate forgiveness.',
    scenes: ['A borrowed plant falls beside a dinner invitation', 'A broken pot becomes the center of an expanding argument', 'Two untouched plates reveal the cost', 'Lena replaces an excuse with a specific offer to repair'],
    packaging: 'A tiny broken pot casting an oversized argument-shaped shadow; emphasize escalation rather than a diagnostic label.',
    terms: ['cognitive dissonance', 'self justification'], lessonKeys: ['dissonance'] },
  { key: 'memory', topic: 'reconstructive memory and remembering uncertainty', title: 'The Night That Changed Every Time They Told It',
    audienceProblem: 'How can two sincere friends remember the same evening so differently?',
    premise: 'Two friends retell a missed train story with a red umbrella in a different hand each time. A small disagreement hardens into certainty until an old message makes both pause.',
    hook: 'They agreed about the rain. They disagreed about almost everything else—and became more certain with every retelling.',
    conflict: 'Each friend treats a vivid memory as a complete recording, risking the friendship to defend a detail neither checked.',
    payoff: 'They compare a message timestamp, separate what it establishes from what remains unknown, and leave room for uncertainty.',
    scenes: ['Two retellings place the same red umbrella in different hands', 'Details shift while the station clock stays fixed', 'An old message narrows one disputed detail', 'The friends keep an unresolved question without making it an accusation'],
    packaging: 'One red umbrella repeated in two conflicting illustrated memories; promise a story about uncertainty, not proof that memories are always false.',
    terms: ['reconstructive memory', 'memory distortion'], lessonKeys: ['memory'] },
  { key: 'decision_fatigue', topic: 'decision fatigue', title: 'The Choice Lena Made to Stop Choosing',
    audienceProblem: 'Why can an ordinary final choice feel harder after a day of small decisions?',
    premise: 'After a day settling tiny household decisions, Lena accepts the first complicated dinner plan simply to end the conversation. The plan creates a mess she now has to untangle.',
    hook: 'Lena did not choose the easiest plan. She chose the one that ended the choosing.',
    conflict: 'Lena wants relief from decisions, but avoiding one clear tradeoff hands her a larger problem.',
    payoff: 'She removes unnecessary options and makes one explicit choice with its cost in view.',
    scenes: ['A growing trail of tiny household choices', 'A rushed yes to an elaborate dinner', 'Conflicting shopping bags block the doorway', 'A short, clear plan replaces the maze'],
    packaging: 'Many small arrows converging on one ordinary dinner decision; no invented neurological or performance claim.',
    terms: ['decision fatigue'], lessonKeys: ['decision_fatigue'] }
);

STORY_SEEDS.push(
  { key: 'paleolithic_sewing', topic: 'Paleolithic sewing technology and clothing reconstruction', title: 'The Stitch That Kept the Cold Out',
    pillars: ['human_history_evolution', 'science_human_nature'], narrativeMode: 'evidence_grounded_reconstruction', editorialVersion: 'mind_decode_us_v1', primarySourceKeys: ['paleolithic_needles'],
    audienceProblem: 'How could a tiny sewing tool change what a hide garment could do?',
    premise: 'A clearly labelled illustrative camp scene follows an unnamed maker trying to close a gap in a hide covering. The story moves from the visible seam to real Paleolithic sewing evidence, separating the surviving tool from the garment we can only reconstruct.',
    hook: 'The hide was thick. The gap between its edges was the problem. What could a tiny needle change?',
    conflict: 'In the dramatized scene, a covering must still allow movement while closing a troublesome gap; the archaeological evidence cannot tell us this maker’s exact garment or conversation.',
    payoff: 'A close-up seam becomes a way to understand sewing technology, while the final reveal distinguishes the real artifact record from the imagined scene.',
    scenes: ['Labelled illustrative reconstruction: original stickman maker holds a hide seam against wind', 'Purposeful close-up of a needle eye and joining edges', 'Evidence card distinguishes surviving sewing tools from inferred garments', 'The scene returns with a repaired seam; uncertain details remain labelled'],
    packaging: 'One small original needle illustration beside a conspicuous seam in a rich cold-weather setting. No claim of the first needle, exact garment, or copied competitor composition.',
    terms: ['paleolithic sewing', 'eyed needles', 'prehistoric clothing'], lessonKeys: ['paleolithic_sewing'],
    reconstruction: { established_evidence: ['Paleolithic eyed needles and sewing tools are documented archaeological artifacts.'], scholarly_interpretation: ['The cited review discusses tailoring, layered clothing and adornment as possible functions and developments.'], uncertain_or_debated: ['Exact garments, individual makers, first inventions and this camp episode are not established by those tools alone.'], dramatized_illustration: ['The unnamed maker, weather, repair attempt and scene sequence are original illustrative reconstruction; no invented ancient dialogue.'] } },
  { key: 'altitude_adaptation', topic: 'Human high-altitude adaptation and Denisovan-related genetic evidence', title: 'The Mountain That Made Air Feel Smaller',
    pillars: ['science_human_nature', 'human_history_evolution'], narrativeMode: 'scientific_explainer', editorialVersion: 'mind_decode_us_v1', primarySourceKeys: ['epas1_adaptation'],
    audienceProblem: 'Why does a familiar physical task change at altitude, and what can population genetics explain about adaptation?',
    premise: 'An explicitly fictional present-day walker pauses on a mountain path. Her question leads into a scientific investigation of high-altitude adaptation and EPAS1 evidence, without assigning her a genotype or inventing an ancient encounter.',
    hook: 'The next bend looked close. Her breathing told a different story. What changes when the mountain changes the conditions?',
    conflict: 'The walker’s expectations meet a different environment; the explainer must separate individual experience from population-level evidence.',
    payoff: 'The answer connects environment and human evolutionary history, while showing why one genetic finding is not a complete explanation of an individual person.',
    scenes: ['Original stickman walker pauses on a mountain trail in a rich landscape', 'A short supporting diagram frames the environmental question without diagnosing the walker', 'Scientific evidence panel explains the population-level EPAS1 finding', 'Return to the walker, with genetic interpretation and unknown ancestral details clearly distinguished'],
    packaging: 'A small expressive stickman and a large mountain path, with a purposeful close-up of effort; avoid medical promises, population hierarchies and invented ancestral scenes.',
    terms: ['high altitude adaptation', 'epas1', 'denisovan'], lessonKeys: ['altitude_adaptation'],
    reconstruction: { established_evidence: ['The cited study reports EPAS1 genetic patterns in sampled populations and Denisovan-related sequence evidence.'], scholarly_interpretation: ['The study interprets these patterns as adaptive introgression relevant to high-altitude environments.'], uncertain_or_debated: ['Do not infer the fictional walker’s genes, exact ancestral meetings, dates or a single-gene explanation of all altitude responses.'], dramatized_illustration: ['The present-day walker is an original illustrative character, not a scientific case report or a reconstructed ancient person.'] } },
  { key: 'attribution_context', topic: 'Fundamental attribution error and missing situational context', title: 'The Stranger Leo Had Already Judged',
    pillars: ['psychology_behavior'], narrativeMode: 'fictional_everyday', editorialVersion: 'mind_decode_us_v1',
    audienceProblem: 'Why do we turn one frustrating moment into a confident story about a stranger’s character?',
    premise: 'Leo sees a stranger hold a lift and decides they are careless. A second view of the same moment reveals information outside his frame, turning a quick judgment into a question about the situation.',
    hook: 'Leo had already decided what kind of person the stranger was. Then the lift doors opened wider.',
    conflict: 'Leo wants a simple explanation for his delay, but his certainty outruns what he actually saw.',
    payoff: 'The story replaces a complete character verdict with one more question, without pretending every inconsiderate action has an innocent explanation.',
    scenes: ['Original expressive stickman Leo watches a held lift door', 'A close-up makes his quick interpretation visible', 'The frame widens to reveal a missing situational detail', 'The same action is replayed with a more cautious interpretation'],
    packaging: 'One lift doorway shown in a narrow and wider view with original character designs; no diagnosis or universal claim.',
    terms: ['fundamental attribution error', 'situational context'], lessonKeys: ['attribution_context'] }
);

STORY_SEEDS.push(...require('./competitor-story-opportunities'));

const SUBJECT_RULES = {
  spotlight: /spotlight effect|social anxiety|self consciousness/i,
  boundaries: /people.pleas|saying no|say no|say yes|boundar/i,
  procrastination: /procrastinat|urgent tasks|important work|emotion regulation|task avoidance/i,
  financial_comparison: /psychology of money|never feels rich/i,
  dissonance: /cognitive dissonance|self.justification/i,
  diffusion: /bystander effect|diffusion of responsibility/i,
  memory: /reconstructive memory|memory distortion/i,
  decision_fatigue: /decision fatigue/i,
  paleolithic_sewing: /paleolithic sewing|eyed needles|prehistoric clothing/i,
  altitude_adaptation: /epas1|high.altitude adaptation|denisovan.*adaptation/i,
  attribution_context: /fundamental attribution error|situational context/i
};
function subjectKeys(value) { return Object.entries(SUBJECT_RULES).filter(([_key, rule]) => rule.test(value)).map(([key]) => key); }
function evidenceAge(value) { return value && Number.isFinite(Date.parse(value)) ? Math.max(0, (Date.now() - Date.parse(value)) / 86400000) : null; }

class ChannelIntelligenceService {
  constructor(db, options = {}) {
    this.db = db;
    this.fetch = options.fetch || fetch;
    this.learning = new ChannelLearningEngine(db);
    this.strategy = new ContentStrategyAgent(db, {});
    this.pendingRecommendations = null;
    this.credentials = options.credentials || new CredentialManager();
    this.research = new CompetitorResearch(db, url => this.fetchPublic(url));
  }

  async getChannelEvidence() {
    const raw = await this.db.getSetting('channel_public_evidence');
    return raw ? JSON.parse(raw) : { status: 'not_onboarded', historicalVideos: [], videos: [], officialMeasurements: { available: false, views: null, impressions: null, ctr: null, retention: null, reason: 'Read-only Analytics authorization has not been connected.' } };
  }

  async onboardChannel(input = {}) {
    if (!/^UC[\w-]{22}$/.test(input.channelId || '')) fail('Provide a valid creator channel ID.');
    if (!Array.isArray(input.videos) || input.videos.length > 20 || input.videos.some(item => !/^[\w-]{11}$/.test(item.videoId || ''))) fail('Provide at most 20 valid historical video references.');
    const previous = await this.getChannelEvidence();
    if (previous.channelId && previous.channelId !== input.channelId) fail('Changing the connected channel requires a separately reviewed onboarding.', 409);
    const historicalVideos = input.videos.map(item => ({ videoId: item.videoId, historicalSubject: text(item.subject || '', 200, 'Historical subject'), provenance: 'creator_provided_historical_reference', providedAt: now() }));
    await this.db.setSetting('channel_public_evidence', JSON.stringify({ ...previous, channelId: input.channelId, historicalVideos, status: previous.identityVerified ? previous.status : 'historical_unverified' }), 'First-party historical and public channel evidence; separate from local productions.');
    return this.refreshChannelEvidence();
  }

  async refreshChannelEvidence() {
    const previous = await this.getChannelEvidence();
    if (!previous.channelId) fail('Onboard a creator-provided channel ID first.');
    try {
      const result = await this.credentials.readPublicChannelContext({ channelId: previous.channelId, videoIds: previous.historicalVideos.map(item => item.videoId) }, url => this.fetchPublic(url));
      const videos = result.videos.map(item => ({ ...item, subjects: subjectKeys(`${item.title || ''} ${previous.historicalVideos.find(reference => reference.videoId === item.videoId)?.historicalSubject || ''}`), subjectMappingMethod: 'editorial_title_and_creator_subject_mapping' }));
      const next = { ...result, videos, historicalVideos: previous.historicalVideos, status: 'public_identity_verified', revision: (previous.revision || 0) + 1, lastError: null };
      await this.db.setSetting('channel_public_evidence', JSON.stringify(next));
      return next;
    } catch (error) {
      await this.db.setSetting('channel_public_evidence', JSON.stringify({ ...previous, lastAttemptAt: now(), lastError: error.message, stale: true }));
      fail('Public channel verification failed. Historical references and earlier evidence were retained.', 502);
    }
  }

  async refreshReferenceFeed(id) {
    const reference = await this.getReference(id);
    if (reference.archived || reference.kind !== 'channel') fail('Choose an active channel reference.');
    const channelId = reference.metadata.verifiedChannelId;
    if (!channelId) fail('Resolve public channel identity before reading its feed.');
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const videos = parseYouTubeFeed(await this.fetchPublic(url), channelId);
    const metadata = { ...reference.metadata, recentVideos: videos, feedUrl: url, feedRetrievedAt: now(), feedCoverage: 'Up to 15 recent public entries; not complete inventory.' };
    await this.db.executeQuery('UPDATE channel_references SET metadata = ?, updated_at = ?, revision = revision + 1 WHERE id = ?', [JSON.stringify(metadata), now(), id]);
    return this.getReference(id);
  }

  validateCreativeDecision(input) {
    if (!input) return null;
    if (!STORY_SEEDS.some(seed => seed.key === input.targetTheme)) fail('Choose a supported story theme for this creative decision.');
    const result = { targetTheme: input.targetTheme };
    for (const field of ['openingAction', 'immediateConsequence', 'hook', 'visualBeat', 'rationale']) {
      result[field] = text(input[field] || '', 1000, field);
      if (!result[field]) fail(`A structured creative decision needs ${field}.`);
    }
    return result;
  }

  applyCreativeDecisions(seed, lessons) {
    const base = { openingAction: seed.openingAction || seed.scenes[0], immediateConsequence: seed.consequence || seed.conflict, hook: seed.hook, visualBeat: seed.scenes[0], payoff: seed.payoff };
    const applied = lessons.find(item => item.proposedChange.creativeDecision?.targetTheme === seed.key);
    if (!applied) return { ...base, appliedLessons: [], before: base };
    const patch = applied.proposedChange.creativeDecision;
    return { ...base, openingAction: patch.openingAction, immediateConsequence: patch.immediateConsequence, hook: patch.hook, visualBeat: patch.visualBeat,
      appliedLessons: [{ lessonId: applied.id, sourceUrl: applied.evidence.sourceUrl, competitorChannelId: applied.evidence.competitorChannelId || null, generationId: applied.evidence.generationId || null, approvalStatus: applied.status, humanApproval: (applied.evidence.generationId ? applied.status === 'approved' : applied.evidence.creatorApproved) ? 'approved' : 'pending', inspectionMethod: applied.evidence.inspectionMethod || applied.evidence.basis, rationale: patch.rationale }], before: base };
  }

  async initialize() {
    const profile = await this.db.getChannelProfile();
    if (!profile.revision) {
      await this.db.saveChannelProfile({
        channelName: profile.channel_name === 'My YouTube Channel' ? 'Mind Decode US' : profile.channel_name,
        language: 'English', defaultStyle: 'explainer',
        targetAudience: profile.target_audience === 'General audience' ? 'English-speaking viewers curious about human history, psychology and science' : profile.target_audience,
        editorialDirection: 'Human History, Psychology and Science through original stickman-animated storytelling.',
        creativePreferences: 'Original expressive stickman characters, rich environments, clear historical settings where justified, meaningful actions and props, purposeful close-ups and visual progression. Normally aim for 80–90% main-story illustration screen time, flexibly, with supporting diagrams where useful. Preserve approved character references. No copied compositions, generic intros, invented authority, giant overlays or repeated-image cycling.',
        editorialMetadata: DEFAULT_EDITORIAL_METADATA,
        visualStyle: profile.visual_style === 'Clean, high-contrast, and readable' ? 'Original expressive stickman animation with rich settings, meaningful props and purposeful visual progression' : profile.visual_style,
        timezone: 'Asia/Karachi'
      });
    }
  }

  parseReference(row) {
    return row ? { ...row, archived: Boolean(row.archived), metadata: JSON.parse(row.metadata), reviewStates: JSON.parse(row.review_states) } : null;
  }
  async getReference(id) {
    const row = await this.db.getRow('SELECT * FROM channel_references WHERE id = ? AND channel_id = ?', [id, CHANNEL]);
    if (!row) fail('Reference not found', 404);
    return this.parseReference(row);
  }
  async listReferences() {
    const rows = await this.db.getAllRows('SELECT * FROM channel_references WHERE channel_id = ? ORDER BY archived, updated_at DESC, id', [CHANNEL]);
    return rows.map(row => this.parseReference(row));
  }
  async addReference(input = {}) {
    const parsed = parseYouTubeReference(input.url);
    const generation = await this.research.generation();
    if (generation?.approvedOnly && !APPROVED_COMPETITORS.some(item => item.url.toLowerCase() === parsed.url.toLowerCase())) fail('The creator-approved active set is locked to four channels. Other discoveries can be inspected as untracked search results; they cannot be auto-added.', 409);
    if (generation?.approvedOnly) {
      const approved = (await this.listReferences()).find(ref => ref.canonical_url.toLowerCase() === parsed.url.toLowerCase());
      if (approved) return approved;
      fail('Approved source is not initialized; replace the set transactionally.', 409);
    }
    const existing = await this.db.getRow('SELECT * FROM channel_references WHERE channel_id=? AND canonical_url=?', [CHANNEL, parsed.url]);
    if (existing) return this.parseReference(existing);
    if (!CATEGORIES.includes(input.category)) fail('Choose a supported psychology, history/evolution, archaeology/science or adjacent illustrated reference category.');
    const notes = text(input.notes || '', 4000, 'Notes');
    const id = `reference_${hash([CHANNEL, parsed.url]).slice(0, 24)}`;
    await this.db.executeQuery(`INSERT OR IGNORE INTO channel_references
      (id, channel_id, kind, canonical_url, external_id, category, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, CHANNEL, parsed.kind, parsed.url, parsed.externalId, input.category, notes, now(), now()]);
    return this.getReference(id);
  }
  async updateReference(id, input = {}) {
    const current = await this.getReference(id);
    if (current.metadata.generationId && input.archived === true) fail('The active four-channel creator selection requires an explicit set replacement, not an accidental archive.', 409);
    if (input.category !== undefined && !CATEGORIES.includes(input.category)) fail('Invalid category');
    if (input.archived !== undefined && typeof input.archived !== 'boolean') fail('archived must be true or false');
    const notes = input.notes === undefined ? current.notes : text(input.notes, 4000, 'Notes');
    if (input.creatorConfirmed !== undefined) {
      if (typeof input.creatorConfirmed !== 'boolean') fail('creatorConfirmed must be true or false');
      if (input.creatorConfirmed && !current.metadata.identityVerified) fail('Resolve public channel identity before creator confirmation.');
      current.metadata.creatorConfirmation = { confirmed: input.creatorConfirmed, at: now(), method: 'creator_attestation' };
      await this.db.executeQuery('UPDATE channel_references SET metadata = ? WHERE id = ?', [JSON.stringify(current.metadata), id]);
    }
    await this.db.executeQuery(`UPDATE channel_references SET category = ?, notes = ?, archived = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
      [input.category || current.category, notes, Number(input.archived ?? current.archived), now(), id]);
    return this.getReference(id);
  }

  async fetchPublic(url, json = false) {
    const response = await this.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Accept: json ? 'application/json' : 'text/html' } });
    if (!response.ok) fail(`Public metadata unavailable (HTTP ${response.status}). Saved reference retained.`, 502);
    const reader = response.body.getReader();
    const chunks = []; let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 4 * 1024 * 1024) fail('Public metadata response exceeded 4 MB', 502);
        chunks.push(Buffer.from(value));
      }
    } finally { await reader.cancel(); }
    const body = Buffer.concat(chunks).toString('utf8');
    return json ? JSON.parse(body) : body;
  }

  async inspectMetadata(id) {
    const current = await this.getReference(id);
    if (current.archived) fail('Restore this reference before refreshing metadata.');
    try {
      let metadata;
      if (current.kind === 'video') {
        const data = await this.fetchPublic(`https://www.youtube.com/oembed?url=${encodeURIComponent(current.canonical_url)}&format=json`, true);
        if (!data.title || data.provider_name !== 'YouTube') fail('No usable YouTube metadata returned.', 502);
        metadata = {
          title: text(data.title, 1000, 'Public title'), author: String(data.author_name || '').slice(0, 500),
          authorUrl: null, thumbnailUrl: safeThumbnail(data.thumbnail_url), description: null,
          publicStatistics: null, identityVerified: false,
          unavailable: ['Description and public statistics are not supplied by oEmbed.', 'No full-video review has been performed by this fetch.']
        };
        try { metadata.authorUrl = parseYouTubeReference(data.author_url).url; } catch { /* Optional field. */ }
        const referenceRows = await this.listReferences();
        const feedEntry = referenceRows.flatMap(item => item.metadata.recentVideos || []).find(item => item.videoId === current.external_id);
        metadata.publishedAt = feedEntry?.publishedAt || null;
      } else {
        const html = await this.fetchPublic(current.canonical_url);
        const title = meta(html, 'og:title');
        if (!title) fail('YouTube did not return a usable public channel page. Try again later.', 502);
        const identity = html.match(/(?:"externalId"\s*:\s*"|itemprop="channelId" content=")(UC[\w-]{22})/);
        metadata = {
          title: title.slice(0, 1000), description: (meta(html, 'og:description') || '').slice(0, 5000) || null,
          thumbnailUrl: safeThumbnail(meta(html, 'og:image')), verifiedChannelId: identity?.[1] || null,
          identityVerified: Boolean(identity), publicStatistics: null,
          unavailable: ['Public statistics unavailable in this metadata adapter.', 'Category is the creator’s classification, not independent competitor verification.']
        };
      }
      if (current.metadata.generationId && metadata.verifiedChannelId !== current.metadata.verifiedChannelId) fail('Approved channel identity changed; earlier evidence retained.', 409);
      metadata = { ...current.metadata, ...metadata };
      metadata.sourceUrl = current.canonical_url;
      if (metadata.verifiedChannelId && metadata.verifiedChannelId === current.metadata.verifiedChannelId) {
        metadata.creatorConfirmation = current.metadata.creatorConfirmation;
        metadata.recentVideos = current.metadata.recentVideos;
        metadata.feedUrl = current.metadata.feedUrl;
        metadata.feedRetrievedAt = current.metadata.feedRetrievedAt;
        metadata.feedCoverage = current.metadata.feedCoverage;
      }
      metadata.retrievedAt = now();
      metadata.sourceType = 'public_youtube_metadata';
      const states = { ...current.reviewStates, METADATA_INSPECTED: { at: metadata.retrievedAt, method: 'public_metadata_fetch' } };
      await this.db.executeQuery(`UPDATE channel_references SET metadata = ?, review_states = ?, last_attempt_at = ?, last_error = NULL, updated_at = ?, revision = revision + 1 WHERE id = ?`,
        [JSON.stringify(metadata), JSON.stringify(states), metadata.retrievedAt, metadata.retrievedAt, id]);
      return this.getReference(id);
    } catch (error) {
      await this.db.executeQuery('UPDATE channel_references SET last_attempt_at = ?, last_error = ? WHERE id = ?', [now(), 'Metadata could not be retrieved. Prior metadata and review states retained; retry when public access is available.', id]);
      fail(error.status ? error.message : 'Public YouTube metadata could not be reached. Reference retained; retry later.', error.status || 502);
    }
  }

  async recordReview(id, input = {}) {
    const current = await this.getReference(id);
    if (!['THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED'].includes(input.state)) fail('Choose a supported creator review state.');
    if (current.archived) fail('Restore this reference before reviewing.');
    if (input.confirmed !== true) fail('Explicit creator confirmation is required.');
    if (input.state === 'FULL_VIDEO_REVIEWED' && current.kind !== 'video') fail('Full-video review applies to an individual video.');
    if (input.state === 'THUMBNAIL_INSPECTED' && !current.metadata.thumbnailUrl) fail('Fetch an available thumbnail before confirming inspection.');
    const note = text(input.note || '', 4000, 'Review note');
    if (!note) fail('Record what you actually reviewed.');
    const states = { ...current.reviewStates, [input.state]: { at: now(), method: 'creator_attestation', note, referenceRevision: current.revision } };
    await this.db.executeQuery('UPDATE channel_references SET review_states = ?, updated_at = ?, revision = revision + 1 WHERE id = ?', [JSON.stringify(states), now(), id]);
    return this.getReference(id);
  }

  async saveLesson(id, input = {}) {
    const reference = await this.getReference(id);
    if (reference.archived) fail('Restore this reference before saving a new lesson.');
    const finding = text(input.finding, 2000, 'Creative finding');
    const application = text(input.application, 2000, 'Original application');
    const uncertainty = text(input.uncertainty, 1000, 'Uncertainty');
    const topic = text(input.topic, 200, 'Relevant topic');
    const creativeDecision = this.validateCreativeDecision(input.creativeDecision);
    const profile = await this.db.getChannelProfile();
    const generation = await this.research.generation();
    const targetSeed = STORY_SEEDS.find(seed => seed.key === creativeDecision?.targetTheme);
    const observer = input.observer === 'assistant' ? 'assistant' : 'creator';
    if (!finding || !application || !uncertainty || !topic) fail('Finding, original application, topic and uncertainty are required.');
    const basis = input.basis;
    if (!['METADATA_INSPECTED', 'THUMBNAIL_INSPECTED', 'FULL_VIDEO_REVIEWED', 'CREATOR_NOTE'].includes(basis)) fail('Choose an honest observation basis.');
    if (basis !== 'CREATOR_NOTE' && !reference.reviewStates[basis]) fail('Complete the chosen inspection before citing it.');
    const fingerprint = `creative_${hash([CHANNEL, id, basis, finding, application, topic, uncertainty, creativeDecision])}`;
    const existing = await this.db.getRow('SELECT id FROM learning_recommendations WHERE fingerprint = ?', [fingerprint]);
    if (existing) return this.db.getLearningRecommendation(existing.id);
    const lesson = await this.learning.saveCreativeObservation({
      fingerprint, title: finding, rationale: application,
      evidence: {
        channelId: CHANNEL, referenceId: id, referenceRevision: reference.revision,
        sourceUrl: reference.canonical_url, sourceTitle: reference.metadata.title || reference.external_id,
        retrievedAt: reference.metadata.retrievedAt || null, observedAt: now(), basis, topic, uncertainty,
        publishedAt: reference.metadata.publishedAt || null,
        profileRevision: profile.revision, strategyVersion: profile.editorialMetadata?.strategyVersion || 'legacy',
        generationId: generation?.id || null,
        contentPillars: targetSeed?.pillars || inferContentPillars(topic),
        kind: observer === 'assistant' ? 'assistant_metadata_observation' : 'creator_creative_observation',
        observer, creatorApproved: observer === 'creator', measuredAudienceResult: false,
        inspectionMethod: basis === 'METADATA_INSPECTED' ? 'public_metadata_text_analysis' : basis === 'CREATOR_NOTE' ? 'creator_note_only' : 'creator_review_attestation'
      },
      proposedChange: { target: 'script_planning', application, topic, creativeDecision, autoApply: false }
    });
    const states = { ...reference.reviewStates, CREATIVE_LESSON_SAVED: { at: now(), lessonId: lesson.id } };
    await this.db.executeQuery('UPDATE channel_references SET review_states = ?, updated_at = ?, revision = revision + 1 WHERE id = ?', [JSON.stringify(states), now(), id]);
    return lesson;
  }

  async recommendations() {
    if (this.pendingRecommendations) return this.pendingRecommendations;
    this.pendingRecommendations = this.buildRecommendations();
    try { return await this.pendingRecommendations; } finally { this.pendingRecommendations = null; }
  }
  async buildRecommendations() {
    const generation = await this.research.generation();
    const profile = await this.db.getChannelProfile();
    const [allMemory, channel, references] = await Promise.all([this.learning.getCreativeMemory(CHANNEL, { includePending: true }), this.getChannelEvidence(), this.listReferences()]);
    const memory = allMemory.filter(item => {
      const reference = references.find(source => source.id === item.evidence.referenceId);
      return reference && !reference.archived && (reference.canonical_url === item.evidence.sourceUrl || reference.metadata.catalog?.some(video => video.url === item.evidence.sourceUrl));
    });
    const feedbackRaw = await this.db.getSetting('channel_editorial_feedback');
    const feedback = feedbackRaw ? JSON.parse(feedbackRaw) : [];
    const published = (channel.videos || []).filter(item => item.identityVerified && item.publicationStatus === 'public_published');
    const historical = channel.historicalVideos || [];
    const coveredSubjects = new Set([...published.flatMap(item => item.subjects || subjectKeys(item.title || '')), ...historical.flatMap(item => subjectKeys(item.historicalSubject || ''))]);
    const revision = await this.db.getRow('SELECT recorded_at FROM channel_profile_revisions WHERE channel_id = ? AND revision = ?', [CHANNEL, profile.revision]);
    const context = `${profile.editorial_direction} ${profile.target_audience} ${profile.goal}`;
    const editorial = profile.editorialMetadata || {};
    const activePillars = editorial.contentPillars || inferContentPillars(context);
    const researchRaw = await this.db.getSetting('editorial_research_sources');
    const researchSources = researchRaw ? JSON.parse(researchRaw) : [];
    if (!activePillars.length) {
      await this.db.executeQuery("UPDATE content_ideas SET status = 'superseded' WHERE recommendation_key IS NOT NULL AND status = 'recommended'");
      return [];
    }
    const candidates = [];
    const exclusions = [];
    const eligible = [];
    for (const seed of STORY_SEEDS) {
      if (generation ? seed.competitorEra !== 'four_channel_v1' : seed.competitorEra) continue;
      const pillars = seed.pillars || ['psychology_behavior'];
      if (!pillars.some(id => activePillars.includes(id))) continue;
      if ((profile.bannedTopics || []).some(term => term.trim() && `${seed.title} ${seed.topic} ${seed.premise}`.toLowerCase().includes(term.toLowerCase().trim()))) continue;
      const keys = seed.lessonKeys || [seed.key];
      const repeats = keys.filter(key => coveredSubjects.has(key));
      const declined = feedback.find(item => item.theme === seed.key && ['reject', 'too_similar'].includes(item.decision));
      if (repeats.length || declined) {
        exclusions.push({ theme: seed.key, title: seed.title, reason: declined ? 'Creator feedback excludes this mechanism.' : 'Same subject or mechanism appears in published or creator-provided historical subjects.', matchedSubjects: repeats,
          sourceVideoIds: published.filter(video => video.subjects?.some(key => repeats.includes(key))).map(video => video.videoId) });
        continue;
      }
      const lessons = memory.filter(item => {
        const targeted = item.proposedChange.creativeDecision?.targetTheme;
        return (targeted ? targeted === seed.key : seed.terms.some(term => `${item.evidence.topic} ${item.title}`.toLowerCase().includes(term))) &&
          (item.evidence.basis === 'CREATOR_NOTE' || (evidenceAge(item.evidence.retrievedAt) !== null && evidenceAge(item.evidence.retrievedAt) <= 90));
      });
      const research = researchSources.filter(source => seed.primarySourceKeys?.includes(source.key) && source.url && source.retrievedAt);
      eligible.push({ seed, lessons, research, pillars });
    }
    // Editorial ordering: actionable source-backed story decisions first, then distinct eligible mechanisms.
    // This is not a demand, SEO, CTR or performance score.
    const preference = key => ({ explore: 1, defer: -1 }[feedback.find(item => item.theme === key)?.decision] || 0);
    const selected = [], coveredPillars = new Set();
    const currentStrategy = item => Number(Boolean(editorial.strategyVersion && item.seed.editorialVersion === editorial.strategyVersion));
    while (eligible.length && selected.length < 3) {
      eligible.sort((a, b) => preference(b.seed.key) - preference(a.seed.key)
        || currentStrategy(b) - currentStrategy(a)
        || Number(Boolean(b.research.length)) - Number(Boolean(a.research.length))
        || b.pillars.filter(id => !coveredPillars.has(id)).length - a.pillars.filter(id => !coveredPillars.has(id)).length
        || Number(b.lessons.some(item => item.proposedChange.creativeDecision)) - Number(a.lessons.some(item => item.proposedChange.creativeDecision)));
      const next = eligible.shift(); selected.push(next); next.pillars.forEach(id => coveredPillars.add(id));
    }
    const selectionContext = { channelId: channel.channelId || null, coveredSubjects: [...coveredSubjects], published: published.map(item => ({ id: item.videoId, title: item.title, subjects: item.subjects, publishedAt: item.publishedAt })), feedback: feedback.filter(item => ['reject', 'too_similar'].includes(item.decision)).map(item => ({ theme: item.theme, decision: item.decision, note: item.note })) };
    for (const { seed, lessons, research, pillars } of selected) {
      const storyDecision = this.applyCreativeDecisions(seed, lessons);
      const evidence = [{
        sourceType: 'creator_channel_profile', channelId: CHANNEL, revision: profile.revision,
        title: `${profile.channel_name}: creator editorial direction`, url: null,
        retrievedAt: revision?.recorded_at || null, excerpt: profile.editorial_direction
      }, ...lessons.map(item => ({
        sourceType: item.evidence.kind || 'creator_creative_observation', lessonId: item.id, revision: item.evidence.referenceRevision,
        title: item.evidence.sourceTitle, url: item.evidence.sourceUrl, retrievedAt: item.evidence.retrievedAt,
        observedAt: item.evidence.observedAt, basis: item.evidence.basis, publishedAt: item.evidence.publishedAt || null,
        finding: item.title, application: item.rationale, uncertainty: item.evidence.uncertainty, inspectionMethod: item.evidence.inspectionMethod
      })), ...research.map(source => ({ ...source, sourceType: 'scholarly_research', role: 'Supports a bounded factual or interpretive claim; not audience demand or proof of a dramatized scene.' })), ...published.map(item => ({ sourceType: 'first_party_published_subject', title: item.title, url: item.url, retrievedAt: item.retrievedAt, publishedAt: item.publishedAt, basis: 'METADATA_INSPECTED', role: 'Avoid repeating an already published mechanism; not evidence of audience demand.' }))];
      const fingerprint = hash([CHANNEL, generation?.id || null, seed, profile.revision, lessons.map(item => [item.fingerprint, item.status, item.evidence, item.proposedChange]), research, selectionContext]);
      const recommendationKey = `editorial_${seed.key}_${fingerprint}`;
      const id = `idea_${fingerprint.slice(0, 24)}`;
      const candidate = {
        ...seed, hook: storyDecision.hook, scenes: [storyDecision.visualBeat, ...seed.scenes.slice(1)], storyDecision,
        channelId: CHANNEL, profileRevision: profile.revision, evidence, generationId: generation?.id || null,
        fit: `${profile.channel_name}: ${pillars.map(id => CONTENT_PILLARS.find(pillar => pillar.id === id)?.label).join(' + ')} through ${editorial.visualPolicy?.format === 'original_stickman_animation' ? 'original stickman storytelling' : 'original illustrated storytelling'}. The question, situation and payoff follow the creator brief.`,
        pillars, narrativeMode: seed.narrativeMode || 'fictional_everyday', reconstruction: seed.reconstruction || null,
        visualPolicy: editorial.visualPolicy || null, evidencePolicy: editorial.evidencePolicy || EVIDENCE_POLICY,
        identityBinding: editorial.identityBinding || null, strategyVersion: editorial.strategyVersion || 'legacy',
        label: 'Provisional · local editorial candidate',
        freshness: { profileRecordedAt: revision?.recorded_at || null, channelRetrievedAt: channel.retrievedAt || null, publicEvidenceRetrievedAt: lessons.map(item => item.evidence.retrievedAt).filter(Boolean) },
        uncertainty: ['No live demand, search-volume, CTR or retention evidence is available for this recommendation.',
          seed.reconstruction ? 'Illustrative scenes are not recovered historical events or individual scientific cases. Full source-level checks are required before script claims; no invented discoveries, dates or dialogue.' : 'The story is fictional and original; its psychological explanation needs factual research before production.',
          ...research.map(item => item.uncertainty), ...lessons.map(item => item.evidence.uncertainty)],
        learningIds: lessons.map(item => item.id), createdAt: now(), schemaVersion: 2,
        selectionReasons: [coveredSubjects.size ? 'Different mechanism from the current published/historical subject catalog.' : 'No published subject catalog is available; originality coverage is incomplete.',
          research.length ? `${research.length} scholarly source(s) support bounded claims; reconstruction remains labelled.` : lessons.length ? `${lessons.length} relevant recent observation(s); their uncertainty is retained.` : 'No recent applicable competitor lesson; editorial brief and publication coverage only.',
          'Pillar diversity is considered among relevant eligible candidates; no fixed one-card-per-pillar quota.',
          storyDecision.appliedLessons.length ? 'A saved lesson changes a concrete opening action and consequence.' : 'Original visible story beats are available for creator review.'],
        selectionContext, exclusions, strongestProvisional: candidates.length === 0,
        editorialDirection: profile.editorial_direction, creativePreferences: profile.creative_preferences, language: profile.language
      };
      candidate.creativeInsights = lessons.map(lesson => ({ lessonId: lesson.id, sourceUrl: lesson.evidence.sourceUrl, observation: lesson.title, hypothesis: lesson.evidence.hypothesis, approvalStatus: lesson.status, generationId: lesson.evidence.generationId }));
      candidate.storyboardPlan = buildOriginalStoryboard(candidate, lessons);
      if ((await this.research.generation())?.id !== generation?.id) fail('Competitor generation changed; discard stale planning and refresh.', 409);
      await this.db.executeQuery(`INSERT OR IGNORE INTO content_ideas
        (id, topic, angle, style, status, rationale, planning_context, recommendation_key) VALUES (?, ?, ?, ?, 'recommended', ?, ?, ?)`,
      [id, seed.title, seed.topic, candidate.narrativeMode === 'fictional_everyday' ? 'story' : 'explainer', candidate.fit, JSON.stringify(candidate), recommendationKey]);
      await this.db.executeQuery("UPDATE content_ideas SET status = 'recommended' WHERE recommendation_key = ? AND status = 'superseded'", [recommendationKey]);
      const row = await this.db.getRow('SELECT * FROM content_ideas WHERE recommendation_key = ?', [recommendationKey]);
      candidates.push({ id: row.id, status: row.status, ...JSON.parse(row.planning_context), strongestProvisional: candidates.length === 0 });
    }
    const currentIds = candidates.map(item => item.id);
    await this.db.executeQuery(`UPDATE content_ideas SET status = 'superseded' WHERE recommendation_key IS NOT NULL AND status = 'recommended' AND id NOT IN (${currentIds.length ? currentIds.map(() => '?').join(',') : "''"})`, currentIds);
    return candidates;
  }

  async reviewRecommendation(id, input = {}) {
    const row = await this.db.getRow('SELECT * FROM content_ideas WHERE id = ? AND recommendation_key IS NOT NULL', [id]);
    if (!row) fail('Recommendation not found', 404);
    const context = JSON.parse(row.planning_context);
    if (context.channelId !== CHANNEL) fail('Recommendation belongs to another channel', 404);
    const current = await this.recommendations();
    if (!current.some(item => item.id === id)) fail('Evidence or channel preferences changed. Review the current Home cards.', 409);
    const note = input.note === undefined ? null : text(input.note, 4000, 'Creator review note');
    if (input.decision !== undefined && !['explore', 'defer', 'reject', 'too_similar'].includes(input.decision)) fail('Invalid creator feedback decision.');
    if (note !== null) {
      context.creatorReview = { note, at: now(), decision: input.decision || 'explore', action: 'saved_for_planning', productionAuthorized: false, publicationAuthorized: false };
      await this.db.executeQuery("UPDATE content_ideas SET status = 'reviewed', planning_context = ?, updated_at = ? WHERE id = ?", [JSON.stringify(context), now(), id]);
      if (input.decision) {
        const raw = await this.db.getSetting('channel_editorial_feedback');
        const previous = raw ? JSON.parse(raw) : [];
        await this.db.setSetting('channel_editorial_feedback', JSON.stringify([...previous.filter(item => item.theme !== context.key), { theme: context.key, decision: input.decision, note, at: now(), source: 'creator_topic_review' }]));
      }
    }
    return { id, status: note === null ? row.status : 'reviewed', ...context, productionAuthorized: false, publicationAuthorized: false };
  }

  async getPlanningContext(topic) {
    const profile = await this.db.getChannelProfile();
    const allMemory = await this.learning.getCreativeMemory(CHANNEL);
    const keywords = this.strategy.extractKeywords(topic);
    const memory = allMemory.filter(item => keywords.some(term => `${item.evidence.topic} ${item.title}`.toLowerCase().includes(term)));
    const rows = await this.db.getAllRows("SELECT id, planning_context FROM content_ideas WHERE topic = ? AND status = 'reviewed' ORDER BY updated_at DESC LIMIT 1", [topic]);
    const selected = rows[0] ? { id: rows[0].id, ...JSON.parse(rows[0].planning_context) } : null;
    const requiresReReview = selected ? !(await this.recommendations()).some(item => item.id === selected.id) : false;
    return {
      channelId: CHANNEL, profileRevision: profile.revision, language: profile.language,
      editorialMetadata: profile.editorialMetadata || {},
      competitorGeneration: await this.research.generation(),
      originalVisualBible: JSON.parse(await this.db.getSetting('original_visual_bible') || 'null'),
      editorialDirection: profile.editorial_direction, creativePreferences: profile.creative_preferences,
      creatorReviewedCandidate: selected,
      storyDecision: requiresReReview ? null : selected?.storyDecision || null,
      requiresReReview,
      sourceTrace: selected?.storyDecision?.appliedLessons || [],
      creativeMemory: memory.map(item => ({ id: item.id, finding: item.title, application: item.rationale, evidence: item.evidence })),
      policy: 'Creator observations are hypotheses, separate from measured audience results. No model weights have been retrained.'
    };
  }

  async previewRecommendation(id, save = false) {
    const candidate = await this.reviewRecommendation(id);
    const creativeContext = { profileRevision: candidate.profileRevision, language: candidate.language, creatorReviewedCandidate: candidate,
      editorialMetadata: (await this.db.getChannelProfile()).editorialMetadata || {},
      competitorGeneration: await this.research.generation(), originalVisualBible: JSON.parse(await this.db.getSetting('original_visual_bible') || 'null'),
      storyDecision: candidate.storyDecision, sourceTrace: candidate.storyDecision.appliedLessons, previewOnly: true, requiresReReview: false };
    const request = ScriptWriterAgent.prepareScriptRequest({ topic: candidate.title, contentType: 'Story', creativeContext }, { preview: true });
    const preview = { at: now(), method: 'deterministic_real_script_request_consumer', modelUsed: false, creatorApproval: false,
      productionAuthorized: false, openingConcept: `${request.storyPlan.openingAction} ${request.storyPlan.immediateConsequence}`, scriptRequest: request };
    if (save) {
      const row = await this.db.getRow('SELECT planning_context FROM content_ideas WHERE id = ?', [id]);
      const stored = JSON.parse(row.planning_context);
      await this.db.executeQuery('UPDATE content_ideas SET planning_context = ? WHERE id = ?', [JSON.stringify({ ...stored, planningPreview: preview }), id]);
    }
    return preview;
  }

  async summary() {
    const [references, memory, recommendations, profile, channel] = await Promise.all([
      this.listReferences(), this.learning.getCreativeMemory(CHANNEL, { includePending: true }), this.recommendations(), this.db.getChannelProfile(), this.getChannelEvidence()
    ]);
    const active = references.filter(item => !item.archived);
    return { profile, references, memory, recommendations, channel, taxonomy: CONTENT_PILLARS,
      competitorGeneration: await this.research.generation(), visualBible: JSON.parse(await this.db.getSetting('original_visual_bible') || 'null'),
      storyThemes: STORY_SEEDS.map(seed => ({ key: seed.key, title: seed.title })),
      coverage: {
        tracked: active.length, archived: references.length - active.length,
        ...Object.fromEntries(REVIEW_STATES.map(state => [state, active.filter(item => item.reviewStates[state]).length])),
        liveDemandAvailable: false, measuredAudienceResults: 'Available only through the existing official analytics workflow.'
      }
    };
  }
}

module.exports = { ChannelIntelligenceService, parseYouTubeReference, safeThumbnail, REVIEW_STATES };
