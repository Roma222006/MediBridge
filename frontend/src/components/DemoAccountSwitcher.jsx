import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { Users } from 'lucide-react';

export default function DemoAccountSwitcher() {
  const { t } = useTranslation();
  const { demoMode, demoRoles, switchDemoRole } = useAuth();

  if (!demoMode || !demoRoles || demoRoles.length === 0) {
    return null;
  }

  return (
    <div className="demo-account-switcher" data-testid="demo-account-switcher">
      <div className="demo-switcher-label">
        <Users size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-heading)' }} />
        <span>{t('common.footer.demoBadge')}</span>
      </div>
      <div className="demo-switcher-buttons">
        {demoRoles.map((roleKey) => (
          <button
            key={roleKey}
            type="button"
            onClick={() => switchDemoRole(roleKey)}
            className="btn btn-sm btn-secondary"
            style={{ height: '28px', fontSize: 'var(--text-label)', padding: '0 8px' }}
          >
            {t(`auth.roles.${roleKey}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
