import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { formatCurrencyINR, formatDate } from '../utils/formatters';
import { useAuth } from '../context/AuthContext';
import { CheckCircle2, AlertTriangle, X, Calendar, Clock, Hospital, User, FileText, Check } from 'lucide-react';
import Button from './ui/Button';

export default function BookingReviewModal({ slot, hospital, doctor, service, onClose, onBookingSuccess }) {
  const { t } = useTranslation();
  const { user, profiles, activeProfile, fetchPatientProfiles } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [scheme, setScheme] = useState('none');
  const [error, setError] = useState(null);
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  // Fallback to activeProfile, first profile in list, or user session
  const effectiveProfile = activeProfile || (profiles && profiles.length > 0 ? profiles[0] : null);

  useEffect(() => {
    if (user && user.role === 'patient' && !effectiveProfile?._id && fetchPatientProfiles) {
      fetchPatientProfiles();
    }
  }, [user, effectiveProfile?._id]);

  const calculateAge = (dob) => {
    if (!dob) return 'N/A';
    const diff = Date.now() - new Date(dob).getTime();
    return `${Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25))} ${t('patient.booking.yrs')}`;
  };

  const handleConfirm = async () => {
    if (!user) {
      setError(t('patient.booking.signInRequired'));
      return;
    }

    let resolvedProfile = effectiveProfile;
    if (!resolvedProfile?._id && user.role === 'patient' && fetchPatientProfiles) {
      const refreshed = await fetchPatientProfiles();
      if (refreshed === null) {
        setError(t('patient.booking.signInRequired'));
        return;
      }
      resolvedProfile = refreshed.find((p) => p.isDefault) || refreshed[0] || null;
    }

    if (!resolvedProfile?._id) {
      setError(t('patient.booking.profileRequired'));
      return;
    }

    setSubmitting(true);
    setError(null);

    const idempotencyKey = 'bk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);

    try {
      // 1. Hold Slot
      await api.post('/bookings/hold', {
        slotId: slot.id || slot._id,
        patientProfileId: resolvedProfile._id
      });

      // 2. Confirm Booking
      const res = await api.post(
        '/bookings/confirm',
        {
          slotId: slot.id || slot._id,
          patientProfileId: resolvedProfile._id,
          schemeApplied: scheme
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey
          }
        }
      );

      if (res.data?.success) {
        setConfirmedBooking(res.data.data);
        if (onBookingSuccess) onBookingSuccess(res.data.data);
      }
    } catch (err) {
      const errData = err.response?.data?.error;
      if (errData?.code === 'SLOT_TAKEN') {
        setError(t('patient.booking.slotTaken'));
      } else if (errData?.code === 'SLOT_IN_PAST') {
        setError(t('errors.SLOT_IN_PAST', { defaultValue: errData.message }));
      } else if (errData?.code === 'OUTSIDE_AVAILABILITY_WINDOW') {
        setError(t('errors.OUTSIDE_AVAILABILITY_WINDOW', { defaultValue: errData.message }));
      } else if (errData?.code === 'CONSULT_MODE_UNAVAILABLE') {
        setError(t('errors.CONSULT_MODE_UNAVAILABLE', { defaultValue: errData.message }));
      } else if (errData?.code === 'PATIENT_SCHEDULE_CONFLICT') {
        setError(errData.message || t('patient.booking.scheduleConflict'));
      } else {
        setError(errData?.message || t('patient.booking.bookingFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="modal-booking-title">
      <div
        className="modal-content"
        style={{
          maxWidth: '560px',
          borderRadius: '20px',
          padding: '28px',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 12px 36px rgba(112, 43, 89, 0.15)',
          border: '1px solid var(--border)'
        }}
      >
        {!confirmedBooking ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border)', paddingBottom: '14px' }}>
              <div>
                <h2 id="modal-booking-title" style={{ fontFamily: 'var(--font-heading)', fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading)', margin: 0 }}>
                  {t('patient.booking.confirmTitle')}
                </h2>
                <p style={{ margin: '3px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('patient.booking.reviewSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('patient.booking.closeModalAria')}
                style={{
                  height: '32px',
                  width: '32px',
                  borderRadius: '50%',
                  border: '1px solid var(--border)',
                  backgroundColor: '#FAF6F7',
                  color: 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            {error && (
              <div
                style={{
                  backgroundColor: '#FEE2E2',
                  border: '1px solid #FCA5A5',
                  borderRadius: '12px',
                  padding: '12px 16px',
                  marginBottom: '18px',
                  fontSize: '0.8125rem',
                  color: '#B83245',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}
              >
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            {!user ? (
              <div style={{ textAlign: 'center', padding: '24px 16px' }}>
                <p style={{ fontSize: '0.9375rem', color: 'var(--text)', marginBottom: '18px' }}>
                  {t('patient.booking.signInPrompt')}
                </p>
                <Link
                  to="/login"
                  style={{
                    display: 'inline-block',
                    backgroundColor: 'var(--color-primary)',
                    color: '#FFFFFF',
                    padding: '10px 24px',
                    borderRadius: '9999px',
                    fontWeight: '700',
                    fontSize: '0.875rem',
                    textDecoration: 'none'
                  }}
                >
                  {t('patient.booking.signInToBook')}
                </Link>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '22px' }}>
                {/* Patient Profile Card */}
                <div
                  style={{
                    backgroundColor: '#FAF6F7',
                    padding: '14px 18px',
                    borderRadius: '14px',
                    border: '1px solid var(--border)'
                  }}
                >
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700', letterSpacing: '0.5px' }}>
                    {t('patient.booking.patientLabel')}
                  </span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                    <strong style={{ color: 'var(--color-heading)', fontSize: '0.9375rem' }}>
                      {effectiveProfile?.fullName || user.email}
                    </strong>
                    <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                      {effectiveProfile?.dateOfBirth ? calculateAge(effectiveProfile.dateOfBirth) : ''} {effectiveProfile?.gender ? `• ${effectiveProfile.gender}` : ''}
                    </span>
                  </div>
                </div>

                {/* Facility & Doctor / Service Info */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div
                    style={{
                      backgroundColor: '#FAF6F7',
                      padding: '14px 16px',
                      borderRadius: '14px',
                      border: '1px solid var(--border)'
                    }}
                  >
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('patient.booking.hospitalLabel')}</span>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)', marginTop: '2px' }}>
                      {hospital?.name}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {hospital?.address?.city || 'Coimbatore'}
                    </div>
                  </div>

                  <div
                    style={{
                      backgroundColor: '#FAF6F7',
                      padding: '14px 16px',
                      borderRadius: '14px',
                      border: '1px solid var(--border)'
                    }}
                  >
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('patient.booking.consultantLabel')}</span>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)', marginTop: '2px' }}>
                      {doctor?.name || service?.name}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '600', marginTop: '2px' }}>
                      {doctor?.specialty || service?.specialty}
                    </div>
                  </div>
                </div>

                {/* Schedule & Fee Info */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div
                    style={{
                      backgroundColor: '#FAF6F7',
                      padding: '14px 16px',
                      borderRadius: '14px',
                      border: '1px solid var(--border)'
                    }}
                  >
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('patient.booking.dateTimeLabel')}</span>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--text)', marginTop: '2px' }}>
                      {slot?.date ? formatDate(slot.date, { timeZone: hospital?.ianaTimezone || 'Asia/Kolkata' }) || slot.date : ''}
                    </div>
                    <div style={{ fontSize: '0.875rem', color: 'var(--color-primary)', fontWeight: '700', marginTop: '2px' }}>
                      {slot?.startTime} {'-'} {slot?.endTime}
                    </div>
                  </div>

                  <div
                    style={{
                      backgroundColor: '#FAF6F7',
                      padding: '14px 16px',
                      borderRadius: '14px',
                      border: '1px solid var(--border)'
                    }}
                  >
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>{t('patient.booking.feeLabel')}</span>
                    <div style={{ fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '2px' }}>
                      {formatCurrencyINR(doctor?.consultationFee || service?.price || 500)}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: '600', marginTop: '2px' }}>
                      {t('patient.booking.noConvenienceCharges')}
                    </div>
                  </div>
                </div>

                {/* Insurance / Healthcare Scheme */}
                <div>
                  <label htmlFor="booking-scheme" style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', marginBottom: '6px' }}>
                    {t('patient.booking.schemeLabel')}
                  </label>
                  <select
                    id="booking-scheme"
                    value={scheme}
                    onChange={(e) => setScheme(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      backgroundColor: '#FFFFFF',
                      fontSize: '0.875rem',
                      color: 'var(--text)',
                      outline: 'none'
                    }}
                  >
                    <option value="none">{t('patient.booking.schemeNone')}</option>
                    <option value="cmchis">{t('patient.booking.schemeCmchis')}</option>
                    <option value="pmjay">{t('patient.booking.schemePmjay')}</option>
                    <option value="private">{t('patient.booking.schemePrivate')}</option>
                  </select>
                </div>
              </div>
            )}

            {user && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid var(--border)', paddingTop: '16px' }}>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  style={{
                    padding: '9px 20px',
                    borderRadius: '9999px',
                    border: '1px solid var(--border)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text)',
                    fontSize: '0.875rem',
                    fontWeight: '600',
                    cursor: 'pointer'
                  }}
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={submitting}
                  style={{
                    padding: '9px 24px',
                    borderRadius: '9999px',
                    border: 'none',
                    backgroundColor: 'var(--color-primary)',
                    color: '#FFFFFF',
                    fontSize: '0.875rem',
                    fontWeight: '700',
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(184, 61, 131, 0.25)'
                  }}
                >
                  {submitting ? t('patient.booking.confirming') : t('patient.booking.confirmTitle')}
                </button>
              </div>
            )}
          </>
        ) : (
          <div style={{ textAlign: 'center', padding: '16px 8px' }}>
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                backgroundColor: '#DCFCE7',
                color: '#15803D',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px auto'
              }}
            >
              <Check size={32} strokeWidth={2.5} />
            </div>

            <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 6px 0' }}>
              {t('patient.booking.confirmedTitle')}
            </h2>
            <p style={{ margin: '0 0 20px 0', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
              {t('patient.booking.confirmedDesc')}
            </p>

            <div
              style={{
                backgroundColor: '#FAF6F7',
                border: '1.5px solid var(--color-primary)',
                borderRadius: '16px',
                padding: '20px',
                marginBottom: '24px',
                textAlign: 'left'
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700', letterSpacing: '0.5px' }}>
                {t('patient.booking.referenceLabel')}
              </div>
              <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', letterSpacing: '1px', marginTop: '4px' }}>
                {confirmedBooking.referenceNumber}
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                {t('patient.booking.dateTimeSummary', {
                  date: confirmedBooking.date,
                  start: confirmedBooking.startTime,
                  end: confirmedBooking.endTime
                })}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <Link
                to="/patient-dashboard?tab=appointments"
                onClick={onClose}
                style={{
                  flex: 1,
                  display: 'inline-block',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  padding: '11px 20px',
                  borderRadius: '9999px',
                  fontWeight: '700',
                  fontSize: '0.875rem',
                  textDecoration: 'none'
                }}
              >
                {t('patient.booking.viewAppointments')}
              </Link>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '11px 22px',
                  borderRadius: '9999px',
                  border: '1px solid var(--border)',
                  backgroundColor: '#FFFFFF',
                  color: 'var(--text)',
                  fontWeight: '600',
                  fontSize: '0.875rem',
                  cursor: 'pointer'
                }}
              >
                {t('patient.booking.done')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
