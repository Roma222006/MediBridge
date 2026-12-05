import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import {
  Menu,
  PhoneCall,
  LogOut,
  Bell,
  Stethoscope,
  Building2,
  ShieldCheck,
  UserRound
} from 'lucide-react';
import SuperAdminNotificationModal from './superadmin/SuperAdminNotificationModal';
import LanguageSelector from './LanguageSelector';
import { localizeDisplayName, translateTerm } from '../i18n/terms';
import { api } from '../services/api';
import { socket } from '../services/socket';
import { subscribeSync } from '../utils/syncBus';

export default function Header({ onMenuClick }) {
  const { t } = useTranslation();
  const { user, profiles, activeProfile, switchProfile, logout, demoMode } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSuperAdminNotifications, setShowSuperAdminNotifications] = useState(false);
  const [adminUnreadCount, setAdminUnreadCount] = useState(0);
  const [adminNotifItems, setAdminNotifItems] = useState([]);

  useEffect(() => {
    if (user?.role !== 'hospital_admin') return undefined;
    let active = true;
    const loadAdminNotifications = async () => {
      try {
        const res = await api.get('/admin/notifications');
        if (active && res.data?.success) {
          setAdminUnreadCount(res.data.unreadCount ?? 0);
          setAdminNotifItems((res.data.data || []).slice(0, 5));
        }
      } catch {
        // Ignore silent header notification poll failure
      }
    };
    loadAdminNotifications();
    const handleSync = () => loadAdminNotifications();
    const unsubBus = subscribeSync(
      ['notifications', 'dashboard', 'doctors', 'leaves', 'referrals'],
      handleSync
    );
    window.addEventListener('medibridge:notifications-updated', handleSync);
    window.addEventListener('focus', handleSync);
    socket.on('new_referral_received', handleSync);
    socket.on('doctor_leave_announced', handleSync);
    socket.on('appointment_updated', handleSync);
    return () => {
      active = false;
      unsubBus();
      window.removeEventListener('medibridge:notifications-updated', handleSync);
      window.removeEventListener('focus', handleSync);
      socket.off('new_referral_received', handleSync);
      socket.off('doctor_leave_announced', handleSync);
      socket.off('appointment_updated', handleSync);
    };
  }, [user?.role]);
  const notificationRef = useRef(null);

  // Close notifications popover on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notificationRef.current && !notificationRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowNotifications(false);
      }
    };
    if (showNotifications) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifications]);

  const getUserInitials = () => {
    if (!user) return 'G';
    const name = activeProfile?.fullName || user.fullName || user.email || '';
    if (user.role === 'patient') {
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
      }
      return parts[0] ? parts[0][0].toUpperCase() : 'P';
    }
    if (user.role === 'doctor') {
      const cleanName = name.replace(/^Dr\.?\s*/i, '').trim();
      const parts = cleanName.split(/\s+/);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
      }
      if (parts[0] && parts[0].length >= 2) {
        return parts[0].substring(0, 2).toUpperCase();
      }
      return 'DR';
    }
    if (user.role === 'hospital_admin') return 'HA';
    if (user.role === 'super_admin') return 'SA';
    return user.email ? user.email.substring(0, 2).toUpperCase() : 'U';
  };

  const getRoleDisplayName = (role) => {
    switch (role) {
      case 'doctor':
        return t('common.nav.doctorPortal');
      case 'hospital_admin':
        return t('common.nav.hospitalAdmin');
      case 'super_admin':
        return t('common.nav.superAdmin');
      case 'patient':
      default:
        return t('common.nav.patientPortal');
    }
  };

  const handleProfileNavigation = () => {
    if (user?.role === 'patient') {
      navigate('/patient-dashboard?tab=profile');
    } else if (user?.role === 'doctor') {
      navigate('/doctor-portal?tab=profile');
    } else if (user?.role === 'hospital_admin') {
      navigate('/admin-console');
    } else if (user?.role === 'super_admin') {
      navigate('/admin-console?tab=platform');
    }
  };

  return (
    <header className="app-header">
      <div className="header-left">
        <button
          type="button"
          className="header-menu-btn"
          onClick={onMenuClick}
          aria-label={t('common.header.toggleMenu')}
        >
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div className="header-right">
        {demoMode && user && (
          <span data-testid="header-demo-tag" className="header-demo-tag">
            {t('common.header.demoEnvTag')}
          </span>
        )}

        <LanguageSelector />

        {/* Current Portal Badge (Locked to authenticated role) */}
        {user && (
          <div
            className="header-portal-badge"
            aria-label={t('common:header.currentPortalAria')}
            title={t('common.header.portalBadge', { role: getRoleDisplayName(user.role) })}
          >
            <span className="header-portal-badge-text">
              {t('common.header.portalBadge', { role: getRoleDisplayName(user.role) })}
            </span>
          </div>
        )}

        {/* Rapid Emergency 112 Action (Patient / Doctor / Guest only) */}
        {(!user || (user.role !== 'super_admin' && user.role !== 'hospital_admin')) && (
          <Link
            to="/emergency"
            className="btn btn-sm btn-danger header-emergency-btn"
            title={t('common.nav.emergency112')}
          >
            <PhoneCall size={13} strokeWidth={1.9} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{t('common.nav.emergency112')}</span>
          </Link>
        )}

        {/* Notification Bell */}
        {user && (
          <div ref={notificationRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-sm btn-secondary header-notification-btn"
              onClick={() => {
                if (user?.role === 'super_admin') {
                  setShowSuperAdminNotifications(true);
                } else {
                  setShowNotifications(!showNotifications);
                }
              }}
              aria-label={t('common.header.notificationCentre')}
              style={{
                width: '34px',
                minHeight: '34px',
                height: '34px',
                borderRadius: '6px',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                border: '1px solid var(--border)',
                backgroundColor: '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <Bell size={17} strokeWidth={1.75} style={{ color: 'var(--color-heading)' }} />
              {user?.role === 'hospital_admin' ? (
                adminUnreadCount > 0 && (
                  <span
                    data-testid="header-unread-badge"
                    style={{
                      position: 'absolute',
                      top: '-4px',
                      right: '-4px',
                      minWidth: '17px',
                      height: '17px',
                      padding: '0 4px',
                      borderRadius: '999px',
                      backgroundColor: 'var(--color-primary)',
                      color: '#FFFFFF',
                      fontSize: '0.65rem',
                      fontWeight: '800',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {adminUnreadCount}
                  </span>
                )
              ) : (
                <span
                  style={{
                    position: 'absolute',
                    top: '7px',
                    right: '7px',
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-primary)'
                  }}
                />
              )}
            </button>

            {showNotifications && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: '46px',
                  width: '300px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-card)',
                  zIndex: 1000,
                  padding: '12px 16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                    {t('common.header.systemNotifications')}
                  </span>
                  {user?.role === 'hospital_admin' ? (
                    <Link
                      to="/admin-console?tab=notifications"
                      onClick={() => setShowNotifications(false)}
                      style={{ fontSize: '0.72rem', fontWeight: '700', color: 'var(--color-primary)', textDecoration: 'none' }}
                    >
                      {`${adminUnreadCount} ${t('admin.notifications.unreadCountLabel')}`}
                    </Link>
                  ) : (
                    <span className="badge badge-pill badge-neutral" style={{ fontSize: '0.6875rem' }}>
                      {t('common.header.liveBadge')}
                    </span>
                  )}
                </div>
                {user?.role === 'hospital_admin' ? (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                    {adminNotifItems.length === 0 ? (
                      <div style={{ padding: '6px 0' }}>{t('admin.notifications.emptyNotifications')}</div>
                    ) : (
                      adminNotifItems.map((item) => (
                        <div key={item._id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                          <strong style={{ color: 'var(--text)', display: 'block' }}>{item.title}</strong>
                          <span>{item.ageDisplay}</span>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: '1.4' }}>
                    <div style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                      <strong style={{ color: 'var(--text)' }}>{t('common.header.bedSocketTitle')}</strong>: {t('common.header.bedSocketNotice')}
                    </div>
                    <div style={{ padding: '6px 0' }}>
                      <strong style={{ color: 'var(--text)' }}>{t('common.header.consentTitle')}</strong>: {t('common.header.consentNotice')}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Patient Family Profile Switcher (Only visible for Patient role) */}
        {user?.role === 'patient' && profiles.length > 0 && (
          <div className="header-profile-selector">
            <select
              id="header-profile-select"
              value={activeProfile?._id || ''}
              onChange={(e) => switchProfile(e.target.value)}
              className="form-select header-profile-dropdown"
              title={
                activeProfile
                  ? `${localizeDisplayName(activeProfile.fullName)} (${t(`common.relationship.${(activeProfile.relationship || 'other').toLowerCase()}`, { defaultValue: translateTerm(activeProfile.relationship) })})`
                  : undefined
              }
            >
              {profiles.map((p) => (
                <option key={p._id} value={p._id}>
                  {localizeDisplayName(p.fullName)} ({t(`common.relationship.${(p.relationship || 'other').toLowerCase()}`, { defaultValue: translateTerm(p.relationship) })})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* User Identity Pill & Profile Navigation */}
        {user ? (
          <div className="header-user-block">
            <button
              type="button"
              className="header-user-btn"
              onClick={handleProfileNavigation}
              title={t('common.header.viewProfileTooltip')}
              aria-label={t('common.header.userProfileAria')}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-subtle)';
                e.currentTarget.style.borderColor = 'var(--border)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.borderColor = 'transparent';
              }}
            >
              <div
                className="header-user-avatar"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  fontWeight: '700',
                  fontSize: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                {getUserInitials()}
              </div>
              <div className="header-user-name">
                <span className="header-user-fullname">
                  {user.role === 'super_admin' || user.fullName === 'Super Administrator'
                    ? t('common.nav.superAdmin')
                    : user.role === 'hospital_admin' || user.fullName === 'Hospital Administrator'
                      ? t('common.nav.hospitalAdmin')
                      : localizeDisplayName(user.fullName || (user.role === 'doctor' ? t('common.nav.doctor') : user.email?.split('@')[0] || t('common.nav.user')))}
                </span>
                <span className="header-user-role">
                  {getRoleDisplayName(user.role)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={logout}
              className="btn btn-sm btn-secondary header-logout-btn"
              aria-label={t('common.header.logoutAria')}
              title={t('common.header.logout')}
            >
              <LogOut size={13} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>{t('common.header.logout')}</span>
            </button>
          </div>
        ) : (
          <Link
            to="/login"
            className="btn btn-sm btn-primary header-signin-btn"
          >
            {t('common.header.signIn')}
          </Link>
        )}
      </div>

      {/* Super Admin Global Modals */}
      {user?.role === 'super_admin' && (
        <SuperAdminNotificationModal
          isOpen={showSuperAdminNotifications}
          onClose={() => setShowSuperAdminNotifications(false)}
          onNavigate={(tab) => {
            setShowSuperAdminNotifications(false);
            navigate(`/admin-console?tab=${tab}`);
          }}
        />
      )}
    </header>
  );
}
