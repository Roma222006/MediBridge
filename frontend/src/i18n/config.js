import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import {
  DEFAULT_LANGUAGE,
  GUEST_STORAGE_KEY,
  SUPPORTED_TIER1_CODES,
  TIER1_LANGUAGES,
  isSupportedLanguage,
  normalizeLanguageCode,
  resolvePortalFromContext
} from './languageConfig';

export const LANGUAGE_STORAGE_KEY = GUEST_STORAGE_KEY;
export const SUPPORTED_LANGUAGES = TIER1_LANGUAGES;
export { normalizeLanguageCode };
import { buildPseudoResource } from './pseudoLocale';

// App-shell & core namespaces loaded synchronously for instant first paint without FOUC
import enCommon from './locales/en/common.json';
import enEmergency from './locales/en/emergency.json';
import enErrors from './locales/en/errors.json';
import enValidation from './locales/en/validation.json';
import enStatus from './locales/en/status.json';
import enLegal from './locales/en/legal.json';
import enAuth from './locales/en/auth.json';

import taCommon from './locales/ta/common.json';
import taEmergency from './locales/ta/emergency.json';
import taErrors from './locales/ta/errors.json';
import taValidation from './locales/ta/validation.json';
import taStatus from './locales/ta/status.json';
import taLegal from './locales/ta/legal.json';
import taAuth from './locales/ta/auth.json';

import hiCommon from './locales/hi/common.json';
import hiEmergency from './locales/hi/emergency.json';
import hiErrors from './locales/hi/errors.json';
import hiValidation from './locales/hi/validation.json';
import hiStatus from './locales/hi/status.json';
import hiLegal from './locales/hi/legal.json';
import hiAuth from './locales/hi/auth.json';

import teCommon from './locales/te/common.json';
import teEmergency from './locales/te/emergency.json';
import teErrors from './locales/te/errors.json';
import teValidation from './locales/te/validation.json';
import teStatus from './locales/te/status.json';
import teLegal from './locales/te/legal.json';
import teAuth from './locales/te/auth.json';

import knCommon from './locales/kn/common.json';
import knEmergency from './locales/kn/emergency.json';
import knErrors from './locales/kn/errors.json';
import knValidation from './locales/kn/validation.json';
import knStatus from './locales/kn/status.json';
import knLegal from './locales/kn/legal.json';
import knAuth from './locales/kn/auth.json';

import mlCommon from './locales/ml/common.json';
import mlEmergency from './locales/ml/emergency.json';
import mlErrors from './locales/ml/errors.json';
import mlValidation from './locales/ml/validation.json';
import mlStatus from './locales/ml/status.json';
import mlLegal from './locales/ml/legal.json';
import mlAuth from './locales/ml/auth.json';

export const CORE_NAMESPACES = ['common', 'auth', 'emergency', 'errors', 'validation', 'status', 'legal'];
export const PORTAL_NAMESPACES = [
  'patient',
  'appointments',
  'vault',
  'doctor',
  'hospitalAdmin',
  'superAdmin',
  'notifications',
  'settings'
];
export const ALL_NAMESPACES = [...CORE_NAMESPACES, ...PORTAL_NAMESPACES];

// Transitional aliases keep existing dotted keys working while Phases 3–7 migrate portals to ns:key syntax
const LEGACY_TOP_TO_NS = {
  common: 'common',
  auth: 'auth',
  errors: 'errors',
  validation: 'validation',
  patient: 'patient',
  doctor: 'doctor',
  admin: 'hospitalAdmin',
  superAdmin: 'superAdmin'
};

const PORTAL_NS_MAP = {
  guest: ['patient', 'appointments', 'notifications'],
  patient: ['patient', 'appointments', 'vault', 'notifications', 'settings'],
  doctor: ['doctor', 'appointments', 'vault', 'notifications', 'settings'],
  hospitalAdmin: ['hospitalAdmin', 'appointments', 'notifications', 'settings'],
  superAdmin: ['superAdmin', 'hospitalAdmin', 'notifications', 'settings']
};

const localeImporters = import.meta.glob('./locales/*/*.json');

function getBrowserPreferredLanguage() {
  if (typeof navigator === 'undefined') return DEFAULT_LANGUAGE;
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language];

  for (const cand of candidates) {
    if (!cand) continue;
    const short = String(cand).trim().toLowerCase().split('-')[0];
    if (SUPPORTED_TIER1_CODES.includes(short)) {
      return short;
    }
  }
  return DEFAULT_LANGUAGE;
}

