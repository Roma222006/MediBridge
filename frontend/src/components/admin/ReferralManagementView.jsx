import React, { useState, useEffect, useCallback } from 'react';
import { Search, Check, AlertTriangle } from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

function makeIdemKey(prefix, id) {
  return `${prefix}-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function ReferralManagementView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [urgencyFilter, setUrgencyFilter] = useState('All');
  const [referrals, setReferrals] = useState([]);

  const [selectedRef, setSelectedRef] = useState(null);
  const [showAcceptModal, setShowAcceptModal] = useState(false);
  const [showDeclineModal, setShowDeclineModal] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const mapStatusLabel = useCallback(
    (status) => {
      switch (status) {
        case 'SENT':
          return t('admin.referralManagement.statusAwaitingResponse');
        case 'RECEIVED':
          return t('admin.referralManagement.statusReceived');
        case 'UNDER_REVIEW':
          return t('admin.referralManagement.statusUnderReview');
        case 'ACCEPTED':
          return t('admin.referralManagement.accepted');
        case 'PATIENT_NOTIFIED':
          return t('admin.referralManagement.statusPatientConfirmed');
        case 'ARRIVED':
          return t('admin.referralManagement.patientArrived');
        case 'COMPLETED':
          return t('admin.referralManagement.completed');
        case 'REJECTED':
          return t('admin.referralManagement.statusRejected');
        case 'EXPIRED':
          return t('admin.referralManagement.statusExpired');
        case 'WITHDRAWN':
          return t('admin.referralManagement.statusWithdrawn');
        default:
          return status;
      }
    },
    [t]
  );

  const loadReferrals = useCallback(async () => {
    try {
      const res = await api.get('/referrals?type=incoming');
      if (res.data?.success) {
        const mapped = (res.data.data || []).map((r) => ({
          id: r.referralNumber || r._id,
          _id: r._id,
          patientLabel:
            r.patientLabel ||
            (r.patientInitials ? `${r.patientInitials} (${r.patientAgeBand || 'Unknown'})` : 'Patient'),
          referringHospital: r.referringHospitalId?.name || t('admin.referralManagement.networkHospital'),
          referringDoctor: r.referringDoctorName || t('admin.referralManagement.referringDoctorFallback'),
          department: r.targetSpecialty || '',
          priority: r.priority || 'ROUTINE',
          urgencyLabel:
            r.priority === 'CRITICAL'
              ? t('admin.referralManagement.urgencyCritical')
              : r.priority === 'URGENT'
                ? t('admin.referralManagement.urgencyUrgent')
                : t('admin.referralManagement.urgencyRoutine'),
          rawStatus: r.status,
          statusLabel: mapStatusLabel(r.status),
          createdAt: r.createdAt
        }));
        setReferrals(mapped);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.referralManagement.loadFailed')
        });
      }
    }
  }, [mapStatusLabel, onToast, t]);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  const handleOpenAccept = (ref) => {
    setSelectedRef(ref);
    setShowAcceptModal(true);
  };

  const handleOpenDecline = (ref) => {
    setSelectedRef(ref);
    setDeclineReason('');
    setShowDeclineModal(true);
  };

  const handleConfirmAccept = async (e) => {
    e.preventDefault();
    if (!selectedRef || submitting || selectedRef.rawStatus !== 'SENT') return;
    setSubmitting(true);
    const idempotencyKey = makeIdemKey('ref-acc', selectedRef._id);
    try {
      await api.patch(
        `/referrals/${selectedRef._id}/accept`,
        { idempotencyKey },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadReferrals();
      setShowAcceptModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `${t('admin.referralManagement.referralAcceptedSuccess')} (${selectedRef.id})`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.referralManagement.acceptFailed')
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDecline = async (e) => {
    e.preventDefault();
    if (!selectedRef || submitting || selectedRef.rawStatus !== 'SENT') return;
    setSubmitting(true);
    const idempotencyKey = makeIdemKey('ref-dec', selectedRef._id);
    try {
      await api.patch(
        `/referrals/${selectedRef._id}/reject`,
        { reason: declineReason, idempotencyKey },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadReferrals();
      setShowDeclineModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `${t('admin.referralManagement.referralDeclinedSuccess')} (${selectedRef.id})`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.referralManagement.declineFailed')
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkTransitArrived = async (ref) => {
    try {
      await api.patch(`/referrals/${ref._id}/arrive`, {});
      await loadReferrals();
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.referralManagement.patientTransitConfirmedCaseHanded')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.referralManagement.arriveFailed')
        });
      }
    }
  };

  const awaitingResponseCount = referrals.filter((r) => r.rawStatus === 'SENT').length;

  const filtered = referrals.filter((r) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      r.patientLabel.toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q) ||
      r.referringHospital.toLowerCase().includes(q) ||
      r.department.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'All' || r.rawStatus === statusFilter;
    const matchesUrgency = urgencyFilter === 'All' || r.priority === urgencyFilter;
    return matchesSearch && matchesStatus && matchesUrgency;
  });

  const renderStatusStyle = (raw) => {
    if (raw === 'COMPLETED') return { bg: '#DCFCE7', fg: '#15803D' };
    if (['ACCEPTED', 'PATIENT_NOTIFIED', 'ARRIVED'].includes(raw)) return { bg: '#CFFAFE', fg: '#0369A1' };
    if (['REJECTED', 'EXPIRED', 'WITHDRAWN'].includes(raw)) return { bg: '#FEE2E2', fg: '#991B1B' };
    return { bg: '#FEF3C7', fg: '#92400E' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.referralManagement.crossHospitalRuralReferralManagement')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.referralManagement.subtitleNeutral')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '6px',
              backgroundColor: '#FEF3C7',
              color: '#92400E',
              fontSize: '0.8125rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <AlertTriangle size={14} /> {awaitingResponseCount} {t('admin.referralManagement.awaitingResponseLabel')}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)'
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admin.referralManagement.searchReferralNeutral')}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: '#FFFFFF',
              fontSize: '0.875rem',
              outline: 'none'
            }}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            backgroundColor: '#FFFFFF',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.referralManagement.allReferralStatuses')}</option>
          <option value="SENT">{t('admin.referralManagement.statusAwaitingResponse')}</option>
          <option value="ACCEPTED">{t('admin.referralManagement.accepted')}</option>
          <option value="ARRIVED">{t('admin.referralManagement.patientArrived')}</option>
          <option value="COMPLETED">{t('admin.referralManagement.completed')}</option>
          <option value="REJECTED">{t('admin.referralManagement.statusRejected')}</option>
          <option value="EXPIRED">{t('admin.referralManagement.statusExpired')}</option>
          <option value="WITHDRAWN">{t('admin.referralManagement.statusWithdrawn')}</option>
        </select>

        <select
          value={urgencyFilter}
          onChange={(e) => setUrgencyFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            backgroundColor: '#FFFFFF',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.referralManagement.allUrgencyLevels')}</option>
          <option value="CRITICAL">{t('admin.referralManagement.urgencyCritical')}</option>
          <option value="URGENT">{t('admin.referralManagement.urgencyUrgent')}</option>
          <option value="ROUTINE">{t('admin.referralManagement.urgencyRoutine')}</option>
        </select>
      </div>

      <div
        className="card"
        style={{
          padding: 0,
          overflow: 'hidden',
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)'
        }}
      >
        <div className="table-container">
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
              <tr>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.referralManagement.referralIdPatient')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.referralManagement.referringFacility')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.referralManagement.urgencyByReferringDoctor')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.referralManagement.status')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.referralManagement.action')}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const stStyle = renderStatusStyle(r.rawStatus);
                return (
                  <tr key={r._id || r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                        {r.patientLabel}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        <strong>{r.id}</strong> {`- ${r.department}`}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: '600', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                        {r.referringHospital}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {r.referringDoctor}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          backgroundColor:
                            r.priority === 'CRITICAL' ? '#FEE2E2' : r.priority === 'URGENT' ? '#FEF3C7' : '#DCFCE7',
                          color:
                            r.priority === 'CRITICAL' ? '#B83245' : r.priority === 'URGENT' ? '#92400E' : '#15803D'
                        }}
                      >
                        {r.urgencyLabel}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          backgroundColor: stStyle.bg,
                          color: stStyle.fg
                        }}
                      >
                        {r.rawStatus === 'COMPLETED' && <Check size={12} strokeWidth={2.5} />} {r.statusLabel}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {r.rawStatus === 'SENT' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenAccept(r)}
                              style={{
                                padding: '5px 12px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: 'var(--color-primary)',
                                color: '#FFFFFF',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            >
                              {t('admin.referralManagement.acceptAction')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDecline(r)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid #FCA5A5',
                                backgroundColor: '#FFFFFF',
                                color: '#B83245',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            >
                              {t('admin.referralManagement.declineAction')}
                            </button>
                          </>
                        )}
                        {(r.rawStatus === 'ACCEPTED' || r.rawStatus === 'PATIENT_NOTIFIED') && (
                          <button
                            type="button"
                            onClick={() => handleMarkTransitArrived(r)}
                            style={{
                              padding: '5px 12px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              backgroundColor: '#FFFFFF',
                              color: 'var(--color-heading)',
                              fontSize: '0.75rem',
                              fontWeight: '600',
                              cursor: 'pointer'
                            }}
                          >
                            {t('admin.referralManagement.markArrived')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showAcceptModal && selectedRef && (
        <Modal
          isOpen={showAcceptModal}
          onClose={() => setShowAcceptModal(false)}
          title={t('admin.referralManagement.acceptModalTitle')}
        >
          <form onSubmit={handleConfirmAccept} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px' }}>
              <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                {`${selectedRef.patientLabel} - ${selectedRef.urgencyLabel} (${selectedRef.id})`}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {`${t('admin.referralManagement.from')} ${selectedRef.referringHospital} (${selectedRef.referringDoctor})`}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setShowAcceptModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              >
                {t('admin.referralManagement.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '8px 20px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {t('admin.referralManagement.acceptAction')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showDeclineModal && selectedRef && (
        <Modal
          isOpen={showDeclineModal}
          onClose={() => setShowDeclineModal(false)}
          title={t('admin.referralManagement.declineModalTitle')}
        >
          <form onSubmit={handleConfirmDecline} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {`${selectedRef.id} - ${selectedRef.referringHospital}`}
            </div>
            <textarea
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder={t('admin.referralManagement.declineReasonPlaceholder')}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #FCA5A5' }}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowDeclineModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              >
                {t('admin.referralManagement.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{ padding: '8px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#B83245', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              >
                {t('admin.referralManagement.declineAction')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
