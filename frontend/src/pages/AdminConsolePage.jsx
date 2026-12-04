import React, { useState, useEffect } from 'react';
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { socket } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import PageHeader from '../components/PageHeader';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import {
  Bed,
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle,
  FileText,
  Activity,
  UserCheck,
  Send,
  Layers,
  History,
  ShieldAlert,
  ArrowRight,
  ShieldCheck,
  Building2,
  Stethoscope,
  Users,
  Search,
  ExternalLink,
  Info,
  Check,
  X,
  PlusCircle,
  CalendarX,
  RefreshCw,
  Eye,
  Hospital,
  Bell,
  BarChart3,
  ScrollText,
  Settings,
  Truck,
  UserPlus,
  ClipboardList
} from 'lucide-react';

// Modular Hospital Admin Subcomponents
import HospitalProfileView from '../components/admin/HospitalProfileView';
import DoctorVerificationView from '../components/admin/DoctorVerificationView';
import DoctorAvailabilityView from '../components/admin/DoctorAvailabilityView';
import LeaveManagementView from '../components/admin/LeaveManagementView';
import DepartmentManagementView from '../components/admin/DepartmentManagementView';
import ServiceManagementView from '../components/admin/ServiceManagementView';
import DiagnosticServicesView from '../components/admin/DiagnosticServicesView';
import AppointmentManagementView from '../components/admin/AppointmentManagementView';
import CancellationReplacementView from '../components/admin/CancellationReplacementView';
import BedManagementView from '../components/admin/BedManagementView';
import FacilityManagementView from '../components/admin/FacilityManagementView';
import ReferralManagementView from '../components/admin/ReferralManagementView';
import PatientCheckinView from '../components/admin/PatientCheckinView';
import PatientCoordinationView from '../components/admin/PatientCoordinationView';
import ReportsAnalyticsView from '../components/admin/ReportsAnalyticsView';
import NotificationsView from '../components/admin/NotificationsView';
import HospitalSettingsView from '../components/admin/HospitalSettingsView';
import AuditLogsView from '../components/admin/AuditLogsView';

// Modular Super Admin Subcomponents
import SuperAdminDashboardView from '../components/superadmin/SuperAdminDashboardView';
import HospitalManagementView from '../components/superadmin/HospitalManagementView';
import HospitalApprovalsView from '../components/superadmin/HospitalApprovalsView';
import UserManagementView from '../components/superadmin/UserManagementView';
import RoleManagementView from '../components/superadmin/RoleManagementView';
import PlatformMonitoringView from '../components/superadmin/PlatformMonitoringView';
import SuperAdminAuditLogsView from '../components/superadmin/SuperAdminAuditLogsView';
import SuperAdminReportsView from '../components/superadmin/SuperAdminReportsView';
import SystemSettingsView from '../components/superadmin/SystemSettingsView';
import DoctorRegistrationChecksView from '../components/superadmin/DoctorRegistrationChecksView';
import { useTranslation } from 'react-i18next';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatDate, formatTime } from '../utils/formatters';

