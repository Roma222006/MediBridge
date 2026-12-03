const ALLOWED_DEMO_DB_REGEX = /^medibridge(?:_demo|_e2e|_test|_audit.*|_perf.*)?$/i;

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
 * Safety guard for seeding and resetting demo datasets (Working Rule Section 0):
 * Refuses execution unless DEMO_MODE=true AND the target database name matches
 * an approved MediBridge demo/test database name (never production clusters without _demo).
 */
function assertDemoDatabaseSafe(mongoUri, options = {}) {
  const { requireLocalOrExplicitDemoAtlas = true } = options;

  if (!isDemoModeEnabled()) {
    throw new Error(
      '[DemoGuard] REFUSED: Seeding and resetting require DEMO_MODE=true in environment.'
    );
  }

  const dbName = extractDbName(mongoUri);
  if (!dbName || !ALLOWED_DEMO_DB_REGEX.test(dbName)) {
    throw new Error(
      `[DemoGuard] REFUSED: Target database "${dbName || '(unknown)'}" does not match an allowed demo database pattern.`
    );
  }

  if (
    requireLocalOrExplicitDemoAtlas &&
    /mongodb\+srv/i.test(mongoUri) &&
    !/demo|staging|sandbox/i.test(dbName)
  ) {
    throw new Error(
      `[DemoGuard] REFUSED: Remote cluster database "${dbName}" is not explicitly suffixed with "demo" (use a *_demo database or local MongoDB).`
    );
  }

  return dbName;
}

module.exports = {
  extractDbName,
  isDemoModeEnabled,
  assertDemoDatabaseSafe
};
