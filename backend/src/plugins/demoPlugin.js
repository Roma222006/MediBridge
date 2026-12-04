/**
 * Demo Plugin
 * Adds `isDemo` and sparse `seedKey` fields across collections so demo seeding
 * is idempotent (upsert by seedKey) and demo resets delete ONLY synthetic records.
 */
function demoPlugin(schema) {
  schema.add({
    isDemo: {
      type: Boolean,
      default: false,
      index: true
    },
    seedKey: {
      type: String,
      trim: true,
      default: null
    },
    seedBatch: {
      type: String,
      trim: true,
      default: null,
      index: true
    }
  });

  schema.index({ seedKey: 1 }, { sparse: true });
}

module.exports = demoPlugin;
