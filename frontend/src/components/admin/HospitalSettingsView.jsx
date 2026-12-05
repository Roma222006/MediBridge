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
import { useAdminWorkspaceState } from '../../hooks/useAdminWorkspaceState';

const DEFAULT_OPD_SCHEDULE = {
  1: { enabled: true, start: '09:00', end: '18:00' },
  2: { enabled: true, start: '09:00', end: '18:00' },
  3: { enabled: true, start: '09:00', end: '18:00' },
  4: { enabled: true, start: '09:00', end: '18:00' },
  5: { enabled: true, start: '09:00', end: '18:00' },
  6: { enabled: true, start: '09:00', end: '14:00' },
  0: { enabled: false, start: '09:00', end: '13:00' }
};

export default function HospitalSettingsView({ onToast, embedded = false }) {
  const { t } = useTranslation();
  const [settings, persistSettings, setSettings] = useAdminWorkspaceState('settings', {
    opdSchedule: DEFAULT_OPD_SCHEDULE,
    receptionPhone: '+91 00000 00001',
    cancellationWindow: 2,
    enableTelemedicine: true,
    icuWarningThreshold: 2,
    generalWarningBelowPct: 10,
    inAppReferralAlert: true,
    outboxLeaveNotice: true,
    doctorChangedPatientAlert: true
  });

  const [isSaving, setIsSaving] = useState(false);

  const opdSchedule = settings.opdSchedule || DEFAULT_OPD_SCHEDULE;
  const weekdayKeys = [1, 2, 3, 4, 5, 6, 0];

  const handleSave = async (e) => {
    e.preventDefault();
    for (const d of weekdayKeys) {
      const dayCfg = opdSchedule[d] || DEFAULT_OPD_SCHEDULE[d];
      if (dayCfg.enabled && (!dayCfg.start || !dayCfg.end || dayCfg.start >= dayCfg.end)) {
        if (onToast) {
          onToast({
            type: 'error',
            text: t('admin.hospitalSettings.invalidOpdHoursError')
          });
        }
        return;
      }
    }
    setIsSaving(true);
    try {
      await persistSettings({
        ...settings,
        opdSchedule,
        doctorChangedPatientAlert: true
      });
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.hospitalSettings.hospitalAdministrativePoliciesAndOperational')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.hospitalSettings.saveFailedError')
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: embedded ? 'flex-end' : 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        {!embedded && (
          <div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
              {t('admin.hospitalSettings.hospitalOperatingPoliciesGovernanceSettings')}
            </h1>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {t('admin.hospitalSettings.configureClinicTimingsPatientBooking')}
            </p>
          </div>
        )}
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
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <Building2 size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.hospitalHoursDirectContacts')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '8px' }}>
                {t('admin.hospitalSettings.outpatientClinicOpdWorkingHours')}
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {weekdayKeys.map((d) => {
                  const row = opdSchedule[d] || DEFAULT_OPD_SCHEDULE[d];
                  const updateDay = (patch) => {
                    setSettings({
                      ...settings,
                      opdSchedule: {
                        ...opdSchedule,
                        [d]: { ...row, ...patch }
                      }
                    });
                  };
                  return (
                    <div
                      key={d}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '90px 1fr 1fr',
                        gap: '8px',
                        alignItems: 'center',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        backgroundColor: row.enabled ? '#FAF6F7' : '#F3F4F6'
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: '700', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={row.enabled !== false}
                          onChange={(e) => updateDay({ enabled: e.target.checked })}
                        />
                        {t(`admin.hospitalSettings.weekday${d}`)}
                      </label>
                      <input
                        type="time"
                        disabled={row.enabled === false}
                        value={row.start || '09:00'}
                        onChange={(e) => updateDay({ start: e.target.value })}
                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8rem' }}
                      />
                      <input
                        type="time"
                        disabled={row.enabled === false}
                        value={row.end || '18:00'}
                        onChange={(e) => updateDay({ end: e.target.value })}
                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8rem' }}
                      />
                    </div>
                  );
                })}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                {t('admin.hospitalSettings.hoursDuringWhichDoctorConsultation')}
              </span>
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
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <Calendar size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.hospitalSettings.outpatientBookingCancellationRules')} </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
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

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}> {t('admin.hospitalSettings.enableTelemedicineVideoConsultations')} </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.hospitalSettings.allowsPatientsToBookTelemedicine')} </span>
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

        {/* CARD 3: In-App Bed Warning Thresholds (T-08) */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <HeartPulse size={20} style={{ color: '#B83245' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
              {t('admin.hospitalSettings.inAppBedWarningThresholds')}
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}>
                {t('admin.hospitalSettings.icuWarningAtOrBelowLabel')}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={settings.icuWarningThreshold ?? 2}
                onChange={(e) => setSettings({ ...settings, icuWarningThreshold: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block', marginBottom: '4px' }}>
                {t('admin.hospitalSettings.generalWarningBelowPctLabel')}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={settings.generalWarningBelowPct ?? 10}
                onChange={(e) => setSettings({ ...settings, generalWarningBelowPct: Number(e.target.value) })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
            </div>
          </div>
        </div>

        {/* CARD 4: In-App & Outbox Notification Preferences */}
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
            <MessageSquare size={20} style={{ color: 'var(--color-primary)' }} />
            <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
              {t('admin.hospitalSettings.inAppOutboxNotifHeading')}
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: '6px' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}>
                  {t('admin.hospitalSettings.inAppReferralAlertTitle')}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {t('admin.hospitalSettings.inAppReferralAlertDesc')}
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.inAppReferralAlert !== false}
                onChange={(e) => setSettings({ ...settings, inAppReferralAlert: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: '6px' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}>
                  {t('admin.hospitalSettings.outboxLeaveNoticeTitle')}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {t('admin.hospitalSettings.outboxLeaveNoticeDesc')}
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.outboxLeaveNotice !== false}
                onChange={(e) => setSettings({ ...settings, outboxLeaveNotice: e.target.checked })}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: '6px', border: '1px solid var(--border)' }}>
              <div>
                <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', display: 'block' }}>
                  {t('admin.hospitalSettings.doctorChangedLockedTitle')}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {t('admin.hospitalSettings.doctorChangedLockedDesc')}
                </span>
              </div>
              <input
                type="checkbox"
                checked
                disabled
                readOnly
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)', cursor: 'not-allowed' }}
              />
            </div>
          </div>
        </div>

        {/* Accreditation & compliance card removed in Phase 2 (B-05) */}
      </div>
    </div>
  );
}
