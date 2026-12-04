import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  UserCheck,
  Search,
  RefreshCw,
  FileText,
  CheckCircle,
  RotateCcw,
  Building2,
  X
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/formatters';

export default function DoctorRegistrationChecksView({ onToast }) {
  const { t } = useTranslation();
  const [doctors, setDoctors] = useState([]);
  const [counts, setCounts] = useState({
    totalDoctors: 0,
    registrationChecked: 0,
    awaitingRegistrationCheck: 0,
    awaitingEmploymentConfirmation: 0
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('QUEUE');
  const [searchTerm, setSearchTerm] = useState('');

  // Modal for Check / Return action
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [actionMode, setActionMode] = useState('CHECK'); // 'CHECK' | 'RETURN'
  const [comments, setComments] = useState('');
  const [lookupSource, setLookupSource] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchQueue = async () => {
    try {
      setLoading(true);
      const params = { status: statusFilter };
      if (searchTerm.trim()) params.search = searchTerm.trim();
      const res = await api.get('/super-admin/doctors/registration-checks', { params });
      if (res.data?.success) {
        setDoctors(res.data.data.doctors || []);
        setCounts(res.data.data.counts || counts);
      }
    } catch (err) {
      console.error('[Doctor Registration Queue] Error:', err);
      if (onToast) onToast(t('superAdmin.doctorRegistrationQueue.failedToLoadQueue'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, [statusFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchQueue();
  };

  const openActionModal = (doctor, mode) => {
    setSelectedDoctor(doctor);
    setActionMode(mode);
    setComments('');
    setLookupSource(doctor.councilName || 'Medical Council Register');
  };

  const handleConfirmAction = async (e) => {
    e.preventDefault();
    if (!selectedDoctor) return;
    if (actionMode === 'RETURN' && !comments.trim()) {
      if (onToast) onToast(t('superAdmin.doctorRegistrationQueue.reasonRequired'));
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `doc-reg-${actionMode}-${selectedDoctor._id}-${Date.now()}`;
      if (actionMode === 'CHECK') {
        const res = await api.post(
          `/super-admin/doctors/${selectedDoctor._id}/registration-check`,
          {
            comments: comments.trim() || 'Medical council registration checked.',
            lookupSource: lookupSource.trim() || `${selectedDoctor.councilName || 'Medical Council'} Register`,
            lookupOutcome: `Registration checked (${selectedDoctor.regNumber || 'N/A'})`
          },
          { headers: { 'Idempotency-Key': idempotencyKey } }
        );
        if (res.data?.success) {
          if (onToast) onToast(t('superAdmin.doctorRegistrationQueue.checkedSuccess'));
          setSelectedDoctor(null);
          fetchQueue();
        }
      } else {
        const res = await api.post(
          `/super-admin/doctors/${selectedDoctor._id}/registration-return`,
          { reason: comments.trim() },
          { headers: { 'Idempotency-Key': idempotencyKey } }
        );
        if (res.data?.success) {
          if (onToast) onToast(t('superAdmin.doctorRegistrationQueue.returnedSuccess'));
          setSelectedDoctor(null);
          fetchQueue();
        }
      }
    } catch (err) {
      console.error('[Doctor Registration Action] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || t('superAdmin.doctorRegistrationQueue.actionFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const renderBadgeText = (doc) => {
    if (doc.registrationCheckedAt || doc.verificationStatus === 'VERIFIED') {
      const checkDate = formatDate(doc.registrationCheckedAt || doc.verifiedAt);
      return `${t('superAdmin.doctorRegistrationQueue.registrationCheckedOn')} ${checkDate}`;
    }
    if (doc.isDemo) {
      return t('superAdmin.doctorRegistrationQueue.demoNotVerified');
    }
    if (doc.employmentConfirmedAt || doc.reviewStage === 'PLATFORM_STAGE') {
      return t('superAdmin.doctorRegistrationQueue.stage2AwaitingCheck');
    }
    return t('superAdmin.doctorRegistrationQueue.stage1Pending');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} data-testid="doctor-verification-queue">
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
            {t('superAdmin.doctorRegistrationQueue.title')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}>
            {t('superAdmin.doctorRegistrationQueue.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={fetchQueue}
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
          <span>{t('superAdmin.doctorRegistrationQueue.refresh')}</span>
        </button>
      </div>

      {/* Summary Stage Tiles (Strictly summing to Total Doctors) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#FFFFFF', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.totalDoctorsTile')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', marginTop: '4px' }}>{counts.totalDoctors}</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#1E40AF' }}>{t('superAdmin.doctorRegistrationQueue.awaitingStage2Tile')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#1E40AF', marginTop: '4px' }}>{counts.awaitingRegistrationCheck}</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#DCFCE7', border: '1px solid #86EFAC' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#15803D' }}>{t('superAdmin.doctorRegistrationQueue.checkedTile')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#15803D', marginTop: '4px' }}>{counts.registrationChecked}</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '8px', backgroundColor: '#FEF3C7', border: '1px solid #FDE68A' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#92400E' }}>{t('superAdmin.doctorRegistrationQueue.awaitingStage1Tile')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#92400E', marginTop: '4px' }}>{counts.awaitingEmploymentConfirmation}</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          backgroundColor: '#FFFFFF',
          padding: '16px 20px',
          borderRadius: '8px',
          border: '1px solid var(--border, #E8E3E5)'
        }}
      >
        <form onSubmit={handleSearch} style={{ flex: '1 1 260px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted, #702B59)' }} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('superAdmin.doctorRegistrationQueue.searchPlaceholder')}
            style={{
              width: '100%',
              height: '38px',
              padding: '0 12px 0 38px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              fontSize: '0.8125rem'
            }}
          />
        </form>

        <select
          data-testid="verification-status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{
            height: '38px',
            padding: '0 12px',
            borderRadius: '8px',
            border: '1px solid var(--border, #E8E3E5)',
            fontSize: '0.8125rem',
            backgroundColor: '#FFFFFF'
          }}
        >
          <option value="QUEUE">{t('superAdmin.doctorRegistrationQueue.filterQueue')}</option>
          <option value="CHECKED">{t('superAdmin.doctorRegistrationQueue.filterChecked')}</option>
          <option value="RETURNED">{t('superAdmin.doctorRegistrationQueue.filterReturned')}</option>
          <option value="All">{t('superAdmin.doctorRegistrationQueue.filterAll')}</option>
        </select>
      </div>

      {/* Queue Table */}
      <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8125rem' }}>
            <thead>
              <tr style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border, #E8E3E5)' }}>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.colDoctor')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.colHospital')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.colRegistration')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.colDocuments')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.colStatus')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)', textAlign: 'right' }}>{t('superAdmin.doctorRegistrationQueue.colActions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.loading')}</td>
                </tr>
              ) : doctors.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.empty')}</td>
                </tr>
              ) : (
                doctors.map((doc) => {
                  const stage1Done = Boolean(doc.employmentConfirmedAt || doc.reviewStage === 'PLATFORM_STAGE' || doc.reviewStage === 'COMPLETED');
                  const isChecked = Boolean(doc.registrationCheckedAt || doc.verificationStatus === 'VERIFIED');
                  return (
                    <tr
                      key={doc._id}
                      data-testid={`verification-row-${doc._id}`}
                      style={{ borderBottom: '1px solid var(--border, #E8E3E5)' }}
                    >
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{doc.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{doc.specialty} {doc.qualifications ? `• ${doc.qualifications}` : ''}</div>
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}>
                          <Building2 size={14} style={{ color: 'var(--color-primary, #B83D83)' }} />
                          <span>{doc.hospitalId?.name || '—'}</span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '2px' }}>
                          {doc.employmentConfirmedAt
                            ? `${t('superAdmin.doctorRegistrationQueue.employmentConfirmedPrefix')} ${formatDate(doc.employmentConfirmedAt)}`
                            : t('superAdmin.doctorRegistrationQueue.stage1Pending')}
                        </div>
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ fontWeight: '700', fontFamily: 'monospace' }}>{doc.regNumber || '—'}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{doc.councilName || '—'}</div>
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        {doc.documents && doc.documents.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {doc.documents.map((cd) => (
                              <span key={cd._id} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: 'var(--color-heading, #702B59)' }}>
                                <FileText size={13} />
                                <span>{cd.fileName}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.doctorRegistrationQueue.noDocs')}</span>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            backgroundColor: isChecked ? '#DCFCE7' : doc.isDemo ? '#F3F4F6' : '#FEF3C7',
                            color: isChecked ? '#15803D' : doc.isDemo ? '#4B5563' : '#92400E'
                          }}
                        >
                          {renderBadgeText(doc)}
                        </span>
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        {stage1Done && !isChecked ? (
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => openActionModal(doc, 'CHECK')}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '6px 10px',
                                borderRadius: '6px',
                                border: 'none',
                                backgroundColor: '#15803D',
                                color: '#FFFFFF',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            >
                              <CheckCircle size={13} />
                              <span>{t('superAdmin.doctorRegistrationQueue.markChecked')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openActionModal(doc, 'RETURN')}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '6px 10px',
                                borderRadius: '6px',
                                border: '1px solid #FCA5A5',
                                backgroundColor: '#FEE2E2',
                                color: '#B83245',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            >
                              <RotateCcw size={13} />
                              <span>{t('superAdmin.doctorRegistrationQueue.returnWithReason')}</span>
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>
                            {isChecked ? t('superAdmin.doctorRegistrationQueue.completedLabel') : t('superAdmin.doctorRegistrationQueue.stage1RequiredAction')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation / Return Reason Modal */}
      {selectedDoctor && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
        >
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', maxWidth: '520px', width: '100%', padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '10px' }}>
              <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                {actionMode === 'CHECK'
                  ? t('superAdmin.doctorRegistrationQueue.confirmCheckTitle')
                  : t('superAdmin.doctorRegistrationQueue.returnTitle')}
              </h2>
              <button type="button" onClick={() => setSelectedDoctor(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmAction} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ fontSize: '0.8125rem', backgroundColor: '#FAF6F7', padding: '10px 12px', borderRadius: '6px' }}>
                <strong>{selectedDoctor.name}</strong> {'•'} {selectedDoctor.regNumber} ({selectedDoctor.councilName})
              </div>

              {actionMode === 'CHECK' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', marginBottom: '4px' }}>
                    {t('superAdmin.doctorRegistrationQueue.registerSourceLabel')}
                  </label>
                  <input
                    type="text"
                    value={lookupSource}
                    onChange={(e) => setLookupSource(e.target.value)}
                    style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border, #E8E3E5)' }}
                  />
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', marginBottom: '4px' }}>
                  {actionMode === 'CHECK'
                    ? t('superAdmin.doctorRegistrationQueue.checkNotesLabel')
                    : t('superAdmin.doctorRegistrationQueue.returnReasonLabel')}
                </label>
                <textarea
                  rows={3}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  required={actionMode === 'RETURN'}
                  placeholder={t('superAdmin.doctorRegistrationQueue.reasonPlaceholder')}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border, #E8E3E5)' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setSelectedDoctor(null)}
                  style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border, #E8E3E5)', backgroundColor: '#FFFFFF', cursor: 'pointer' }}
                >
                  {t('superAdmin.doctorRegistrationQueue.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: actionMode === 'CHECK' ? '#15803D' : '#B83245',
                    color: '#FFFFFF',
                    fontWeight: '700',
                    cursor: submitting ? 'not-allowed' : 'pointer'
                  }}
                >
                  {submitting
                    ? t('superAdmin.doctorRegistrationQueue.submitting')
                    : actionMode === 'CHECK'
                    ? t('superAdmin.doctorRegistrationQueue.markChecked')
                    : t('superAdmin.doctorRegistrationQueue.confirmReturn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
