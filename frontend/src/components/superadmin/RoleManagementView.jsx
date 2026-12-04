import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  ShieldCheck,
  UserCheck,
  Stethoscope,
  Building2,
  Lock,
  Check,
  X,
  RefreshCw,
  Info
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function RoleManagementView({ onToast }) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeRole, setActiveRole] = useState('patient');

  const fetchRoles = async () => {
    try {
      setLoading(true);
      const res = await api.get('/super-admin/roles');
      if (res.data?.success) {
        setRoles(res.data.data || []);
      }
    } catch (err) {
      console.error('[Role Management] Error loading roles:', err);
      if (onToast) onToast(t('superAdmin.roleManagement.failedToLoadRolePermissions'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoles();
  }, []);

  const currentRoleDoc = roles.find((r) => r.role === activeRole) || roles[0];
  const roleCatalog = currentRoleDoc?.permissionCatalog || [];
  const grantedCount = currentRoleDoc?.grantedCount ?? roleCatalog.filter((p) => p.granted).length;

  const ROLE_CARDS = [
    {
      id: 'patient',
      nameKey: 'superAdmin.userManagement.patient',
      icon: UserCheck,
      descKey: 'superAdmin.roleManagement.patientDesc'
    },
    {
      id: 'doctor',
      nameKey: 'superAdmin.userManagement.doctor',
      icon: Stethoscope,
      descKey: 'superAdmin.roleManagement.doctorDesc'
    },
    {
      id: 'hospital_admin',
      nameKey: 'superAdmin.userManagement.hospitalAdmin',
      icon: Building2,
      descKey: 'superAdmin.roleManagement.hospitalAdminDesc'
    },
    {
      id: 'super_admin',
      nameKey: 'superAdmin.userManagement.superAdmin',
      icon: ShieldCheck,
      descKey: 'superAdmin.roleManagement.superAdminDesc'
    }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} data-testid="role-management-readonly">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1
            style={{
              margin: '0 0 4px 0',
              fontFamily: 'var(--font-heading, "Manrope", sans-serif)',
              fontSize: '1.625rem',
              fontWeight: '800',
              color: 'var(--color-heading, #702B59)'
            }}
          >
            {t('superAdmin.roleManagement.rolePermissionManagement')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}>
            {t('superAdmin.roleManagement.centralRoleBasedAccessControl')}
          </p>
        </div>

        <button
          type="button"
          onClick={fetchRoles}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border, #E8E3E5)',
            backgroundColor: '#FFFFFF',
            color: 'var(--color-heading, #702B59)',
            fontSize: '0.8125rem',
            fontWeight: '700',
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          <span>{t('superAdmin.roleManagement.reloadMatrix')}</span>
        </button>
      </div>

      {/* 4 Role Selector Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px'
        }}
      >
        {ROLE_CARDS.map((r) => {
          const Icon = r.icon;
          const isSelected = activeRole === r.id;
          const rDoc = roles.find((item) => item.role === r.id);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveRole(r.id)}
              style={{
                textAlign: 'left',
                backgroundColor: isSelected ? '#FAF6F7' : '#FFFFFF',
                border: isSelected ? '2px solid var(--color-primary, #B83D83)' : '1px solid var(--border, #E8E3E5)',
                borderRadius: '8px',
                padding: '18px',
                cursor: 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: isSelected ? 'var(--color-blush-pink, #F8DDE3)' : '#F3F4F6',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isSelected ? 'var(--color-primary, #B83D83)' : 'var(--color-heading, #702B59)'
                  }}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading, #702B59)' }}>
                    {t(r.nameKey)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)' }}>
                    {rDoc?.userCount || 0} {t('superAdmin.roleManagement.activeUsers')}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', lineHeight: '1.4' }}>
                {t(r.descKey)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Read-Only Code-Enforced Permission Matrix Panel */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          border: '1px solid var(--border, #E8E3E5)',
          padding: '24px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
              {t('superAdmin.roleManagement.permissionsMatrix')} {currentRoleDoc?.name || activeRole}
            </h2>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
              {grantedCount} {t('superAdmin.roleManagement.permissionsGrantedCodeEnforced')}
            </div>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '6px',
              backgroundColor: '#FAF6F7',
              border: '1px solid var(--border, #E8E3E5)',
              color: 'var(--color-heading, #702B59)',
              fontSize: '0.75rem',
              fontWeight: '700'
            }}
          >
            <Lock size={13} />
            <span>{t('superAdmin.roleManagement.staticReadOnlyStatus')}</span>
          </span>
        </div>

        {/* Permissions Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '12px' }}>
          {roleCatalog.map((perm) => {
            const isGranted = perm.granted !== false;
            return (
              <div
                key={perm.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '14px',
                  borderRadius: '8px',
                  border: isGranted ? '1px solid #86EFAC' : '1px solid #FCA5A5',
                  backgroundColor: isGranted ? '#F0FDF4' : '#FEF2F2'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                  <div
                    style={{
                      marginTop: '2px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '4px',
                      backgroundColor: isGranted ? '#DCFCE7' : '#FEE2E2',
                      color: isGranted ? '#15803D' : '#B83245',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    {isGranted ? <Check size={13} /> : <X size={13} />}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text, #29252A)' }}>
                      {t(perm.labelKey)}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '2px', fontFamily: 'monospace' }}>
                      {perm.id}
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: '800',
                    color: isGranted ? '#15803D' : '#B83245',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {isGranted ? t('superAdmin.roleManagement.grantedBadge') : t('superAdmin.roleManagement.deniedBadge')}
                </span>
              </div>
            );
          })}
        </div>

        {/* Read-only Security Notice */}
        <div style={{ marginTop: '24px', padding: '14px 16px', borderRadius: '8px', backgroundColor: '#FAF6F7', border: '1px solid var(--border, #E8E3E5)', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Info size={18} style={{ color: 'var(--color-primary, #B83D83)', flexShrink: 0 }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--color-heading, #702B59)', lineHeight: '1.45' }}>
            <strong>{t('superAdmin.roleManagement.backendSecurityProtocol')}</strong> {t('superAdmin.roleManagement.readOnlyMatrixNotice')}
          </span>
        </div>
      </div>
    </div>
  );
}
