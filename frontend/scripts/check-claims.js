import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TARGET_ROOTS = [
  path.resolve(__dirname, '../src'),
  path.resolve(__dirname, '../public/locales')
];

const BANNED_CLAIMS = [
  'DPDP',
  'ABDM',
  'ABHA',
  'NABH',
  'NDHM',
  'statutory',
  'regulatory',
  'Directorate',
  'State-wide',
  'Statewide',
  'Verified Doctor',
  'Verified Medical Practitioner',
  'Verified Active',
  'officially verified',
  'officially',
  'Zero server dependency',
  'immutable',
  'microservice',
  'E2EE',
  'cryptographically',
  'trauma divert',
  'SLA Enforced'
];

const EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.css', '.json', '.html'];

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const regex = new RegExp(
  BANNED_CLAIMS.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
  'i'
);

const violations = [];
let scannedCount = 0;

for (const root of TARGET_ROOTS) {
  for (const file of walkFiles(root)) {
    scannedCount++;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const match = line.match(regex);
      if (match) {
        violations.push({
          file: path.relative(path.resolve(__dirname, '../..'), file).replace(/\\/g, '/'),
          line: idx + 1,
          term: match[0],
          snippet: line.trim().slice(0, 140)
        });
      }
    });
  }
}

if (violations.length > 0) {
  console.error(`[FAIL] Found ${violations.length} banned claim(s) across src / locales:`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line} [${v.term}] -> ${v.snippet}`);
  }
  process.exit(1);
}

console.log(`[PASS] Zero banned claims across ${scannedCount} source & 6-locale files (${BANNED_CLAIMS.join(', ')}).`);
