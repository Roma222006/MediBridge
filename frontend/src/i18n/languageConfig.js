export const GUEST_STORAGE_KEY = 'language';
export const DEFAULT_LANGUAGE = 'en';

export const TIER1_LANGUAGES = Object.freeze([
  { code: 'en', nativeLabel: 'English', localeTag: 'en-IN', dir: 'ltr', needsReview: false },
  { code: 'ta', nativeLabel: 'தமிழ் (Tamil)', localeTag: 'ta-IN', dir: 'ltr', needsReview: true },
  { code: 'hi', nativeLabel: 'हिन्दी (Hindi)', localeTag: 'hi-IN', dir: 'ltr', needsReview: true },
  { code: 'te', nativeLabel: 'తెలుగు (Telugu)', localeTag: 'te-IN', dir: 'ltr', needsReview: true },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ (Kannada)', localeTag: 'kn-IN', dir: 'ltr', needsReview: true },
  { code: 'ml', nativeLabel: 'മലയാളം (Malayalam)', localeTag: 'ml-IN', dir: 'ltr', needsReview: true }
]);

// Retained empty export for backward compatibility now that all 6 languages are enabled
export const FUTURE_LANGUAGES = Object.freeze([]);

export const PSEUDO_LANGUAGE = Object.freeze({
  code: 'qps',
  nativeLabel: '[Ƥşḗŭḓǿ]',
  localeTag: 'en-IN',
  dir: 'ltr'
});

/**
 * Portal readiness gate (Section 2):
 * A language is exposed in a portal's selector ONLY when that portal's
 * migration, parity (100%), lint, and E2E verification are complete.
 * Updated portal-by-portal across Phases 3–7.
 */
export const PORTAL_LANGUAGE_MAP = Object.freeze({
  guest: ['en', 'ta', 'hi', 'te', 'kn', 'ml'],
  patient: ['en', 'ta', 'hi', 'te', 'kn', 'ml'],
  doctor: ['en', 'ta', 'hi', 'te', 'kn', 'ml'],
  hospitalAdmin: ['en', 'ta', 'hi', 'te', 'kn', 'ml'],
  superAdmin: ['en', 'ta', 'hi', 'te', 'kn', 'ml']
});

export const SUPPORTED_TIER1_CODES = TIER1_LANGUAGES.map((l) => l.code);

export function isSupportedLanguage(code) {
  if (!code || typeof code !== 'string') return false;
  const short = code.trim().toLowerCase().split('-')[0];
  if (short === 'qps' && import.meta.env.DEV) return true;
  return SUPPORTED_TIER1_CODES.includes(short);
}

export function normalizeLanguageCode(code) {
  if (!code || typeof code !== 'string') return DEFAULT_LANGUAGE;
  const short = code.trim().toLowerCase().split('-')[0];
  if (short === 'qps' && import.meta.env.DEV) return 'qps';
  return SUPPORTED_TIER1_CODES.includes(short) ? short : DEFAULT_LANGUAGE;
}

export function resolvePortalFromContext(pathname = '/', user = null) {
  if (pathname.startsWith('/doctor-portal')) return 'doctor';
  if (pathname.startsWith('/admin-console')) {
    return user?.role === 'super_admin' ? 'superAdmin' : 'hospitalAdmin';
  }
  if (pathname.startsWith('/patient-dashboard')) return 'patient';
  if (pathname.startsWith('/teleconsult/room')) {
    if (user?.role === 'doctor') return 'doctor';
    if (user?.role === 'patient') return 'patient';
  }
  if (user?.role === 'doctor') return 'doctor';
  if (user?.role === 'hospital_admin') return 'hospitalAdmin';
  if (user?.role === 'super_admin') return 'superAdmin';
  if (user?.role === 'patient') return 'patient';
  return 'guest';
}

export function getEnabledLanguagesForPortal(portal = 'guest', { includePseudo = import.meta.env.DEV } = {}) {
  const enabledCodes = PORTAL_LANGUAGE_MAP[portal] || PORTAL_LANGUAGE_MAP.guest;
  const base = TIER1_LANGUAGES.filter((l) => enabledCodes.includes(l.code));
  if (includePseudo) {
    return [...base, PSEUDO_LANGUAGE];
  }
  return base;
}

export function getLocaleTagForLanguage(code) {
  const short = normalizeLanguageCode(code);
  const found = TIER1_LANGUAGES.find((l) => l.code === short);
  return found ? found.localeTag : 'en-IN';
}

export function isLanguagePendingReview(code) {
  const short = normalizeLanguageCode(code);
  const found = TIER1_LANGUAGES.find((l) => l.code === short);
  return Boolean(found?.needsReview);
}
