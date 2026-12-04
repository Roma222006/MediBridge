import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../services/api';
import {
  ClipboardCheck,
  Search,
  Filter,
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  FileText,
  Building2,
  Calendar,
  ExternalLink,
  RefreshCw,
  X,
  Send,
  Info
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/formatters';

export default function HospitalApprovalsView({ onToast }) {
  const { t } = useTranslation();
  const location = useLocation();
  const initialSearch = new URLSearchParams(location.search).get('search') || '';
  const [applications, setApplications] = useState([]);
  const [counts, setCounts] = useState({
    total: 0,
    pending: 0,
    underReview: 0,
    infoRequired: 0,
    approved: 0,
    rejected: 0
  });
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;
  const [totalCount, setTotalCount] = useState(0);

  // Review Application Modal
  const [selectedApp, setSelectedApp] = useState(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [decisionType, setDecisionType] = useState('APPROVE');
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionComments, setDecisionComments] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchApplications = async () => {
    try {
      setLoading(true);
      const params = {
        page: currentPage,
        limit: pageSize
      };
      if (selectedStatus !== 'ALL') params.status = selectedStatus;
      if (searchTerm.trim()) params.search = searchTerm.trim();

      const res = await api.get('/super-admin/approvals', { params });
      if (res.data?.success) {
        setApplications(res.data.data.applications || []);
        setCounts(res.data.data.counts || counts);
        setTotalCount(res.data.data.pagination?.total || 0);
      }
    } catch (err) {
      console.error('[Approvals] Error loading applications:', err);
      if (onToast) onToast(t('superAdmin.hospitalApprovals.failedToLoadHospitalApplications'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, [selectedStatus, currentPage]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setCurrentPage(1);
    fetchApplications();
  };

  const handleOpenReview = (app) => {
    setSelectedApp(app);
    setDecisionType('APPROVE');
    setDecisionReason('');
    setDecisionComments('');
    setShowReviewModal(true);
  };

  const handleSubmitDecision = async (e) => {
    e.preventDefault();
    if (decisionType === 'REJECT' && !decisionReason.trim()) {
      if (onToast) onToast(t('superAdmin.hospitalApprovals.aSpecificReasonIsRequired'));
      return;
    }
    if (decisionType === 'REQUEST_INFO' && !decisionComments.trim()) {
      if (onToast) onToast(t('superAdmin.hospitalApprovals.pleaseSpecifyWhatDocumentsOr'));
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `hosp-approval-${selectedApp._id}-${decisionType}-${Date.now()}`;
      const res = await api.post(
        `/super-admin/approvals/${selectedApp._id}/decision`,
        {
          decision: decisionType,
          reason: decisionReason.trim(),
          comments: decisionComments.trim()
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );

      if (res.data?.success) {
        if (onToast) onToast(res.data.message || 'Hospital application review decision submitted.');
        setShowReviewModal(false);
        fetchApplications();
      }
    } catch (err) {
      console.error('[Approval Decision] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to submit approval decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
          > {t('superAdmin.hospitalApprovals.hospitalApprovalsEmpanelment')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalApprovals.platformDocumentReviewApproval')} </p>
        </div>

        <button
          type="button"
          onClick={fetchApplications}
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
          <span>{t('superAdmin.hospitalApprovals.refreshQueue')}</span>
        </button>
      </div>

      {/* Approval Status Metric Pills (6 States) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: '12px'
        }}
      >
        <button
          type="button"
          onClick={() => { setSelectedStatus('ALL'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'ALL' ? '2px solid var(--color-primary, #B83D83)' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'ALL' ? '#FAF6F7' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.totalApplications')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', marginTop: '4px' }}>
            {counts.total}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setSelectedStatus('PENDING'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'PENDING' ? '2px solid #B77A32' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'PENDING' ? '#FEF3C7' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#B77A32', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.pendingReview')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#B77A32', marginTop: '4px' }}>
            {counts.pending}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setSelectedStatus('UNDER_REVIEW'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'UNDER_REVIEW' ? '2px solid #2563EB' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'UNDER_REVIEW' ? '#EFF6FF' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#1E40AF', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.underReviewStatus')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#1E40AF', marginTop: '4px' }}>
            {counts.underReview}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setSelectedStatus('ADDITIONAL_INFO_REQUIRED'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'ADDITIONAL_INFO_REQUIRED' ? '2px solid #D97706' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'ADDITIONAL_INFO_REQUIRED' ? '#FFFBEB' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#92400E', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.infoRequired')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#92400E', marginTop: '4px' }}>
            {counts.infoRequired}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setSelectedStatus('APPROVED'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'APPROVED' ? '2px solid #15803D' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'APPROVED' ? '#DCFCE7' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.approved')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#15803D', marginTop: '4px' }}>
            {counts.approved}
          </div>
        </button>

        <button
          type="button"
          onClick={() => { setSelectedStatus('REJECTED'); setCurrentPage(1); }}
          style={{
            padding: '14px',
            borderRadius: '8px',
            border: selectedStatus === 'REJECTED' ? '2px solid #B83245' : '1px solid var(--border, #E8E3E5)',
            backgroundColor: selectedStatus === 'REJECTED' ? '#FEE2E2' : '#FFFFFF',
            textAlign: 'left',
            cursor: 'pointer'
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#B83245', fontWeight: '700' }}>{t('superAdmin.hospitalApprovals.rejected')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: '#B83245', marginTop: '4px' }}>
            {counts.rejected}
          </div>
        </button>
      </div>

      {/* Application Table */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          border: '1px solid var(--border, #E8E3E5)',
          overflow: 'hidden'
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8125rem' }}>
            <thead>
              <tr style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border, #E8E3E5)' }}>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.applicationId')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.hospitalName')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.registration')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.location')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.submissionDate')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.documents')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalApprovals.status')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)', textAlign: 'right' }}>{t('superAdmin.hospitalApprovals.action')}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalApprovals.loadingPendingApplications')} </td>
                </tr>
              ) : applications.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalApprovals.noApplicationsFoundMatchingThe')} </td>
                </tr>
              ) : (
                applications.map((app) => (
                  <tr
                    key={app._id}
                    style={{
                      borderBottom: '1px solid var(--border, #E8E3E5)',
                      transition: 'background-color 0.1s ease'
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#FAF6F7')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <td style={{ padding: '14px 16px', fontWeight: '700', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalApprovals.app')}{app._id.toString().slice(-6).toUpperCase()}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{app.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{app.email}</div>
                    </td>
                    <td style={{ padding: '14px 16px', color: 'var(--text, #29252A)' }}>
                      {app.licenseNumber}
                    </td>
                    <td style={{ padding: '14px 16px', color: 'var(--text, #29252A)' }}>
                      {app.address?.city || 'Coimbatore'}, {app.address?.district || 'Tamil Nadu'}
                    </td>
                    <td style={{ padding: '14px 16px', color: 'var(--text-muted, #702B59)' }}>
                      {formatDate(app.createdAt)}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          color: 'var(--color-primary, #B83D83)'
                        }}
                      >
                        <FileText size={14} />
                        <span>{app.documents?.length || 0} {t('superAdmin.hospitalApprovals.submitted')}</span>
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '800',
                          backgroundColor:
                            app.approvalStatus === 'APPROVED'
                              ? '#DCFCE7'
                              : app.approvalStatus === 'REJECTED'
                              ? '#FEE2E2'
                              : app.approvalStatus === 'UNDER_REVIEW'
                              ? '#EFF6FF'
                              : '#FEF3C7',
                          color:
                            app.approvalStatus === 'APPROVED'
                              ? '#15803D'
                              : app.approvalStatus === 'REJECTED'
                              ? '#B83245'
                              : app.approvalStatus === 'UNDER_REVIEW'
                              ? '#1E40AF'
                              : '#B77A32'
                        }}
                      >
                        {app.approvalStatus === 'UNDER_REVIEW'
                          ? t('superAdmin.hospitalApprovals.underReviewStatus')
                          : app.approvalStatus === 'PENDING'
                            ? t('superAdmin.hospitalApprovals.pendingReview')
                            : app.approvalStatus === 'APPROVED'
                              ? t('superAdmin.hospitalApprovals.approved')
                              : app.approvalStatus === 'REJECTED'
                                ? t('superAdmin.hospitalApprovals.rejected')
                                : app.approvalStatus === 'ADDITIONAL_INFO_REQUIRED'
                                  ? t('superAdmin.hospitalApprovals.infoRequired')
                                  : t('superAdmin.hospitalApprovals.pending')}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenReview(app)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'var(--color-primary, #B83D83)',
                          color: '#FFFFFF',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      > {t('superAdmin.hospitalApprovals.reviewApplication')} </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =====================================================================
          APPLICATION REVIEW & DECISION MODAL (Scenario 1)
          ===================================================================== */}
      {showReviewModal && selectedApp && (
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
          <div
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '8px',
              maxWidth: '780px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '28px',
              position: 'relative'
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '16px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalApprovals.institutionalReview')} {selectedApp.name}
                </h2>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}> {t('superAdmin.hospitalApprovals.applicationIdApp')}{selectedApp._id.toString().slice(-6).toUpperCase()} {t('superAdmin.hospitalApprovals.submitted2')} {formatDate(selectedApp.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted, #702B59)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Application Details Summary */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', backgroundColor: '#FAF6F7', padding: '16px', borderRadius: '8px', marginBottom: '20px' }}>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', textTransform: 'uppercase' }}>{t('superAdmin.hospitalApprovals.facilityDetails')}</div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', marginTop: '4px' }}> {t('superAdmin.hospitalApprovals.type')} {selectedApp.type} {t('superAdmin.hospitalApprovals.license')} {selectedApp.licenseNumber}
                </div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}> {t('superAdmin.hospitalApprovals.address')} {selectedApp.address?.street}, {selectedApp.address?.city}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', textTransform: 'uppercase' }}>{t('superAdmin.hospitalApprovals.administratorInCharge')}</div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', marginTop: '4px' }}> {t('superAdmin.hospitalApprovals.email')} {selectedApp.adminUser?.email || selectedApp.email}
                </div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}> {t('superAdmin.hospitalApprovals.phone')} {selectedApp.adminUser?.phone || selectedApp.phone}
                </div>
              </div>
            </div>

            {/* Submitted Documents Inspection */}
            <div style={{ marginBottom: '24px' }}>
              <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalApprovals.submittedApplicationDocuments')}{selectedApp.documents?.length || 0})
              </h3>
              {(!selectedApp.documents || selectedApp.documents.length === 0) ? (
                <div style={{ padding: '16px', backgroundColor: '#FFFBEB', borderRadius: '8px', color: '#92400E', fontSize: '0.8125rem' }}> {t('superAdmin.hospitalApprovals.noUploadedApplicationFilesAttached')} </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {selectedApp.documents.map((doc, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '12px 16px',
                        borderRadius: '8px',
                        border: '1px solid var(--border, #E8E3E5)',
                        backgroundColor: '#FFFFFF'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <FileText size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
                        <div>
                          <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading, #702B59)' }}>
                            {doc.title}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>
                            {doc.docType} {t('superAdmin.hospitalApprovals.uploaded')} {formatDate(doc.uploadedAt)}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            backgroundColor: '#FAF6F7',
                            color: 'var(--color-heading, #702B59)',
                            border: '1px solid var(--border, #E8E3E5)'
                          }}
                        >
                          {t('superAdmin.hospitalApprovals.documentReceivedDemo')}
                        </span>
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            onToast?.(`${doc.title} (${t('superAdmin.hospitalApprovals.documentReceivedDemo')})`);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border, #E8E3E5)',
                            backgroundColor: '#FAF6F7',
                            color: 'var(--color-heading, #702B59)',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            textDecoration: 'none'
                          }}
                        >
                          <ExternalLink size={12} />
                          <span>{t('superAdmin.hospitalApprovals.inspect')}</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Decision Submission Form */}
            <form onSubmit={handleSubmitDecision} style={{ borderTop: '1px solid var(--border, #E8E3E5)', paddingTop: '20px' }}>
              <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalApprovals.applicationDecisionAction')} </h3>

              {/* Decision Radio Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '16px' }}>
                {[
                  { id: 'APPROVE', label: t('superAdmin.hospitalApprovals.approveEmpanelment'), color: '#15803D', bg: '#DCFCE7' },
                  { id: 'UNDER_REVIEW', label: t('superAdmin.hospitalApprovals.markUnderReview'), color: '#1E40AF', bg: '#EFF6FF' },
                  { id: 'REQUEST_INFO', label: t('superAdmin.hospitalApprovals.requestDocuments'), color: '#B77A32', bg: '#FEF3C7' },
                  { id: 'REJECT', label: t('superAdmin.hospitalApprovals.rejectApplication'), color: '#B83245', bg: '#FEE2E2' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDecisionType(opt.id)}
                    style={{
                      padding: '12px 8px',
                      borderRadius: '8px',
                      border: decisionType === opt.id ? `2px solid ${opt.color}` : '1px solid var(--border, #E8E3E5)',
                      backgroundColor: decisionType === opt.id ? opt.bg : '#FFFFFF',
                      color: decisionType === opt.id ? opt.color : 'var(--text, #29252A)',
                      fontSize: '0.75rem',
                      fontWeight: '800',
                      cursor: 'pointer',
                      textAlign: 'center'
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Dynamic Notes Field Based on Decision */}
              {decisionType === 'REJECT' && (
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', color: '#B83245', marginBottom: '6px' }}> {t('superAdmin.hospitalApprovals.mandatoryApplicationRejectionReason')} </label>
                  <textarea
                    rows={3}
                    value={decisionReason}
                    onChange={(e) => setDecisionReason(e.target.value)}
                    placeholder={t('superAdmin.hospitalApprovals.specifyWhyThisHospitalCannot')}
                    required
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #FCA5A5',
                      fontSize: '0.8125rem',
                      color: 'var(--text, #29252A)',
                      outline: 'none'
                    }}
                  />
                </div>
              )}

              {decisionType === 'REQUEST_INFO' && (
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', color: '#B77A32', marginBottom: '6px' }}> {t('superAdmin.hospitalApprovals.specificAdditionalDocumentsOrClarifications')} </label>
                  <textarea
                    rows={3}
                    value={decisionComments}
                    onChange={(e) => setDecisionComments(e.target.value)}
                    placeholder={t('superAdmin.hospitalApprovals.specifyRequiredVerificationDocuments')}
                    required
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #FDE68A',
                      fontSize: '0.8125rem',
                      color: 'var(--text, #29252A)',
                      outline: 'none'
                    }}
                  />
                </div>
              )}

              {decisionType === 'APPROVE' && (
                <div style={{ padding: '12px 16px', borderRadius: '8px', backgroundColor: '#DCFCE7', border: '1px solid #86EFAC', marginBottom: '16px', color: '#15803D', fontSize: '0.8125rem' }}>
                  <strong>{t('superAdmin.hospitalApprovals.empanelmentActivation')}</strong> {t('superAdmin.hospitalApprovals.approvingThisHospitalWillGrant')} </div>
              )}

              {/* Submit Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #E8E3E5)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text, #29252A)',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                > {t('superAdmin.hospitalApprovals.cancel')} </button>

                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '8px 20px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor:
                      decisionType === 'APPROVE'
                        ? '#15803D'
                        : decisionType === 'REJECT'
                        ? '#B83245'
                        : 'var(--color-primary, #B83D83)',
                    color: '#FFFFFF',
                    fontSize: '0.8125rem',
                    fontWeight: '800',
                    cursor: submitting ? 'not-allowed' : 'pointer'
                  }}
                >
                  {submitting ? t('superAdmin.hospitalApprovals.submitting') : `Submit ${decisionType} Decision`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
