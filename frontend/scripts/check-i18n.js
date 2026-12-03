import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCALES_DIR = path.resolve(__dirname, '../src/i18n/locales');
const SRC_DIR = path.resolve(__dirname, '../src');

const TIER1_LANGS = ['en', 'ta', 'hi', 'te', 'kn', 'ml'];
const FUTURE_LANGS = [];
const NAMESPACES = [
  'common',
  'auth',
  'errors',
  'validation',
  'status',
  'patient',
  'appointments',
  'vault',
  'doctor',
  'hospitalAdmin',
  'superAdmin',
  'emergency',
  'notifications',
  'settings',
  'legal'
];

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
      if (entry.name === 'i18n' || entry.name === '__tests__') continue;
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
    // Match t('ns:key') or t('ns.key')
    for (const match of content.matchAll(/(?:\bt|i18n\.t|i18n\.exists)\(\s*['"]([a-zA-Z0-9_.:-]+)['"]/g)) {
      exactKeys.add(match[1]);
    }
    for (const match of content.matchAll(/(?:\bt|i18n\.t|i18n\.exists)\(\s*`([a-zA-Z0-9_.:-]+)\$\{/g)) {
      dynamicPrefixes.add(match[1]);
    }
  }

  return { exactKeys, dynamicPrefixes };
}

function loadNamespacedLocale(lng) {
  const langDir = path.join(LOCALES_DIR, lng);
  if (!fs.existsSync(langDir)) {
    throw new Error(`Missing namespace directory for language "${lng}": ${langDir}`);
  }
  const byNamespace = {};
  const missingNamespaces = [];
  for (const ns of NAMESPACES) {
    const fp = path.join(langDir, `${ns}.json`);
    if (!fs.existsSync(fp)) {
      missingNamespaces.push(ns);
      continue;
    }
    byNamespace[ns] = flattenObject(JSON.parse(fs.readFileSync(fp, 'utf8')));
  }
  return { byNamespace, missingNamespaces };
}

function buildCombinedLookupMap(byNamespace) {
  const map = {};
  for (const [ns, flat] of Object.entries(byNamespace)) {
    for (const [k, v] of Object.entries(flat)) {
      map[`${ns}:${k}`] = v;
      // Transitional dot aliases matching config.js
      if (ns === 'hospitalAdmin') map[`admin.${k}`] = v;
      else if (ns === 'status') map[`common.status.${k}`] = v;
      else if (ns === 'emergency') map[`patient.emergency.${k}`] = v;
      else map[`${ns}.${k}`] = v;
    }
  }
  return map;
}

function main() {
  let hasErrors = false;

  const enLoaded = loadNamespacedLocale('en');
  if (enLoaded.missingNamespaces.length) {
    console.error(`[FAIL] Missing namespaces in en:`, enLoaded.missingNamespaces);
    process.exit(1);
  }

  const enCombined = buildCombinedLookupMap(enLoaded.byNamespace);
  const enCanonicalKeys = [];
  for (const ns of NAMESPACES) {
    for (const k of Object.keys(enLoaded.byNamespace[ns])) {
      enCanonicalKeys.push(`${ns}:${k}`);
    }
  }

  console.log(`Loaded base locale (en): ${enCanonicalKeys.length} keys across ${NAMESPACES.length} namespaces.\n`);

  // Check duplicate values in English per namespace (report only likely collisions)
  for (const ns of NAMESPACES) {
    const valToKeys = new Map();
    for (const [k, v] of Object.entries(enLoaded.byNamespace[ns])) {
      if (typeof v !== 'string' || v.length < 4) continue;
      const arr = valToKeys.get(v) || [];
      arr.push(k);
      valToKeys.set(v, arr);
    }
    const dupCount = [...valToKeys.values()].filter((keys) => keys.length > 1).length;
    if (dupCount > 0) {
      console.log(`[INFO] Namespace "${ns}": ${dupCount} repeated English phrase groups.`);
    }
  }
  console.log('');

  // Check Plural Pair Integrity (_one / _other)
  for (const ns of NAMESPACES) {
    const keys = Object.keys(enLoaded.byNamespace[ns]);
    const keySet = new Set(keys);
    const missingPluralPair = [];
    for (const k of keys) {
      if (k.endsWith('_one')) {
        const other = k.slice(0, -4) + '_other';
        if (!keySet.has(other)) missingPluralPair.push(`${ns}:${other}`);
      } else if (k.endsWith('_other')) {
        const one = k.slice(0, -6) + '_one';
        if (!keySet.has(one)) missingPluralPair.push(`${ns}:${one}`);
      }
    }
    if (missingPluralPair.length) {
      hasErrors = true;
      console.error(`[FAIL] Missing plural _one/_other pairs in en (${ns}):`, missingPluralPair);
    }
  }

  // Parity across Tier-1 languages (ta, hi)
  for (const lang of TIER1_LANGS.filter((l) => l !== 'en')) {
    const loaded = loadNamespacedLocale(lang);
    if (loaded.missingNamespaces.length) {
      hasErrors = true;
      console.error(`[FAIL] Locale "${lang}" missing namespaces:`, loaded.missingNamespaces);
      continue;
    }

    let missingCount = 0;
    let extraCount = 0;
    let emptyCount = 0;
    let placeholderErrCount = 0;

    for (const ns of NAMESPACES) {
      const enMap = enLoaded.byNamespace[ns];
      const trMap = loaded.byNamespace[ns];
      const enKeys = Object.keys(enMap);
      const enSet = new Set(enKeys);
      const trKeys = Object.keys(trMap);
      const trSet = new Set(trKeys);

      const missing = enKeys.filter((k) => !trSet.has(k));
      const extra = trKeys.filter((k) => !enSet.has(k));
      const empty = enKeys.filter((k) => trSet.has(k) && !String(trMap[k] || '').trim());
      const mismatches = [];

      for (const k of enKeys) {
        if (!trSet.has(k)) continue;
        const enVars = extractPlaceholders(enMap[k]);
        const trVars = extractPlaceholders(trMap[k]);
        if (JSON.stringify(enVars) !== JSON.stringify(trVars)) {
          mismatches.push(`${ns}:${k}`);
        }
      }

      missingCount += missing.length;
      extraCount += extra.length;
      emptyCount += empty.length;
      placeholderErrCount += mismatches.length;

      if (missing.length) console.error(`[FAIL] [${lang}/${ns}] Missing:`, missing.slice(0, 10));
      if (extra.length) console.error(`[FAIL] [${lang}/${ns}] Extra:`, extra.slice(0, 10));
      if (empty.length) console.error(`[FAIL] [${lang}/${ns}] Empty:`, empty.slice(0, 10));
      if (mismatches.length) console.error(`[FAIL] [${lang}/${ns}] Placeholder mismatch:`, mismatches.slice(0, 10));
    }

    if (missingCount || extraCount || emptyCount || placeholderErrCount) {
      hasErrors = true;
    } else {
      console.log(`[PASS] Tier-1 locale "${lang}": ${enCanonicalKeys.length}/${enCanonicalKeys.length} keys across ${NAMESPACES.length} namespaces match 100% (plurals & placeholders verified).`);
    }
  }

  // Code reference coverage check
  const { exactKeys, dynamicPrefixes } = collectUsedKeys();
  const missingInLocale = [];
  for (const key of exactKeys) {
    if (!Object.prototype.hasOwnProperty.call(enCombined, key)) {
      missingInLocale.push(key);
    }
  }

  if (missingInLocale.length) {
    hasErrors = true;
    console.error(`\n[FAIL] Keys referenced in code but missing in en locales (${missingInLocale.length}):`, missingInLocale.slice(0, 20));
  } else {
    console.log(`\n[PASS] Code-to-locale check: 0 missing keys across ${exactKeys.size} static references.`);
  }

  // Future languages informational summary
  const futurePresent = FUTURE_LANGS.filter((l) => fs.existsSync(path.join(LOCALES_DIR, `${l}.json`)));
  console.log(`[INFO] Future languages preserved offline (hidden from selector): ${futurePresent.join(', ') || 'none'}`);

  if (hasErrors) {
    console.error('\n[FAILED] i18n checks failed.');
    process.exit(1);
  }

  console.log('\n[SUCCESS] All 6 locales (en, ta, hi, te, kn, ml), 15 namespaces, plural rules, and code references passed 100%.');
}

main();
