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
  const values = Array.isArray(input)
    ? input.filter(value => typeof value === 'string')
    : typeof input === 'string'
      ? input.split(',')
      : [];
  const unique = [];
  const seen = new Set();
  let totalLength = 0;

  for (const value of values) {
    // Quotes go first, so that a hash inside them is still a leading hash.
    const text = cleanText(value).replaceAll('"', '').trim().replace(/^#+/, '');
    const tag = Array.from(text).slice(0, 100).join('').trim();
    const key = tag.normalize('NFC').toLowerCase();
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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveMetadataSource(metadata) {
  if (!isPlainObject(metadata)) return {};
  if (metadata.snippet !== undefined && metadata.snippet !== null) {
    return isPlainObject(metadata.snippet) ? metadata.snippet : {};
  }
  if (metadata.seo !== undefined && metadata.seo !== null) {
    return isPlainObject(metadata.seo) ? metadata.seo : {};
  }
  return metadata;
}

function normalizeYouTubeMetadata(metadata = {}) {
  const snippet = resolveMetadataSource(metadata);
  return {
    title: typeof snippet.title === 'string' ? cleanText(snippet.title) : '',
    description: typeof snippet.description === 'string'
      ? removeControlCharacters(snippet.description.replace(/\r\n?/g, '\n').replace(/\t/g, ' '), '', true).trim()
      : '',
    tags: normalizeTags(snippet.tags),
    categoryId: String(snippet.categoryId ?? snippet.metadata?.category ?? '22').trim(),
    defaultLanguage: String(snippet.defaultLanguage ?? snippet.metadata?.language ?? 'en').trim(),
    defaultAudioLanguage: String(snippet.defaultAudioLanguage ?? snippet.metadata?.language ?? 'en').trim()
  };
}

function validateYouTubeMetadata(metadata = {}) {
  const source = resolveMetadataSource(metadata);
  const rawTitle = source.title;
  const rawDescription = source.description;
  const hasInvalidTitleType = rawTitle !== undefined && rawTitle !== null && typeof rawTitle !== 'string';
  const hasInvalidDescriptionType = rawDescription !== undefined && rawDescription !== null && typeof rawDescription !== 'string';
  const value = normalizeYouTubeMetadata(metadata);
  const errors = [];
  const warnings = [];

  if (hasInvalidTitleType) {
    errors.push('Video title must be a string.');
  } else if (!value.title) {
    errors.push('A video title is required.');
  }
  if (Array.from(value.title).length > MAX_TITLE_LENGTH) errors.push(`Title exceeds ${MAX_TITLE_LENGTH} characters.`);
  if (/[<>]/.test(value.title)) errors.push('Title cannot contain < or >.');
  if (hasInvalidDescriptionType) {
    errors.push('Video description must be a string.');
  } else {
    if (/[<>]/.test(value.description)) errors.push('Description cannot contain < or >.');
    if (!value.description) warnings.push('The video description is empty.');
    if (Array.from(value.description).length > MAX_DESCRIPTION_LENGTH) errors.push(`Description exceeds ${MAX_DESCRIPTION_LENGTH} characters.`);
  }
  if (!/^\d{1,3}$/.test(value.categoryId)) errors.push('YouTube category must be a numeric category ID.');
  const isLanguageCode = (code) => /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code);
  if (!isLanguageCode(value.defaultLanguage)) errors.push('Default language must be a valid language code.');
  if (!isLanguageCode(value.defaultAudioLanguage)) errors.push('Default audio language must be a valid language code.');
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
  validPublishDate,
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
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function validPublishDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  return Number.isNaN(Date.parse(trimmed)) ? null : trimmed;
}

function parsePublicYouTubeVideo(html, expectedId, expectedChannelId = null) {
  const assignment = /\bytInitialPlayerResponse\s*=(?!=)/.exec(html);
  const player = assignment ? extractYouTubeJSON(html.slice(assignment.index), assignment[0]) : null;
  const details = player?.videoDetails;
  const publication = player?.microformat?.playerMicroformatRenderer;
  const matched = details?.videoId === expectedId && (!expectedChannelId || details.channelId === expectedChannelId);
  const accessible = matched && player?.playabilityStatus?.status === 'OK';
  const publishedAt = matched ? validPublishDate(publication?.publishDate) : null;
  return {
    videoId: expectedId, url: `https://www.youtube.com/watch?v=${expectedId}`,
    title: matched ? details.title : null, channelId: matched ? details.channelId : null,
    description: matched ? String(details.shortDescription || '').slice(0, 8000) : null,
    identityVerified: Boolean(matched), availability: accessible ? 'publicly_accessible' : 'unverified_or_unavailable',
    publicationStatus: accessible && publication?.isUnlisted === false && publishedAt ? 'public_published' : accessible && publication?.isUnlisted === true ? 'unlisted' : 'unknown',
    publishedAt,
    publicViews: accessible ? publicYouTubeCount(details.viewCount) : null,
    measurementSource: 'youtube_public_page_counter', impressions: null, ctr: null, retention: null,
    sourceType: 'first_party_public_metadata', inspectionMethod: 'public_page_metadata_only',
    missing: ['Official impressions, CTR and retention require an explicitly authorized read-only Analytics connection.']
  };
}

function parseYouTubeFeed(xml, channelId) {
  // Decode each reference once; escaped references must remain literal text.
  const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|#(?:[0-9]+|x[0-9a-fA-F]+));/g, reference => {
    const named = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
    if (reference in named) return named[reference];
    const hex = reference.startsWith('&#x');
    const code = Number.parseInt(reference.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    // XML 1.0 allows these character ranges; invalid references remain unchanged.
    const valid = code === 9 || code === 10 || code === 13 ||
      (code >= 0x20 && code <= 0xD7FF) ||
      (code >= 0xE000 && code <= 0xFFFD) ||
      (code >= 0x10000 && code <= 0x10FFFF);
    return valid ? String.fromCodePoint(code) : reference;
  });
  const actualId = xml.match(/<yt:channelId>([^<]+)<\/yt:channelId>/)?.[1];
  if (actualId !== channelId && `UC${actualId}` !== channelId) throw new Error('Public feed channel identity did not match the requested channel.');
  if ([...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].some(match => match[1].match(/<yt:channelId>([^<]+)/)?.[1] !== channelId)) throw new Error('A public feed entry belongs to another channel.');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(match => ({
    videoId: match[1].match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
    title: decode(match[1].match(/<title(?:\s+type\s*=\s*(?:"text"|'text'))?\s*>([\s\S]*?)<\/title>/)?.[1] || ''),
    publishedAt: match[1].match(/<published>([^<]+)<\/published>/)?.[1] || null,
    sourceType: 'public_channel_feed', inspectionMethod: 'feed_metadata_only'
  })).filter(item => item.videoId).slice(0, 15);
}
