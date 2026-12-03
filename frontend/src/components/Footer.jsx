import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/config';
import { useAuth } from '../context/AuthContext';

export default function Footer() {
  const { t } = useTranslation();
  const auth = useAuth();
  const demoMode = !!auth?.demoMode;
  const [showEnglishNotice, setShowEnglishNotice] = useState(false);
  const currentLang = i18n.resolvedLanguage || i18n.language || 'en';
  const isNonEnglish = currentLang !== 'en';

  return (
    <footer className="app-footer" style={{ borderTop: '1px solid var(--border)', backgroundColor: '#FFFFFF', padding: '18px 24px', marginTop: 'auto' }}>
      <div className="footer-inner" style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className="footer-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ color: 'var(--color-heading)' }}>{t('common.footer.platformTitle')}</strong>
            <span aria-hidden="true">{'•'}</span>
            <span>{t('common.footer.networkSubtitle')}</span>
            {demoMode && (
              <span
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: '700',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--color-pale-rose)',
                  color: 'var(--color-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                {t('common.footer.demoBadge')}
              </span>
            )}
          </div>
          <div style={{ fontWeight: '600', color: 'var(--color-heading)' }}>
            {t('common.footer.copyright')}
          </div>
        </div>
        <div className="footer-bottom" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: '1.6', borderTop: '1px solid #F0ECEE', paddingTop: '8px' }}>
          <strong style={{ color: 'var(--color-heading)' }}>{t('common.footer.safetyLabel')}</strong>{' '}
          {t('common.footer.safetyBody')}
          {isNonEnglish && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => setShowEnglishNotice((prev) => !prev)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'var(--color-primary)',
                  fontWeight: '700',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  fontSize: '0.75rem'
                }}
              >
                {t('legal:privacyNotice.readEnglishLink')}
              </button>
            </>
          )}
        </div>
        {isNonEnglish && showEnglishNotice && (
          <div
            lang="en"
            style={{
              backgroundColor: 'var(--color-pale-rose)',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              padding: '10px 12px',
              fontSize: '0.75rem',
              color: 'var(--text)',
              lineHeight: '1.5'
            }}
          >
            <strong>{i18n.t('legal:privacyNotice.title', { lng: 'en' })}:</strong>{' '}
            {i18n.t('legal:privacyNotice.summary', { lng: 'en' })}{' '}
            {i18n.t('legal:privacyNotice.emergencyDirective', { lng: 'en' })}
          </div>
        )}
      </div>
    </footer>
  );
}
