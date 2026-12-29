const mongoose = require('mongoose');

const pinnedPostSchema = new mongoose.Schema({
  url:     { type: String, required: true, trim: true },
  embedUrl:{ type: String, default: '' },
  caption: { type: String, default: '', trim: true },
  addedAt: { type: Date, default: Date.now }
});

const instagramConfigSchema = new mongoose.Schema({
  enabled:             { type: Boolean, default: false },
  connectionType:      { type: String, enum: ['api', 'feed_url', 'profile_url'], default: 'profile_url' },
  profileUrl:          { type: String, default: '', trim: true },
  username:            { type: String, default: '', trim: true },

  // Stored server-side only; never exposed raw in public or admin GET responses
  apiToken:            { type: String, default: '', trim: true },
  igUserId:            { type: String, default: '', trim: true },
  feedUrl:             { type: String, default: '', trim: true },
  feedApiKey:          { type: String, default: '', trim: true },

  // Display settings
  sectionTitle:        { type: String, default: 'Follow Us on Instagram', trim: true },
  sectionSubtitle:     { type: String, default: 'Catch daily smiles, classroom activities, and joyful celebrations straight from our Instagram!', trim: true },
  displayLimit:        { type: Number, default: 8, min: 1, max: 24 },
  syncIntervalMinutes: { type: Number, default: 15, min: 5, max: 1440 },

  // Optional pinned Instagram post/reel URLs for embed mode
  pinnedPostUrls:      { type: [pinnedPostSchema], default: [] },

  // Sync status
  lastSyncedAt:        { type: Date, default: null },
  syncStatus:          { type: String, enum: ['idle', 'ok', 'error'], default: 'idle' },
  lastError:           { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('InstagramConfig', instagramConfigSchema);
