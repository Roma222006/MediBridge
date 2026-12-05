import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { Clock, UserCheck, Search, Check, AlertTriangle } from 'lucide-react';
import Modal from '../ui/Modal';
import StatusBadge from '../StatusBadge';
import { useTranslation } from 'react-i18next';
import { subscribeSync, publishSync } from '../../utils/syncBus';

function makeIdemKey(prefix, id) {
  return `${prefix}-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function LeaveManagementView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [doctorFilter, setDoctorFilter] = useState('All');
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedLeave, setSelectedLeave] = useState(null);
  const [showCoverModal, setShowCoverModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);

  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatePayload, setCandidatePayload] = useState(null);
  const [selectedCoveringDoctorId, setSelectedCoveringDoctorId] = useState('');
  const [coverErrorDetails, setCoverErrorDetails] = useState(null);
  const [submittingCover, setSubmittingCover] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const loadLeaveRequests = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/leave-requests');
      if (res.data?.success) {
        setLeaveRequests(
          (res.data.data || []).map((r) => ({
            id: r._id,
            doctorId: r.doctorId,
            doctorName: r.doctorName || t('admin.leaveManagement.doctor'),
            specialty: r.doctorSpecialty || '',
            dates: `${r.startDate} – ${r.endDate}`,
            startDate: r.startDate,
            endDate: r.endDate,
            type: r.leaveType || t('admin.leaveManagement.leaveFallbackType'),
            reason: r.reason || '',
            status:
              r.status === 'RECORDED_BY_ADMIN'
                ? 'APPROVED'
                : r.status === 'DECLINED'
                  ? 'REJECTED'
                  : 'PENDING',
            rawStatus: r.status,
            coveringDoctorId: r.coveringDoctorId || '',
            coveringDoctorName: r.coveringDoctorName || '',
            affectedBookingsCount: r.affectedBookingsCount ?? 0,
            reassignedCount: r.reassignedCount ?? 0,
            unmatchedCount: r.unmatchedCount ?? 0,
            daysCount: r.daysCount ?? 1,
            inConsultationConflictCount: r.inConsultationConflictCount ?? 0,
            coverageState: r.coverageState || 'COVERED_NONE'
          }))
        );
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.leaveManagement.loadFailed')
        });
      }
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    loadLeaveRequests();
    const unsub = subscribeSync(['leaves', 'appointments', 'doctors', 'dashboard'], () => {
      loadLeaveRequests();
    });
    const onFocus = () => loadLeaveRequests();
    window.addEventListener('focus', onFocus);
    return () => {
      unsub();
      window.removeEventListener('focus', onFocus);
    };
  }, [loadLeaveRequests]);

  const handleOpenCoverModal = async (leave) => {
    setSelectedLeave(leave);
    setCoverErrorDetails(null);
    setCandidatePayload(null);
    setSelectedCoveringDoctorId(leave.coveringDoctorId || '');
    setShowCoverModal(true);
    setCandidatesLoading(true);

    try {
      const res = await api.get(`/admin/leave-requests/${leave.id}/candidates`);
      if (res.data?.success) {
        const data = res.data.data;
        setCandidatePayload(data);
        const preferred = data.candidates?.find((c) => c._id === leave.coveringDoctorId);
        if (preferred) {
          setSelectedCoveringDoctorId(preferred._id);
        } else if (data.candidates?.length > 0) {
          setSelectedCoveringDoctorId(data.candidates[0]._id);
        } else {
          setSelectedCoveringDoctorId('');
        }
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.leaveManagement.candidatesLoadFailed')
        });
      }
    } finally {
      setCandidatesLoading(false);
    }
  };

  const handleSubmitCoverOrApprove = async (e) => {
    e.preventDefault();
    if (!selectedLeave || submittingCover) return;
    setCoverErrorDetails(null);
    setSubmittingCover(true);
    const idempotencyKey = makeIdemKey('adm-cover', selectedLeave.id);

    try {
      const affectedCount = candidatePayload?.affectedAppointmentsCount ?? selectedLeave.affectedBookingsCount;
      if (selectedCoveringDoctorId) {
        const res = await api.post(
          `/admin/leave-requests/${selectedLeave.id}/assign-cover`,
          {
            coveringDoctorId: selectedCoveringDoctorId,
            idempotencyKey
          },
          { headers: { 'Idempotency-Key': idempotencyKey } }
        );
        if (onToast) {
          onToast({
            type: 'success',
            text: res.data?.message || t('admin.leaveManagement.doctorLeaveRequestApprovedOutpatient')
          });
        }
      } else if (affectedCount === 0 && selectedLeave.rawStatus === 'SUBMITTED') {
        await api.patch(
          `/admin/leave-requests/${selectedLeave.id}/record`,
          { idempotencyKey, requireFullCoverage: true },
          { headers: { 'Idempotency-Key': idempotencyKey } }
        );
        if (onToast) {
          onToast({
            type: 'success',
            text: t('admin.leaveManagement.doctorLeaveRequestApprovedOutpatient')
          });
        }
      }

      await loadLeaveRequests();
      publishSync(['leaves', 'schedules', 'appointments', 'doctors', 'dashboard', 'notifications', 'reports', 'audit']);
      setShowCoverModal(false);
    } catch (err) {
      const apiErr = err.response?.data?.error;
      setCoverErrorDetails({
        message: apiErr?.message || t('admin.leaveManagement.coverSubmitFailed'),
        unmatched: apiErr?.details?.unmatchedAppointments || []
      });
      if (onToast) {
        onToast({
          type: 'error',
          text: apiErr?.message || t('admin.leaveManagement.coverSubmitFailed')
        });
      }
    } finally {
      setSubmittingCover(false);
    }
  };

  const handleOpenReject = (leave) => {
    setSelectedLeave(leave);
    setRejectReason('');
    setShowRejectModal(true);
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!selectedLeave) return;
    try {
      await api.patch(`/admin/leave-requests/${selectedLeave.id}/decline`, {
        reason: rejectReason
      });
      await loadLeaveRequests();
      publishSync(['leaves', 'schedules', 'appointments', 'doctors', 'dashboard', 'notifications', 'reports', 'audit']);
      setShowRejectModal(false);
      setRejectReason('');
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.leaveManagement.leaveDeclinedSuccess')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.leaveManagement.declineFailed')
        });
      }
    }
  };

  const renderCoverageChip = (l) => {
    if (l.coverageState === 'ACTIVE_COVERAGE') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 8px',
            borderRadius: 'var(--radius-button)',
            backgroundColor: 'var(--status-success-bg)',
            color: 'var(--status-success-text)',
            fontSize: '0.7rem',
            fontWeight: '700'
          }}
        >
          {t('admin.leaveManagement.activeCoverage')} ({l.reassignedCount})
        </span>
      );
    }
    if (l.coverageState === 'ACTION_REQUIRED') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 8px',
            borderRadius: 'var(--radius-button)',
            backgroundColor: 'var(--status-warning-bg)',
            color: 'var(--status-warning-text)',
            fontSize: '0.7rem',
            fontWeight: '700'
          }}
        >
          {t('admin.leaveManagement.actionRequired')} ({l.unmatchedCount})
        </span>
      );
    }
    if (l.coverageState === 'NEEDS_COVER') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 8px',
            borderRadius: 'var(--radius-button)',
            backgroundColor: 'var(--status-warning-bg)',
            color: 'var(--status-warning-text)',
            fontSize: '0.7rem',
            fontWeight: '700'
          }}
        >
          {t('admin.leaveManagement.pendingCover')} ({l.affectedBookingsCount})
        </span>
      );
    }
    return (
      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
        {t('admin.leaveManagement.noAffectedBookings')}
      </span>
    );
  };

  const uniqueDoctors = Array.from(new Set(leaveRequests.map((l) => l.doctorName).filter(Boolean))).sort();

  const filtered = leaveRequests.filter((l) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      l.doctorName.toLowerCase().includes(q) ||
      l.reason.toLowerCase().includes(q) ||
      l.coveringDoctorName.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'All' || l.status === statusFilter;
    const matchesDoctor = doctorFilter === 'All' || l.doctorName === doctorFilter;
    return matchesSearch && matchesStatus && matchesDoctor;
  });

  const openPendingCount = leaveRequests.filter((l) => l.status === 'PENDING').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.leaveManagement.doctorLeaveReplacementManagement')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.leaveManagement.reviewDoctorOutOfOffice')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: 'var(--radius-button)',
              backgroundColor: 'var(--status-warning-bg)',
              color: 'var(--status-warning-text)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Clock size={14} /> {openPendingCount} {t('admin.leaveManagement.pendingApprovals')}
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
            placeholder={t('admin.leaveManagement.searchByDoctorNameReason')}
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
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.leaveManagement.allLeaveStatuses')}</option>
          <option value="PENDING">{t('admin.leaveManagement.pendingReview')}</option>
          <option value="APPROVED">{t('admin.leaveManagement.approved')}</option>
          <option value="REJECTED">{t('admin.leaveManagement.rejected')}</option>
        </select>

        <select
          value={doctorFilter}
          onChange={(e) => setDoctorFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{`${t('common.actions.all')} — ${t('admin.leaveManagement.doctor')}`}</option>
          {uniqueDoctors.map((docName) => (
            <option key={docName} value={docName}>{docName}</option>
          ))}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.doctor')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.leaveDatesDuration')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.typeStatedReason')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.designatedCoveringDoctor')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.status')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.leaveManagement.administrativeActions')}</th>
              </tr>
            </thead>
            <tbody>
              {!loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '24px 18px', textAlign: 'center', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                    {t('admin.leaveManagement.emptyLeaveList')}
                  </td>
                </tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                        {l.doctorName}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {l.specialty}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                        {l.dates} ({l.daysCount} {t('admin.leaveManagement.daysUnit')})
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {t('admin.leaveManagement.affectedCountLabel')} {l.affectedBookingsCount}
                      </div>
                      {l.inConsultationConflictCount > 0 && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--status-critical-text)', fontWeight: '700', marginTop: '2px' }}>
                          {l.inConsultationConflictCount} {t('admin.leaveManagement.inConsultWarning')}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)' }}>
                        {l.type}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {l.reason}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                        <UserCheck size={14} style={{ color: 'var(--color-primary)' }} />
                        <span style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)' }}>
                          {l.coveringDoctorName || t('admin.leaveManagement.unassignedCover')}
                        </span>
                      </div>
                      {renderCoverageChip(l)}
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <StatusBadge
                        status={l.status === 'APPROVED' ? 'ACTIVE' : l.status === 'REJECTED' ? 'REJECTED' : 'REASSIGNMENT_PENDING'}
                        label={l.status}
                      />
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {(l.status === 'PENDING' || l.coverageState === 'ACTION_REQUIRED') && (
                          <button
                            type="button"
                            onClick={() => handleOpenCoverModal(l)}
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
                            {l.status === 'PENDING'
                              ? t('admin.leaveManagement.approve')
                              : t('admin.leaveManagement.reassignCover')}
                          </button>
                        )}
                        {l.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => handleOpenReject(l)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 'var(--radius-button)',
                              border: '1px solid var(--status-critical-solid)',
                              backgroundColor: 'var(--surface)',
                              color: 'var(--status-critical-text)',
                              fontSize: '0.75rem',
                              fontWeight: '700',
                              cursor: 'pointer'
                            }}
                          >
                            {t('admin.leaveManagement.reject')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showCoverModal && selectedLeave && (
        <Modal
          isOpen={showCoverModal}
          onClose={() => setShowCoverModal(false)}
          title={t('admin.leaveManagement.assignCoverModalTitle')}
        >
          <form onSubmit={handleSubmitCoverOrApprove} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {t('admin.leaveManagement.selectACoveringSpecialistAvailable')} <strong>{selectedLeave.dates}</strong> ({selectedLeave.specialty})
            </p>

            {candidatesLoading ? (
              <div style={{ padding: '12px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                {t('admin.leaveManagement.loadingCandidates')}
              </div>
            ) : (
              <>
                <div style={{ padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem' }}>
                  <strong>{t('admin.leaveManagement.affectedCountLabel')}</strong> {candidatePayload?.affectedAppointmentsCount ?? selectedLeave.affectedBookingsCount}
                </div>

                {(candidatePayload?.affectedAppointmentsCount ?? selectedLeave.affectedBookingsCount) > 0 &&
                (!candidatePayload?.candidates || candidatePayload.candidates.length === 0) ? (
                  <div style={{ padding: '12px', borderRadius: '6px', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', color: '#991B1B', fontSize: '0.8125rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '700', marginBottom: '4px' }}>
                      <AlertTriangle size={15} /> {t('admin.leaveManagement.noEligibleCoverFound')}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '6px' }}>
                      {t('admin.leaveManagement.designatedReplacementDoctor')}
                    </label>
                    <select
                      value={selectedCoveringDoctorId}
                      onChange={(e) => setSelectedCoveringDoctorId(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF' }}
                    >
                      {(candidatePayload?.affectedAppointmentsCount ?? 0) === 0 && (
                        <option value="">{t('admin.leaveManagement.approveWithoutCover')}</option>
                      )}
                      {(candidatePayload?.candidates || []).map((c) => (
                        <option key={c._id} value={c._id}>
                          {`${c.name} (${c.specialty} - ${c.freeSlotsCount} ${t('admin.leaveManagement.freeSlotsBadge')})`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {candidatePayload?.excludedCandidates?.length > 0 && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                    <div style={{ fontWeight: '700', marginBottom: '4px' }}>{t('admin.leaveManagement.excludedSameSpecialty')}</div>
                    {candidatePayload.excludedCandidates.map((ex) => (
                      <div key={ex._id}>
                        {ex.name}: {ex.reason === 'LEAVE_OVERLAP' ? t('admin.leaveManagement.reasonOverlap') : `${t('admin.leaveManagement.reasonInsufficientSlots')} (${ex.freeSlotsCount}/${ex.neededSlotsCount})`}
                      </div>
                    ))}
                  </div>
                )}

                {coverErrorDetails && (
                  <div style={{ padding: '10px 12px', borderRadius: '6px', border: '1px solid #FCA5A5', backgroundColor: '#FEF2F2', color: '#991B1B', fontSize: '0.8rem' }}>
                    <div style={{ fontWeight: '700' }}>{coverErrorDetails.message}</div>
                    {coverErrorDetails.unmatched?.length > 0 && (
                      <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                        {coverErrorDetails.unmatched.map((u) => (
                          <li key={u._id}>{u.referenceNumber} ({u.date} {u.startTime})</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setShowCoverModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              >
                {t('admin.leaveManagement.cancel')}
              </button>
              <button
                type="submit"
                disabled={
                  submittingCover ||
                  candidatesLoading ||
                  ((candidatePayload?.affectedAppointmentsCount ?? selectedLeave.affectedBookingsCount) > 0 &&
                    !selectedCoveringDoctorId)
                }
                style={{
                  padding: '8px 20px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  fontWeight: '700',
                  cursor: 'pointer',
                  opacity:
                    submittingCover ||
                    candidatesLoading ||
                    ((candidatePayload?.affectedAppointmentsCount ?? selectedLeave.affectedBookingsCount) > 0 &&
                      !selectedCoveringDoctorId)
                      ? 0.55
                      : 1
                }}
              >
                {t('admin.leaveManagement.confirmReplacementCoverage')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showRejectModal && selectedLeave && (
        <Modal
          isOpen={showRejectModal}
          onClose={() => setShowRejectModal(false)}
          title={t('admin.leaveManagement.declineModalTitle')}
        >
          <form onSubmit={handleConfirmReject} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ margin: 0, fontSize: '0.875rem', color: '#B83245' }}>
              {t('admin.leaveManagement.pleaseProvideTheAdministrativeOr')}
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={t('admin.leaveManagement.eGCriticalPatientCaseload')}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '6px', border: '1px solid #FCA5A5' }}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              >
                {t('admin.leaveManagement.cancel')}
              </button>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#B83245', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              >
                {t('admin.leaveManagement.confirmRejection')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
