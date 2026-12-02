const mongoose = require('mongoose');

const translationCacheSchema = new mongoose.Schema(
  {
    cacheKey: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    sourceLanguage: {
      type: String,
      required: true,
      enum: ['en', 'ta', 'hi', 'te', 'kn', 'ml']
    },
    targetLanguage: {
      type: String,
      required: true,
      enum: ['en', 'ta', 'hi', 'te', 'kn', 'ml']
    },
    sourceText: {
      type: String,
      required: true
    },
    translatedText: {
      type: String,
      required: true
    },
    provider: {
      type: String,
      default: 'bhashini'
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 }
    }
  },
  {
    timestamps: true
  }
);

translationCacheSchema.index({ sourceLanguage: 1, targetLanguage: 1, createdAt: -1 });

module.exports = mongoose.model('TranslationCache', translationCacheSchema);
