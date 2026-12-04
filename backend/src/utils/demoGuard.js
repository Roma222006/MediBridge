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

module.exports = {
  extractDbName,
  isDemoModeEnabled,
  assertDemoDatabaseSafe
};
