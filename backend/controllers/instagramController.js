const InstagramConfig = require('../models/InstagramConfig');
const InstagramPost = require('../models/InstagramPost');
const {
  maskSecret,
  assertSafePublicUrl,
  parseInstagramProfile,
  parseInstagramPostUrl,
  fetchMediaBufferSafe,
  syncInstagramPosts,
  isCacheStale,
  triggerBackgroundSync
} = require('../services/instagramService');

async function getOrCreateConfig() {
  let config = await InstagramConfig.findOne();
  if (!config) {
    const initialData = {};
    if (process.env.INSTAGRAM_PROFILE_URL) {
      try {
        const parsed = parseInstagramProfile(process.env.INSTAGRAM_PROFILE_URL);
        initialData.profileUrl = parsed.profileUrl;
        initialData.username = parsed.username;
      } catch {
        // Ignore invalid env value
      }
    }
    if (process.env.INSTAGRAM_ACCESS_TOKEN) {
      initialData.apiToken = process.env.INSTAGRAM_ACCESS_TOKEN.trim();
      initialData.connectionType = 'api';
      initialData.enabled = true;
    }
    config = await InstagramConfig.create(initialData);
  }
  return config;
}

function formatAdminSettings(config) {
  return {
    enabled:             config.enabled,
    connectionType:      config.connectionType,
    profileUrl:          config.profileUrl,
    username:            config.username,
    igUserId:            config.igUserId,
    feedUrl:             config.feedUrl,
    hasApiToken:         Boolean(config.apiToken),
    apiTokenPreview:     maskSecret(config.apiToken),
    hasFeedApiKey:       Boolean(config.feedApiKey),
    feedApiKeyPreview:   maskSecret(config.feedApiKey),
    sectionTitle:        config.sectionTitle,
    sectionSubtitle:     config.sectionSubtitle,
    displayLimit:        config.displayLimit,
    syncIntervalMinutes: config.syncIntervalMinutes,
    pinnedPostUrls:      config.pinnedPostUrls || [],
    lastSyncedAt:        config.lastSyncedAt,
    syncStatus:          config.syncStatus,
    lastError:           config.lastError
  };
}

