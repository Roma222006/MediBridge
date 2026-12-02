import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import ta from './locales/ta.json';
import hi from './locales/hi.json';
import te from './locales/te.json';
import kn from './locales/kn.json';
import ml from './locales/ml.json';

export const LANGUAGE_STORAGE_KEY = 'medibridge_lang';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', nativeLabel: 'English', label: 'English' },
  { code: 'ta', nativeLabel: 'தமிழ் (Tamil)', label: 'Tamil' },
  { code: 'hi', nativeLabel: 'हिन्दी (Hindi)', label: 'Hindi' },
  { code: 'te', nativeLabel: 'తెలుగు (Telugu)', label: 'Telugu' },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ (Kannada)', label: 'Kannada' },
  { code: 'ml', nativeLabel: 'മലയാളം (Malayalam)', label: 'Malayalam' }
];

export const SUPPORTED_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);

export function normalizeLanguageCode(code) {
  if (!code || typeof code !== 'string') return 'en';
  const short = code.trim().toLowerCase().split('-')[0];
  return SUPPORTED_CODES.includes(short) ? short : 'en';
}

export function getInitialLanguage() {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (saved) return normalizeLanguageCode(saved);

  try {
    const rawUser = window.localStorage.getItem('medibridge_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.preferredLanguage) {
        return normalizeLanguageCode(parsed.preferredLanguage);
      }
    }
  } catch {
    // Ignore malformed user storage
  }

  return 'en';
}

export function applyHtmlLang(lng) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalizeLanguageCode(lng);
  }
}

const initialLanguage = getInitialLanguage();
applyHtmlLang(initialLanguage);

const resources = {
  en: { translation: en },
  ta: { translation: ta },
  hi: { translation: hi },
  te: { translation: te },
  kn: { translation: kn },
  ml: { translation: ml }
};

i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: SUPPORTED_CODES,
  nonExplicitSupportedLngs: true,
  interpolation: {
    escapeValue: false
  },
  saveMissing: Boolean(import.meta.env?.DEV),
  missingKeyHandler: (lngs, ns, key) => {
    if (import.meta.env?.DEV) {
      console.warn(`[i18n] Missing translation key "${key}" for language(s): ${lngs.join(', ')}`);
    }
  },
  react: {
    useSuspense: false
  }
});

i18n.on('languageChanged', (lng) => {
  const normalized = normalizeLanguageCode(lng);
  applyHtmlLang(normalized);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
  }
});

export default i18n;
