import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode
} from '../i18n/config';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

export default function LanguageSelector({ compact = false, style = {} }) {
  const { i18n, t } = useTranslation();
  const auth = useAuth();
  const currentLang = normalizeLanguageCode(i18n.resolvedLanguage || i18n.language);

  const handleLanguageChange = async (event) => {
    const nextLang = normalizeLanguageCode(event.target.value);
    if (nextLang === currentLang) return;

    await i18n.changeLanguage(nextLang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLang);
    }

    if (auth?.user) {
      if (auth.updateUser) {
        auth.updateUser({ preferredLanguage: nextLang });
      }
      // Best-effort backend sync for authenticated user profile
      api.patch('/auth/preferred-language', { preferredLanguage: nextLang }).catch(() => {});
    }
  };

  return (
    <div
      className="language-selector-wrap"
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        ...style
      }}
    >
      <Globe
        size={14}
        strokeWidth={1.9}
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '10px',
          pointerEvents: 'none',
          color: 'var(--color-primary)'
        }}
      />
      <select
        value={currentLang}
        onChange={handleLanguageChange}
        aria-label={t('common.language.selectAria')}
        title={t('common.language.label')}
        style={{
          height: compact ? '30px' : '34px',
          padding: compact ? '0 24px 0 28px' : '0 26px 0 30px',
          borderRadius: '9999px',
          border: '1px solid var(--border)',
          backgroundColor: '#FFFFFF',
          color: 'var(--color-heading)',
          fontSize: '0.75rem',
          fontWeight: '700',
          fontFamily: 'var(--font-body)',
          cursor: 'pointer',
          outline: 'none',
          appearance: 'none',
          minWidth: compact ? '150px' : '172px',
          maxWidth: '100%',
          backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2211%22%20height%3D%2211%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23702B59%22%20stroke-width%3D%222.2%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E")`,
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'right 9px center'
        }}
      >
        {SUPPORTED_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code} lang={lang.code}>
            {lang.nativeLabel}
          </option>
        ))}
      </select>
    </div>
  );
}
