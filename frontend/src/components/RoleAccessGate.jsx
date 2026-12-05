import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import Button from './ui/Button';
import {
  ShieldAlert,
  Stethoscope,
  Building2,
  Calendar,
  ShieldCheck,
  ArrowRight,
  UserCheck,
  CheckCircle,
  AlertCircle
} from 'lucide-react';

export default function RoleAccessGate({ requiredPortal, allowedRoles = [] }) {
  const { t } = useTranslation();
  const { user, demoMode, switchDemoRole } = useAuth();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState(null);

  const getPortalInfo = () => {
    switch (requiredPortal) {
      case 'doctor':
        return {
          title: t('auth.roles.doctor'),
          roleKey: 'doctor',
          roleName: t('auth.roles.doctor'),
          badge: t('common.header.portalBadge', { role: t('auth.roles.doctor') }),
          icon: <Stethoscope size={28} style={{ color: 'var(--color-primary)' }} />,
          description: t('auth.roles.doctorDesc')
        };
      case 'hospital_admin':
        return {
          title: t('auth.roles.hospital_admin'),
          roleKey: 'hospital_admin',
          roleName: t('auth.roles.hospital_admin'),
          badge: t('common.header.portalBadge', { role: t('auth.roles.hospital_admin') }),
          icon: <Building2 size={28} style={{ color: 'var(--color-primary)' }} />,
          description: t('auth.roles.hospital_adminDesc')
        };
      case 'super_admin':
        return {
          title: t('auth.roles.super_admin'),
          roleKey: 'super_admin',
          roleName: t('auth.roles.super_admin'),
          badge: t('common.header.portalBadge', { role: t('auth.roles.super_admin') }),
          icon: <ShieldCheck size={28} style={{ color: 'var(--color-primary)' }} />,
          description: t('auth.roles.super_adminDesc')
        };
      case 'patient':
      default:
        return {
          title: t('auth.roles.patient'),
          roleKey: 'patient',
          roleName: t('auth.roles.patient'),
          badge: t('common.header.portalBadge', { role: t('auth.roles.patient') }),
          icon: <Calendar size={28} style={{ color: 'var(--color-primary)' }} />,
          description: t('auth.roles.patientDesc')
        };
    }
  };

  const portal = getPortalInfo();

  const handleQuickSwitch = async () => {
    if (!demoMode) {
      navigate('/login');
      return;
    }
    setSwitching(true);
    setError(null);
    try {
      await switchDemoRole(portal.roleKey);
    } catch (err) {
      setError(err.response?.data?.error?.message || t('errors.INVALID_CREDENTIALS'));
      setSwitching(false);
    }
  };

  return (
    <div
      style={{
        maxWidth: '780px',
        margin: '40px auto',
        padding: '0 20px',
        animation: 'fadeIn 0.25s ease-out'
      }}
    >
      <div
        className="card"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)',
          padding: '36px 32px',
        }}
      >
        {/* Portal Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '20px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-blush-pink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            {portal.icon}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: '1.375rem',
                  fontWeight: '800',
                  color: 'var(--color-heading)',
                  fontFamily: 'var(--font-heading)'
                }}
              >
                {portal.title}
              </h2>
              <span className="badge badge-pill badge-neutral" style={{ fontSize: '0.75rem' }}>
                {portal.badge}
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {t('auth:authRequiredSubtitle')}
            </p>
          </div>
        </div>

        {/* Current Identity & Explanation Banner */}
        <div
          style={{
            backgroundColor: 'var(--color-pale-rose)',
            border: '1px solid var(--border)',
            borderLeft: '4px solid var(--color-primary)',
            borderRadius: 'var(--radius-sm)',
            padding: '16px 20px',
            marginBottom: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
            <ShieldAlert size={20} style={{ color: 'var(--color-primary)', flexShrink: 0, marginTop: '2px' }} />
            <div>
              <div style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)', marginBottom: '4px' }}>
                {t('auth:currentSessionLabel')} {user ? `${user.name || user.email} (${user.role.replace('_', ' ')})` : t('auth:guestUnauthenticated')}
              </div>
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                {portal.description}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--status-critical-bg)',
              color: 'var(--status-critical-text)',
              border: '1px solid var(--status-critical-solid)',
              borderRadius: 'var(--radius-sm)',
              marginBottom: '20px',
              fontSize: '0.875rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Role Switcher (Demo mode only; never embeds credentials) */}
        {demoMode && (
          <div style={{ marginBottom: '28px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <span
                style={{
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  color: 'var(--color-heading)'
                }}
              >
                {t('auth:instantAccessLabel', { role: portal.roleName })}
              </span>
              <span className="badge badge-pill badge-neutral" style={{ fontSize: '0.7rem' }}>
                {t('auth:preconfiguredRoles')}
              </span>
            </div>

            <button
              type="button"
              disabled={switching}
              onClick={handleQuickSwitch}
              className="demo-role-btn"
              style={{ justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px' }}
            >
              <div>
                <div style={{ fontSize: '0.9375rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                  {portal.roleName}
                </div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {portal.description}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-primary)', fontWeight: '700', fontSize: '0.875rem', flexShrink: 0 }}>
                <span>{switching ? t('auth.signingIn') : t('auth.signIn')}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </div>
            </button>
          </div>
        )}

        {/* Action Controls */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: '20px',
            borderTop: '1px solid var(--border)',
            flexWrap: 'wrap',
            gap: '12px'
          }}
        >
          <Button variant="outline" size="sm" onClick={() => navigate('/')}>
            {t('auth:returnToDiscovery')}
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/login')}
          >
            {t('auth:customAccountSignIn')}
          </Button>
        </div>
      </div>
    </div>
  );
}
