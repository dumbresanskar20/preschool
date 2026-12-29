const dns = require('dns').promises;
const net = require('net');
const InstagramPost = require('../models/InstagramPost');

const GRAPH_VERSION = 'v21.0';
const FETCH_TIMEOUT_MS = 12000;
const RESERVED_IG_PATHS = new Set([
  'p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts',
  'direct', 'about', 'developer', 'legal', 'privacy', 'api', 'share'
]);

let syncInFlight = null;

function maskSecret(secret) {
  if (!secret || typeof secret !== 'string') return '';
  const trimmed = secret.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function sanitizeErrorMessage(message, secrets = []) {
  let clean = String(message || 'Unknown error');
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      clean = clean.split(secret).join('[REDACTED]');
    }
  }
  return clean.slice(0, 300);
}

function isSafeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPrivateIp(ip) {
  if (!ip) return true;
  // Normalize IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80') || lower.startsWith('ff')) return true; // Link-local / multicast
    return false;
  }
  return true;
}

/**
 * Validates that an admin-supplied URL points to a public HTTP(S) host
 * to guard against Server-Side Request Forgery (SSRF).
 */
async function assertSafePublicUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Feed URL is required.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid Feed URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Feed URL must use https:// or http://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Feed URL must not contain embedded credentials.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Feed URL must point to a public internet address.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Feed URL must not point to a private or local IP address.');
    }
    return parsed.toString();
  }

  let addresses = [];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${host}". Please check the URL.`);
  }

  if (!addresses.length) {
    throw new Error(`Could not resolve host "${host}".`);
  }
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Feed URL resolved to a private or restricted IP address.');
    }
  }
  return parsed.toString();
}

/**
 * Extracts normalized { username, profileUrl } from a profile URL, @handle, or handle.
 */
function parseInstagramProfile(input) {
  const raw = String(input || '').trim();
  if (!raw) return { username: '', profileUrl: '' };

  // Plain handle or @handle
  if (!raw.includes('/') && !raw.includes('.')) {
    const handle = raw.replace(/^@+/, '').trim();
    if (!/^[A-Za-z0-9._]{1,30}$/.test(handle)) {
      throw new Error('Invalid Instagram username. Use letters, numbers, dots, or underscores.');
    }
    return { username: handle, profileUrl: `https://www.instagram.com/${handle}/` };
  }

  // URL (add https:// if missing)
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid Instagram profile URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'instagram.com' && host !== 'www.instagram.com' && host !== 'm.instagram.com') {
    throw new Error('Please enter a valid instagram.com profile URL or @username.');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (!segments.length) {
    throw new Error('Please include the Instagram username in the profile URL (e.g. https://www.instagram.com/yourhandle/).');
  }

  const first = segments[0];
  if (RESERVED_IG_PATHS.has(first.toLowerCase())) {
    throw new Error('That looks like a post or non-profile Instagram link. Please enter a profile URL like https://www.instagram.com/yourhandle/.');
  }
  if (!/^[A-Za-z0-9._]{1,30}$/.test(first)) {
    throw new Error('Could not read a valid Instagram username from that URL.');
  }

  return { username: first, profileUrl: `https://www.instagram.com/${first}/` };
}

/**
 * Validates and normalizes an Instagram post, reel, or IGTV URL for embedding.
 */
function parseInstagramPostUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new Error('Instagram post URL is required.');
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid Instagram post URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'instagram.com' && host !== 'www.instagram.com' && host !== 'm.instagram.com') {
    throw new Error('URL must be an instagram.com post or reel link.');
  }

  // Matches /p/CODE, /reel/CODE, /reels/CODE, /tv/CODE (with optional /username prefix)
  const match = parsed.pathname.match(/^(?:\/[A-Za-z0-9._]+)?\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?/i);
  if (!match) {
    throw new Error('Please provide a valid Instagram post or reel URL (e.g. https://www.instagram.com/p/ABC123/ or /reel/XYZ789/).');
  }

  const kind = match[1].toLowerCase() === 'reels' ? 'reel' : match[1].toLowerCase();
  const shortcode = match[2];
  return {
    url: `https://www.instagram.com/${kind}/${shortcode}/`,
    embedUrl: `https://www.instagram.com/${kind}/${shortcode}/embed/`
  };
}

