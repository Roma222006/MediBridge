const STRICT_DEMO_DB_REGEX = /_demo$/i;
const TEST_ONLY_DB_REGEX = /^medibridge_(?:test|e2e)$/i;

function extractDbName(mongoUri) {
  if (!mongoUri || typeof mongoUri !== 'string') return '';
  const noQuery = mongoUri.split('?')[0];
  const lastSlash = noQuery.lastIndexOf('/');
  if (lastSlash === -1) return '';
  return noQuery.slice(lastSlash + 1).trim();
}

function isDemoModeEnabled() {
  return String(process.env.DEMO_MODE || '').toLowerCase() === 'true';
}

/**
 * Safety guard for seeding, resetting, and demo utilities:
 * Refuses execution unless DEMO_MODE=true AND the target database name ends in "_demo"
 * (never touches production DBs or bare "medibridge"). In NODE_ENV=test only, _test/_e2e
 * memory/ephemeral databases are allowed when allowTestDb !== false.
 */
function assertDemoDatabaseSafe(mongoUri, options = {}) {
  const { requireLocalOrExplicitDemoAtlas = true, allowTestDb = true } = options;

  if (!isDemoModeEnabled()) {
    throw new Error(
      '[DemoGuard] REFUSED: Seeding and resetting require DEMO_MODE=true in environment.'
    );
  }

  const dbName = extractDbName(mongoUri);
  const isStrictDemo = Boolean(dbName && STRICT_DEMO_DB_REGEX.test(dbName));
  const isTestAllowed =
    allowTestDb &&
    process.env.NODE_ENV === 'test' &&
    Boolean(dbName && TEST_ONLY_DB_REGEX.test(dbName));

  if (!isStrictDemo && !isTestAllowed) {
    throw new Error(
      `[DemoGuard] REFUSED: Target database "${dbName || '(unknown)'}" does not match an allowed demo database pattern (must end with "_demo").`
    );
  }

  if (
    requireLocalOrExplicitDemoAtlas &&
    /mongodb\+srv/i.test(mongoUri) &&
    !STRICT_DEMO_DB_REGEX.test(dbName)
  ) {
    throw new Error(
      `[DemoGuard] REFUSED: Remote cluster database "${dbName}" must end with "_demo".`
    );
  }

  return dbName;
}

function getActiveDatabaseName() {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection && mongoose.connection.readyState === 1 && mongoose.connection.name) {
      return String(mongoose.connection.name).trim();
    }
  } catch {
    // fallback to URI extraction
  }
  return extractDbName(process.env.MONGODB_URI || process.env.MONGO_URI || '');
}

function isDesignatedDemoDatabase(uriOrDbName, options = {}) {
  const { allowTestDb = true } = options;
  const raw = String(uriOrDbName || '').trim();
  const dbName = raw.includes('/') ? extractDbName(raw) : raw;
  if (!dbName) return false;
  if (STRICT_DEMO_DB_REGEX.test(dbName)) return true;
  if (allowTestDb && process.env.NODE_ENV === 'test' && TEST_ONLY_DB_REGEX.test(dbName)) {
    return true;
  }
  return false;
}

function assertProductionDemoSafe() {
  const envName = String(process.env.NODE_ENV || '').toLowerCase();
  if (envName === 'production' && isDemoModeEnabled()) {
    throw new Error(
      '[StartupGuard] REFUSED: Application cannot start in production with DEMO_MODE=true.'
    );
  }
}

module.exports = {
  extractDbName,
  getActiveDatabaseName,
  isDemoModeEnabled,
  isDesignatedDemoDatabase,
  assertDemoDatabaseSafe,
  assertProductionDemoSafe
};
