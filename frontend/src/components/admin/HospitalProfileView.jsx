import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { Save, Check, Hospital } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import HospitalSettingsView from './HospitalSettingsView';

export default function HospitalProfileView({ onToast, defaultTab = 'profile' }) {
  const { t } = useTranslation();
  const [activeSubTab, setActiveSubTab] = useState(defaultTab);
  const [profile, setProfile] = useState({
    name: '',
    code: '',
    licenseNumber: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    phone: '',
    email: '',
    website: ''
  });
  const [serviceTags, setServiceTags] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setActiveSubTab(defaultTab);
  }, [defaultTab]);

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
            email: h.email || prev.email,
            website: h.website || prev.website
          }));
        }
        const srvList = servicesRes?.data?.data || overviewRes.data?.data?.services || [];
        if (active && Array.isArray(srvList)) {
          const tags = Array.from(
            new Set(
              srvList
                .filter((s) => s && (s.isActive === undefined || s.isActive))
                .flatMap((s) => [s.specialty, s.name].filter(Boolean))
            )
          );
          setServiceTags(tags);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await api.patch('/admin/hospital-profile', {
        phone: profile.phone,
        email: profile.email,
        website: profile.website,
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
        onToast({ type: 'error', text: err.response?.data?.error?.message || t('admin.hospitalProfile.saveFailedError') });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('common.nav.profileSettings')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.hospitalProfile.neutralSubtitle')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setActiveSubTab('profile')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: activeSubTab === 'profile' ? 'var(--color-primary)' : '#FFFFFF',
              color: activeSubTab === 'profile' ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {t('admin.hospitalProfile.tabProfile')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('settings')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: activeSubTab === 'settings' ? 'var(--color-primary)' : '#FFFFFF',
              color: activeSubTab === 'settings' ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {t('admin.hospitalProfile.tabSettings')}
          </button>
        </div>
      </div>

      {activeSubTab === 'settings' ? (
        <HospitalSettingsView onToast={onToast} embedded />
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-card)',
                  padding: '24px'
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
                        <Check size={12} strokeWidth={2.5} /> {t('admin.hospitalProfile.activeProvider')}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {t('admin.hospitalProfile.license')} <strong>{profile.licenseNumber}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                      {t('admin.hospitalProfile.hospitalLegalName')}
                    </label>
                    <input
                      type="text"
                      value={profile.name}
                      readOnly
                      disabled
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        borderRadius: '6px',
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
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.registrationLicense')}
                      </label>
                      <input
                        type="text"
                        value={profile.licenseNumber}
                        readOnly
                        disabled
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          backgroundColor: '#F3F4F6',
                          color: 'var(--text-muted)',
                          fontSize: '0.875rem',
                          cursor: 'not-allowed'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.institutionalCode')}
                      </label>
                      <input
                        type="text"
                        value={profile.code}
                        readOnly
                        disabled
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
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

              <div
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-card)',
                  padding: '24px'
                }}
              >
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                  {t('admin.hospitalProfile.addressContactCardTitle')}
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                      {t('admin.hospitalProfile.streetAddress')}
                    </label>
                    <input
                      type="text"
                      value={profile.address}
                      onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '9px 12px',
                        borderRadius: '6px',
                        border: '1px solid var(--border)',
                        fontSize: '0.875rem'
                      }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.cityState')}
                      </label>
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
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          fontSize: '0.875rem'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.pinCode')}
                      </label>
                      <input
                        type="text"
                        value={profile.pincode}
                        onChange={(e) => setProfile({ ...profile, pincode: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          fontSize: '0.875rem'
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.mainHospitalPhone')}
                      </label>
                      <input
                        type="text"
                        value={profile.phone}
                        onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          fontSize: '0.875rem'
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '6px' }}>
                        {t('admin.hospitalProfile.officialEmail')}
                      </label>
                      <input
                        type="email"
                        value={profile.email}
                        onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          fontSize: '0.875rem'
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-card)',
                  padding: '24px'
                }}
              >
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                  {t('admin.hospitalProfile.institutionalClinicalCapabilities')}
                </h3>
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
        </>
      )}
    </div>
  );
}
