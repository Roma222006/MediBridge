import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { Users } from 'lucide-react';

export default function DemoAccountSwitcher() {
  const { t } = useTranslation();
  const { demoMode, demoAccounts, switchDemoRole } = useAuth();

  if (!demoMode || !demoAccounts || demoAccounts.length === 0) {
    return null;
  }

  return (
    <div className="demo-account-switcher" data-testid="demo-account-switcher">
      <div className="demo-switcher-label">
        <Users size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-heading)' }} />
        <span>{t('common.footer.demoBadge')}</span>
      </div>
      <div className="demo-switcher-buttons">
        {demoAccounts.map((acc) => (
          <button
            key={acc.email}
            type="button"
            onClick={() => switchDemoRole(acc.email)}
            className="btn btn-sm btn-secondary"
            style={{ height: '28px', fontSize: 'var(--text-label)', padding: '0 8px' }}
          >
            {acc.label}
          </button>
        ))}
      </div>
    </div>
  );
}
