import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  Building2,
  Phone,
  Mail,
  Globe,
  MapPin,
  ShieldCheck,
  CheckCircle,
  Clock,
  Award,
  Save,
  Check,
  Hospital,
  AlertTriangle
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function HospitalProfileView({ onToast }) {
  const { t } = useTranslation();
  const [profile, setProfile] = useState(() => {
    const saved = localStorage.getItem('medibridge_hospital_profile');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      name: 'Riverside Care Hospital',
      code: 'DEMO-HOSP-01',
      licenseNumber: 'DEMO-LIC-0001',
      address: '12 Demo Street',
      city: 'Coimbatore',
      state: 'Tamil Nadu',
      pincode: '641014',
      phone: '+91 00000 00001',
      emergencyPhone: '',
      email: 'contact@demo.medibridge.test',
      website: '',
      opdHours: '09:00 - 17:00 (Mon to Sat)'
    };
  });

  const [serviceTags, setServiceTags] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/admin/overview'), api.get('/admin/services').catch(() => null)])
      .then(([overviewRes, servicesRes]) => {
        const h = overviewRes.data?.data?.hospital;
        if (active && h) {
          setProfile((prev) => ({
            ...prev,
            name: h.name || prev.name,
            code: h.code || prev.code,
            licenseNumber: h.licenseNumber || prev.licenseNumber,
            address: h.address?.street || prev.address,
            city: h.address?.city || prev.city,
            state: h.address?.state || prev.state,
            pincode: h.address?.pincode || prev.pincode,
            phone: h.phone || prev.phone,
            emergencyPhone: h.emergencyPhone || prev.emergencyPhone,
            email: h.email || prev.email,
            website: h.website || prev.website,
            opdHours: h.operatingHours || prev.opdHours
          }));
        }
        const srvList = servicesRes?.data?.data || overviewRes.data?.data?.services || [];
        if (active && Array.isArray(srvList)) {
          const tags = Array.from(
            new Set(
              srvList
                .filter((s) => s && (s.isActive === undefined || s.isActive))
                .flatMap((s) => [s.department, s.name].filter(Boolean))
            )
          );
          setServiceTags(tags);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await api.patch('/admin/hospital-profile', {
        phone: profile.phone,
        email: profile.email,
        website: profile.website,
        operatingHours: profile.opdHours,
        address: {
          street: profile.address,
          city: profile.city,
          state: profile.state,
          pincode: profile.pincode
        }
      });
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.hospitalProfile.hospitalProfileAndInstitutionalCredentials')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to save hospital profile.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.hospitalProfile.hospitalProfileInstitutionalGovernance')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.hospitalProfile.manageHospitalRegistrationCredentialsEmergency')} </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          style={{
            backgroundColor: 'var(--color-primary)',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '6px',
            padding: '10px 24px',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer'
          }}
        >
          <Save size={16} />
          {isSaving ? t('admin.hospitalProfile.saving') : t('admin.hospitalProfile.saveProfileChanges')}
        </button>
      </div>

      {/* Main Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
        {/* Left Column: Hospital Overview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Institution Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-card)',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid var(--border)' }}>
              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--surface-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Hospital size={28} style={{ color: 'var(--color-primary)' }} />
              </div>
              <div>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                  {profile.name}
                </h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 8px',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: '700',
                      backgroundColor: '#DCFCE7',
                      color: '#15803D'
                    }}
                  >
                    <Check size={12} strokeWidth={2.5} /> {t('admin.hospitalProfile.activeProvider')} </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalProfile.license')} <strong>{profile.licenseNumber}</strong>
                  </span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.hospitalLegalName')} </label>
                <input
                  type="text"
                  value={profile.name}
                  readOnly
                  disabled
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    backgroundColor: '#F3F4F6',
                    color: 'var(--text-muted)',
                    fontSize: '0.875rem',
                    cursor: 'not-allowed'
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.registrationLicense')} </label>
                  <input
                    type="text"
                    value={profile.licenseNumber}
                    readOnly
                    disabled
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      backgroundColor: '#F3F4F6',
                      color: 'var(--text-muted)',
                      fontSize: '0.875rem',
                      cursor: 'not-allowed'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.institutionalCode')} </label>
                  <input
                    type="text"
                    value={profile.code}
                    readOnly
                    disabled
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      backgroundColor: '#F3F4F6',
                      color: 'var(--text-muted)',
                      fontSize: '0.875rem',
                      cursor: 'not-allowed'
                    }}
                  />
                </div>
              </div>

            </form>
          </div>

          {/* Contact & Location Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-card)',
              padding: '24px',
            }}
          >
            <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}> {t('admin.hospitalProfile.addressEmergencyDispatchRouting')} </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.streetAddress')} </label>
                <input
                  type="text"
                  value={profile.address}
                  onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border)',
                    fontSize: '0.875rem'
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.cityState')} </label>
                  <input
                    type="text"
                    value={`${profile.city}, ${profile.state}`}
                    onChange={(e) => {
                      const parts = e.target.value.split(',');
                      setProfile({ ...profile, city: parts[0]?.trim() || '', state: parts[1]?.trim() || '' });
                    }}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.pinCode')} </label>
                  <input
                    type="text"
                    value={profile.pincode}
                    onChange={(e) => setProfile({ ...profile, pincode: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.mainHospitalPhone')} </label>
                  <input
                    type="text"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: '#B83245', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.emergency108Hotline')} </label>
                  <input
                    type="text"
                    value={profile.emergencyPhone}
                    onChange={(e) => setProfile({ ...profile, emergencyPhone: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid #FCA5A5',
                      backgroundColor: '#FEF2F2',
                      fontSize: '0.875rem',
                      fontWeight: '700',
                      color: '#B83245'
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.officialEmail')} </label>
                  <input
                    type="email"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}> {t('admin.hospitalProfile.websitePortal')} </label>
                  <input
                    type="text"
                    value={profile.website}
                    onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Service & Department Tags derived from hospital services (B-05, B-06) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-card)',
              padding: '24px',
            }}
          >
            <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}> {t('admin.hospitalProfile.institutionalClinicalCapabilities')} </h3>
            {serviceTags.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                {t('admin.hospitalProfile.noActiveServicesConfigured')}
              </p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {serviceTags.map((tag) => (
                  <span
                    key={tag}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      backgroundColor: '#FAF6F7',
                      fontSize: '0.8125rem',
                      fontWeight: '600',
                      color: 'var(--color-heading)'
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