export function getGuestDeviceLanguage() {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;
  // Clean up legacy key if present without leaking preference across users
  try {
    const legacy = window.localStorage.getItem('medibridge_lang');
    if (legacy && !window.localStorage.getItem(GUEST_STORAGE_KEY) && SUPPORTED_TIER1_CODES.includes(legacy)) {
      window.localStorage.setItem(GUEST_STORAGE_KEY, legacy);
    }
    if (legacy) {
      window.localStorage.removeItem('medibridge_lang');
    }
  } catch {
    // Ignore storage quota errors
  }

  const stored = window.localStorage.getItem(GUEST_STORAGE_KEY);
  if (stored && isSupportedLanguage(stored)) {
    return normalizeLanguageCode(stored);
  }
  return getBrowserPreferredLanguage();
}

export function getInitialLanguage() {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;

  try {
    const token = window.localStorage.getItem('medibridge_access_token');
    const rawUser = window.localStorage.getItem('medibridge_user');
    if (token && rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.preferredLanguage && isSupportedLanguage(parsed.preferredLanguage)) {
        return normalizeLanguageCode(parsed.preferredLanguage);
      }
    }
  } catch {
    // Ignore malformed user cache
  }

  return getGuestDeviceLanguage();
}

export function applyHtmlLang(lng) {
  if (typeof document !== 'undefined') {
    const normalized = normalizeLanguageCode(lng);
    document.documentElement.lang = normalized === 'qps' ? 'en' : normalized;
    document.documentElement.dataset.activeLang = normalized;
  }
}

const loadedDynamicTracker = new Set();

function registerBundleWithLegacyAliases(lng, ns, data) {
  i18n.addResourceBundle(lng, ns, data, true, true);
  // Populate transitional dotted key lookup so un-migrated JSX continues rendering accurately
  if (ns === 'common') {
    const statusBundle = i18n.getResourceBundle(lng, 'status');
    const commonWithStatus = statusBundle ? { ...data, status: statusBundle } : data;
    i18n.addResourceBundle(lng, 'translation', { common: commonWithStatus }, true, true);
  } else if (ns === 'status') {
    const existingCommon = i18n.getResourceBundle(lng, 'translation')?.common || {};
    i18n.addResourceBundle(lng, 'translation', { common: { ...existingCommon, status: data } }, true, true);
  } else if (ns === 'patient') {
    const emergencyData = i18n.getResourceBundle(lng, 'emergency');
    i18n.addResourceBundle(lng, 'translation', { patient: { ...data, ...(emergencyData ? { emergency: emergencyData } : {}) } }, true, true);
  } else if (ns === 'emergency') {
    const existingPatient = i18n.getResourceBundle(lng, 'translation')?.patient || {};
    i18n.addResourceBundle(lng, 'translation', { patient: { ...existingPatient, emergency: data } }, true, true);
  } else if (ns === 'hospitalAdmin') {
    i18n.addResourceBundle(lng, 'translation', { admin: data }, true, true);
  } else if (Object.prototype.hasOwnProperty.call(LEGACY_TOP_TO_NS, ns)) {
    i18n.addResourceBundle(lng, 'translation', { [ns]: data }, true, true);
  }
}

export async function loadNamespaceChunk(lng, ns) {
  const code = normalizeLanguageCode(lng);
  const sourceLng = code === 'qps' ? 'en' : code;
  const cacheTag = `${code}:${ns}`;
  if (loadedDynamicTracker.has(cacheTag)) return;

  const importerKey = `./locales/${sourceLng}/${ns}.json`;
  const importer = localeImporters[importerKey];
  if (!importer) return;

  try {
    const mod = await importer();
    const rawData = mod?.default || mod;
    const finalData = code === 'qps' ? buildPseudoResource(rawData) : rawData;
    registerBundleWithLegacyAliases(code, ns, finalData);
    loadedDynamicTracker.add(cacheTag);
  } catch (err) {
    if (import.meta.env.DEV) {
      console.error(`[i18n] Failed to lazy-load namespace ${cacheTag}:`, err);
    }
  }
}

export async function loadPortalNamespaces(portal = 'guest', lng = i18n.resolvedLanguage || i18n.language) {
  const targetLang = normalizeLanguageCode(lng);
  const namespaces = PORTAL_NS_MAP[portal] || PORTAL_NS_MAP.guest;
  const langsToLoad = targetLang === 'en' ? ['en'] : ['en', targetLang];

  const tasks = [];
  for (const langCode of langsToLoad) {
    for (const ns of namespaces) {
      tasks.push(loadNamespaceChunk(langCode, ns));
    }
  }
  await Promise.all(tasks);
}

export async function preloadNamespacesForRoute(pathname = '/', user = null, lng = i18n.resolvedLanguage || i18n.language) {
  const portal = resolvePortalFromContext(pathname, user);
  await loadPortalNamespaces(portal, lng);
}