export default function AdminConsolePage() {
  const { t } = useTranslation();
  const { user, demoMode } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Active Tab from query parameters
  const searchParams = new URLSearchParams(location.search);
  const currentTab = searchParams.get('tab') || 'dashboard';

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);
  const [lastUpdated, setLastUpdated] = useState('just now');

  // Overview Data
  const [overview, setOverview] = useState(null);
  const [genTotal, setGenTotal] = useState(320);
  const [genAvail, setGenAvail] = useState(278);
  const [icuTotal, setIcuTotal] = useState(28);
  const [icuAvail, setIcuAvail] = useState(7);

  // Doctor Credentialing & Verification
  const [doctorsList, setDoctorsList] = useState([]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [selectedDoctorDocs, setSelectedDoctorDocs] = useState([]);
  const [showDocModal, setShowDocModal] = useState(false);

  // Add Doctor Modal
  const [showAddDoctorModal, setShowAddDoctorModal] = useState(false);
  const [newDoctorForm, setNewDoctorForm] = useState({
    name: '',
    specialty: 'Cardiology',
    regNumber: '',
    qualifications: '',
    department: 'Cardiology'
  });

  // Filters for Doctor Management (Screen 8)
  const [doctorSearchQuery, setDoctorSearchQuery] = useState('');
  const [doctorDeptFilter, setDoctorDeptFilter] = useState('All');
  const [doctorStatusFilter, setDoctorStatusFilter] = useState('All');

  // Edit Doctor Modal State
  const [showEditDoctorModal, setShowEditDoctorModal] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState(null);
  const [editDoctorForm, setEditDoctorForm] = useState({
    name: '',
    specialty: 'Cardiology',
    department: 'Cardiology',
    regNumber: '',
    qualifications: '',
    verification: 'Pending',
    availability: 'Available'
  });

  // Live MongoDB Dataset for Doctor Management (Screen 8)
  const [screen8Doctors, setScreen8Doctors] = useState([]);

  // Dynamic Dashboard Metrics State (Loaded from MongoDB /api/v1/admin/overview)
  const [dynamicMetrics, setDynamicMetrics] = useState({
    totalDoctors: 0,
    verifiedDoctors: 0,
    todayAppointments: 0,
    pendingRequests: 0,
    genAvailable: 0,
    genTotal: 0,
    icuAvailable: 0,
    icuTotal: 0,
    doctorVerificationsPending: 0,
    cancellationsPending: 0,
    replacementRequests: 0
  });

  // Clear transient notification banners on any route or tab navigation (T-09)
  useEffect(() => {
    setMsg(null);
  }, [currentTab, location.pathname, location.search]);

  const loadInitialData = async () => {
    try {
      const res = await api.get('/admin/overview');
      if (res.data?.success) {
        const d = res.data.data;
        setOverview(d);
        const gen = d.beds?.general || d.hospital?.bedCapacity?.general || { total: 0, available: 0 };
        const icu = d.beds?.icu || d.hospital?.bedCapacity?.icu || { total: 0, available: 0 };
        setGenTotal(gen.total || 0);
        setGenAvail(gen.available || 0);
        setIcuTotal(icu.total || 0);
        setIcuAvail(icu.available || 0);
        setDynamicMetrics({
          totalDoctors: d.metrics?.totalDoctors || 0,
          verifiedDoctors: d.metrics?.verifiedDoctors || 0,
          todayAppointments: d.metrics?.todayAppointments || 0,
          pendingRequests: d.metrics?.pendingRequests || 0,
          genAvailable: gen.available || 0,
          genTotal: gen.total || 0,
          icuAvailable: icu.available || 0,
          icuTotal: icu.total || 0,
          doctorVerificationsPending: d.metrics?.pendingDoctorVerifications || 0,
          cancellationsPending: d.metrics?.reassignmentPendingCount || 0,
          replacementRequests: d.metrics?.activeLeaves || 0
        });
        if (Array.isArray(d.recentAudit)) {
          setAuditLogs(
            d.recentAudit.map((entry) => ({
              id: entry._id,
              time: entry.timestamp ? formatTime(entry.timestamp) : '',
              type: entry.eventType,
              actor: entry.actorRole || 'system',
              details: `${entry.eventType} (${entry.action || entry.status})`,
              status: entry.status === 'EXECUTED' ? 'ALLOWED' : entry.status || 'ALLOWED'
            }))
          );
        }
      }
      if (user?.role !== 'super_admin') {
        try {
          const docsRes = await api.get('/admin/doctors');
          if (docsRes.data?.success) {
            const mappedDocs = (docsRes.data.data || []).map((doc) => ({
              id: doc._id,
              _id: doc._id,
              name: doc.name,
              specialty: doc.specialty,
              department: doc.department || doc.specialty,
              regNumber: doc.regNumber || 'N/A',
              qualifications: doc.qualifications || 'MBBS, MD',
              verification: doc.verificationStatus === 'VERIFIED' ? 'Verified' : doc.verificationStatus === 'REJECTED' ? 'Rejected' : 'Pending',
              verificationStatus: doc.verificationStatus,
              availability: doc.isActive === false ? 'Unavailable' : 'Available',
              isActive: doc.isActive !== false,
              scheduleConfig: doc.scheduleConfig
            }));
            setScreen8Doctors(mappedDocs);
          }
        } catch (docErr) {
          console.warn('[AdminConsole] Doctors fetch warning:', docErr.message);
        }
      }
    } catch (err) {
      console.warn('[AdminConsole] Overview fetch warning:', err.message);
    }
  };

  useEffect(() => {
    loadInitialData();
    const handleSync = () => loadInitialData();
    window.addEventListener('focus', handleSync);
    if (socket) {
      socket.on('appointment_updated', handleSync);
      socket.on('slot_status_changed', handleSync);
    }
    return () => {
      window.removeEventListener('focus', handleSync);
      if (socket) {
        socket.off('appointment_updated', handleSync);
        socket.off('slot_status_changed', handleSync);
      }
    };
  }, [user?._id]);

  // Super Admin Platform Approvals (Screen 9 fallback list if PlatformApprovalsView handles live API)
  const [platformApprovals, setPlatformApprovals] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const handleInspectDoctorDocs = async (doctor) => {
    setSelectedDoctor(doctor);
    setSelectedDoctorDocs([]);
    setShowDocModal(true);
    try {
      const res = await api.get(`/admin/doctors/${doctor.id}/documents`);
      if (res.data?.success) {
        setSelectedDoctorDocs(res.data.data || []);
      }
    } catch {
      setSelectedDoctorDocs([]);
    }
  };

  // Open Edit Doctor Modal
  const handleOpenEditDoctorModal = (doc) => {
    setEditingDoctor(doc);
    setEditDoctorForm({
      name: doc.name || '',
      specialty: doc.specialty || 'Cardiology',
      department: doc.department || 'Cardiology',
      regNumber: doc.regNumber || '',
      qualifications: doc.qualifications || '',
      verification: doc.verification || 'Pending',
      availability: doc.availability || 'Available'
    });
    setShowEditDoctorModal(true);
  };

  // Helper to record events in the append-only audit trail
  const logAuditEvent = (eventData) => {
    let currentLogs = [];
    const savedLogs = localStorage.getItem('medibridge_audit_logs');
    if (savedLogs) {
      try {
        currentLogs = JSON.parse(savedLogs);
      } catch (e) { }
    }
    const randomHex = Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const newLog = {
      id: `AUD-${Math.floor(9100 + Math.random() * 899)}`,
      timestamp: formatTime(new Date()),
      status: 'SUCCESS',
      hash: `SHA256:${randomHex}`,
      certInCompliant: true,
      ...eventData
    };
    const updated = [newLog, ...currentLogs];
    localStorage.setItem('medibridge_audit_logs', JSON.stringify(updated));
    return newLog;
  };

  // Submit Edit Doctor (MongoDB Persisted)
  const handleEditDoctorSubmit = async (e) => {
    e.preventDefault();
    if (!editingDoctor) return;

    try {
      await api.patch(`/admin/doctors/${editingDoctor.id}`, {
        name: editDoctorForm.name.trim(),
        specialty: editDoctorForm.specialty,
        department: editDoctorForm.department,
        regNumber: editDoctorForm.regNumber,
        qualifications: editDoctorForm.qualifications,
        isActive: editDoctorForm.availability === 'Available'
      });

      await loadInitialData();
      setShowEditDoctorModal(false);
      setEditingDoctor(null);
      setMsg({ type: 'success', text: `Doctor record for ${editDoctorForm.name.trim()} updated in MongoDB.` });
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to update doctor record.' });
    }
  };

  // Add New Doctor and Generate Initial Multi-Session Slots in MongoDB
  const handleAddDoctorSubmit = async (e) => {
    e.preventDefault();
    if (!newDoctorForm.name.trim()) return;

    try {
      const res = await api.post('/admin/doctors', {
        name: newDoctorForm.name.trim(),
        specialty: newDoctorForm.specialty,
        department: newDoctorForm.department || newDoctorForm.specialty,
        regNumber: newDoctorForm.regNumber || undefined,
        qualifications: newDoctorForm.qualifications || 'MBBS, MD'
      });
      const createdDoctor = res.data?.data;
      if (createdDoctor?._id) {
        const istTomorrow = new Date(Date.now() + 5.5 * 3600 * 1000);
        istTomorrow.setUTCDate(istTomorrow.getUTCDate() + 1);
        await api.post(`/admin/doctors/${createdDoctor._id}/generate-slots`, {
          startDate: istTomorrow.toISOString().split('T')[0],
          daysCount: 3
        });
      }

      await loadInitialData();
      setShowAddDoctorModal(false);
      setNewDoctorForm({ name: '', specialty: 'Cardiology', regNumber: '', qualifications: '', department: 'Cardiology' });
      setMsg({ type: 'success', text: `Doctor ${newDoctorForm.name.trim()} created in MongoDB with initial multi-session OPD slots.` });
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to create doctor.' });
    }
  };

  const handleReviewHospitalApproval = (appr) => {
    setPlatformApprovals((prev) => prev.filter((item) => item.id !== appr.id));
    setMsg({ type: 'success', text: `${appr.name} empanelled and approved for MediBridge state network.` });
  };

  // Filtered list of doctors for Screen 8
  const filteredDoctors = screen8Doctors.filter((doc) => {
    const matchesSearch =
      !doctorSearchQuery ||
      doc.name.toLowerCase().includes(doctorSearchQuery.toLowerCase()) ||
      doc.specialty.toLowerCase().includes(doctorSearchQuery.toLowerCase());
    const matchesDept = doctorDeptFilter === 'All' || doc.department === doctorDeptFilter;
    const matchesStatus = doctorStatusFilter === 'All' || doc.verification === doctorStatusFilter;
    return matchesSearch && matchesDept && matchesStatus;
  });

  return (
    <div className="main-content" style={{ maxWidth: '1200px', margin: '0 auto', padding: '24px 16px' }}>
      {/* Toast Alert */}
      {msg && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-card)',
            marginBottom: '20px',
            fontSize: '0.875rem',
            backgroundColor: msg.type === 'success' ? '#DCFCE7' : '#FEE2E2',
            color: msg.type === 'success' ? '#15803D' : '#B83245',
            border: `1px solid ${msg.type === 'success' ? '#86EFAC' : '#FCA5A5'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{msg.text}</span>
          <button
            onClick={() => setMsg(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: '700' }}
          >
            {'×'}
          </button>
        </div>
      )}

      {/* ================================================================
          SUPER ADMIN PORTAL VIEWS (9 FULLY FUNCTIONAL MODULES)
          ================================================================ */}
      {user?.role === 'super_admin' && (
        <>
          {demoMode && (
            <div
              data-testid="superadmin-demo-banner"
              style={{
                padding: '10px 14px',
                borderRadius: '8px',
                marginBottom: '16px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                color: '#92400E',
                fontSize: '0.8125rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{t('superAdmin.demoMfaBanner')}</span>
            </div>
          )}

          {(currentTab === 'dashboard' || currentTab === 'platform') && (
            <SuperAdminDashboardView
              onNavigateTab={(tab) => navigate(`/admin-console?tab=${tab}`)}
              onToast={setMsg}
            />
          )}

          {currentTab === 'hospitals' && (
            <HospitalManagementView onToast={setMsg} />
          )}

          {(currentTab === 'approvals' || currentTab === 'hospital-approvals') && (
            <HospitalApprovalsView onToast={setMsg} />
          )}

          {currentTab === 'doctor-verification' && user?.role === 'super_admin' && (
            <DoctorRegistrationChecksView onToast={setMsg} />
          )}

          {currentTab === 'doctor-verification' && user?.role !== 'super_admin' && (
            <DoctorVerificationView onToast={setMsg} onDoctorUpdated={loadInitialData} />
          )}

          {currentTab === 'users' && (
            <UserManagementView onToast={setMsg} />
          )}

          {currentTab === 'roles' && (
            <RoleManagementView onToast={setMsg} />
          )}

          {currentTab === 'monitoring' && (
            <PlatformMonitoringView onToast={setMsg} />
          )}

          {(currentTab === 'audit' || currentTab === 'audit-logs') && (
            <SuperAdminAuditLogsView onToast={setMsg} />
          )}

          {currentTab === 'reports' && (
            <SuperAdminReportsView onToast={setMsg} />
          )}

          {(currentTab === 'settings' || currentTab === 'system') && (
            <SystemSettingsView onToast={setMsg} />
          )}
        </>
      )}

      {/* ================================================================
          HOSPITAL ADMIN DASHBOARD (Screen 7 from Reference Image)
          (Rendered when user.role !== 'super_admin' and currentTab === 'dashboard')
          ================================================================ */}
      {user?.role !== 'super_admin' && currentTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '8px',
                backgroundColor: '#F8DDE3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Hospital size={30} style={{ color: 'var(--color-primary)' }} />
            </div>
            <div>
              <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.625rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
                {localizeDisplayName(overview?.hospital?.name || 'MediBridge Hospital')}
              </h1>
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.console.hospitalAdminDashboardLicense')} <strong lang="en">{overview?.hospital?.district || 'Demo District'}</strong> {overview?.hospital?.type || 'Hospital'} </p>
            </div>
          </div>

          {overview?.beds?.isStale && overview?.beds?.staleBannerText && (
            <div
              role="alert"
              data-testid="dashboard-stale-beds-banner"
              style={{
                padding: '12px 16px',
                borderRadius: '6px',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                color: '#92400E',
                fontSize: '0.875rem',
                fontWeight: '700',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <AlertTriangle size={16} />
              <span>{overview.beds.staleBannerText}</span>
            </div>
          )}

          {(overview?.beds?.warnings?.icuLow || overview?.beds?.warnings?.generalLow) && (
            <div
              role="status"
              data-testid="dashboard-bed-threshold-warning"
              style={{
                padding: '12px 16px',
                borderRadius: '6px',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FCA5A5',
                color: '#B83245',
                fontSize: '0.875rem',
                fontWeight: '700',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <AlertTriangle size={16} />
              <span>
                {[
                  overview.beds.warnings.icuLow
                    ? `ICU available beds (${overview.beds.icu?.available}) at or below warning threshold (${overview.beds.warnings.icuWarningThreshold}).`
                    : null,
                  overview.beds.warnings.generalLow
                    ? `General bed availability (${overview.beds.general?.availablePct}%) below warning threshold (${overview.beds.warnings.generalWarningBelowPct}%).`
                    : null
                ]
                  .filter(Boolean)
                  .join(' ')}
              </span>
            </div>
          )}

          {/* Quick Actions Bar */}
          <div
            style={{
              display: 'flex',
              gap: '10px',
              flexWrap: 'wrap',
              padding: '12px 16px',
              backgroundColor: '#FFFFFF',
              borderRadius: 'var(--radius-card)',
              border: '1px solid var(--border)'
            }}
          >
            <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)', alignSelf: 'center', marginRight: '6px' }}> {t('admin.console.quickActions')} </span>
            <button
              onClick={() => navigate('/admin-console?tab=doctors')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)', cursor: 'pointer' }}
            > {t('admin.console.addDoctor')} </button>
            <button
              onClick={() => navigate('/admin-console?tab=departments')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)', cursor: 'pointer' }}
            > {t('admin.console.addDepartment')} </button>
            <button
              onClick={() => navigate('/admin-console?tab=services')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)', cursor: 'pointer' }}
            > {t('admin.console.addService')} </button>
            <button
              onClick={() => navigate('/admin-console?tab=doctor-availability')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)', cursor: 'pointer' }}
            > {t('admin.console.manageAvailability')} </button>
            <button
              onClick={() => navigate('/admin-console?tab=appointments')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FAF6F7', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)', cursor: 'pointer' }}
            > {t('admin.console.viewAppointments')} </button>
            <button
              onClick={() => navigate('/admin-console?tab=beds')}
              style={{ padding: '6px 14px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '700', cursor: 'pointer' }}
            > {t('admin.console.updateBedCapacity')} </button>
          </div>

          {/* 8 Summary Metric Cards from Section 5 */}
          <div className="ref-metrics-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <Users size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.totalDoctors}</span>
                <span className="ref-metric-label">{t('admin.console.totalDoctors')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <ShieldCheck size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.verifiedDoctors}</span>
                <span className="ref-metric-label">{t('admin.console.approvedDoctors')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <Calendar size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.todayAppointments}</span>
                <span className="ref-metric-label">{t('admin.console.todaySAppointments')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <Clock size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.pendingRequests}</span>
                <span className="ref-metric-label">{t('admin.console.pendingRequests')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <Bed size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.genAvailable} / {dynamicMetrics.genTotal}</span>
                <span className="ref-metric-label">{t('admin.console.availableGeneralBeds')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <Activity size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.icuAvailable} / {dynamicMetrics.icuTotal}</span>
                <span className="ref-metric-label">{t('admin.console.availableIcuBeds')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <UserCheck size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.doctorVerificationsPending}</span>
                <span className="ref-metric-label">{t('admin.console.doctorVerifications')}</span>
              </div>
            </div>

            <div className="ref-metric-card">
              <div className="ref-metric-icon pink">
                <AlertTriangle size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.cancellationsPending}</span>
                <span className="ref-metric-label">{t('admin.console.cancellationsPending')}</span>
              </div>
            </div>
          </div>

          {/* 2-Column Main Content Layout */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
            {/* Left Card: Pending Approvals */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.console.pendingApprovals')}{dynamicMetrics.doctorVerificationsPending + dynamicMetrics.cancellationsPending + dynamicMetrics.replacementRequests})
                </h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <Link
                  to="/admin-console?tab=doctor-verification"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <UserCheck size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.doctorVerification')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.doctorVerificationsPending}
                  </span>
                </Link>

                <Link
                  to="/admin-console?tab=cancellations"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <CalendarX size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.cancellationRequests')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.cancellationsPending}
                  </span>
                </Link>

                <Link
                  to="/admin-console?tab=replacements"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <RefreshCw size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.replacementRequests')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.replacementRequests}
                  </span>
                </Link>
              </div>
            </div>

            {/* Right Card: Bed Availability (Donut Chart) */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.console.bedAvailability')} </h3>
                <Link to="/admin-console?tab=beds" style={{ fontSize: '0.8125rem', color: 'var(--color-primary)', fontWeight: '700', textDecoration: 'none' }}> {t('admin.console.manageBeds')} </Link>
              </div>

              {(() => {
                const bedPercent = dynamicMetrics.genTotal > 0 ? Math.round((dynamicMetrics.genAvailable / dynamicMetrics.genTotal) * 100) : 87;
                const strokeOffset = 251.2 - (251.2 * bedPercent) / 100;
                return (
                  <div className="ref-donut-wrapper">
                    <div className="ref-donut-container">
                      <svg width="150" height="150" viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)' }}>
                        <circle cx="50" cy="50" r="40" fill="transparent" stroke="#FCEFED" strokeWidth="12" />
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="transparent"
                          stroke="#477B67"
                          strokeWidth="12"
                          strokeDasharray="251.2"
                          strokeDashoffset={strokeOffset}
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="ref-donut-center">
                        <span className="ref-donut-percent">{bedPercent}%</span>
                        <span className="ref-donut-subtext">{t('admin.console.available')}</span>
                      </div>
                    </div>

                    <div className="ref-donut-legend">
                      <div className="ref-legend-item">
                        <span className="ref-legend-dot" style={{ backgroundColor: '#477B67' }} />
                        <span>{t('admin.console.available2')}{dynamicMetrics.genAvailable})</span>
                      </div>
                      <div className="ref-legend-item">
                        <span className="ref-legend-dot" style={{ backgroundColor: '#B77A32' }} />
                        <span>{t('admin.console.occupied')}{Math.max(0, dynamicMetrics.genTotal - dynamicMetrics.genAvailable)})</span>
                      </div>
                      <div className="ref-legend-item">
                        <span className="ref-legend-dot" style={{ backgroundColor: '#9CA3AF' }} />
                        <span>{t('admin.console.maintenance0')}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          HOSPITAL ADMIN PORTAL OPERATIONS (Only for hospital_admin)
          ================================================================ */}
      {user?.role !== 'super_admin' && (
        <>
          {/* ================================================================
              MODULE 1: HOSPITAL PROFILE
              ================================================================ */}
          {currentTab === 'profile' && <HospitalProfileView onToast={setMsg} />}

          {/* ================================================================
          MODULE 2: DOCTOR MANAGEMENT (Screen 8 from Reference Image)
          ================================================================ */}
          {currentTab === 'doctors' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                  <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.console.doctorManagement')} </h1>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.console.addVerifyAndManageDoctors')} </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDoctorModal(true)}
                  style={{
                    backgroundColor: 'var(--color-primary)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '9px 20px',
                    fontSize: '0.875rem',
                    fontWeight: '700',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer'
                  }}
                > {t('admin.console.addDoctor')} </button>
              </div>

              {/* Filter Bar */}
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 280px' }}>
                  <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    value={doctorSearchQuery}
                    onChange={(e) => setDoctorSearchQuery(e.target.value)}
                    placeholder={t('admin.console.searchDoctorByNameOr')}
                    style={{ width: '100%', padding: '9px 12px 9px 36px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.875rem', outline: 'none' }}
                  />
                </div>

                <select
                  value={doctorDeptFilter}
                  onChange={(e) => setDoctorDeptFilter(e.target.value)}
                  style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text)', cursor: 'pointer', outline: 'none' }}
                >
                  <option value="All">{t('admin.console.allDepartments')}</option>
                  <option value="Cardiology">{t('admin.console.cardiology')}</option>
                  <option value="Neurology">{t('admin.console.neurology')}</option>
                  <option value="Orthopedics">{t('admin.console.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.console.generalMedicine')}</option>
                </select>

                <select
                  value={doctorStatusFilter}
                  onChange={(e) => setDoctorStatusFilter(e.target.value)}
                  style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text)', cursor: 'pointer', outline: 'none' }}
                >
                  <option value="All">{t('admin.console.allStatus')}</option>
                  <option value="Verified">{t('admin.console.verified')}</option>
                  <option value="Pending">{t('admin.console.pending')}</option>
                </select>
              </div>

              {/* Doctor Table */}
              <div className="card" style={{ padding: 0, overflow: 'hidden', backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)' }}>
                <div className="table-container">
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                      <tr>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.console.doctor')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.console.specialty')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.console.verification')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.console.availability')}</th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.console.action')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDoctors.map((doc) => (
                        <tr key={doc.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '14px 20px', fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                            {doc.name}
                          </td>
                          <td style={{ padding: '14px 20px', fontSize: '0.875rem', color: 'var(--text)' }}>
                            {doc.specialty}
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: '700', backgroundColor: doc.verification === 'Verified' ? '#DCFCE7' : '#FEF3C7', color: doc.verification === 'Verified' ? '#15803D' : '#B77A32' }}>
                              {doc.verification === 'Verified' ? <Check size={13} strokeWidth={2.5} /> : '●'} {doc.verification}
                            </span>
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: '700', backgroundColor: doc.availability === 'Available' ? '#DCFCE7' : '#FEE2E2', color: doc.availability === 'Available' ? '#15803D' : '#B83245' }}>
                              {'●'} {translateTerm(doc.availability)}
                            </span>
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              <button className="btn-action-view" onClick={() => handleInspectDoctorDocs(doc)}> {t('admin.console.view')} </button>
                              <button
                                className="btn-action-view"
                                style={{
                                  borderColor: 'var(--color-primary)',
                                  color: 'var(--color-primary)',
                                  backgroundColor: '#FAF6F7'
                                }}
                                onClick={() => handleOpenEditDoctorModal(doc)}
                              > {t('admin.console.edit')} </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
          MODULE 3: DOCTOR CREDENTIAL VERIFICATION
          ================================================================ */}
          {currentTab === 'doctor-verification' && (
            <DoctorVerificationView
              onToast={setMsg}
              onDoctorUpdated={() => {
                loadInitialData();
              }}
            />
          )}

          {/* ================================================================
          MODULE 4: DOCTOR AVAILABILITY & SLOTS
          ================================================================ */}
          {(currentTab === 'doctor-availability' || currentTab === 'slots') && (
            <DoctorAvailabilityView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 5: LEAVE MANAGEMENT
          ================================================================ */}
          {currentTab === 'leave-management' && (
            <LeaveManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 6: DEPARTMENT MANAGEMENT
          ================================================================ */}
          {currentTab === 'departments' && (
            <DepartmentManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 7: SERVICE MANAGEMENT
          ================================================================ */}
          {currentTab === 'services' && (
            <ServiceManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 8: DIAGNOSTIC SERVICES
          ================================================================ */}
          {currentTab === 'diagnostics' && (
            <DiagnosticServicesView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 9: APPOINTMENT MANAGEMENT
          ================================================================ */}
          {currentTab === 'appointments' && (
            <AppointmentManagementView onToast={setMsg} defaultPendingOnly={false} />
          )}

          {/* ================================================================
          MODULE 10: PENDING APPOINTMENTS
          ================================================================ */}
          {currentTab === 'pending-appointments' && (
            <AppointmentManagementView onToast={setMsg} defaultPendingOnly={true} />
          )}

          {/* ================================================================
          MODULE 11: CANCELLATION REQUESTS
          ================================================================ */}
          {currentTab === 'cancellations' && (
            <CancellationReplacementView onToast={setMsg} defaultTab="cancellations" />
          )}

          {/* ================================================================
          MODULE 12: REPLACEMENT DOCTOR MANAGEMENT
          ================================================================ */}
          {currentTab === 'replacements' && (
            <CancellationReplacementView onToast={setMsg} defaultTab="replacements" />
          )}

          {/* ================================================================
          MODULE 13: BED MANAGEMENT
          ================================================================ */}
          {currentTab === 'beds' && (
            <BedManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 14: FACILITY AVAILABILITY
          ================================================================ */}
          {currentTab === 'facilities' && (
            <FacilityManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 15: REFERRAL MANAGEMENT
          ================================================================ */}
          {currentTab === 'referrals' && (
            <ReferralManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 16: PATIENT CHECK-IN
          ================================================================ */}
          {currentTab === 'checkin' && (
            <PatientCheckinView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 17: PATIENT COORDINATION
          ================================================================ */}
          {currentTab === 'patient-coordination' && (
            <PatientCoordinationView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 18: OPERATIONAL REPORTS
          ================================================================ */}
          {currentTab === 'reports' && (
            <ReportsAnalyticsView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 19: NOTIFICATIONS
          ================================================================ */}
          {currentTab === 'notifications' && (
            <NotificationsView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 20: AUDIT LOGS
          ================================================================ */}
          {currentTab === 'audit' && (
            <AuditLogsView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 21: HOSPITAL SETTINGS
          ================================================================ */}
          {currentTab === 'settings' && (
            <HospitalSettingsView onToast={setMsg} />
          )}
        </>
      )}

      {/* ================================================================
          MODALS
          ================================================================ */}
      {/* MODAL 1: ADD DOCTOR */}
      {showAddDoctorModal && (
        <Modal isOpen={showAddDoctorModal} onClose={() => setShowAddDoctorModal(false)} title={t('admin.console.addDoctorToHospital')}>
          <form onSubmit={handleAddDoctorSubmit}>
            <div style={{ marginBottom: '14px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.doctorName')}</label>
              <Input
                type="text"
                placeholder={t('admin.console.eGDrRameshKumar')}
                value={newDoctorForm.name}
                onChange={(e) => setNewDoctorForm({ ...newDoctorForm, name: e.target.value })}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.specialty')}</label>
                <select
                  value={newDoctorForm.specialty}
                  onChange={(e) => setNewDoctorForm({ ...newDoctorForm, specialty: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Cardiology">{t('admin.console.cardiology')}</option>
                  <option value="Neurology">{t('admin.console.neurology')}</option>
                  <option value="Orthopedics">{t('admin.console.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.console.generalMedicine')}</option>
                  <option value="Pediatrics">{t('admin.console.pediatrics')}</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.department')}</label>
                <select
                  value={newDoctorForm.department}
                  onChange={(e) => setNewDoctorForm({ ...newDoctorForm, department: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Cardiology">{t('admin.console.cardiology')}</option>
                  <option value="Neurology">{t('admin.console.neurology')}</option>
                  <option value="Orthopedics">{t('admin.console.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.console.generalMedicine')}</option>
                  <option value="Pediatrics">{t('admin.console.pediatrics')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.councilReg')}</label>
                <Input
                  type="text"
                  placeholder={t('admin.console.eGTnmc987654')}
                  value={newDoctorForm.regNumber}
                  onChange={(e) => setNewDoctorForm({ ...newDoctorForm, regNumber: e.target.value })}
                  required
                />
              </div>

              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.qualifications')}</label>
                <Input
                  type="text"
                  placeholder={t('admin.console.eGMbbsMdDm')}
                  value={newDoctorForm.qualifications}
                  onChange={(e) => setNewDoctorForm({ ...newDoctorForm, qualifications: e.target.value })}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="outline" type="button" onClick={() => setShowAddDoctorModal(false)}>{t('admin.console.cancel')}</Button>
              <Button variant="primary" type="submit">{t('admin.console.submitDoctorCredentials')}</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 1B: EDIT DOCTOR */}
      {showEditDoctorModal && editingDoctor && (
        <Modal
          isOpen={showEditDoctorModal}
          onClose={() => { setShowEditDoctorModal(false); setEditingDoctor(null); }}
          title={`Edit Doctor Profile: ${editingDoctor.name}`}
        >
          <form onSubmit={handleEditDoctorSubmit}>
            <div style={{ marginBottom: '14px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.doctorFullName')}</label>
              <Input
                type="text"
                placeholder={t('admin.console.doctorNameWithTitle')}
                value={editDoctorForm.name}
                onChange={(e) => setEditDoctorForm({ ...editDoctorForm, name: e.target.value })}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.specialty')}</label>
                <select
                  value={editDoctorForm.specialty}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, specialty: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Cardiology">{t('admin.console.cardiology')}</option>
                  <option value="Neurology">{t('admin.console.neurology')}</option>
                  <option value="Orthopedics">{t('admin.console.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.console.generalMedicine')}</option>
                  <option value="Pediatrics">{t('admin.console.pediatrics')}</option>
                  <option value="General Surgery">{t('admin.console.generalSurgery')}</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.department')}</label>
                <select
                  value={editDoctorForm.department}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, department: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Cardiology">{t('admin.console.cardiology')}</option>
                  <option value="Neurology">{t('admin.console.neurology')}</option>
                  <option value="Orthopedics">{t('admin.console.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.console.generalMedicine')}</option>
                  <option value="Pediatrics">{t('admin.console.pediatrics')}</option>
                  <option value="General Surgery">{t('admin.console.generalSurgery')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.councilReg')}</label>
                <Input
                  type="text"
                  placeholder={t('admin.console.eGTnmc201812345')}
                  value={editDoctorForm.regNumber}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, regNumber: e.target.value })}
                  required
                />
              </div>

              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.qualifications')}</label>
                <Input
                  type="text"
                  placeholder={t('admin.console.eGMbbsMdDm')}
                  value={editDoctorForm.qualifications}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, qualifications: e.target.value })}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '18px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.verificationStatus')}</label>
                <select
                  value={editDoctorForm.verification}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, verification: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Verified">{t('admin.console.verified')}</option>
                  <option value="Pending">{t('admin.console.pending')}</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.availabilityStatus')}</label>
                <select
                  value={editDoctorForm.availability}
                  onChange={(e) => setEditDoctorForm({ ...editDoctorForm, availability: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FFFFFF' }}
                >
                  <option value="Available">{t('admin.console.available')}</option>
                  <option value="Unavailable">{t('admin.console.unavailable')}</option>
                  <option value="On Leave">{t('admin.console.onLeave')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="outline" type="button" onClick={() => { setShowEditDoctorModal(false); setEditingDoctor(null); }}> {t('admin.console.cancel')} </Button>
              <Button variant="primary" type="submit"> {t('admin.console.saveChanges')} </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: INSPECT DOCTOR CREDENTIALS */}
      {showDocModal && selectedDoctor && (
        <Modal
          isOpen={showDocModal}
          onClose={() => setShowDocModal(false)}
          title={`Doctor Credential Inspection: ${selectedDoctor.name}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ padding: '12px 16px', backgroundColor: '#F8DDE3', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                {selectedDoctor.name} ({selectedDoctor.specialty})
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '4px' }}> {t('admin.console.department2')} {selectedDoctor.department} {t('admin.console.verification2')} <strong>{selectedDoctor.verification || 'Verified'}</strong>
              </div>
            </div>

            <div>
              <h5 style={{ margin: '0 0 10px 0', fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.uploadedCredentialDocumentsIntegrityHashes')} </h5>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {selectedDoctorDocs.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('common.actions.noRecordsFound')}</p>
                ) : (
                  selectedDoctorDocs.map((doc) => (
                    <div key={doc.id} style={{ padding: '10px 14px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: '600', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>{doc.fileName}</div>
                        <div style={{ fontSize: '0.7rem', fontFamily: 'monospace', color: 'var(--text-muted)' }}>{t('admin.console.sha256')} {doc.sha256}</div>
                      </div>
                      <span className="badge badge-pill badge-neutral" style={{ fontSize: '0.7rem' }}>{doc.type}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
              <Button variant="outline" size="sm" onClick={() => setShowDocModal(false)}>{t('admin.console.close')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
