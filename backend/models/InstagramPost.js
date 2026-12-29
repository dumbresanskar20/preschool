const mongoose = require('mongoose');

const instagramPostSchema = new mongoose.Schema({
  igId:            { type: String, required: true, unique: true, index: true },
  caption:         { type: String, default: '' },
  mediaType:       { type: String, enum: ['IMAGE', 'VIDEO', 'CAROUSEL_ALBUM'], default: 'IMAGE' },
  mediaUrl:        { type: String, required: true },
  thumbnailUrl:    { type: String, default: '' },
  permalink:       { type: String, required: true },
  timestamp:       { type: Date, default: Date.now, index: true },
  accountUsername: { type: String, default: '' },
  source:          { type: String, enum: ['api', 'feed_url'], default: 'api' }
}, { timestamps: true });

module.exports = mongoose.model('InstagramPost', instagramPostSchema);