// GET /api/instagram  — public feed endpoint (NEVER leaks tokens/API keys)
exports.getPublicFeed = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const limit = Math.min(Math.max(Number(config.displayLimit) || 8, 1), 24);

    if (!config.enabled) {
      return res.json({
        success: true,
        data: {
          enabled: false,
          connectionType: config.connectionType,
          profileUrl: config.profileUrl || '',
          username: config.username || '',
          sectionTitle: config.sectionTitle,
          sectionSubtitle: config.sectionSubtitle,
          posts: [],
          pinnedPostUrls: []
        }
      });
    }

    let posts = await InstagramPost.find()
      .sort({ timestamp: -1 })
      .limit(limit)
      .select('igId caption mediaType mediaUrl thumbnailUrl permalink timestamp accountUsername -_id')
      .lean();

    if (isCacheStale(config)) {
      if (!posts.length && config.syncStatus === 'idle') {
        // First load with empty cache: sync once so visitors immediately see posts
        await syncInstagramPosts(config);
        posts = await InstagramPost.find()
          .sort({ timestamp: -1 })
          .limit(limit)
          .select('igId caption mediaType mediaUrl thumbnailUrl permalink timestamp accountUsername -_id')
          .lean();
      } else {
        // Refresh stale cache in the background without blocking visitor response
        triggerBackgroundSync(config);
      }
    }

    res.json({
      success: true,
      data: {
        enabled: true,
        connectionType: config.connectionType,
        profileUrl: config.profileUrl || (config.username ? `https://www.instagram.com/${config.username}/` : ''),
        username: config.username || '',
        sectionTitle: config.sectionTitle,
        sectionSubtitle: config.sectionSubtitle,
        displayLimit: limit,
        lastSyncedAt: config.lastSyncedAt,
        syncStatus: config.syncStatus,
        posts: (config.connectionType === 'api' || config.connectionType === 'feed_url') ? posts : [],
        pinnedPostUrls: (config.pinnedPostUrls || []).map(p => ({
          url: p.url,
          embedUrl: p.embedUrl,
          caption: p.caption
        }))
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not load Instagram feed.', error: err.message });
  }
};

// GET /api/instagram/image?id=<igId>&kind=thumb|video  — SSRF-safe media proxy (prevents Instagram CDN hotlink/CORP blank boxes)
exports.proxyImage = async (req, res) => {
  try {
    const igId = String(req.query.id || '').trim();
    if (!igId) {
      return res.status(400).json({ success: false, message: 'Missing post id.' });
    }

    const post = await InstagramPost.findOne({ igId }).lean();
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const kind = String(req.query.kind || '').toLowerCase();
    let targetUrl = '';
    if (kind === 'thumb' || (post.mediaType === 'VIDEO' && kind !== 'video')) {
      targetUrl = post.thumbnailUrl || post.mediaUrl;
    } else {
      targetUrl = post.mediaUrl || post.thumbnailUrl;
    }

    if (!targetUrl) {
      return res.status(404).json({ success: false, message: 'Media URL not available.' });
    }

    const { contentType, buffer } = await fetchMediaBufferSafe(targetUrl);
    res.set({
      'Content-Type': contentType,
      'Content-Length': buffer.length,
      'Cache-Control': 'public, max-age=3600',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.send(buffer);
  } catch (err) {
    return res.status(502).json({ success: false, message: 'Could not load Instagram media.' });
  }
};

// GET /api/instagram/settings  — admin only (masks secrets)
exports.getSettings = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const posts = await InstagramPost.find().sort({ timestamp: -1 }).limit(12).lean();
    res.json({
      success: true,
      data: {
        settings: formatAdminSettings(config),
        posts
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.', error: err.message });
  }
};

// PUT /api/instagram/settings  — admin only: save connection & optionally sync immediately
exports.updateSettings = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const {
      enabled,
      connectionType,
      profileUrl,
      apiToken,
      clearApiToken,
      igUserId,
      feedUrl,
      feedApiKey,
      clearFeedApiKey,
      sectionTitle,
      sectionSubtitle,
      displayLimit,
      syncIntervalMinutes,
      syncNow = true
    } = req.body;

    const prevMode = config.connectionType;
    const prevFeedUrl = config.feedUrl;
    const prevToken = config.apiToken;
    const prevUserId = config.igUserId;

    if (connectionType !== undefined) {
      if (!['api', 'feed_url', 'profile_url'].includes(connectionType)) {
        return res.status(400).json({ success: false, message: 'Invalid connection type.' });
      }
      config.connectionType = connectionType;
    }

    if (enabled !== undefined) config.enabled = Boolean(enabled);

    if (profileUrl !== undefined) {
      const trimmedProfile = String(profileUrl).trim();
      if (!trimmedProfile) {
        config.profileUrl = '';
        config.username = '';
      } else {
        const parsed = parseInstagramProfile(trimmedProfile);
        config.profileUrl = parsed.profileUrl;
        config.username = parsed.username;
      }
    }

    if (clearApiToken) {
      config.apiToken = '';
    } else if (typeof apiToken === 'string' && apiToken.trim()) {
      config.apiToken = apiToken.trim();
    }

    if (igUserId !== undefined) {
      config.igUserId = String(igUserId).trim();
    }

    if (feedUrl !== undefined) {
      const trimmedFeed = String(feedUrl).trim();
      if (!trimmedFeed) {
        config.feedUrl = '';
      } else {
        await assertSafePublicUrl(trimmedFeed);
        config.feedUrl = trimmedFeed;
      }
    }

    if (clearFeedApiKey) {
      config.feedApiKey = '';
    } else if (typeof feedApiKey === 'string' && feedApiKey.trim()) {
      config.feedApiKey = feedApiKey.trim();
    }

    if (sectionTitle !== undefined) config.sectionTitle = String(sectionTitle).trim() || 'Follow Us on Instagram';
    if (sectionSubtitle !== undefined) config.sectionSubtitle = String(sectionSubtitle).trim();

    if (displayLimit !== undefined) {
      const parsedLimit = Number(displayLimit);
      if (!Number.isNaN(parsedLimit)) {
        config.displayLimit = Math.min(Math.max(Math.round(parsedLimit), 1), 24);
      }
    }

    if (syncIntervalMinutes !== undefined) {
      const parsedInterval = Number(syncIntervalMinutes);
      if (!Number.isNaN(parsedInterval)) {
        config.syncIntervalMinutes = Math.min(Math.max(Math.round(parsedInterval), 5), 1440);
      }
    }

    // Validate required field for selected mode when enabled
    if (config.enabled) {
      if (config.connectionType === 'api' && !config.apiToken) {
        return res.status(400).json({ success: false, message: 'Please provide an Instagram Access Token / API Key for API mode.' });
      }
      if (config.connectionType === 'feed_url' && !config.feedUrl) {
        return res.status(400).json({ success: false, message: 'Please provide a Feed / API URL for Feed URL mode.' });
      }
      if (config.connectionType === 'profile_url' && !config.profileUrl) {
        return res.status(400).json({ success: false, message: 'Please enter an Instagram Profile URL or @username.' });
      }
    }

    // If connection source changed, clear cached posts from previous account
    const sourceChanged =
      prevMode !== config.connectionType ||
      prevFeedUrl !== config.feedUrl ||
      prevToken !== config.apiToken ||
      prevUserId !== config.igUserId;

    if (sourceChanged) {
      await InstagramPost.deleteMany({});
      config.lastSyncedAt = null;
      config.syncStatus = 'idle';
      config.lastError = '';
    }

    await config.save();

    let syncResult = null;
    if (syncNow && config.enabled) {
      syncResult = await syncInstagramPosts(config);
    }

    const posts = await InstagramPost.find().sort({ timestamp: -1 }).limit(12).lean();
    res.json({
      success: syncResult ? syncResult.success : true,
      message: syncResult ? syncResult.message : 'Instagram settings saved.',
      syncResult,
      data: {
        settings: formatAdminSettings(config),
        posts
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message || 'Could not update Instagram settings.' });
  }
};

// POST /api/instagram/sync  — admin only: manual sync now
exports.syncNow = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    const syncResult = await syncInstagramPosts(config);
    const posts = await InstagramPost.find().sort({ timestamp: -1 }).limit(12).lean();
    res.status(syncResult.success ? 200 : 400).json({
      success: syncResult.success,
      message: syncResult.message,
      data: {
        settings: formatAdminSettings(config),
        posts
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Sync failed.' });
  }
};

// POST /api/instagram/posts/pin  — admin only: add Instagram post/reel URL embed
exports.addPinnedPost = async (req, res) => {
  try {
    const { url, caption = '' } = req.body;
    const parsed = parseInstagramPostUrl(url);
    const config = await getOrCreateConfig();

    const exists = config.pinnedPostUrls.some(p => p.url === parsed.url);
    if (exists) {
      return res.status(400).json({ success: false, message: 'This Instagram post URL is already added.' });
    }
    if (config.pinnedPostUrls.length >= 12) {
      return res.status(400).json({ success: false, message: 'Maximum of 12 pinned post embeds allowed.' });
    }

    config.pinnedPostUrls.unshift({
      url: parsed.url,
      embedUrl: parsed.embedUrl,
      caption: String(caption || '').trim().slice(0, 200)
    });
    await config.save();

    res.status(201).json({
      success: true,
      message: 'Instagram post added!',
      data: { settings: formatAdminSettings(config) }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message || 'Invalid Instagram post URL.' });
  }
};

// DELETE /api/instagram/posts/pin/:pinId  — admin only
exports.removePinnedPost = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    config.pinnedPostUrls = config.pinnedPostUrls.filter(
      p => String(p._id) !== String(req.params.pinId)
    );
    await config.save();

    res.json({
      success: true,
      message: 'Pinned post removed.',
      data: { settings: formatAdminSettings(config) }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not remove pinned post.', error: err.message });
  }
};

// POST /api/instagram/disconnect  — admin only: wipe credentials & cached posts
exports.disconnectAccount = async (req, res) => {
  try {
    const config = await getOrCreateConfig();
    config.enabled = false;
    config.connectionType = 'profile_url';
    config.profileUrl = '';
    config.username = '';
    config.apiToken = '';
    config.igUserId = '';
    config.feedUrl = '';
    config.feedApiKey = '';
    config.pinnedPostUrls = [];
    config.lastSyncedAt = null;
    config.syncStatus = 'idle';
    config.lastError = '';
    await config.save();
    await InstagramPost.deleteMany({});

    res.json({
      success: true,
      message: 'Instagram account disconnected. You can now connect any other account.',
      data: { settings: formatAdminSettings(config), posts: [] }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to disconnect account.', error: err.message });
  }
};
