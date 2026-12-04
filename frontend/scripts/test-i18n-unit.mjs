import assert from 'node:assert/strict';
import i18n from 'i18next';
import { toPseudoString, buildPseudoResource } from '../src/i18n/pseudoLocale.js';

// Mock minimal import.meta.env for pure Node ESM testing
if (!import.meta.env) {
  import.meta.env = { DEV: true };
}

import {
  PORTAL_LANGUAGE_MAP,
  getEnabledLanguagesForPortal,
  getLocaleTagForLanguage,
  isLanguagePendingReview,
  normalizeLanguageCode,
  resolvePortalFromContext
} from '../src/i18n/languageConfig.js';
import fs from 'node:fs';
import path from 'node:path';

// Minimal Intl formatter validation using identical algorithm from formatters.js
function testFormatters() {
  const utcBoundary = '2026-12-01T19:00:00.000Z'; // 02 Dec 2026, 00:30 AM IST (+05:30)
  const d = new Date(utcBoundary);

  const fmtDateEn = new Intl.DateTimeFormat('en-IN-u-nu-latn', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  }).format(d);
  assert.match(fmtDateEn, /02 Dec 2026/i, 'UTC 19:00 must convert to 02 Dec 2026 in Asia/Kolkata');

  const fmtTimeTa = new Intl.DateTimeFormat('ta-IN-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  }).format(d);
  assert.match(fmtTimeTa, /12:30/, 'Tamil time must keep Latin digits 12:30');

  const fmtTimeHi = new Intl.DateTimeFormat('hi-IN-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  }).format(d);
  assert.match(fmtTimeHi, /12:30/, 'Hindi time must keep Latin digits 12:30');

  const fmtInr = new Intl.NumberFormat('ta-IN-u-nu-latn', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(125000);
  assert.ok(fmtInr.includes('1,25,000') && fmtInr.includes('₹'), `Expected Indian grouping ₹1,25,000, got ${fmtInr}`);

  const rtfTa = new Intl.RelativeTimeFormat('ta-IN-u-nu-latn', { numeric: 'auto' }).format(-12, 'minute');
  assert.ok(rtfTa.includes('12'), `Relative time must preserve Latin digits: ${rtfTa}`);

  const sortedTa = ['மருத்துவம்', 'அவசரம்'].sort(
    (a, b) => new Intl.Collator('ta-IN', { sensitivity: 'base' }).compare(a, b)
  );
  assert.equal(sortedTa[0], 'அவசரம்', 'Intl.Collator should sort Tamil vowels ahead of consonants');
}

function testPseudoLocale() {
  const src = 'Welcome {{name}} to ICU 108 Portal';
  const out = toPseudoString(src);
  assert.ok(out.startsWith('[') && out.endsWith(']'), 'Pseudo-locale wraps text in brackets');
  assert.ok(out.includes('{{name}}'), 'Pseudo-locale must preserve interpolation placeholders');
  assert.ok(out.includes('ICU') && out.includes('108'), 'Pseudo-locale preserves acronyms and 108');
  assert.ok(out.length > src.length * 1.25, 'Pseudo-locale expands string length');

  const tree = buildPseudoResource({ a: 'Hello {{user}}' });
  assert.ok(tree.a.includes('{{user}}'));
}

function testLanguageConfigAndErrorMapping() {
  assert.equal(normalizeLanguageCode('ta-IN'), 'ta');
  assert.equal(normalizeLanguageCode('hi'), 'hi');
  assert.equal(normalizeLanguageCode('te-IN'), 'te');
  assert.equal(normalizeLanguageCode('kn'), 'kn');
  assert.equal(normalizeLanguageCode('ml-IN'), 'ml');
  assert.equal(normalizeLanguageCode('fr'), 'en');
  assert.equal(getLocaleTagForLanguage('ta'), 'ta-IN');
  assert.equal(getLocaleTagForLanguage('hi'), 'hi-IN');
  assert.equal(getLocaleTagForLanguage('te'), 'te-IN');
  assert.equal(getLocaleTagForLanguage('kn'), 'kn-IN');
  assert.equal(getLocaleTagForLanguage('ml'), 'ml-IN');

  assert.equal(resolvePortalFromContext('/doctor-portal', { role: 'doctor' }), 'doctor');
  assert.equal(resolvePortalFromContext('/admin-console', { role: 'super_admin' }), 'superAdmin');
  assert.equal(resolvePortalFromContext('/admin-console', { role: 'hospital_admin' }), 'hospitalAdmin');
  assert.equal(resolvePortalFromContext('/patient-dashboard', { role: 'patient' }), 'patient');
  assert.equal(resolvePortalFromContext('/emergency', null), 'guest');

  const guestEnabled = getEnabledLanguagesForPortal('guest', { includePseudo: false }).map((l) => l.code);
  assert.deepEqual(guestEnabled, PORTAL_LANGUAGE_MAP.guest);

  assert.equal(isLanguagePendingReview('en'), false);
  for (const lng of ['ta', 'hi', 'te', 'kn', 'ml']) {
    assert.equal(isLanguagePendingReview(lng), true, `${lng} must report needsReview=true`);
  }

  // Verify en/patient.json is not eagerly imported in i18n/config.js (lazy-loaded via localeImporters)
  const configSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/i18n/config.js'), 'utf8');
  assert.ok(!/import\s+enPatient\s+from/.test(configSrc), 'en/patient.json must be lazy-loaded, not statically imported');
  assert.ok(!configSrc.includes("'!./locales/en/patient.json'"), 'en/patient.json must be included in localeImporters glob');
}

testFormatters();
testPseudoLocale();
testLanguageConfigAndErrorMapping();
console.log('[PASS] Phase 2 unit checks (formatters IST/INR/Latin, pseudo-locale, languageConfig) passed.');