export function areNamespacesLoadedForRoute(pathname = '/', user = null, lng = i18n.resolvedLanguage || i18n.language) {
  const portal = resolvePortalFromContext(pathname, user);
  const targetLang = normalizeLanguageCode(lng);
  const namespaces = PORTAL_NS_MAP[portal] || PORTAL_NS_MAP.guest;
  const langsToCheck = targetLang === 'en' ? ['en'] : ['en', targetLang];
  for (const langCode of langsToCheck) {
    for (const ns of namespaces) {
      if (!loadedDynamicTracker.has(`${langCode}:${ns}`)) {
        return false;
      }
    }
  }
  return true;
}

const CORE_BUNDLES = {
  en: {
    common: enCommon,
    auth: enAuth,
    emergency: enEmergency,
    errors: enErrors,
    validation: enValidation,
    status: enStatus,
    legal: enLegal
  },
  ta: {
    common: taCommon,
    auth: taAuth,
    emergency: taEmergency,
    errors: taErrors,
    validation: taValidation,
    status: taStatus,
    legal: taLegal
  },
  hi: {
    common: hiCommon,
    auth: hiAuth,
    emergency: hiEmergency,
    errors: hiErrors,
    validation: hiValidation,
    status: hiStatus,
    legal: hiLegal
  },
  te: {
    common: teCommon,
    auth: teAuth,
    emergency: teEmergency,
    errors: teErrors,
    validation: teValidation,
    status: teStatus,
    legal: teLegal
  },
  kn: {
    common: knCommon,
    auth: knAuth,
    emergency: knEmergency,
    errors: knErrors,
    validation: knValidation,
    status: knStatus,
    legal: knLegal
  },
  ml: {
    common: mlCommon,
    auth: mlAuth,
    emergency: mlEmergency,
    errors: mlErrors,
    validation: mlValidation,
    status: mlStatus,
    legal: mlLegal
  }
};

function buildInitialResources() {
  const res = {};
  for (const [lng, nsMap] of Object.entries(CORE_BUNDLES)) {
    res[lng] = {
      ...nsMap,
      translation: {
        common: { ...nsMap.common, status: nsMap.status },
        auth: nsMap.auth,
        errors: nsMap.errors,
        validation: nsMap.validation,
        patient: { emergency: nsMap.emergency }
      }
    };
  }
  if (import.meta.env.DEV) {
    const qpsCore = {};
    for (const [ns, data] of Object.entries(CORE_BUNDLES.en)) {
      qpsCore[ns] = buildPseudoResource(data);
    }
    res.qps = {
      ...qpsCore,
      translation: {
        common: { ...qpsCore.common, status: qpsCore.status },
        auth: qpsCore.auth,
        errors: qpsCore.errors,
        validation: qpsCore.validation,
        patient: { emergency: qpsCore.emergency }
      }
    };
  }
  return res;
}

const initialLanguage = getInitialLanguage();
applyHtmlLang(initialLanguage);

const supportedLangList = import.meta.env.DEV ? [...SUPPORTED_TIER1_CODES, 'qps'] : SUPPORTED_TIER1_CODES;

if (typeof window !== 'undefined') {
  window.__MEDIBRIDGE_MISSING_I18N_KEYS__ = [];
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: buildInitialResources(),
    lng: initialLanguage,
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: supportedLangList,
    nonExplicitSupportedLngs: true,
    ns: [...ALL_NAMESPACES, 'translation'],
    defaultNS: 'translation',
    fallbackNS: ['common', 'emergency', 'errors', 'validation', 'status', 'legal'],
    nsSeparator: ':',
    keySeparator: '.',
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: GUEST_STORAGE_KEY,
      // Persist guest language explicitly inside UI handlers to strictly isolate guest vs account storage
      caches: []
    },
    interpolation: {
      escapeValue: false
    },
    saveMissing: true,
    missingKeyHandler(lngs, ns, key) {
      const target = Array.isArray(lngs) ? lngs[0] : lngs;
      const entry = { lng: target, ns, key };
      if (typeof window !== 'undefined' && Array.isArray(window.__MEDIBRIDGE_MISSING_I18N_KEYS__)) {
        window.__MEDIBRIDGE_MISSING_I18N_KEYS__.push(entry);
      }
      if (import.meta.env.DEV) {
        console.warn(`[i18n:missing] [${target}] ${ns}:${key}`);
      } else {
        // Non-PII operational telemetry in production
        console.warn(`[i18n:fallback] ${ns}:${key}`);
      }
    },
    parseMissingKeyHandler(key) {
      return import.meta.env.DEV ? `[MISSING:${key}]` : key;
    },
    react: {
      useSuspense: false
    }
  });

i18n.on('languageChanged', (lng) => {
  applyHtmlLang(lng);
});

export default i18n;
