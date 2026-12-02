import React from 'react';
import { useTranslation } from 'react-i18next';

export default function Footer() {
  const { t } = useTranslation();

  return (
    <footer className="app-footer" style={{ borderTop: '1px solid var(--border)', backgroundColor: '#FFFFFF', padding: '18px 24px', marginTop: 'auto' }}>
      <div className="footer-inner" style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className="footer-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ color: 'var(--color-heading)' }}>{t('common.footer.platformTitle')}</strong>
            <span>&bull;</span>
            <span>{t('common.footer.networkSubtitle')}</span>
          </div>
          <div style={{ fontWeight: '600', color: 'var(--color-heading)' }}>
            {t('common.footer.copyright')}
          </div>
        </div>
        <div className="footer-bottom" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: '1.5', borderTop: '1px solid #F0ECEE', paddingTop: '8px' }}>
          <strong style={{ color: 'var(--color-heading)' }}>{t('common.footer.safetyLabel')}</strong> {t('common.footer.safetyBody')}
        </div>
      </div>
    </footer>
  );
}
