import React, { useState } from 'react';
import {
  Settings,
  ShieldCheck,
  Save,
  Check,
  AlertTriangle,
  Clock,
  Radio,
  Lock,
  Phone,
  Calendar,
  MessageSquare,
  Building2,
  HeartPulse
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function HospitalSettingsView({ onToast }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState(() => {
    const saved = localStorage.getItem('medibridge_hospital_tenant_settings');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      opdHours: '08:00 AM - 08:00 PM',
      emergencyHours: '24 Hours / 365 Days',
      receptionPhone: '+91 422 432 3800',
      emergencyHotline: '108 / +91 422 262 7788',
      slotDuration: 20, // mins
      cancellationWindow: 2, // hours
      maxDoctorTokens: 25,
      enableTelemedicine: true,
      icuSafetyReserve: 3,
      autoAlert108: true,
      smsBookingConfirmation: true,
      whatsappTokenReminder: true,
      smsDoctorDelayAlert: true
    };
  });

  const [isSaving, setIsSaving] = useState(false);

  const handleSave = (e) => {
    e.preventDefault();
    setIsSaving(true);
    localStorage.setItem('medibridge_hospital_tenant_settings', JSON.stringify(settings));
    setTimeout(() => {
      setIsSaving(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.hospitalSettings.hospitalAdministrativePoliciesAndOperational')
        });
      }
    }, 350);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.hospitalSettings.hospitalOperatingPoliciesGovernanceSettings')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.configureClinicTimingsPatientBooking')} </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          style={{
            backgroundColor: 'var(--color-primary)',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '9999px',
            padding: '10px 24px',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            boxShadow: '0 2px 6px rgba(184, 61, 131, 0.25)'
          }}
        >
          <Save size={16} /> {isSaving ? t('admin.hospitalSettings.saving') : t('admin.hospitalSettings.saveSettings')}
        </button>
      </div>

      {/* Grid of Clean, Intuitive Settings Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px' }}>
        {/* CARD 1: Clinic Timings & Contacts */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <Building2 size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.hospitalHoursDirectContacts')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.outpatientClinicOpdWorkingHours')} </label>
              <input
                type="text"
                value={settings.opdHours}
                onChange={(e) => setSettings({ ...settings, opdHours: e.target.value })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.hoursDuringWhichDoctorConsultation')} </span>
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.mainReceptionPhoneNumber')} </label>
              <input
                type="text"
                value={settings.receptionPhone}
                onChange={(e) => setSettings({ ...settings, receptionPhone: e.target.value })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: '#B83245', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.emergency108DirectHotline')} </label>
              <input
                type="text"
                value={settings.emergencyHotline}
                onChange={(e) => setSettings({ ...settings, emergencyHotline: e.target.value })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', fontSize: '0.875rem', color: '#B83245', fontWeight: '700' }}
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.connectedDirectlyTo108Ambulance')} </span>
            </div>
          </div>
        </div>

        {/* CARD 2: Appointment & Patient Booking Rules */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <Calendar size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.outpatientBookingCancellationRules')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.timeAllocatedPerPatientConsultation')} </label>
              <select
                value={settings.slotDuration}
                onChange={(e) => setSettings({ ...settings, slotDuration: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              >
                <option value={15}>{t('admin.hospitalSettings.k15MinutesPerPatientGeneral')}</option>
                <option value={20}>{t('admin.hospitalSettings.k20MinutesPerPatientRecommended')}</option>
                <option value={30}>{t('admin.hospitalSettings.k30MinutesPerPatientComprehensive')}</option>
              </select>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.ensuresAdequateDoctorTimeFor')} </span>
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.freePatientCancellationWindow')} </label>
              <select
                value={settings.cancellationWindow}
                onChange={(e) => setSettings({ ...settings, cancellationWindow: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              >
                <option value={1}>{t('admin.hospitalSettings.upTo1HourBefore')}</option>
                <option value={2}>{t('admin.hospitalSettings.upTo2HoursBefore')}</option>
                <option value={4}>{t('admin.hospitalSettings.upTo4HoursBefore')}</option>
              </select>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.allowsSlotsToBeSafely')} </span>
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.maximumPatientTokensPerDoctor')} </label>
              <input
                type="number"
                min="10"
                max="60"
                value={settings.maxDoctorTokens}
                onChange={(e) => setSettings({ ...settings, maxDoctorTokens: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.limitsPatientCountPerSession')} </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.enableTelemedicineVideoConsultations')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.allowsPatientsToBookSecure')} </span>
              </div>
              <input
                type="checkbox"
                checked={settings.enableTelemedicine}
                onChange={(e) => setSettings({ ...settings, enableTelemedicine: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>
          </div>
        </div>

        {/* CARD 3: Emergency 108 & ICU Safeguards */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <HeartPulse size={20} style={{ color: '#B83245' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.emergency108IcuSafetyBuffers')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}> {t('admin.hospitalSettings.reservedCriticalCareIcuBeds')} </label>
              <select
                value={settings.icuSafetyReserve}
                onChange={(e) => setSettings({ ...settings, icuSafetyReserve: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              >
                <option value={2}>{t('admin.hospitalSettings.k2BedsAlertWhenOnly')}</option>
                <option value={3}>{t('admin.hospitalSettings.k3BedsStandardEmergencyIcu')}</option>
                <option value={5}>{t('admin.hospitalSettings.k5BedsHighTraumaReadiness')}</option>
              </select>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}> {t('admin.hospitalSettings.theseBedsAreNeverAllocated')} </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.autoAlert108AmbulanceDispatch')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.automaticallyInforms108ControllersIf')} </span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoAlert108}
                onChange={(e) => setSettings({ ...settings, autoAlert108: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>
          </div>
        </div>

        {/* CARD 4: Patient Communication & Reminders */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <MessageSquare size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.patientSmsWhatsappAlerts')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.instantSmsBookingConfirmation')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.sendsSmsWithTokenNumber')} </span>
              </div>
              <input
                type="checkbox"
                checked={settings.smsBookingConfirmation}
                onChange={(e) => setSettings({ ...settings, smsBookingConfirmation: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.whatsappReminder1HourPrior')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.remindsThePatient60Minutes')} </span>
              </div>
              <input
                type="checkbox"
                checked={settings.whatsappTokenReminder}
                onChange={(e) => setSettings({ ...settings, whatsappTokenReminder: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.doctorDelayReplacementAlerts')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.immediatelyNotifiesPatientIfTheir')} </span>
              </div>
              <input
                type="checkbox"
                checked={settings.smsDoctorDelayAlert}
                onChange={(e) => setSettings({ ...settings, smsDoctorDelayAlert: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>
          </div>
        </div>

        {/* CARD 5: Healthcare Compliance & Standards */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px',
            boxShadow: 'var(--shadow-card)',
            gridColumn: '1 / -1'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <ShieldCheck size={20} style={{ color: '#15803D' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.hospitalAccreditationGovernmentQualityCertifications')} </h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            <div style={{ padding: '14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ fontWeight: '800', fontSize: '0.875rem', color: 'var(--color-heading)', marginBottom: '4px' }}> {t('admin.hospitalSettings.nabh5thEditionFullAccreditation')} </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.nationalAccreditationBoardForHospitals')} </div>
              <span style={{ display: 'inline-block', marginTop: '8px', padding: '2px 8px', borderRadius: '9999px', fontSize: '0.7rem', fontWeight: '700', backgroundColor: '#DCFCE7', color: '#15803D' }}> {t('admin.hospitalSettings.certifiedActive')} </span>
            </div>

            <div style={{ padding: '14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ fontWeight: '800', fontSize: '0.875rem', color: 'var(--color-heading)', marginBottom: '4px' }}> {t('admin.hospitalSettings.tamilNaduCmchisEmpanelled')} </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.chiefMinisterSComprehensiveHealth')} </div>
              <span style={{ display: 'inline-block', marginTop: '8px', padding: '2px 8px', borderRadius: '9999px', fontSize: '0.7rem', fontWeight: '700', backgroundColor: '#DCFCE7', color: '#15803D' }}> {t('admin.hospitalSettings.empanelledProvider')} </span>
            </div>

            <div style={{ padding: '14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ fontWeight: '800', fontSize: '0.875rem', color: 'var(--color-heading)', marginBottom: '4px' }}> {t('admin.hospitalSettings.ayushmanBharatPmJayAbdm')} </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.nationalHealthAuthorityAyushmanBharat')} </div>
              <span style={{ display: 'inline-block', marginTop: '8px', padding: '2px 8px', borderRadius: '9999px', fontSize: '0.7rem', fontWeight: '700', backgroundColor: '#DCFCE7', color: '#15803D' }}> {t('admin.hospitalSettings.onlineSynced')} </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
