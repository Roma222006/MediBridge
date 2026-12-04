import React, { useState, useEffect } from 'react';
import {
  Clock,
  FileText,
  Search,
  Check,
  Download,
  RefreshCw
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { translateTerm } from '../../i18n/terms';
import { formatDate } from '../../utils/formatters';

function normalizeVerificationBucket(doc) {
  if (doc.verificationStatus === 'VERIFIED') return 'Verified';
  if (doc.verificationStatus === 'REJECTED') return 'Rejected';
  if (doc.verificationStatus === 'ADDITIONAL_INFO_REQUIRED') return 'Info Requested';
  if (doc.verificationStatus === 'DEMO_NOT_VERIFIED') return 'Demo, not verified';
  if (doc.reviewStage === 'PLATFORM_STAGE' || doc.verificationStatus === 'UNDER_REVIEW') {
    return 'Stage 2 Pending';
  }
  return 'Stage 1 Pending';
}

function computeStepIndex(doc) {
  if (doc.verificationStatus === 'VERIFIED' || doc.reviewStage === 'COMPLETED') return 4;
  if (doc.reviewStage === 'PLATFORM_STAGE' || doc.employmentConfirmedAt || doc.verificationStatus === 'UNDER_REVIEW') {
    return 3;
  }
  if (doc.verificationStatus === 'SUBMITTED') return 2;
  return 1;
}

export default function DoctorVerificationView({ onToast, onDoctorUpdated }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';

  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(isSuperAdmin ? 'Stage 2 Pending' : 'All');

  const [selectedDoc, setSelectedDoc] = useState(null);
  const [selectedDocFiles, setSelectedDocFiles] = useState([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [actionReason, setActionReason] = useState('');
  const [lookupSource, setLookupSource] = useState('');
  const [lookupOutcome, setLookupOutcome] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDoctors = async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/doctors');
      if (res.data?.success) {
        const mapped = (res.data.data || []).map((doc) => ({
          id: doc._id,
          _id: doc._id,
          doctorName: doc.name,
          hospitalName: doc.hospitalId?.name || '—',
          specialty: doc.specialty,
          department: doc.department || doc.specialty,
          opdRoom: doc.opdRoom || '',
          regNumber: doc.regNumber || '—',
          medicalCouncil: doc.councilName || 'State Medical Council',
          qualification: doc.qualifications || '—',
          experienceYears: doc.experienceYears || 0,
          verificationStatus: doc.verificationStatus,
          reviewStage: doc.reviewStage || 'NONE',
          employmentConfirmedAt: doc.employmentConfirmedAt || null,
          registrationCheckedAt: doc.registrationCheckedAt || doc.verifiedAt || null,
          employmentStatusLabel: doc.employmentStatusLabel || '',
          registrationStatusLabel: doc.registrationStatusLabel || '',
          verificationBadgeText: doc.verificationBadgeText || 'Demo, not verified',
          status: normalizeVerificationBucket(doc),
          currentStep: computeStepIndex(doc),
          submissionDate: doc.updatedAt ? formatDate(doc.updatedAt) : '—',
          adminNotes:
            doc.verificationHistory?.length > 0
              ? doc.verificationHistory[doc.verificationHistory.length - 1]?.comments || ''
              : ''
        }));
        setDoctors(mapped);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Unable to load doctor verification queue.'
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDoctors();
  }, [user?._id]);

  const filteredQueue = doctors.filter((item) => {
    const matchesSearch =
      !searchQuery ||
      item.doctorName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.specialty.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.regNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.hospitalName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'All' || item.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const handleOpenReview = async (doc) => {
    setSelectedDoc(doc);
    setSelectedDocFiles([]);
    setLookupSource(`${doc.medicalCouncil} Register`);
    setLookupOutcome('');
    setShowReviewModal(true);
    setLoadingFiles(true);
    try {
      const res = await api.get(`/admin/doctors/${doc.id}/documents`);
      if (res.data?.success) {
        setSelectedDocFiles(res.data.data || []);
      }
    } catch {
      setSelectedDocFiles([]);
    } finally {
      setLoadingFiles(false);
    }
  };

  const handleDownloadFile = async (docId, fileId) => {
    try {
      const res = await api.get(`/admin/doctors/${docId}/documents/${fileId}/download-url`);
      const dlUrl = res.data?.data?.downloadUrl;
      if (dlUrl) {
        const baseOrigin = (api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
        window.open(`${baseOrigin}${dlUrl}`, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Unable to download credential document.'
        });
      }
    }
  };

  const handleConfirmHospitalStage = async (docId) => {
    setSubmitting(true);
    try {
      const res = await api.post(`/admin/doctors/${docId}/verify-hospital`, {
        comments: 'Hospital employment and department confirmed by hospital administration.'
      });
      await loadDoctors();
      if (onDoctorUpdated && selectedDoc) {
        onDoctorUpdated(selectedDoc.doctorName, 'Pending');
      }
      setShowReviewModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: res.data?.message || `Employment confirmed for ${selectedDoc?.doctorName}.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to confirm hospital employment.'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPlatformStage = async (docId) => {
    setSubmitting(true);
    try {
      const res = await api.post(`/admin/doctors/${docId}/verify-platform`, {
        comments: lookupOutcome || 'Medical Council registration checked by platform super-admin.',
        lookupSource: lookupSource || undefined,
        lookupOutcome: lookupOutcome || undefined
      });
      await loadDoctors();
      if (onDoctorUpdated && selectedDoc) {
        onDoctorUpdated(selectedDoc.doctorName, 'Verified');
      }
      setShowReviewModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: res.data?.message || `Registration checked for ${selectedDoc?.doctorName}.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to complete platform registration check.'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestInfoSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDoc) return;
    setSubmitting(true);
    try {
      await api.post(`/admin/doctors/${selectedDoc.id}/request-info`, {
        comments: actionReason
      });
      await loadDoctors();
      setShowInfoModal(false);
      setShowReviewModal(false);
      setActionReason('');
      if (onToast) {
        onToast({
          type: 'success',
          text: `Additional information requested from ${selectedDoc.doctorName}.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to request information.'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDoc) return;
    setSubmitting(true);
    try {
      await api.post(`/admin/doctors/${selectedDoc.id}/reject`, {
        comments: actionReason
      });
      await loadDoctors();
      if (onDoctorUpdated) {
        onDoctorUpdated(selectedDoc.doctorName, 'Rejected');
      }
      setShowRejectModal(false);
      setShowReviewModal(false);
      setActionReason('');
      if (onToast) {
        onToast({
          type: 'error',
          text: `Credential application for ${selectedDoc.doctorName} was rejected.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to reject verification.'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const pendingActionCount = isSuperAdmin
    ? doctors.filter((d) => d.status === 'Stage 2 Pending').length
    : doctors.filter((d) => ['Stage 1 Pending', 'Stage 2 Pending', 'Info Requested'].includes(d.status)).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }} data-testid="doctor-verification-queue">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {isSuperAdmin ? t('superAdmin.doctorVerification.queueTitle') : t('admin.doctorVerification.doctorCredentialsVerificationHub')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {isSuperAdmin ? t('superAdmin.doctorVerification.queueSubtitle') : t('admin.doctorVerification.reviewStateMedicalCouncilRegistrations')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: '6px',
              backgroundColor: '#FEF3C7',
              color: '#B77A32',
              fontSize: '0.8125rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Clock size={14} /> {pendingActionCount} {t('admin.doctorVerification.pendingReview')}
          </span>
          <button
            type="button"
            onClick={loadDoctors}
            disabled={loading}
            className="btn btn-sm btn-outline"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={14} />
            <span>{t('superAdmin.superAdminDashboard.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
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
            placeholder={t('admin.doctorVerification.searchByDoctorNameSpecialty')}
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
          data-testid="verification-status-filter"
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
          <option value="All">{t('admin.doctorVerification.allVerificationStatuses')}</option>
          <option value="Stage 1 Pending">{t('admin.doctorVerification.stage1PendingOption')}</option>
          <option value="Stage 2 Pending">{t('admin.doctorVerification.stage2PendingOption')}</option>
          <option value="Info Requested">{t('admin.doctorVerification.infoRequested')}</option>
          <option value="Verified">{t('admin.doctorVerification.verified')}</option>
          <option value="Demo, not verified">{t('common.status.DEMO_NOT_VERIFIED')}</option>
          <option value="Rejected">{t('admin.doctorVerification.rejected')}</option>
        </select>
      </div>

      {/* Verification Queue Table */}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.doctorSpecialty')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.medicalCouncilReg')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.qualifications')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.verificationStage')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.status')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorVerification.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredQueue.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                    {loading ? t('common.actions.loading') : t('common.actions.noRecordsFound')}
                  </td>
                </tr>
              ) : (
                filteredQueue.map((item) => (
                  <tr key={item.id} data-testid={`verification-row-${item.id}`} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                        {item.doctorName}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {translateTerm(item.specialty)} {'•'} {item.hospitalName}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontSize: '0.8125rem', fontWeight: '600', fontFamily: 'monospace', color: 'var(--color-heading)' }}>
                        {item.regNumber}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {item.medicalCouncil}
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.8125rem', color: 'var(--text)' }}>
                      {item.qualification}
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                        {item.employmentStatusLabel}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {item.registrationStatusLabel}
                      </div>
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
                          backgroundColor:
                            item.status === 'Verified'
                              ? '#DCFCE7'
                              : item.status === 'Stage 2 Pending' || item.status === 'Stage 1 Pending'
                                ? '#FEF3C7'
                                : item.status === 'Info Requested'
                                  ? '#E0E7FF'
                                  : item.status === 'Demo, not verified'
                                    ? '#F3F4F6'
                                    : '#FEE2E2',
                          color:
                            item.status === 'Verified'
                              ? '#15803D'
                              : item.status === 'Stage 2 Pending' || item.status === 'Stage 1 Pending'
                                ? '#B77A32'
                                : item.status === 'Info Requested'
                                  ? '#4338CA'
                                  : item.status === 'Demo, not verified'
                                    ? 'var(--text)'
                                    : '#B83245'
                        }}
                      >
                        {item.status === 'Verified' ? <Check size={12} strokeWidth={2.5} /> : '●'} {item.verificationBadgeText}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <button
                        type="button"
                        className="btn-action-view"
                        data-testid={`review-doctor-${item.id}`}
                        onClick={() => handleOpenReview(item)}
                      > {t('admin.doctorVerification.review')} </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Modal with Two-Stage Status & Real Uploaded Documents */}
      {showReviewModal && selectedDoc && (
        <Modal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          title={`Doctor Credential Review: ${selectedDoc.doctorName}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Doctor Info Card */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', padding: '16px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>{t('admin.doctorVerification.doctorDepartment')}</span>
                <span style={{ fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>{selectedDoc.doctorName}</span>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text)' }}>{selectedDoc.specialty} ({selectedDoc.hospitalName})</div>
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>{t('admin.doctorVerification.councilRegistration')}</span>
                <span style={{ fontSize: '0.875rem', fontWeight: '700', fontFamily: 'monospace', color: 'var(--color-heading)' }}>{selectedDoc.regNumber}</span>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{selectedDoc.medicalCouncil}</div>
              </div>
            </div>

            {/* Two-Stage Verification Details */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div style={{ padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('doctor.portal.stage1EmploymentLabel')}</div>
                <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', marginTop: '4px' }}>
                  {selectedDoc.employmentStatusLabel}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t('doctor.portal.stage2RegistrationLabel')}</div>
                <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', marginTop: '4px' }}>
                  {selectedDoc.registrationStatusLabel}
                </div>
              </div>
            </div>

            {/* Uploaded Documents List (Live from MongoDB) */}
            <div>
              <h4 style={{ margin: '0 0 10px 0', fontSize: '0.875rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.doctorVerification.uploadedCredentialDocumentsIntegrityChecks')} </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {loadingFiles ? (
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('common.actions.loading')}</p>
                ) : selectedDocFiles.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('common.actions.noRecordsFound')}</p>
                ) : (
                  selectedDocFiles.map((file) => (
                    <div
                      key={file.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        backgroundColor: '#FFFFFF',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                        gap: '10px'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FileText size={16} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                          <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', wordBreak: 'break-word' }}>
                            {file.fileName}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace', marginTop: '2px' }}>
                          {t('admin.doctorVerification.sha256')} {file.sha256}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadFile(selectedDoc.id, file.id)}
                        className="btn btn-sm btn-outline"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', flexShrink: 0 }}
                      >
                        <Download size={12} />
                        <span>{t('doctor.portal.download')}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {isSuperAdmin && selectedDoc.status !== 'Verified' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', marginBottom: '4px' }}>
                    {t('superAdmin.doctorVerification.lookupSourceLabel')}
                  </label>
                  <input
                    type="text"
                    value={lookupSource}
                    onChange={(e) => setLookupSource(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', marginBottom: '4px' }}>
                    {t('superAdmin.doctorVerification.lookupOutcomeLabel')}
                  </label>
                  <input
                    type="text"
                    value={lookupOutcome}
                    onChange={(e) => setLookupOutcome(e.target.value)}
                    placeholder={`Registration checked under ${selectedDoc.regNumber}`}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                  />
                </div>
              </div>
            )}

            {selectedDoc.adminNotes && (
              <div style={{ padding: '12px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.8125rem' }}>
                <strong>{t('admin.doctorVerification.internalVerificationNote')}</strong> {selectedDoc.adminNotes}
              </div>
            )}

            {/* Role-Scoped Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowRejectModal(true)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: '1px solid #FCA5A5',
                  backgroundColor: '#FFFFFF',
                  color: '#B83245',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              > {t('admin.doctorVerification.rejectApplication')} </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowInfoModal(true)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  backgroundColor: '#FFFFFF',
                  color: 'var(--color-heading)',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              > {t('admin.doctorVerification.requestAdditionalInfo')} </button>

              {!isSuperAdmin && (
                <button
                  type="button"
                  disabled={submitting || selectedDoc.reviewStage === 'PLATFORM_STAGE' || selectedDoc.status === 'Verified'}
                  data-testid="confirm-employment-btn"
                  onClick={() => handleConfirmHospitalStage(selectedDoc.id)}
                  style={{
                    padding: '8px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: (selectedDoc.reviewStage === 'PLATFORM_STAGE' || selectedDoc.status === 'Verified') ? '#9CA3AF' : 'var(--color-primary)',
                    color: '#FFFFFF',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    cursor: (selectedDoc.reviewStage === 'PLATFORM_STAGE' || selectedDoc.status === 'Verified') ? 'not-allowed' : 'pointer'
                  }}
                >
                  {selectedDoc.reviewStage === 'PLATFORM_STAGE'
                    ? t('admin.doctorVerification.employmentAlreadyConfirmed')
                    : t('admin.doctorVerification.confirmEmploymentAction')}
                </button>
              )}

              {isSuperAdmin && (
                <button
                  type="button"
                  disabled={submitting || selectedDoc.status === 'Verified'}
                  data-testid="confirm-registration-btn"
                  onClick={() => handleConfirmPlatformStage(selectedDoc.id)}
                  style={{
                    padding: '8px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: selectedDoc.status === 'Verified' ? '#9CA3AF' : 'var(--color-primary)',
                    color: '#FFFFFF',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    cursor: selectedDoc.status === 'Verified' ? 'not-allowed' : 'pointer'
                  }}
                >
                  {selectedDoc.status === 'Verified'
                    ? t('superAdmin.doctorVerification.registrationAlreadyChecked')
                    : t('superAdmin.doctorVerification.markRegistrationCheckedBtn')}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Request Info Modal */}
      {showInfoModal && selectedDoc && (
        <Modal
          isOpen={showInfoModal}
          onClose={() => setShowInfoModal(false)}
          title={`Request Clarification from ${selectedDoc.doctorName}`}
        >
          <form onSubmit={handleRequestInfoSubmit}>
            <p style={{ margin: '0 0 12px 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.doctorVerification.specifyTheClarificationOrMissing')} </p>
            <textarea
              rows={4}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={t('admin.doctorVerification.eGPleaseProvideAn')}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)',
                fontSize: '0.875rem',
                marginBottom: '16px'
              }}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowInfoModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.doctorVerification.cancel')} </button>
              <button
                type="submit"
                disabled={submitting}
                style={{ padding: '8px 20px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.doctorVerification.sendRequestToDoctor')} </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Reject Modal */}
      {showRejectModal && selectedDoc && (
        <Modal
          isOpen={showRejectModal}
          onClose={() => setShowRejectModal(false)}
          title={`Reject Verification: ${selectedDoc.doctorName}`}
        >
          <form onSubmit={handleRejectSubmit}>
            <p style={{ margin: '0 0 12px 0', fontSize: '0.875rem', color: '#B83245' }}> {t('admin.doctorVerification.areYouSureYouWant')} </p>
            <textarea
              rows={4}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={t('admin.doctorVerification.eGExpiredCouncilRegistration')}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid #FCA5A5',
                fontSize: '0.875rem',
                marginBottom: '16px'
              }}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.doctorVerification.cancel')} </button>
              <button
                type="submit"
                disabled={submitting}
                style={{ padding: '8px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#B83245', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.doctorVerification.confirmRejection')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