async function fetchJsonSafe(url, options = {}, redirectCount = 0) {
  if (redirectCount > 3) {
    throw new Error('Too many redirects while fetching feed URL.');
  }
  const response = await fetch(url, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (!location) {
      throw new Error(`Feed returned redirect (${response.status}) without a Location header.`);
    }
    const nextUrl = new URL(location, url).toString();
    await assertSafePublicUrl(nextUrl);
    return fetchJsonSafe(nextUrl, options, redirectCount + 1);
  }

  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON response
  }

  return { ok: response.ok, status: response.status, json, text };
}

function normalizeMediaType(rawType) {
  const t = String(rawType || 'IMAGE').toUpperCase();
  if (t.includes('VIDEO') || t.includes('REEL')) return 'VIDEO';
  if (t.includes('CAROUSEL') || t.includes('ALBUM') || t.includes('SIDE')) return 'CAROUSEL_ALBUM';
  return 'IMAGE';
}

function normalizeGraphMediaItem(item, username, source = 'api') {
  if (!item) return null;
  const mediaType = normalizeMediaType(item.media_type);
  let mediaUrl = item.media_url || item.thumbnail_url || '';
  let thumbnailUrl = item.thumbnail_url || '';

  if (!mediaUrl && item.children && Array.isArray(item.children.data) && item.children.data.length) {
    const firstChild = item.children.data[0];
    mediaUrl = firstChild.media_url || firstChild.thumbnail_url || '';
    if (!thumbnailUrl) thumbnailUrl = firstChild.thumbnail_url || '';
  }

  const permalink = item.permalink || '';
  if (!isSafeHttpUrl(mediaUrl) || !isSafeHttpUrl(permalink)) return null;

  const ts = item.timestamp ? new Date(item.timestamp) : new Date();
  return {
    igId: String(item.id || permalink),
    caption: typeof item.caption === 'string' ? item.caption : '',
    mediaType,
    mediaUrl: mediaUrl.trim(),
    thumbnailUrl: isSafeHttpUrl(thumbnailUrl) ? thumbnailUrl.trim() : '',
    permalink: permalink.trim(),
    timestamp: Number.isNaN(ts.getTime()) ? new Date() : ts,
    accountUsername: username || '',
    source
  };
}

/**
 * Fetches media using either:
 * 1. Instagram API with Instagram Login (graph.instagram.com)
 * 2. Instagram Graph API via Facebook Login (graph.facebook.com)
 */
