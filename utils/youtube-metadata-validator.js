const MAX_TITLE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_TAGS_LENGTH = 450;

function removeControlCharacters(value, replacement = '', keepLines = false) {
  return Array.from(String(value ?? '')).map(character => {
    const code = character.charCodeAt(0);
    if (keepLines && code === 10) return character;
    return code <= 31 || code === 127 ? replacement : character;
  }).join('');
}

function cleanText(value) {
  return removeControlCharacters(value, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeTags(input) {
  const values = Array.isArray(input) ? input : String(input || '').split(',');
  const unique = [];
  const seen = new Set();
  let totalLength = 0;

  for (const value of values) {
    const tag = Array.from(cleanText(value).replace(/^#+/, '').replaceAll('"', '')).slice(0, 100).join('').trim();
    const key = tag.toLowerCase();
    if (!tag || (tag.length === 1 && tag.charCodeAt(0) <= 255) || seen.has(key)) continue;
    const nextLength = totalLength + Array.from(tag).length + (tag.includes(' ') ? 2 : 0) + (unique.length ? 1 : 0);
    if (unique.length >= 30) break;
    if (nextLength > MAX_TAGS_LENGTH) continue;
    unique.push(tag);
    seen.add(key);
    totalLength = nextLength;
  }

  return unique;
}

function normalizeYouTubeMetadata(metadata = {}) {
  const snippet = metadata?.snippet || metadata?.seo || metadata || {};
  return {
    title: cleanText(snippet.title),
    description: removeControlCharacters(String(snippet.description ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' '), '', true).trim(),
    tags: normalizeTags(snippet.tags),
    categoryId: String(snippet.categoryId ?? snippet.metadata?.category ?? '22').trim(),
    defaultLanguage: String(snippet.defaultLanguage ?? snippet.metadata?.language ?? 'en').trim(),
    defaultAudioLanguage: String(snippet.defaultAudioLanguage ?? snippet.metadata?.language ?? 'en').trim()
  };
}

function validateYouTubeMetadata(metadata = {}) {
  const value = normalizeYouTubeMetadata(metadata);
  const errors = [];
  const warnings = [];

  if (!value.title) errors.push('A video title is required.');
  if (Array.from(value.title).length > MAX_TITLE_LENGTH) errors.push(`Title exceeds ${MAX_TITLE_LENGTH} characters.`);
  if (/[<>]/.test(value.title)) errors.push('Title cannot contain < or >.');
  if (/[<>]/.test(value.description)) errors.push('Description cannot contain < or >.');
  if (!value.description) warnings.push('The video description is empty.');
  if (Array.from(value.description).length > MAX_DESCRIPTION_LENGTH) errors.push(`Description exceeds ${MAX_DESCRIPTION_LENGTH} characters.`);
  if (!/^\d{1,3}$/.test(value.categoryId)) errors.push('YouTube category must be a numeric category ID.');
  if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.defaultLanguage)) errors.push('Default language must be a valid language code.');
  if (value.tags.length < 3) warnings.push('Fewer than three usable tags remain after validation.');

  return { valid: errors.length === 0, errors, warnings, value };
}

function assertValidYouTubeMetadata(metadata = {}) {
  const result = validateYouTubeMetadata(metadata);
  if (!result.valid) {
    const error = new Error(`YouTube metadata is invalid: ${result.errors.join(' ')}`);
    error.code = 'INVALID_YOUTUBE_METADATA';
    error.validation = result;
    throw error;
  }
  return result;
}

module.exports = {
  extractYouTubeJSON,
  publicYouTubeCount,
  parsePublicYouTubeVideo,
  parseYouTubeFeed,
  MAX_TITLE_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_TAGS_LENGTH,
  normalizeTags,
  normalizeYouTubeMetadata,
  validateYouTubeMetadata,
  assertValidYouTubeMetadata
};
// Public page/feed parsing is read-only. Never execute embedded page JavaScript.
function extractYouTubeJSON(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at + marker.length);
  if (start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < html.length; i++) {
    const character = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === '{') depth++;
    else if (character === '}' && --depth === 0) {
      try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

function publicYouTubeCount(value) {
  if (value === null || value === undefined || !/^\d+$/.test(String(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function parsePublicYouTubeVideo(html, expectedId, expectedChannelId = null) {
  const player = extractYouTubeJSON(html, 'ytInitialPlayerResponse =') || extractYouTubeJSON(html, 'ytInitialPlayerResponse=');
  const details = player?.videoDetails;
  const publication = player?.microformat?.playerMicroformatRenderer;
  const matched = details?.videoId === expectedId && (!expectedChannelId || details.channelId === expectedChannelId);
  const accessible = matched && player?.playabilityStatus?.status === 'OK';
  return {
    videoId: expectedId, url: `https://www.youtube.com/watch?v=${expectedId}`,
    title: matched ? details.title : null, channelId: matched ? details.channelId : null,
    description: matched ? String(details.shortDescription || '').slice(0, 8000) : null,
    identityVerified: Boolean(matched), availability: accessible ? 'publicly_accessible' : 'unverified_or_unavailable',
    publicationStatus: accessible && publication?.isUnlisted === false && publication.publishDate ? 'public_published' : accessible && publication?.isUnlisted === true ? 'unlisted' : 'unknown',
    publishedAt: matched && publication?.publishDate ? publication.publishDate : null,
    publicViews: accessible ? publicYouTubeCount(details.viewCount) : null,
    measurementSource: 'youtube_public_page_counter', impressions: null, ctr: null, retention: null,
    sourceType: 'first_party_public_metadata', inspectionMethod: 'public_page_metadata_only',
    missing: ['Official impressions, CTR and retention require an explicitly authorized read-only Analytics connection.']
  };
}

function parseYouTubeFeed(xml, channelId) {
  const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const actualId = xml.match(/<yt:channelId>([^<]+)<\/yt:channelId>/)?.[1];
  if (actualId !== channelId && `UC${actualId}` !== channelId) throw new Error('Public feed channel identity did not match the requested channel.');
  if ([...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].some(match => match[1].match(/<yt:channelId>([^<]+)/)?.[1] !== channelId)) throw new Error('A public feed entry belongs to another channel.');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 15).map(match => ({
    videoId: match[1].match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
    title: decode(match[1].match(/<title>([\s\S]*?)<\/title>/)?.[1] || ''),
    publishedAt: match[1].match(/<published>([^<]+)<\/published>/)?.[1] || null,
    sourceType: 'public_channel_feed', inspectionMethod: 'feed_metadata_only'
  })).filter(item => item.videoId);
}
