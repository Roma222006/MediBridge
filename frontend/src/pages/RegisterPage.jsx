import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../services/api';
import {
  Hospital,
  UserRound,
  Stethoscope,
  Building2,
  ShieldCheck,
  Mail,
  Lock,
  Phone,
  User,
  FileBadge,
  GraduationCap,
  KeyRound,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Info
} from 'lucide-react';
import hospitalBg from '../assets/hospital-login-bg.jpg';
import { api } from '../services/api';
import LanguageSelector from '../components/LanguageSelector';

const ROLES = [
  { id: 'patient', label: 'Patient', icon: UserRound, desc: 'Personal & family health records' },
  { id: 'doctor', label: 'Doctor', icon: Stethoscope, desc: 'OPD, clinical desk & teleconsult' },
  { id: 'hospital_admin', label: 'Hospital Admin', icon: Building2, desc: 'Facility, bed & doctor operations' },
  { id: 'super_admin', label: 'Super Admin', icon: ShieldCheck, desc: 'State-wide governance & approvals' }
];

const SPECIALTY_OPTIONS = [
  'General Medicine',
  'Cardiology',
  'Neurology',
  'Pediatrics',
  'Orthopedics',
  'Obstetrics & Gynecology',
  'Dermatology',
  'Emergency & Critical Care'
];