async function fetchFromInstagramGraphApi({ apiToken, igUserId, limit = 12 }) {
  const token = String(apiToken || '').trim();
  if (!token) throw new Error('Instagram Access Token / API key is missing.');

  const safeLimit = Math.min(Math.max(Number(limit) || 12, 1), 25);
  const headers = { Authorization: `Bearer ${token}` };
  const mediaFields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url,thumbnail_url}';

  const useFacebookFirst = Boolean(igUserId) || token.startsWith('EAA');

  const tryInstagramLogin = async () => {
    const profileRes = await fetchJsonSafe(
      `https://graph.instagram.com/${GRAPH_VERSION}/me?fields=id,username,account_type,media_count`,
      { headers }
    );
    if (!profileRes.ok || !profileRes.json || profileRes.json.error) {
      const msg = profileRes.json?.error?.message || `Instagram API returned HTTP ${profileRes.status}`;
      throw new Error(msg);
    }

    const username = profileRes.json.username || '';
    const mediaRes = await fetchJsonSafe(
      `https://graph.instagram.com/${GRAPH_VERSION}/me/media?fields=${encodeURIComponent(mediaFields)}&limit=${safeLimit}`,
      { headers }
    );
    if (!mediaRes.ok || !mediaRes.json || mediaRes.json.error) {
      const msg = mediaRes.json?.error?.message || `Instagram media API returned HTTP ${mediaRes.status}`;
      throw new Error(msg);
    }

    const list = Array.isArray(mediaRes.json.data) ? mediaRes.json.data : [];
    const posts = list.map(item => normalizeGraphMediaItem(item, username, 'api')).filter(Boolean);
    return { username, posts };
  };

  const tryFacebookGraph = async () => {
    let resolvedUserId = String(igUserId || '').trim();
    let username = '';

    if (!resolvedUserId) {
      const accountsRes = await fetchJsonSafe(
        `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?fields=id,name,instagram_business_account{id,username}`,
        { headers }
      );
      if (!accountsRes.ok || !accountsRes.json || accountsRes.json.error) {
        const msg = accountsRes.json?.error?.message || `Facebook Graph API returned HTTP ${accountsRes.status}`;
        throw new Error(msg);
      }
      const pages = Array.isArray(accountsRes.json.data) ? accountsRes.json.data : [];
      const linkedPage = pages.find(p => p.instagram_business_account && p.instagram_business_account.id);
      if (!linkedPage) {
        throw new Error('No Instagram Business/Creator account is linked to this Facebook token. Please provide the IG User ID or connect your Instagram account to a Facebook Page.');
      }
      resolvedUserId = linkedPage.instagram_business_account.id;
      username = linkedPage.instagram_business_account.username || '';
    }

    if (!username) {
      const profileRes = await fetchJsonSafe(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(resolvedUserId)}?fields=id,username`,
        { headers }
      );
      if (profileRes.ok && profileRes.json && profileRes.json.username) {
        username = profileRes.json.username;
      }
    }

    const mediaRes = await fetchJsonSafe(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(resolvedUserId)}/media?fields=${encodeURIComponent(mediaFields)}&limit=${safeLimit}`,
      { headers }
    );
    if (!mediaRes.ok || !mediaRes.json || mediaRes.json.error) {
      const msg = mediaRes.json?.error?.message || `Instagram Graph API returned HTTP ${mediaRes.status}`;
      throw new Error(msg);
    }

    const list = Array.isArray(mediaRes.json.data) ? mediaRes.json.data : [];
    const posts = list.map(item => normalizeGraphMediaItem(item, username, 'api')).filter(Boolean);
    return { username, posts, igUserId: resolvedUserId };
  };

  try {
    if (useFacebookFirst) {
      return await tryFacebookGraph();
    }
    return await tryInstagramLogin();
  } catch (primaryErr) {
    // Only try the alternate host if the user didn't explicitly pin igUserId
    if (!useFacebookFirst) {
      try {
        return await tryFacebookGraph();
      } catch {
        throw new Error(sanitizeErrorMessage(primaryErr.message, [token]));
      }
    }
    throw new Error(sanitizeErrorMessage(primaryErr.message, [token]));
  }
}

function extractFeedItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  if (Array.isArray(payload.posts)) return payload.posts;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.media)) return payload.media;
  return [];
}

function extractMediaUrlFromGenericItem(item) {
  const isVideo = normalizeMediaType(item.mediaType || item.media_type || item.type) === 'VIDEO';
  // For images/carousels, prefer Behold's stable cached sizes CDN over expiring cdninstagram.com URLs
  const candidates = isVideo
    ? [
        item.mediaUrl,
        item.media_url,
        item.videoUrl,
        item.video_url
      ]
    : [
        item.sizes?.large?.mediaUrl,
        item.sizes?.full?.mediaUrl,
        item.sizes?.medium?.mediaUrl,
        item.mediaUrl,
        item.media_url,
        item.imageUrl,
        item.image_url,
        item.image,
        item.sizes?.small?.mediaUrl,
        item.thumbnailUrl,
        item.thumbnail_url,
        item.thumbnail,
        item.enclosure?.link,
        item.children?.[0]?.sizes?.large?.mediaUrl,
        item.children?.[0]?.mediaUrl,
        item.children?.[0]?.media_url
      ];
  for (const c of candidates) {
    if (typeof c === 'string' && isSafeHttpUrl(c)) return c.trim();
  }
  return '';
}

