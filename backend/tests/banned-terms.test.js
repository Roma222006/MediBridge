const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '../..');

const BANNED_PATTERN =
  /(?:DPDP|ABDM|ABHA|NABH|NDHM|statutory|regulatory|Directorate|E2EE|immutable|microservices|certified|CERT-In|PM-JAY|CMCHIS|CGHS|State Health|Verified Doctor|Broadcast to 108|zero-divert|Life Saving)/i;

const SCAN_ROOTS = [
  path.join(REPO_ROOT, 'frontend', 'src'),
  path.join(REPO_ROOT, 'backend', 'src'),
  path.join(REPO_ROOT, 'scripts')
];

const ALLOWLIST_FILES = new Set([path.resolve(__filename)]);

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (/\.(js|jsx|ts|tsx|mjs|cjs|json)$/i.test(entry.name)) {
      const resolved = path.resolve(full);
      const rel = path.relative(REPO_ROOT, resolved).replace(/\\/g, '/');
      if (!ALLOWLIST_FILES.has(resolved) && !rel.startsWith('docs/')) {
        out.push({ resolved, rel });
      }
    }
  }
  return out;
}

describe('Phase 2 CI Gate: Banned Terms & False Claims', () => {
  test('zero banned claims or regulatory/government terms appear in src, server code, scripts, or locales', () => {
    const hits = [];

    for (const root of SCAN_ROOTS) {
      for (const { resolved, rel } of collectFiles(root)) {
        const lines = fs.readFileSync(resolved, 'utf8').split(/\r?\n/);
        lines.forEach((line, idx) => {
          const match = line.match(BANNED_PATTERN);
          if (match) {
            hits.push(`${rel}:${idx + 1} [${match[0]}] -> ${line.trim().slice(0, 120)}`);
          }
        });
      }
    }

    expect(hits).toEqual([]);
  });
});
