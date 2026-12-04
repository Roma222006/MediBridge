import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import {
  Building2,
  Search,
  Filter,
  Eye,
  AlertTriangle,
  CheckCircle,
  XCircle,
  FileText,
  Stethoscope,
  Bed,
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  Edit,
  Clock,
  ExternalLink,
  RefreshCw,
  X
} from 'lucide-react';
import Modal from '../ui/Modal';
import { formatEnumLabel } from '../../utils/superAdminLabels';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/formatters';

export default function HospitalManagementView({ onToast }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState('');
  const [filterApproval, setFilterApproval] = useState('ALL');
  const [filterAccount, setFilterAccount] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Selected Hospital Details Modal
  const [selectedHospital, setSelectedHospital] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Status Action Modal (Suspend / Reactivate)
  const [statusTargetHospital, setStatusTargetHospital] = useState(null);
  const [targetStatus, setTargetStatus] = useState('SUSPENDED');
  const [statusReason, setStatusReason] = useState('');
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [actionSubmitting, setActionSubmitting] = useState(false);

  // Edit Profile Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({
    phone: '',
    emergencyPhone: '',
    email: '',
    website: '',
    operatingHours: '',
    reason: ''
  });

  const makeIdempotencyKey = (prefix) =>
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const formatApprovalStatus = (approvalStatus) => {
    switch (approvalStatus) {
      case 'APPROVED':
        return t('superAdmin.hospitalManagement.approved');
      case 'PENDING':
        return t('superAdmin.hospitalManagement.pendingReview');
      case 'UNDER_REVIEW':
        return t('superAdmin.hospitalManagement.underReview');
      case 'ADDITIONAL_INFO_REQUIRED':
        return t('superAdmin.hospitalManagement.infoRequired');
      case 'REJECTED':
        return t('superAdmin.hospitalManagement.rejected');
      default:
        return t('superAdmin.hospitalManagement.pendingReview');
    }
  };

  const formatAccountStatus = (hosp) => {
    if (hosp.approvalStatus !== 'APPROVED') {
      return t('superAdmin.hospitalManagement.notLive');
    }
    if (hosp.accountStatus === 'ACTIVE') return t('superAdmin.hospitalManagement.active');
    if (hosp.accountStatus === 'SUSPENDED') return t('superAdmin.hospitalManagement.suspended');
    return t('superAdmin.hospitalManagement.notLive');
  };

  const fetchHospitals = async () => {
    try {
      setLoading(true);
      const params = {
        page: currentPage,
        limit: pageSize
      };
      if (searchTerm.trim()) params.search = searchTerm.trim();
      if (filterApproval !== 'ALL') params.approvalStatus = filterApproval;
      if (filterAccount !== 'ALL') params.accountStatus = filterAccount;
      if (filterType !== 'ALL') params.type = filterType;

      const res = await api.get('/super-admin/hospitals', { params });
      if (res.data?.success) {
        setHospitals(res.data.data.hospitals || []);
        setTotalCount(res.data.data.pagination?.total || 0);
      }
    } catch (err) {
      console.error('[Hospitals] Error loading hospitals:', err);
      if (onToast) onToast(t('superAdmin.hospitalManagement.failedToLoadHospitalsList'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHospitals();
  }, [currentPage, filterApproval, filterAccount, filterType]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setCurrentPage(1);
    fetchHospitals();
  };

  const handleOpenDetail = async (hospital) => {
    setSelectedHospital(hospital);
    setShowDetailModal(true);
    setLoadingDetail(true);
    try {
      const res = await api.get(`/super-admin/hospitals/${hospital._id}`);
      if (res.data?.success) {
        setDetailData(res.data.data);
      }
    } catch (err) {
      console.error('[Hospital Detail] Error loading details:', err);
      if (onToast) onToast(t('superAdmin.hospitalManagement.failedToLoadDetailedHospital'));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleOpenStatusModal = (hospital, newStatus) => {
    setStatusTargetHospital(hospital);
    setTargetStatus(newStatus);
    setStatusReason('');
    setShowStatusModal(true);
  };

  const handleConfirmStatusChange = async (e) => {
    e.preventDefault();
    if (targetStatus === 'SUSPENDED' && !statusReason.trim()) {
      if (onToast) onToast(t('superAdmin.hospitalManagement.aFormalJustificationReasonIs'));
      return;
    }

    setActionSubmitting(true);
    try {
      const res = await api.patch(
        `/super-admin/hospitals/${statusTargetHospital._id}/status`,
        {
          status: targetStatus,
          reason: statusReason.trim()
        },
        { headers: { 'Idempotency-Key': makeIdempotencyKey('hosp-status') } }
      );

      if (res.data?.success) {
        if (onToast) onToast(res.data.message || `Hospital status updated to ${targetStatus}`);
        setShowStatusModal(false);
        fetchHospitals();
        if (showDetailModal && selectedHospital?._id === statusTargetHospital._id) {
          handleOpenDetail(statusTargetHospital);
        }
      }
    } catch (err) {
      console.error('[Hospital Status] Error updating status:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to update hospital status.');
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleOpenEdit = (hospital) => {
    setSelectedHospital(hospital);
    setEditForm({
      phone: hospital.phone || '',
      emergencyPhone: hospital.emergencyPhone || '',
      email: hospital.email || '',
      website: hospital.website || '',
      operatingHours: hospital.operatingHours || '24/7 Emergency & OPD (08:00 - 20:00)',
      reason: ''
    });
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editForm.reason || !editForm.reason.trim()) {
      if (onToast) onToast(t('superAdmin.hospitalManagement.contactEditReasonRequired'));
      return;
    }
    setActionSubmitting(true);
    try {
      const res = await api.put(
        `/super-admin/hospitals/${selectedHospital._id}`,
        {
          phone: editForm.phone,
          emergencyPhone: editForm.emergencyPhone,
          email: editForm.email,
          website: editForm.website,
          operatingHours: editForm.operatingHours,
          reason: editForm.reason.trim()
        },
        { headers: { 'Idempotency-Key': makeIdempotencyKey('hosp-edit') } }
      );
      if (res.data?.success) {
        if (onToast) onToast(t('superAdmin.hospitalManagement.hospitalProfileUpdatedSuccessfully'));
        setShowEditModal(false);
        fetchHospitals();
      }
    } catch (err) {
      console.error('[Edit Hospital] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to update hospital profile.');
    } finally {
      setActionSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Page Title & Search Header */}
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
          > {t('superAdmin.hospitalManagement.hospitalManagement')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalManagement.centralInstitutionalDirectoryOperationalBed')} </p>
        </div>

        <button
          type="button"
          onClick={fetchHospitals}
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
          <span>{t('superAdmin.hospitalManagement.refreshDirectory')}</span>
        </button>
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
        {/* Search Input */}
        <form onSubmit={handleSearchSubmit} style={{ flex: '1 1 280px', position: 'relative' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted, #702B59)'
            }}
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('superAdmin.hospitalManagement.searchByHospitalNameLicense')}
            style={{
              width: '100%',
              height: '38px',
              padding: '0 12px 0 38px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              fontSize: '0.8125rem',
              color: 'var(--text, #29252A)',
              outline: 'none'
            }}
          />
        </form>

        {/* Approval Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.approval')}</span>
          <select
            value={filterApproval}
            onChange={(e) => {
              setFilterApproval(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              height: '38px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              fontSize: '0.8125rem',
              color: 'var(--text, #29252A)',
              outline: 'none',
              backgroundColor: '#FFFFFF'
            }}
          >
            <option value="ALL">{t('superAdmin.hospitalManagement.allApprovals')}</option>
            <option value="APPROVED">{t('superAdmin.hospitalManagement.approved')}</option>
            <option value="PENDING">{t('superAdmin.hospitalManagement.pendingReview')}</option>
            <option value="UNDER_REVIEW">{t('superAdmin.hospitalManagement.underReview')}</option>
            <option value="ADDITIONAL_INFO_REQUIRED">{t('superAdmin.hospitalManagement.infoRequired')}</option>
            <option value="REJECTED">{t('superAdmin.hospitalManagement.rejected')}</option>
          </select>
        </div>

        {/* Account Status Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.status')}</span>
          <select
            value={filterAccount}
            onChange={(e) => {
              setFilterAccount(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              height: '38px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              fontSize: '0.8125rem',
              color: 'var(--text, #29252A)',
              outline: 'none',
              backgroundColor: '#FFFFFF'
            }}
          >
            <option value="ALL">{t('superAdmin.hospitalManagement.allAccountStatus')}</option>
            <option value="ACTIVE">{t('superAdmin.hospitalManagement.active')}</option>
            <option value="SUSPENDED">{t('superAdmin.hospitalManagement.suspended')}</option>
            <option value="INACTIVE">{t('superAdmin.hospitalManagement.inactive')}</option>
          </select>
        </div>

        {/* Facility Type Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.type')}</span>
          <select
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              height: '38px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              fontSize: '0.8125rem',
              color: 'var(--text, #29252A)',
              outline: 'none',
              backgroundColor: '#FFFFFF'
            }}
          >
            <option value="ALL">{t('superAdmin.hospitalManagement.allTypes')}</option>
            <option value="tertiary">{t('superAdmin.hospitalManagement.tertiaryCenter')}</option>
            <option value="district_hq">{t('superAdmin.hospitalManagement.districtHeadquarters')}</option>
            <option value="private">{t('superAdmin.hospitalManagement.privateFacility')}</option>
            <option value="phc">{t('superAdmin.hospitalManagement.primaryHealthCenter')}</option>
          </select>
        </div>
      </div>

      {/* Hospitals Directory Table */}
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
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.hospitalNameId')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.facilityType')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.location')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.bedCapacity')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.approval2')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.hospitalManagement.status2')}</th>
                <th style={{ padding: '14px 16px', fontWeight: '800', color: 'var(--color-heading, #702B59)', textAlign: 'right' }}>{t('superAdmin.hospitalManagement.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalManagement.loadingHospitalDirectory')} </td>
                </tr>
              ) : hospitals.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalManagement.noHospitalsFoundMatchingYour')} </td>
                </tr>
              ) : (
                hospitals.map((hosp) => (
                  <tr
                    key={hosp._id}
                    style={{
                      borderBottom: '1px solid var(--border, #E8E3E5)',
                      transition: 'background-color 0.1s ease'
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#FAF6F7')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    {/* Name & ID */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                        {hosp.name}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>
                        {t('superAdmin.hospitalManagement.licensePrefix', { defaultValue: 'Lic:' })} {hosp.licenseNumber} {t('superAdmin.hospitalManagement.id')} {hosp._id.toString().slice(-6)}
                      </div>
                    </td>

                    {/* Facility Type */}
                    <td style={{ padding: '14px 16px', textTransform: 'capitalize' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          backgroundColor: '#F8DDE3',
                          color: '#702B59',
                          fontSize: '0.75rem',
                          fontWeight: '700'
                        }}
                      >
                        {hosp.type ? hosp.type.replace('_', ' ') : t('superAdmin.hospitalManagement.general')}
                      </span>
                    </td>

                    {/* Location */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ color: 'var(--text, #29252A)' }}>
                        {hosp.address?.city || 'Coimbatore'}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>
                        {hosp.address?.district || 'Tamil Nadu'}
                      </div>
                    </td>

                    {/* Bed Capacity (only shown for approved facilities) */}
                    <td style={{ padding: '14px 16px' }}>
                      {hosp.approvalStatus === 'APPROVED' ? (
                        <>
                          <div style={{ fontWeight: '700', color: '#15803D' }}>
                            {hosp.bedCapacity?.general?.available || 0} / {hosp.bedCapacity?.general?.total || 0} {t('superAdmin.hospitalManagement.gen')}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#B83245' }}>
                            {hosp.bedCapacity?.icu?.available || 0} / {hosp.bedCapacity?.icu?.total || 0} {t('superAdmin.hospitalManagement.icu')}
                          </div>
                        </>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', fontWeight: '600' }}>
                          {t('superAdmin.hospitalManagement.notLive')}
                        </span>
                      )}
                    </td>

                    {/* Approval Status */}
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '800',
                          backgroundColor:
                            hosp.approvalStatus === 'APPROVED'
                              ? '#DCFCE7'
                              : hosp.approvalStatus === 'REJECTED'
                              ? '#FEE2E2'
                              : '#FEF3C7',
                          color:
                            hosp.approvalStatus === 'APPROVED'
                              ? '#15803D'
                              : hosp.approvalStatus === 'REJECTED'
                              ? '#B83245'
                              : '#B77A32'
                        }}
                      >
                        {formatApprovalStatus(hosp.approvalStatus)}
                      </span>
                    </td>

                    {/* Account Status */}
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '800',
                          backgroundColor:
                            hosp.approvalStatus !== 'APPROVED'
                              ? '#F3F4F6'
                              : hosp.accountStatus === 'ACTIVE'
                              ? '#DCFCE7'
                              : hosp.accountStatus === 'SUSPENDED'
                              ? '#FEE2E2'
                              : '#F3F4F6',
                          color:
                            hosp.approvalStatus !== 'APPROVED'
                              ? '#4B5563'
                              : hosp.accountStatus === 'ACTIVE'
                              ? '#15803D'
                              : hosp.accountStatus === 'SUSPENDED'
                              ? '#B83245'
                              : '#4B5563'
                        }}
                      >
                        {formatAccountStatus(hosp)}
                      </span>
                    </td>

                    {/* State-Based Actions */}
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(hosp)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid var(--border, #E8E3E5)',
                            backgroundColor: '#FFFFFF',
                            color: 'var(--color-heading, #702B59)',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        > {t('superAdmin.hospitalManagement.view')} </button>

                        {hosp.approvalStatus === 'APPROVED' && hosp.accountStatus === 'ACTIVE' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(hosp)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid var(--border, #E8E3E5)',
                                backgroundColor: '#FFFFFF',
                                color: 'var(--color-primary, #B83D83)',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            > {t('superAdmin.hospitalManagement.edit')} </button>

                            <button
                              type="button"
                              onClick={() => handleOpenStatusModal(hosp, 'SUSPENDED')}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                border: '1px solid #FCA5A5',
                                backgroundColor: '#FEE2E2',
                                color: '#B83245',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            > {t('superAdmin.hospitalManagement.suspend')} </button>
                          </>
                        )}

                        {hosp.approvalStatus === 'APPROVED' && hosp.accountStatus === 'SUSPENDED' && (
                          <button
                            type="button"
                            onClick={() => handleOpenStatusModal(hosp, 'ACTIVE')}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: '1px solid #86EFAC',
                              backgroundColor: '#DCFCE7',
                              color: '#15803D',
                              fontSize: '0.75rem',
                              fontWeight: '700',
                              cursor: 'pointer'
                            }}
                          > {t('superAdmin.hospitalManagement.reactivate')} </button>
                        )}

                        {['PENDING', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'].includes(hosp.approvalStatus) && (
                          <button
                            type="button"
                            onClick={() => navigate(`/admin-console?tab=approvals&search=${encodeURIComponent(hosp.name || '')}`)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              backgroundColor: 'var(--color-primary, #B83D83)',
                              color: '#FFFFFF',
                              fontSize: '0.75rem',
                              fontWeight: '700',
                              cursor: 'pointer'
                            }}
                          > {t('superAdmin.hospitalManagement.reviewApplication')} </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 18px',
            backgroundColor: '#FAF6F7',
            borderTop: '1px solid var(--border, #E8E3E5)',
            fontSize: '0.75rem',
            color: 'var(--text-muted, #702B59)'
          }}
        >
          <span>{t('superAdmin.hospitalManagement.showing')} {hospitals.length} {t('superAdmin.hospitalManagement.of')} {totalCount} {t('superAdmin.hospitalManagement.registeredHospitals')}</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border, #E8E3E5)',
                backgroundColor: '#FFFFFF',
                cursor: currentPage <= 1 ? 'not-allowed' : 'pointer'
              }}
            > {t('superAdmin.hospitalManagement.previous')} </button>
            <span style={{ display: 'inline-flex', alignItems: 'center', fontWeight: '700' }}>{t('superAdmin.hospitalManagement.page')} {currentPage}</span>
            <button
              type="button"
              disabled={currentPage * pageSize >= totalCount}
              onClick={() => setCurrentPage((p) => p + 1)}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border, #E8E3E5)',
                backgroundColor: '#FFFFFF',
                cursor: currentPage * pageSize >= totalCount ? 'not-allowed' : 'pointer'
              }}
            > {t('superAdmin.hospitalManagement.next')} </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          MODAL 1: HOSPITAL DETAIL INSPECTION MODAL
          ===================================================================== */}
      {showDetailModal && selectedHospital && (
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
              maxWidth: '820px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '28px',
              position: 'relative'
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                    {selectedHospital.name}
                  </h2>
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: '800',
                      backgroundColor: selectedHospital.approvalStatus === 'APPROVED' ? '#DCFCE7' : selectedHospital.approvalStatus === 'REJECTED' ? '#FEE2E2' : '#FEF3C7',
                      color: selectedHospital.approvalStatus === 'APPROVED' ? '#15803D' : selectedHospital.approvalStatus === 'REJECTED' ? '#B83245' : '#B77A32'
                    }}
                  >
                    {formatApprovalStatus(selectedHospital.approvalStatus)}
                  </span>
                </div>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}> {t('superAdmin.hospitalManagement.license')} {selectedHospital.licenseNumber} {t('superAdmin.hospitalManagement.type2')} {selectedHospital.type}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDetailModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted, #702B59)' }}
              >
                <X size={20} />
              </button>
            </div>

            {loadingDetail ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.hospitalManagement.loadingHospitalOperationalInformation')} </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
                {/* 1. Contact & Address Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', backgroundColor: '#FAF6F7', padding: '16px', borderRadius: '8px' }}>
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', textTransform: 'uppercase' }}>{t('superAdmin.hospitalManagement.locationAddress')}</div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', marginTop: '4px' }}>
                      {selectedHospital.address?.street}, {selectedHospital.address?.area}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}>
                      {selectedHospital.address?.city}, {selectedHospital.address?.district} - {selectedHospital.address?.pincode}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', textTransform: 'uppercase' }}>{t('superAdmin.hospitalManagement.communications')}</div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', marginTop: '4px' }}> {t('superAdmin.hospitalManagement.phone')} {selectedHospital.phone || '—'} {t('superAdmin.hospitalManagement.emergency')} {selectedHospital.emergencyPhone || '—'}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}> {t('superAdmin.hospitalManagement.email')} {selectedHospital.email || '—'}
                    </div>
                  </div>
                </div>

                {selectedHospital.approvalStatus === 'REJECTED' && selectedHospital.rejectionReason && (
                  <div style={{ padding: '12px 14px', borderRadius: '8px', backgroundColor: '#FEE2E2', border: '1px solid #FCA5A5', color: '#B83245', fontSize: '0.8125rem' }}>
                    <strong>{t('superAdmin.hospitalManagement.rejectionReasonLabel')}</strong> {selectedHospital.rejectionReason}
                  </div>
                )}

                {/* 2. Operational Figures */}
                <div>
                  <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalManagement.liveOperationalMetrics')} </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                    <div style={{ padding: '12px', border: '1px solid var(--border, #E8E3E5)', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.generalBeds')}</div>
                      <div style={{ fontSize: '1.125rem', fontWeight: '800', color: selectedHospital.approvalStatus === 'APPROVED' ? '#15803D' : '#6B7280' }}>
                        {selectedHospital.approvalStatus === 'APPROVED'
                          ? `${selectedHospital.bedCapacity?.general?.available || 0} / ${selectedHospital.bedCapacity?.general?.total || 0}`
                          : t('superAdmin.hospitalManagement.notLive')}
                      </div>
                    </div>
                    <div style={{ padding: '12px', border: '1px solid var(--border, #E8E3E5)', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.icuBeds')}</div>
                      <div style={{ fontSize: '1.125rem', fontWeight: '800', color: selectedHospital.approvalStatus === 'APPROVED' ? '#B83245' : '#6B7280' }}>
                        {selectedHospital.approvalStatus === 'APPROVED'
                          ? `${selectedHospital.bedCapacity?.icu?.available || 0} / ${selectedHospital.bedCapacity?.icu?.total || 0}`
                          : t('superAdmin.hospitalManagement.notLive')}
                      </div>
                    </div>
                    <div style={{ padding: '12px', border: '1px solid var(--border, #E8E3E5)', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.activeDoctors')}</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                        {detailData?.doctors?.length || 0}
                      </div>
                    </div>
                    <div style={{ padding: '12px', border: '1px solid var(--border, #E8E3E5)', borderRadius: '8px', textAlign: 'center' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.departments')}</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                        {detailData?.services?.length || 0}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Associated Administrators */}
                <div>
                  <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalManagement.authorizedHospitalAdministrators')}{detailData?.admins?.length || 0})
                  </h3>
                  {(!detailData?.admins || detailData.admins.length === 0) ? (
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.noAdministratorAccountsBoundYet')}</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {detailData.admins.map((adm) => (
                        <div key={adm._id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', borderRadius: '6px', border: '1px solid var(--border, #E8E3E5)', backgroundColor: '#FFFFFF' }}>
                          <span style={{ fontWeight: '700', color: 'var(--text, #29252A)' }}>{adm.email}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.phone')} {adm.phone} {t('superAdmin.hospitalManagement.status3')} {formatEnumLabel(t, 'account', adm.accountStatus || 'ACTIVE')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 4. Submitted Documents */}
                <div>
                  <h3 style={{ margin: '0 0 10px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalManagement.submittedApplicationDocuments')}{selectedHospital.documents?.length || 0})
                  </h3>
                  {(!selectedHospital.documents || selectedHospital.documents.length === 0) ? (
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.hospitalManagement.noApplicationDocumentsUploaded')}</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {selectedHospital.documents.map((doc, idx) => (
                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', borderRadius: '6px', border: '1px solid var(--border, #E8E3E5)', backgroundColor: '#FAF6F7' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <FileText size={18} style={{ color: 'var(--color-primary, #B83D83)' }} />
                            <div>
                              <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading, #702B59)' }}>{doc.title}</div>
                              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)' }}>{doc.docType} {t('superAdmin.hospitalManagement.uploaded')} {formatDate(doc.uploadedAt)}</div>
                            </div>
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: '700', padding: '2px 8px', borderRadius: '4px', backgroundColor: '#FAF6F7', color: 'var(--color-heading, #702B59)', border: '1px solid var(--border, #E8E3E5)' }}>
                            {t('superAdmin.hospitalManagement.documentReceivedDemo')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: SUSPEND / REACTIVATE CONFIRMATION MODAL (Scenario 2)
          ===================================================================== */}
      {showStatusModal && statusTargetHospital && (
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
              maxWidth: '520px',
              width: '100%',
              padding: '28px',
              position: 'relative'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '8px',
                  backgroundColor: targetStatus === 'SUSPENDED' ? '#FEE2E2' : '#DCFCE7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: targetStatus === 'SUSPENDED' ? '#B83245' : '#15803D'
                }}
              >
                {targetStatus === 'SUSPENDED' ? <AlertTriangle size={22} /> : <CheckCircle size={22} />}
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                  {targetStatus === 'SUSPENDED' ? t('superAdmin.hospitalManagement.suspendHospitalAccount') : t('superAdmin.hospitalManagement.reactivateHospitalAccount')}
                </h2>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>
                  {statusTargetHospital.name}
                </span>
              </div>
            </div>

            <form onSubmit={handleConfirmStatusChange}>
              {targetStatus === 'SUSPENDED' ? (
                <div style={{ marginBottom: '16px' }}>
                  <p style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', lineHeight: '1.5', margin: '0 0 12px 0' }}> {t('superAdmin.hospitalManagement.suspendingThisHospitalAccountWill')} </p>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '6px' }}> {t('superAdmin.hospitalManagement.mandatoryOperationalReason')} </label>
                  <textarea
                    rows={3}
                    value={statusReason}
                    onChange={(e) => setStatusReason(e.target.value)}
                    placeholder={t('superAdmin.hospitalManagement.eGFailureToComply')}
                    required
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border, #E8E3E5)',
                      fontSize: '0.8125rem',
                      color: 'var(--text, #29252A)',
                      outline: 'none',
                      resize: 'vertical'
                    }}
                  />
                </div>
              ) : (
                <p style={{ fontSize: '0.875rem', color: 'var(--text, #29252A)', margin: '0 0 20px 0' }}> {t('superAdmin.hospitalManagement.areYouSureYouWant')} <strong>{statusTargetHospital.name}</strong>{t('superAdmin.hospitalManagement.theFacilityWillResumeLive')} </p>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button
                  type="button"
                  onClick={() => setShowStatusModal(false)}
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
                > {t('superAdmin.hospitalManagement.cancel')} </button>

                <button
                  type="submit"
                  disabled={actionSubmitting}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    backgroundColor: targetStatus === 'SUSPENDED' ? '#B83245' : 'var(--color-primary, #B83D83)',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    cursor: actionSubmitting ? 'not-allowed' : 'pointer'
                  }}
                >
                  {actionSubmitting
                    ? t('superAdmin.hospitalManagement.processing')
                    : targetStatus === 'SUSPENDED'
                    ? t('superAdmin.hospitalManagement.confirmSuspension')
                    : t('superAdmin.hospitalManagement.confirmReactivation')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: EDIT HOSPITAL PROFILE MODAL
          ===================================================================== */}
      {showEditModal && selectedHospital && (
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
              maxWidth: '560px',
              width: '100%',
              padding: '28px',
              position: 'relative'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.hospitalManagement.editContactDetails')} </h2>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted, #702B59)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#FAF6F7', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}>
                  <div style={{ fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{selectedHospital.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', marginTop: '2px' }}>
                    {t('superAdmin.hospitalManagement.license')} {selectedHospital.licenseNumber}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
                    {t('superAdmin.hospitalManagement.identityLockedNotice')}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.primaryPhone')} </label>
                    <input
                      type="text"
                      value={editForm.phone}
                      onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                      required
                      style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.emergencyHotline')} </label>
                    <input
                      type="text"
                      value={editForm.emergencyPhone}
                      onChange={(e) => setEditForm({ ...editForm, emergencyPhone: e.target.value })}
                      required
                      style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.officialEmail')} </label>
                    <input
                      type="email"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      required
                      style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.officialWebsite')} </label>
                    <input
                      type="text"
                      value={editForm.website}
                      onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                      placeholder={t('superAdmin.hospitalManagement.https')}
                      style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.operatingHours')} </label>
                  <input
                    type="text"
                    value={editForm.operatingHours}
                    onChange={(e) => setEditForm({ ...editForm, operatingHours: e.target.value })}
                    required
                    style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.hospitalManagement.contactEditReasonLabel')} </label>
                  <textarea
                    rows={2}
                    value={editForm.reason}
                    onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                    placeholder={t('superAdmin.hospitalManagement.contactEditReasonPlaceholder')}
                    required
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '22px' }}>
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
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
                > {t('superAdmin.hospitalManagement.cancel')} </button>

                <button
                  type="submit"
                  disabled={actionSubmitting}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-primary, #B83D83)',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '0.8125rem',
                    fontWeight: '700',
                    cursor: actionSubmitting ? 'not-allowed' : 'pointer'
                  }}
                >
                  {actionSubmitting ? t('superAdmin.hospitalManagement.savingChanges') : t('superAdmin.hospitalManagement.saveHospitalInformation')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