function extractThumbnailUrlFromGenericItem(item) {
  const candidates = [
    item.sizes?.large?.mediaUrl,
    item.sizes?.medium?.mediaUrl,
    item.sizes?.full?.mediaUrl,
    item.thumbnailUrl,
    item.thumbnail_url,
    item.sizes?.small?.mediaUrl,
    item.thumbnail,
    item.poster,
    item.children?.[0]?.sizes?.large?.mediaUrl,
    item.children?.[0]?.thumbnailUrl,
    item.children?.[0]?.thumbnail_url
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && isSafeHttpUrl(c)) return c.trim();
  }
  return '';
}

/**
 * Fetches posts from a third-party JSON Feed URL (e.g. Behold.so, custom API endpoint).
 */
async function fetchFromFeedUrl({ feedUrl, feedApiKey, fallbackUsername = '', limit = 12 }) {
  const safeUrl = await assertSafePublicUrl(feedUrl);
  const headers = { Accept: 'application/json' };
  const trimmedKey = String(feedApiKey || '').trim();
  if (trimmedKey) {
    headers['x-api-key'] = trimmedKey;
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  const res = await fetchJsonSafe(safeUrl, { headers });
  if (!res.ok) {
    throw new Error(sanitizeErrorMessage(`Feed URL returned HTTP ${res.status}.`, [trimmedKey, safeUrl]));
  }
  if (!res.json) {
    throw new Error('Feed URL did not return valid JSON.');
  }

  const payload = res.json;
  const rawItems = extractFeedItems(payload);
  const username = String(
    payload.username ||
    payload.account?.username ||
    payload.profile?.username ||
    rawItems[0]?.username ||
    fallbackUsername ||
    ''
  ).replace(/^@+/, '').trim();

  const safeLimit = Math.min(Math.max(Number(limit) || 12, 1), 25);
  const posts = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const mediaUrl = extractMediaUrlFromGenericItem(item);
    const rawLink = item.permalink || item.url || item.link || (username ? `https://www.instagram.com/${username}/` : '');
    const permalink = isSafeHttpUrl(rawLink) ? rawLink.trim() : '';
    if (!mediaUrl || !permalink) continue;

    const rawId = item.id || item.shortcode || item.guid || permalink;
    const rawCaption = item.caption || item.prunedCaption || item.title || item.description || item.text || '';
    const rawDate = item.timestamp || item.publishedAt || item.pubDate || item.created_at || item.date;
    const ts = rawDate ? new Date(rawDate) : new Date();

    posts.push({
      igId: String(rawId),
      caption: typeof rawCaption === 'string' ? rawCaption : '',
      mediaType: normalizeMediaType(item.mediaType || item.media_type || item.type),
      mediaUrl,
      thumbnailUrl: extractThumbnailUrlFromGenericItem(item),
      permalink,
      timestamp: Number.isNaN(ts.getTime()) ? new Date() : ts,
      accountUsername: username,
      source: 'feed_url'
    });

    if (posts.length >= safeLimit) break;
  }

  return { username, posts };
}

/**
 * Syncs Instagram posts for the given InstagramConfig document and updates cache + status.
 */
