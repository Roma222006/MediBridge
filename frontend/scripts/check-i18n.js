import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCALES_DIR = path.resolve(__dirname, '../src/i18n/locales');
const SRC_DIR = path.resolve(__dirname, '../src');
const LANGS = ['en', 'ta', 'hi', 'te', 'kn', 'ml'];

function flattenObject(obj, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flattenObject(value, fullKey));
    } else {
      out[fullKey] = value;
    }
  }
  return out;
}

function extractPlaceholders(str) {
  if (typeof str !== 'string') return [];
  return [...str.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)].map((m) => m[1]).sort();
}

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'i18n') continue;
      out.push(...walkSourceFiles(full));
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function collectUsedKeys() {
  const files = walkSourceFiles(SRC_DIR);
  const exactKeys = new Set();
  const dynamicPrefixes = new Set();

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    // Match t('key') or i18n.t("key")
    for (const match of content.matchAll(/(?:\bt|i18n\.t|i18n\.exists)\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g)) {
      exactKeys.add(match[1]);
    }
    // Match template literals like t(`common.status.${...}`) or `errors.${code}`
    for (const match of content.matchAll(/(?:\bt|i18n\.t|i18n\.exists)\(\s*`([a-zA-Z0-9_.-]+)\$\{/g)) {
      dynamicPrefixes.add(match[1]);
    }
  }

  return { exactKeys, dynamicPrefixes };
}

function main() {
  let hasErrors = false;
  const loaded = {};
  const flattened = {};

  for (const lang of LANGS) {
    const filePath = path.join(LOCALES_DIR, `${lang}.json`);
    if (!fs.existsSync(filePath)) {
      console.error(`[FAIL] Missing locale file: ${filePath}`);
      process.exit(1);
    }
    loaded[lang] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    flattened[lang] = flattenObject(loaded[lang]);
  }

  const enKeys = Object.keys(flattened.en);
  const enKeySet = new Set(enKeys);
  console.log(`Loaded base locale (en): ${enKeys.length} keys.\n`);

  // 1. Check parity and placeholder preservation across ta/hi/te/kn/ml
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    const langMap = flattened[lang];
    const langKeySet = new Set(Object.keys(langMap));

    const missing = enKeys.filter((k) => !langKeySet.has(k));
    const extra = [...langKeySet].filter((k) => !enKeySet.has(k));
    const empty = enKeys.filter((k) => langKeySet.has(k) && (!String(langMap[k] || '').trim()));
    const placeholderMismatches = [];

    for (const key of enKeys) {
      if (!langKeySet.has(key)) continue;
      const enVars = extractPlaceholders(flattened.en[key]);
      const langVars = extractPlaceholders(langMap[key]);
      if (JSON.stringify(enVars) !== JSON.stringify(langVars)) {
        placeholderMismatches.push({ key, enVars, langVars });
      }
    }

    if (missing.length || extra.length || empty.length || placeholderMismatches.length) {
      hasErrors = true;
      console.error(`[FAIL] Locale "${lang}" parity check failed:`);
      if (missing.length) console.error(`  - Missing keys (${missing.length}):`, missing.slice(0, 10));
      if (extra.length) console.error(`  - Extra keys (${extra.length}):`, extra.slice(0, 10));
      if (empty.length) console.error(`  - Empty values (${empty.length}):`, empty.slice(0, 10));
      if (placeholderMismatches.length) {
        console.error(`  - Placeholder mismatches (${placeholderMismatches.length}):`, placeholderMismatches.slice(0, 5));
      }
    } else {
      console.log(`[PASS] Locale "${lang}": ${langKeySet.size}/${enKeys.length} keys match 100% (placeholders verified).`);
    }
  }

  // 2. Check missing & unused keys against frontend/src
  const { exactKeys, dynamicPrefixes } = collectUsedKeys();
  const missingInEn = [...exactKeys].filter((k) => !enKeySet.has(k));
  const unusedInEn = enKeys.filter((k) => {
    if (exactKeys.has(k)) return false;
    for (const prefix of dynamicPrefixes) {
      if (k.startsWith(prefix)) return false;
    }
    return true;
  });

  if (missingInEn.length) {
    hasErrors = true;
    console.error(`\n[FAIL] Keys used in code but missing in en.json (${missingInEn.length}):`, missingInEn.slice(0, 20));
  } else {
    console.log(`\n[PASS] Code-to-locale check: 0 missing keys across ${exactKeys.size} static references.`);
  }

  if (unusedInEn.length) {
    console.warn(`[WARN] Keys in en.json not statically referenced (${unusedInEn.length}):`, unusedInEn.slice(0, 15));
  } else {
    console.log(`[PASS] Unused keys check: 0 unused keys.`);
  }

  if (hasErrors) {
    process.exit(1);
  }
  console.log('\n[SUCCESS] All 6 locale files have identical key sets and valid placeholders.');
}

main();