export default function RegisterPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  // Selected Role State
  const [selectedRole, setSelectedRole] = useState('patient');

  // Common Form Fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Role-Specific Fields
  // Doctor
  const [specialty, setSpecialty] = useState('Cardiology');
  const [regNumber, setRegNumber] = useState('');
  const [qualifications, setQualifications] = useState('MBBS, MD');

  // Hospital Admin
  const [hospitalName, setHospitalName] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');

  // Super Admin
  const [platformKey, setPlatformKey] = useState('');

  // State Management
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    // Common Validation
    if (!fullName.trim() || !email.trim() || !phone.trim() || !password || !confirmPassword) {
      setError(t('validation.requiredFields'));
      return;
    }

    if (password.length < 8) {
      setError(t('validation.passwordMinLength'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('validation.passwordMismatch'));
      return;
    }

    // Role-Specific Validation
    if (selectedRole === 'doctor' && !regNumber.trim()) {
      setError(t('validation.doctorRegRequired'));
      return;
    }

    if (selectedRole === 'hospital_admin' && (!hospitalName.trim() || !licenseNumber.trim())) {
      setError(t('validation.hospitalFieldsRequired'));
      return;
    }

    if (selectedRole === 'super_admin') {
      if (!platformKey.trim()) {
        setError(t('validation.platformKeyRequired'));
        return;
      }
      if (platformKey.trim() !== 'MEDIBRIDGE_SUPERADMIN_SECURE_2026') {
        setError(t('validation.platformKeyInvalid'));
        return;
      }
    }

    setSubmitting(true);

    try {
      const payload = {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password,
        role: selectedRole
      };

      if (selectedRole === 'doctor') {
        payload.specialty = specialty;
        payload.department = specialty;
        payload.regNumber = regNumber.trim();
        payload.qualifications = qualifications.trim();
      } else if (selectedRole === 'hospital_admin') {
        payload.hospitalName = hospitalName.trim();
        payload.licenseNumber = licenseNumber.trim();
      } else if (selectedRole === 'super_admin') {
        payload.platformKey = platformKey.trim();
      }

      const res = await api.post('/auth/register', payload);

      if (res.data?.success) {
        navigate('/login?registered=true');
      }
    } catch (err) {
      if (err.response?.status === 409) {
        setError(t('errors.DUPLICATE_EMAIL'));
      } else {
        setError(getApiErrorMessage(err, 'errors.REGISTRATION_FAILED'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="auth-floating-page"
      style={{
        position: 'relative',
        minHeight: '100vh',
        height: '100vh',
        maxHeight: '100vh',
        width: '100vw',
        backgroundImage: `url(${hospitalBg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'left center',
        backgroundRepeat: 'no-repeat',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingRight: 'clamp(20px, 5vw, 70px)',
        paddingLeft: 'clamp(16px, 3vw, 40px)',
        overflow: 'hidden',
        backgroundColor: '#FCEFED',
        fontFamily: 'var(--font-body, "Inter", sans-serif)'
      }}
    >
      {/* Subtle Atmosphere Layer */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(to right, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.05) 35%, rgba(252, 239, 237, 0.3) 70%, rgba(252, 239, 237, 0.55) 100%)',
          pointerEvents: 'none'
        }}
      />

      {/* ================================================================
          FLOATING REGISTRATION CARD
          Elevated white card floating directly over the hospital background
          ================================================================ */}
      <div
        className="auth-floating-card"
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          maxWidth: '520px',
          backgroundColor: '#FFFFFF',
          borderRadius: '16px',
          padding: '20px 28px',
          boxShadow: '0 20px 48px -10px rgba(112, 43, 89, 0.22), 0 4px 16px rgba(0, 0, 0, 0.05)',
          border: '1px solid rgba(232, 227, 229, 0.95)',
          maxHeight: 'calc(100vh - 36px)',
          overflowY: 'auto'
        }}
      >
        <div>
          {/* Language Selector Row */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
            <LanguageSelector compact />
          </div>

          {/* Logo & Header */}
          <div style={{ textAlign: 'center', marginBottom: '20px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-blush-pink, #F8DDE3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <Hospital size={18} strokeWidth={2.2} style={{ color: 'var(--color-primary, #B83D83)' }} />
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-heading, "Manrope", sans-serif)',
                  fontSize: '1.5rem',
                  fontWeight: '800',
                  letterSpacing: '-0.02em'
                }}
              >
                <span style={{ color: 'var(--color-heading, #702B59)' }}>Medi</span>
                <span style={{ color: 'var(--color-primary, #B83D83)' }}>Bridge</span>
              </span>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', fontWeight: '600' }}>
              {t('common.appTagline')}
            </div>
          </div>

          {/* Heading */}
          <div style={{ textAlign: 'left', marginBottom: '18px' }}>
            <h1
              style={{
                margin: '0 0 4px 0',
                fontFamily: 'var(--font-heading, "Manrope", sans-serif)',
                fontSize: '1.5rem',
                fontWeight: '800',
                color: 'var(--color-heading, #702B59)'
              }}
            >
              {t('auth.createAccount')}
            </h1>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>
              {t('auth.registerSubtitle')}
            </p>
          </div>

          {/* Role Selection Tabs (4 distinct roles with Lucide Outline Icons) */}
          <div style={{ marginBottom: '20px' }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.75rem',
                fontWeight: '800',
                color: 'var(--color-heading, #702B59)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                marginBottom: '8px'
              }}
            >
              {t('auth.registerAs')}
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '8px'
              }}
            >
              {ROLES.map((r) => {
                const IconComponent = r.icon;
                const isSelected = selectedRole === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRole(r.id);
                      setError(null);
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '10px 4px',
                      borderRadius: '8px',
                      border: isSelected
                        ? '2px solid var(--color-primary, #B83D83)'
                        : '1px solid var(--border, #E8E3E5)',
                      backgroundColor: isSelected ? 'var(--color-blush-pink, #F8DDE3)' : '#FFFFFF',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      outline: 'none'
                    }}
                  >
                    <IconComponent
                      size={18}
                      style={{
                        color: isSelected ? 'var(--color-primary, #B83D83)' : 'var(--text-muted, #702B59)',
                        marginBottom: '4px'
                      }}
                    />
                    <span
                      style={{
                        fontSize: '0.75rem',
                        fontWeight: isSelected ? '800' : '600',
                        color: isSelected ? 'var(--color-primary, #B83D83)' : 'var(--text, #29252A)',
                        textAlign: 'center',
                        lineHeight: '1.2'
                      }}
                    >
                      {t(`auth.roles.${r.id}`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Role Advisory Notice */}
          {selectedRole === 'doctor' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: '#FAF5FF',
                border: '1px solid #E9D5FF',
                marginBottom: '18px',
                fontSize: '0.75rem',
                color: '#6B21A8'
              }}
            >
              <Info size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#9333EA' }} />
              <div>
                <strong>{t('auth.doctorNoticeTitle')}</strong> {t('auth.doctorNoticeBody')}
              </div>
            </div>
          )}

          {selectedRole === 'hospital_admin' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: '#EFF6FF',
                border: '1px solid #BFDBFE',
                marginBottom: '18px',
                fontSize: '0.75rem',
                color: '#1E40AF'
              }}
            >
              <Info size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#2563EB' }} />
              <div>
                <strong>{t('auth.hospitalNoticeTitle')}</strong> {t('auth.hospitalNoticeBody')}
              </div>
            </div>
          )}

          {selectedRole === 'super_admin' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                marginBottom: '18px',
                fontSize: '0.75rem',
                color: '#92400E'
              }}
            >
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#D97706' }} />
              <div>
                <strong>{t('auth.superAdminNoticeTitle')}</strong> {t('auth.superAdminNoticeBody')}
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div
              role="alert"
              style={{
                backgroundColor: '#FEE2E2',
                color: '#B83245',
                padding: '10px 14px',
                borderRadius: '8px',
                marginBottom: '18px',
                fontSize: '0.8125rem',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                border: '1px solid #FCA5A5'
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit}>
            {/* Full Name */}
            <div style={{ marginBottom: '14px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  color: 'var(--color-heading, #702B59)',
                  marginBottom: '4px'
                }}
              >
                {selectedRole === 'doctor'
                  ? t('auth.doctorFullNameLabel')
                  : selectedRole === 'hospital_admin'
                  ? t('auth.adminFullNameLabel')
                  : selectedRole === 'super_admin'
                  ? t('auth.officerFullNameLabel')
                  : t('auth.fullNameLabel')}
              </label>
              <div style={{ position: 'relative' }}>
                <User
                  size={16}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted, #702B59)'
                  }}
                />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={
                    selectedRole === 'doctor'
                      ? t('auth.doctorNamePlaceholder')
                      : selectedRole === 'hospital_admin'
                      ? t('auth.adminNamePlaceholder')
                      : t('auth.fullNamePlaceholder')
                  }
                  required
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '0 12px 0 38px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #E8E3E5)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text, #29252A)',
                    fontSize: '0.875rem',
                    outline: 'none',
                    transition: 'border-color 0.15s ease'
                  }}
                  onFocus={(e) => (e.target.style.borderColor = 'var(--color-primary, #B83D83)')}
                  onBlur={(e) => (e.target.style.borderColor = 'var(--border, #E8E3E5)')}
                />
              </div>
            </div>

            {/* Email Address */}
            <div style={{ marginBottom: '14px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  color: 'var(--color-heading, #702B59)',
                  marginBottom: '4px'
                }}
              >
                {selectedRole === 'doctor'
                  ? t('auth.workEmailLabel')
                  : selectedRole === 'hospital_admin'
                  ? t('auth.hospitalEmailLabel')
                  : t('auth.emailLabel')}
              </label>
              <div style={{ position: 'relative' }}>
                <Mail
                  size={16}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted, #702B59)'
                  }}
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    selectedRole === 'doctor'
                      ? 'dr.name@hospital.org'
                      : selectedRole === 'hospital_admin'
                      ? 'admin@hospital.org'
                      : t('auth.emailPlaceholder')
                  }
                  required
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '0 12px 0 38px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #E8E3E5)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text, #29252A)',
                    fontSize: '0.875rem',
                    outline: 'none',
                    transition: 'border-color 0.15s ease'
                  }}
                  onFocus={(e) => (e.target.style.borderColor = 'var(--color-primary, #B83D83)')}
                  onBlur={(e) => (e.target.style.borderColor = 'var(--border, #E8E3E5)')}
                />
              </div>
            </div>

            {/* Phone Number */}
            <div style={{ marginBottom: '14px' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  color: 'var(--color-heading, #702B59)',
                  marginBottom: '4px'
                }}
              >
                {t('auth.phoneLabel')}
              </label>
              <div style={{ position: 'relative' }}>
                <Phone
                  size={16}
                  style={{
                    position: 'absolute',
                    left: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted, #702B59)'
                  }}
                />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t('auth.phonePlaceholder')}
                  required
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '0 12px 0 38px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #E8E3E5)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text, #29252A)',
                    fontSize: '0.875rem',
                    outline: 'none',
                    transition: 'border-color 0.15s ease'
                  }}
                  onFocus={(e) => (e.target.style.borderColor = 'var(--color-primary, #B83D83)')}
                  onBlur={(e) => (e.target.style.borderColor = 'var(--border, #E8E3E5)')}
                />
              </div>
            </div>

            {/* Role Specific: Doctor (Specialty & Council Reg) */}
            {selectedRole === 'doctor' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.8125rem',
                      fontWeight: '700',
                      color: 'var(--color-heading, #702B59)',
                      marginBottom: '4px'
                    }}
                  >
                    {t('auth.specialtyLabel')}
                  </label>
                  <select
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  >
                    {SPECIALTY_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {t(`auth.specialties.${s}`, { defaultValue: s })}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.8125rem',
                      fontWeight: '700',
                      color: 'var(--color-heading, #702B59)',
                      marginBottom: '4px'
                    }}
                  >
                    {t('auth.councilRegLabel')}
                  </label>
                  <input
                    type="text"
                    value={regNumber}
                    onChange={(e) => setRegNumber(e.target.value)}
                    placeholder={t('auth.councilRegPlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  />
                </div>
              </div>
            )}

            {/* Role Specific: Hospital Admin (Hospital Name & License #) */}
            {selectedRole === 'hospital_admin' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.8125rem',
                      fontWeight: '700',
                      color: 'var(--color-heading, #702B59)',
                      marginBottom: '4px'
                    }}
                  >
                    {t('auth.hospitalNameLabel')}
                  </label>
                  <input
                    type="text"
                    value={hospitalName}
                    onChange={(e) => setHospitalName(e.target.value)}
                    placeholder={t('auth.hospitalNamePlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  />
                </div>

                <div>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '0.8125rem',
                      fontWeight: '700',
                      color: 'var(--color-heading, #702B59)',
                      marginBottom: '4px'
                    }}
                  >
                    {t('auth.hospitalLicenseLabel')}
                  </label>
                  <input
                    type="text"
                    value={licenseNumber}
                    onChange={(e) => setLicenseNumber(e.target.value)}
                    placeholder={t('auth.hospitalLicensePlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  />
                </div>
              </div>
            )}

            {/* Role Specific: Super Admin (Master Platform Activation Key) */}
            {selectedRole === 'super_admin' && (
              <div style={{ marginBottom: '14px' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    color: 'var(--color-heading, #702B59)',
                    marginBottom: '4px'
                  }}
                >
                  {t('auth.masterKeyLabel')}
                </label>
                <div style={{ position: 'relative' }}>
                  <KeyRound
                    size={16}
                    style={{
                      position: 'absolute',
                      left: '12px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted, #702B59)'
                    }}
                  />
                  <input
                    type="password"
                    value={platformKey}
                    onChange={(e) => setPlatformKey(e.target.value)}
                    placeholder={t('auth.masterKeyPlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 12px 0 38px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.875rem',
                      outline: 'none'
                    }}
                    onFocus={(e) => (e.target.style.borderColor = 'var(--color-primary, #B83D83)')}
                    onBlur={(e) => (e.target.style.borderColor = 'var(--border, #E8E3E5)')}
                  />
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
                  {t('auth.demoMasterKey')} <code style={{ backgroundColor: '#F8DDE3', padding: '1px 4px', borderRadius: '4px' }}>{'MEDIBRIDGE_SUPERADMIN_SECURE_2026'}</code>
                </div>
              </div>
            )}

            {/* Passwords (Password & Confirm Password) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '18px' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    color: 'var(--color-heading, #702B59)',
                    marginBottom: '4px'
                  }}
                >
                  {t('auth.passwordLabel')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={15}
                    style={{
                      position: 'absolute',
                      left: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted, #702B59)'
                    }}
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordMinPlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 32px 0 32px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted, #702B59)',
                      padding: 0
                    }}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    color: 'var(--color-heading, #702B59)',
                    marginBottom: '4px'
                  }}
                >
                  {t('auth.confirmPasswordLabel')}
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={15}
                    style={{
                      position: 'absolute',
                      left: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted, #702B59)'
                    }}
                  />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t('auth.confirmPasswordPlaceholder')}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '0 32px 0 32px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      backgroundColor: '#FFFFFF',
                      color: 'var(--text, #29252A)',
                      fontSize: '0.8125rem',
                      outline: 'none'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted, #702B59)',
                      padding: 0
                    }}
                  >
                    {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Submit Register Button (Rose Magenta #B83D83) */}
            <button
              type="submit"
              disabled={submitting}
              style={{
                width: '100%',
                minHeight: '44px',
                padding: '8px 14px',
                borderRadius: '8px',
                backgroundColor: 'var(--color-primary, #B83D83)',
                color: '#FFFFFF',
                fontSize: '0.9375rem',
                fontWeight: '700',
                border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                transition: 'background-color 0.15s ease',
                boxShadow: '0 2px 8px rgba(184, 61, 131, 0.25)'
              }}
              onMouseEnter={(e) => {
                if (!submitting) e.currentTarget.style.backgroundColor = '#9f326f';
              }}
              onMouseLeave={(e) => {
                if (!submitting) e.currentTarget.style.backgroundColor = 'var(--color-primary, #B83D83)';
              }}
            >
              {submitting ? t('auth.creatingAccount') : t('auth.completeRegistration')}
            </button>
          </form>

          {/* Already have an account? Sign In */}
          <div style={{ textAlign: 'center', marginTop: '18px', fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>
            {t('auth.alreadyHaveAccount')}{' '}
            <Link
              to="/login"
              style={{
                color: 'var(--color-primary, #B83D83)',
                fontWeight: '700',
                textDecoration: 'none'
              }}
            >
              {t('auth.signIn')}
            </Link>
          </div>
        </div>

        {/* Footer */}
        <div style={{ marginTop: '20px', textAlign: 'center', fontSize: '0.7rem', color: 'var(--text-muted, #702B59)' }}>
          {t('auth.dpdpFooter')}
        </div>
      </div>
    </div>
  );
}