async function syncInstagramPosts(config) {
  if (!config) throw new Error('Instagram configuration not found.');

  if (config.connectionType === 'profile_url') {
    if (config.profileUrl) {
      const parsed = parseInstagramProfile(config.profileUrl);
      config.username = parsed.username;
      config.profileUrl = parsed.profileUrl;
    }
    config.syncStatus = config.profileUrl ? 'ok' : 'idle';
    config.lastError = '';
    config.lastSyncedAt = new Date();
    await config.save();
    return {
      success: true,
      message: config.username
        ? `Connected to @${config.username} in Profile URL mode.`
        : 'Saved Instagram profile settings.',
      count: 0,
      username: config.username
    };
  }

  try {
    let result;
    const fetchLimit = Math.min(Math.max(Number(config.displayLimit) || 8, 8), 24);

    if (config.connectionType === 'api') {
      if (!config.apiToken) {
        throw new Error('Please enter an Instagram Access Token / API key before syncing.');
      }
      result = await fetchFromInstagramGraphApi({
        apiToken: config.apiToken,
        igUserId: config.igUserId,
        limit: fetchLimit
      });
      if (result.igUserId && !config.igUserId) {
        config.igUserId = result.igUserId;
      }
    } else if (config.connectionType === 'feed_url') {
      if (!config.feedUrl) {
        throw new Error('Please enter a Feed / API URL before syncing.');
      }
      result = await fetchFromFeedUrl({
        feedUrl: config.feedUrl,
        feedApiKey: config.feedApiKey,
        fallbackUsername: config.username,
        limit: fetchLimit
      });
    } else {
      throw new Error('Unsupported Instagram connection type.');
    }

    if (result.username) {
      config.username = result.username;
      if (!config.profileUrl) {
        config.profileUrl = `https://www.instagram.com/${result.username}/`;
      }
    }

    // Replace cached posts cleanly so deleted posts / switched accounts don't linger
    await InstagramPost.deleteMany({});
    if (result.posts.length) {
      await InstagramPost.insertMany(result.posts, { ordered: false }).catch(err => {
        // Ignore duplicate key errors from overlapping payloads
        if (err.code !== 11000 && !err.writeErrors) throw err;
      });
    }

    config.lastSyncedAt = new Date();
    config.syncStatus = 'ok';
    config.lastError = '';
    await config.save();

    return {
      success: true,
      message: result.posts.length
        ? `Synced ${result.posts.length} post${result.posts.length === 1 ? '' : 's'}${config.username ? ` from @${config.username}` : ''}!`
        : `Connected${config.username ? ` to @${config.username}` : ''}, but no posts were returned yet.`,
      count: result.posts.length,
      username: config.username
    };
  } catch (err) {
    const safeErr = sanitizeErrorMessage(err.message, [config.apiToken, config.feedApiKey]);
    config.syncStatus = 'error';
    config.lastError = safeErr;
    await config.save();
    return {
      success: false,
      message: safeErr,
      count: 0,
      username: config.username
    };
  }
}

function isCacheStale(config) {
  if (!config || !config.enabled) return false;
  if (config.connectionType !== 'api' && config.connectionType !== 'feed_url') return false;
  if (config.connectionType === 'api' && !config.apiToken) return false;
  if (config.connectionType === 'feed_url' && !config.feedUrl) return false;
  if (!config.lastSyncedAt) return true;
  const intervalMs = Math.max(Number(config.syncIntervalMinutes) || 15, 5) * 60 * 1000;
  return Date.now() - new Date(config.lastSyncedAt).getTime() > intervalMs;
}

function triggerBackgroundSync(config) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = syncInstagramPosts(config)
    .catch(err => {
      console.error('Instagram background sync error:', err.message);
    })
    .finally(() => {
      syncInFlight = null;
    });
  return syncInFlight;
}

async function fetchMediaBufferSafe(url, redirectCount = 0) {
  if (redirectCount > 3) {
    throw new Error('Too many redirects while fetching media.');
  }
  const safeUrl = await assertSafePublicUrl(url);
  const response = await fetch(safeUrl, {
    redirect: 'manual',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; RainbowPreschoolSite/1.0)',
      'Accept': 'image/*,video/*;q=0.8,*/*;q=0.1'
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (!location) throw new Error('Redirect without Location header.');
    const nextUrl = new URL(location, safeUrl).toString();
    return fetchMediaBufferSafe(nextUrl, redirectCount + 1);
  }

  if (!response.ok) {
    throw new Error(`Upstream media returned HTTP ${response.status}.`);
  }

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
    throw new Error('Upstream response is not an image or video.');
  }

  const maxBytes = contentType.startsWith('video/') ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error('Media file is too large to proxy.');
  }

  const arrayBuf = await response.arrayBuffer();
  if (arrayBuf.byteLength > maxBytes) {
    throw new Error('Media file is too large to proxy.');
  }

  return {
    contentType,
    buffer: Buffer.from(arrayBuf)
  };
}

module.exports = {
  maskSecret,
  isSafeHttpUrl,
  assertSafePublicUrl,
  parseInstagramProfile,
  parseInstagramPostUrl,
  fetchFromInstagramGraphApi,
  fetchFromFeedUrl,
  fetchMediaBufferSafe,
  syncInstagramPosts,
  isCacheStale,
  triggerBackgroundSync,
  sanitizeErrorMessage
};
