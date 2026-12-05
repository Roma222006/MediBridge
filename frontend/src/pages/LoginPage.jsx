import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../services/api';
import {
  Hospital,
  AlertCircle,
  Eye,
  EyeOff,
  Mail,
  Lock,
  UserCheck,
  Stethoscope,
  Building2,
  ShieldCheck,
  CheckCircle2,
  Info,
  RotateCcw
} from 'lucide-react';
import hospitalBg from '../assets/hospital-login-bg.jpg';
import LanguageSelector from '../components/LanguageSelector';

const DEMO_ROLE_CARDS = [
  { key: 'patient', icon: UserCheck, descKey: 'auth.roles.patientDesc' },
  { key: 'doctor', icon: Stethoscope, descKey: 'auth.roles.doctorDesc' },
  { key: 'hospital_admin', icon: Building2, descKey: 'auth.roles.hospital_adminDesc' },
  { key: 'super_admin', icon: ShieldCheck, descKey: 'auth.roles.super_adminDesc' }
];

const isTransientError = (err) => {
  const status = err?.response?.status;
  return !err?.response || status === 502 || status === 503 || status === 504;
};

export default function LoginPage() {
  const { login, demoMode, switchDemoRole } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);

  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [error, setError] = useState(null);
  const [lastFailedAction, setLastFailedAction] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState(null);
  const [warmingUp, setWarmingUp] = useState(false);

  const searchParams = new URLSearchParams(window.location.search);
  const registeredMsg = searchParams.get('registered');

  const runWithColdStartRetry = async (fn) => {
    setWarmingUp(false);
    const warmTimer = setTimeout(() => setWarmingUp(true), 2500);
    const maxAttempts = 3;
    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          return await fn();
        } catch (err) {
          if (attempt < maxAttempts && isTransientError(err)) {
            setWarmingUp(true);
            await new Promise((resolve) => setTimeout(resolve, 1500));
            continue;
          }
          throw err;
        }
      }
      return null;
    } finally {
      clearTimeout(warmTimer);
      setWarmingUp(false);
    }
  };

  const executeCredentialLogin = async () => {
    setError(null);
    setLastFailedAction(null);
    setSubmitting(true);
    try {
      const user = await runWithColdStartRetry(() =>
        login(email.trim(), password, mfaRequired ? mfaCode.trim() : null)
      );
      if (user.role === 'patient') {
        navigate('/patient-dashboard');
      } else if (user.role === 'doctor') {
        navigate('/doctor-portal');
      } else if (user.role === 'hospital_admin') {
        navigate('/admin-console');
      } else if (user.role === 'super_admin') {
        navigate('/admin-console?tab=platform');
      } else {
        navigate('/');
      }
    } catch (err) {
      if (err.response?.data?.error?.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setError(getApiErrorMessage(err, 'errors.INVALID_CREDENTIALS'));
      setLastFailedAction(() => executeCredentialLogin);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    let valid = true;
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setEmailError(t('auth.emailRequired'));
      valid = false;
    } else {
      setEmailError('');
    }
    if (!password) {
      setPasswordError(t('auth.passwordRequired'));
      valid = false;
    } else {
      setPasswordError('');
    }
    if (!valid) return;

    await executeCredentialLogin();
  };

  const handleDemoAccess = async (roleKey) => {
    setError(null);
    setEmailError('');
    setPasswordError('');
    setLastFailedAction(null);
    setDemoLoadingRole(roleKey);
    try {
      await runWithColdStartRetry(() => switchDemoRole(roleKey));
    } catch (err) {
      if (err.response?.data?.error?.code === 'MFA_REQUIRED') {
        setMfaRequired(true);
      }
      setError(getApiErrorMessage(err, 'errors.INVALID_CREDENTIALS'));
      setLastFailedAction(() => () => handleDemoAccess(roleKey));
    } finally {
      setDemoLoadingRole(null);
    }
  };

  const busy = submitting || Boolean(demoLoadingRole);

  return (
    <div
      className="login-demo-page auth-floating-page"
      style={{ backgroundImage: `url(${hospitalBg})` }}
    >
      <div className="login-demo-card auth-floating-card">
        {/* Language Selector Row */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
          <LanguageSelector compact />
        </div>

        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: 'var(--radius-control)',
                backgroundColor: 'var(--bg-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Hospital size={16} strokeWidth={2.2} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />
            </div>
            <span
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.35rem',
                fontWeight: '800',
                letterSpacing: '-0.02em'
              }}
            >
              <span style={{ color: 'var(--color-heading)' }}>Medi</span>
              <span style={{ color: 'var(--color-primary)' }}>Bridge</span>
            </span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>
            {t('common.appTagline')}
          </div>
        </div>

        {/* Page Heading */}
        <div style={{ textAlign: 'left', marginBottom: '14px' }}>
          <h1
            style={{
              margin: '0 0 4px 0',
              fontFamily: 'var(--font-heading)',
              fontSize: '1.375rem',
              fontWeight: '800',
              color: 'var(--color-heading)'
            }}
          >
            {t('auth.welcomeBack')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
            {t('auth.signInSubtitle')}
          </p>
        </div>

        {/* Demo Environment Notice (Info style, strictly shown when backend demoMode=true) */}
        {demoMode && (
          <div data-testid="login-demo-banner" className="login-demo-info" role="status">
            <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px', color: 'var(--color-heading)' }} />
            <span>{t('auth.demoInfoBanner')}</span>
          </div>
        )}

        {/* Cold-Start Warmup Status */}
        {warmingUp && (
          <div className="login-demo-info" role="status" data-testid="login-warmup-notice">
            <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px', color: 'var(--color-heading)' }} />
            <span>{t('auth.startingService')}</span>
          </div>
        )}

        {/* Registration Success Notification */}
        {registeredMsg && (
          <div
            style={{
              backgroundColor: 'var(--status-success-bg)',
              color: 'var(--status-success-text)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-control)',
              marginBottom: '12px',
              fontSize: '0.78rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              border: '1px solid var(--status-success-accent)'
            }}
          >
            <CheckCircle2 size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>{t('auth.registeredSuccess')}</span>
          </div>
        )}

        {/* Inline Error Message with Retry */}
        {error && (
          <div
            role="alert"
            data-testid="login-error-alert"
            style={{
              backgroundColor: 'var(--status-critical-bg)',
              color: 'var(--status-critical-text)',
              padding: '10px 12px',
              borderRadius: 'var(--radius-control)',
              marginBottom: '12px',
              fontSize: '0.8125rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              border: '1px solid var(--status-critical-solid)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
            {lastFailedAction && (
              <button
                type="button"
                onClick={lastFailedAction}
                disabled={busy}
                className="btn btn-sm btn-secondary"
                style={{ minHeight: '32px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{t('auth.retry')}</span>
              </button>
            )}
          </div>
        )}

        {/* Authentication Form */}
        <form onSubmit={handleSubmit} noValidate>
          {/* Email Field */}
          <div style={{ marginBottom: '12px' }}>
            <label
              htmlFor="login-email"
              style={{
                display: 'block',
                fontSize: '0.75rem',
                fontWeight: '700',
                color: 'var(--color-heading)',
                marginBottom: '4px'
              }}
            >
              {t('auth.emailLabel')}
            </label>
            <div style={{ position: 'relative' }}>
              <Mail
                size={15}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)'
                }}
              />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError('');
                }}
                placeholder={t('auth.emailPlaceholder')}
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? 'login-email-error' : undefined}
                style={{
                  width: '100%',
                  height: '44px',
                  padding: '0 12px 0 36px',
                  borderRadius: 'var(--radius-control)',
                  border: `1px solid ${emailError ? 'var(--status-critical-solid)' : 'var(--border-control)'}`,
                  backgroundColor: 'var(--surface)',
                  color: 'var(--text)',
                  fontSize: '0.875rem',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            {emailError && (
              <div id="login-email-error" role="alert" style={{ fontSize: '0.75rem', color: 'var(--status-critical-text)', marginTop: '4px' }}>
                {emailError}
              </div>
            )}
          </div>

          {/* Password Field */}
          <div style={{ marginBottom: '12px' }}>
            <label
              htmlFor="login-password"
              style={{
                display: 'block',
                fontSize: '0.75rem',
                fontWeight: '700',
                color: 'var(--color-heading)',
                marginBottom: '4px'
              }}
            >
              {t('auth.passwordLabel')}
            </label>
            <div style={{ position: 'relative' }}>
              <Lock
                size={15}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)'
                }}
              />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError('');
                }}
                placeholder={t('auth.passwordPlaceholder')}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? 'login-password-error' : undefined}
                style={{
                  width: '100%',
                  height: '44px',
                  padding: '0 44px 0 36px',
                  borderRadius: 'var(--radius-control)',
                  border: `1px solid ${passwordError ? 'var(--status-critical-solid)' : 'var(--border-control)'}`,
                  backgroundColor: 'var(--surface)',
                  color: 'var(--text)',
                  fontSize: '0.875rem',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                style={{
                  position: 'absolute',
                  right: '4px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '36px',
                  height: '36px',
                  padding: 0
                }}
              >
                {showPassword ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </button>
            </div>
            {passwordError && (
              <div id="login-password-error" role="alert" style={{ fontSize: '0.75rem', color: 'var(--status-critical-text)', marginTop: '4px' }}>
                {passwordError}
              </div>
            )}
          </div>

          {/* MFA Code Field */}
          {mfaRequired && (
            <div style={{ marginBottom: '12px' }}>
              <label
                htmlFor="login-mfa"
                style={{
                  display: 'block',
                  fontSize: '0.75rem',
                  fontWeight: '700',
                  color: 'var(--color-heading)',
                  marginBottom: '4px'
                }}
              >
                {t('auth.mfaCodeLabel')}
              </label>
              <input
                id="login-mfa"
                type="text"
                inputMode="numeric"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder={t('auth.mfaCodePlaceholder')}
                style={{
                  width: '100%',
                  height: '44px',
                  padding: '0 12px',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--border-control)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--text)',
                  fontSize: '0.875rem',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          )}

          {/* Remember Me & Forgot Password Row */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
              fontSize: '0.78rem'
            }}
          >
            <label
              htmlFor="login-remember"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', color: 'var(--text)' }}
            >
              <input
                id="login-remember"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                style={{ accentColor: 'var(--color-primary)' }}
              />
              <span>{t('auth.rememberMe')}</span>
            </label>

            <a
              href="#forgot"
              onClick={(e) => {
                e.preventDefault();
                alert(t('auth.forgotPasswordAlert'));
              }}
              style={{ color: 'var(--color-primary)', fontWeight: '600', textDecoration: 'none' }}
            >
              {t('auth.forgotPassword')}
            </a>
          </div>

          {/* Sign In Button */}
          <button
            type="submit"
            disabled={busy}
            className="btn btn-primary"
            style={{ width: '100%', minHeight: '44px', justifyContent: 'center' }}
          >
            {submitting ? t('auth.signingIn') : t('auth.signIn')}
          </button>
        </form>

        {/* Registration Link */}
        <div style={{ textAlign: 'center', marginTop: '12px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          {t('auth.noAccount')}{' '}
          <Link
            to="/register"
            style={{
              color: 'var(--color-primary)',
              fontWeight: '700',
              textDecoration: 'none'
            }}
          >
            {t('auth.registerLink')}
          </Link>
        </div>

        {/* Demo Accounts Panel (Enabled strictly when backend DEMO_MODE=true on designated demo DB) */}
        {demoMode && (
          <div
            data-testid="login-demo-panel"
            style={{ marginTop: '18px', paddingTop: '14px', borderTop: '1px solid var(--border)' }}
          >
            <div
              style={{
                fontSize: '0.75rem',
                fontWeight: '700',
                color: 'var(--color-heading)',
                marginBottom: '10px'
              }}
            >
              {t('auth.demoPanelHeading')}
            </div>

            <div className="demo-roles-grid">
              {DEMO_ROLE_CARDS.map((role) => {
                const Icon = role.icon;
                const isLoadingThis = demoLoadingRole === role.key;
                const isSuperAdmin = role.key === 'super_admin';
                return (
                  <button
                    key={role.key}
                    type="button"
                    data-testid={`demo-login-${role.key}`}
                    disabled={busy}
                    aria-busy={isLoadingThis}
                    aria-describedby={isSuperAdmin ? 'superadmin-demo-note' : undefined}
                    onClick={() => handleDemoAccess(role.key)}
                    className="demo-role-btn"
                  >
                    <Icon
                      size={16}
                      aria-hidden="true"
                      style={{ color: 'var(--color-primary)', flexShrink: 0, marginTop: '2px' }}
                    />
                    <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: '700', color: 'var(--color-heading)', lineHeight: 1.25 }}>
                        {isLoadingThis ? t('auth.signingIn') : t(`auth.roles.${role.key}`)}
                      </span>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                        {t(role.descKey)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <p
              id="superadmin-demo-note"
              data-testid="superadmin-demo-note"
              style={{
                margin: '10px 0 0 0',
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                lineHeight: 1.4
              }}
            >
              {t('auth.superAdminDemoNote')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
