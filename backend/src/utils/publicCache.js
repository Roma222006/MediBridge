/**
 * Short-TTL Server Cache strictly for public, non-personal hospital discovery data.
 * Never caches authenticated user data, patient records, or role-restricted payloads.
 */
const DEFAULT_TTL_MS = 30 * 1000;
const cacheStore = new Map();

function getCached(key) {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cacheStore.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs = DEFAULT_TTL_MS) {
  if (cacheStore.size > 300) {
    // Bounded eviction to avoid unbounded memory growth
    const firstKey = cacheStore.keys().next().value;
    if (firstKey !== undefined) cacheStore.delete(firstKey);
  }
  cacheStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

function invalidatePublicSearchCache() {
  cacheStore.clear();
}

module.exports = {
  getCached,
  setCached,
  invalidatePublicSearchCache
};
