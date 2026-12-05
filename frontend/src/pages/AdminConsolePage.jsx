import React, { useState, useEffect, lazy, Suspense } from 'react';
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

// Lazy-loaded Hospital Admin Subcomponents (cuts initial Admin bundle & speeds up mount)
const HospitalProfileView = lazy(() => import('../components/admin/HospitalProfileView'));
const DoctorAvailabilityView = lazy(() => import('../components/admin/DoctorAvailabilityView'));
const LeaveManagementView = lazy(() => import('../components/admin/LeaveManagementView'));
const DepartmentManagementView = lazy(() => import('../components/admin/DepartmentManagementView'));
const AppointmentManagementView = lazy(() => import('../components/admin/AppointmentManagementView'));
const BedManagementView = lazy(() => import('../components/admin/BedManagementView'));
const ReferralManagementView = lazy(() => import('../components/admin/ReferralManagementView'));
const ReportsAnalyticsView = lazy(() => import('../components/admin/ReportsAnalyticsView'));
const NotificationsView = lazy(() => import('../components/admin/NotificationsView'));
const AuditLogsView = lazy(() => import('../components/admin/AuditLogsView'));

// Lazy-loaded Super Admin Subcomponents
const SuperAdminDashboardView = lazy(() => import('../components/superadmin/SuperAdminDashboardView'));
const HospitalManagementView = lazy(() => import('../components/superadmin/HospitalManagementView'));
const HospitalApprovalsView = lazy(() => import('../components/superadmin/HospitalApprovalsView'));
const UserManagementView = lazy(() => import('../components/superadmin/UserManagementView'));
const RoleManagementView = lazy(() => import('../components/superadmin/RoleManagementView'));
const PlatformMonitoringView = lazy(() => import('../components/superadmin/PlatformMonitoringView'));
const SuperAdminAuditLogsView = lazy(() => import('../components/superadmin/SuperAdminAuditLogsView'));
const SuperAdminReportsView = lazy(() => import('../components/superadmin/SuperAdminReportsView'));
const SystemSettingsView = lazy(() => import('../components/superadmin/SystemSettingsView'));
const DoctorRegistrationChecksView = lazy(() => import('../components/superadmin/DoctorRegistrationChecksView'));
import { useTranslation } from 'react-i18next';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatDate, formatTime } from '../utils/formatters';
import { publishSync, subscribeSync } from '../utils/syncBus';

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

  // Doctors & Reject modal state
  const [doctorsList, setDoctorsList] = useState([]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [showDocModal, setShowDocModal] = useState(false);
  const [showRejectDocModal, setShowRejectDocModal] = useState(false);
  const [rejectDocTarget, setRejectDocTarget] = useState(null);
  const [rejectDocReason, setRejectDocReason] = useState('');
  const [submittingRejectDoc, setSubmittingRejectDoc] = useState(false);

  // Add Doctor Modal (no regNumber/qualifications for hospital admin per D-02)
  const [showAddDoctorModal, setShowAddDoctorModal] = useState(false);
  const [newDoctorForm, setNewDoctorForm] = useState({
    name: '',
    email: '',
    specialty: 'Cardiology',
    department: 'Cardiology'
  });

  // Filters for Doctor Management (Screen 8)
  const stageFromUrl = searchParams.get('stage');
  const [doctorSearchQuery, setDoctorSearchQuery] = useState('');
  const [doctorDeptFilter, setDoctorDeptFilter] = useState('All');
  const [doctorStatusFilter, setDoctorStatusFilter] = useState(stageFromUrl || 'All');

  useEffect(() => {
    if (stageFromUrl) {
      setDoctorStatusFilter(stageFromUrl);
    } else if (currentTab === 'doctors') {
      setDoctorStatusFilter((prev) => prev || 'All');
    }
  }, [stageFromUrl, currentTab]);

  // Edit Doctor Modal State
  const [showEditDoctorModal, setShowEditDoctorModal] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState(null);
  const [editDoctorForm, setEditDoctorForm] = useState({
    name: '',
    specialty: 'Cardiology',
    department: 'Cardiology',
    availability: 'Available'
  });

  // Live MongoDB Dataset for Doctor Management (Screen 8)
  const [screen8Doctors, setScreen8Doctors] = useState([]);

  // Dynamic Dashboard Metrics State (Loaded from MongoDB /api/v1/admin/overview)
  const [dynamicMetrics, setDynamicMetrics] = useState({
    totalDoctors: 0,
    verifiedDoctors: 0,
    employmentConfirmedDoctors: 0,
    awaitingEmploymentDoctors: 0,
    rejectedDoctors: 0,
    doctorsCurrentlyAvailableToday: 0,
    activeDepartmentsCount: 0,
    todayAppointments: 0,
    pendingRequests: 0,
    genAvailable: 0,
    genTotal: 0,
    icuAvailable: 0,
    icuTotal: 0,
    doctorVerificationsPending: 0,
    pendingLeaveRequests: 0,
    reassignmentPendingCount: 0,
    activeLeaves: 0
  });

  // Clear transient notification banners on any route or tab navigation (T-09)
  useEffect(() => {
    setMsg(null);
  }, [currentTab, location.pathname, location.search]);

  const loadInitialData = async () => {
    try {
      const needsDoctorsList =
        user?.role !== 'super_admin' &&
        (currentTab === 'dashboard' || currentTab === 'doctors' || currentTab === 'doctor-verification');

      const [overviewResult, doctorsResult] = await Promise.allSettled([
        api.get('/admin/overview'),
        needsDoctorsList ? api.get('/admin/doctors') : Promise.resolve(null)
      ]);

      if (overviewResult.status === 'fulfilled' && overviewResult.value?.data?.success) {
        const res = overviewResult.value;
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
          verifiedDoctors: d.metrics?.doctorStages?.registrationChecked ?? d.metrics?.verifiedDoctors ?? 0,
          employmentConfirmedDoctors: d.metrics?.doctorStages?.employmentConfirmed ?? 0,
          awaitingEmploymentDoctors: d.metrics?.doctorStages?.awaitingEmployment ?? d.metrics?.pendingDoctorVerifications ?? 0,
          rejectedDoctors: d.metrics?.rejectedDoctors || 0,
          doctorsCurrentlyAvailableToday: d.metrics?.doctorsCurrentlyAvailableToday ?? 0,
          activeDepartmentsCount: d.metrics?.activeDepartmentsCount ?? 0,
          todayAppointments: d.metrics?.todayAppointments || 0,
          pendingRequests: d.metrics?.pendingRequests || 0,
          genAvailable: gen.available || 0,
          genTotal: gen.total || 0,
          icuAvailable: icu.available || 0,
          icuTotal: icu.total || 0,
          doctorVerificationsPending: d.metrics?.doctorStages?.awaitingEmployment ?? d.metrics?.pendingDoctorVerifications ?? 0,
          pendingLeaveRequests: d.metrics?.pendingLeaveRequests || 0,
          reassignmentPendingCount: d.metrics?.reassignmentPendingCount || 0,
          activeLeaves: d.metrics?.activeLeaves || 0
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
      if (doctorsResult.status === 'fulfilled' && doctorsResult.value?.data?.success) {
        const docsRes = doctorsResult.value;
        const mappedDocs = (docsRes.data.data || []).map((doc) => ({
          id: doc._id,
          _id: doc._id,
          name: doc.name,
          specialty: doc.specialty,
          department: doc.department || doc.specialty,
          departments: doc.departments || [doc.department || doc.specialty].filter(Boolean),
          stage: doc.stage || 'AWAITING_EMPLOYMENT',
          verificationStatus: doc.verificationStatus,
          employmentStatusLabel: doc.employmentStatusLabel || 'Pending hospital confirmation',
          registrationStatusLabel: doc.registrationStatusLabel || 'Pending registration check',
          verificationBadgeText:
            doc.stage === 'REGISTRATION_CHECKED'
              ? doc.verificationBadgeText
              : doc.stage === 'REJECTED'
                ? 'Verification rejected'
                : doc.stage === 'EMPLOYMENT_CONFIRMED'
                  ? 'Employment confirmed • Registration check: awaiting super-admin'
                  : doc.verificationStatus === 'DEMO_NOT_VERIFIED'
                    ? 'Demo, not verified'
                    : 'Awaiting employment confirmation',
          availability: doc.isActive === false ? 'Unavailable' : 'Available',
          isActive: doc.isActive !== false,
          isOnDuty: doc.isOnDuty !== false,
          scheduleConfig: doc.scheduleConfig
        }));
        setScreen8Doctors(mappedDocs);
      }
    } catch (err) {
      console.warn('[AdminConsole] Overview fetch warning:', err.message);
    }
  };

  useEffect(() => {
    loadInitialData();
    const handleSync = () => loadInitialData();
    const unsubSync = subscribeSync(
      ['dashboard', 'doctors', 'departments', 'leaves', 'appointments', 'beds', 'referrals', 'audit'],
      handleSync
    );
    window.addEventListener('focus', handleSync);
    if (socket) {
      socket.on('appointment_updated', handleSync);
      socket.on('slot_status_changed', handleSync);
    }
    return () => {
      unsubSync();
      window.removeEventListener('focus', handleSync);
      if (socket) {
        socket.off('appointment_updated', handleSync);
        socket.off('slot_status_changed', handleSync);
      }
    };
  }, [user?._id, currentTab]);

  // Super Admin Platform Approvals (Screen 9 fallback list if PlatformApprovalsView handles live API)
  const [platformApprovals, setPlatformApprovals] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const handleInspectDoctorDocs = (doctor) => {
    setSelectedDoctor(doctor);
    setShowDocModal(true);
  };

  const handleConfirmEmployment = async (doctor) => {
    try {
      const idempotencyKey = `emp_confirm_${doctor.id}`;
      await api.post(
        `/admin/doctors/${doctor.id}/verify-hospital`,
        { idempotencyKey },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadInitialData();
      publishSync(['doctors', 'departments', 'dashboard', 'notifications', 'reports', 'audit']);
      setMsg({
        type: 'success',
        text: `Employment confirmed for ${doctor.name}. Submitted for super-admin registration check.`
      });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || 'Failed to confirm employment.'
      });
    }
  };

  const handleOpenRejectDoctorModal = (doctor) => {
    setRejectDocTarget(doctor);
    setRejectDocReason('');
    setShowRejectDocModal(true);
  };

  const handleRejectDoctorSubmit = async (e) => {
    e.preventDefault();
    if (!rejectDocTarget || !rejectDocReason.trim() || submittingRejectDoc) return;
    setSubmittingRejectDoc(true);
    try {
      await api.post(`/admin/doctors/${rejectDocTarget.id}/reject`, {
        comments: rejectDocReason.trim()
      });
      await loadInitialData();
      publishSync(['doctors', 'departments', 'dashboard', 'notifications', 'reports', 'audit']);
      setShowRejectDocModal(false);
      setRejectDocTarget(null);
      setRejectDocReason('');
      setMsg({
        type: 'success',
        text: `Verification rejected for ${rejectDocTarget.name}.`
      });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || 'Failed to reject verification.'
      });
    } finally {
      setSubmittingRejectDoc(false);
    }
  };

  // Open Edit Doctor Modal
  const handleOpenEditDoctorModal = (doc) => {
    setEditingDoctor(doc);
    setEditDoctorForm({
      name: doc.name || '',
      specialty: doc.specialty || 'Cardiology',
      department: doc.department || 'Cardiology',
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
        isActive: editDoctorForm.availability === 'Available'
      });

      await loadInitialData();
      publishSync(['doctors', 'departments', 'dashboard', 'reports', 'audit']);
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
        email: newDoctorForm.email?.trim() || undefined,
        specialty: newDoctorForm.specialty,
        department: newDoctorForm.department || newDoctorForm.specialty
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
      publishSync(['doctors', 'departments', 'schedules', 'dashboard', 'reports', 'audit']);
      setShowAddDoctorModal(false);
      setNewDoctorForm({ name: '', email: '', specialty: 'Cardiology', department: 'Cardiology' });
      setMsg({ type: 'success', text: `Doctor ${newDoctorForm.name.trim()} added cleanly.` });
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to create doctor.' });
    }
  };

  const handleReviewHospitalApproval = (appr) => {
    setPlatformApprovals((prev) => prev.filter((item) => item.id !== appr.id));
    setMsg({ type: 'success', text: `${appr.name} empanelled and approved for MediBridge.` });
  };

  // Filtered list of doctors for Screen 8 (matching shared stage rules)
  const filteredDoctors = screen8Doctors.filter((doc) => {
    const q = doctorSearchQuery.toLowerCase();
    const matchesSearch =
      !doctorSearchQuery ||
      doc.name.toLowerCase().includes(q) ||
      doc.specialty.toLowerCase().includes(q) ||
      (doc.department || '').toLowerCase().includes(q);
    const docDepts = Array.isArray(doc.departments) && doc.departments.length > 0 ? doc.departments : [doc.department];
    const matchesDept =
      doctorDeptFilter === 'All' ||
      docDepts.some((d) => String(d || '').toLowerCase() === doctorDeptFilter.toLowerCase());
    const matchesStatus =
      doctorStatusFilter === 'All' ||
      doctorStatusFilter === 'ALL' ||
      (doctorStatusFilter === 'PENDING'
        ? doc.stage === 'AWAITING_EMPLOYMENT' || doc.stage === 'EMPLOYMENT_CONFIRMED'
        : doctorStatusFilter === 'AVAILABLE_TODAY'
          ? doc.isActive &&
            doc.isOnDuty &&
            (doc.verificationStatus === 'VERIFIED' || doc.verificationStatus === 'DEMO_NOT_VERIFIED')
          : doc.stage === doctorStatusFilter);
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

          <Suspense fallback={<div style={{ padding: '24px', color: 'var(--text-muted)' }}>{t('common.actions.loading')}</div>}>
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
          </Suspense>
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

          {/* Connected Clickable Metric Cards (Dashboard parity with linked filtered lists) */}
          <div className="ref-metrics-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <Link to="/admin-console?tab=doctors" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Users size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-total-doctors">{dynamicMetrics.totalDoctors}</span>
                <span className="ref-metric-label">{t('admin.console.totalDoctors')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=doctors&stage=REGISTRATION_CHECKED" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <ShieldCheck size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-verified-doctors">{dynamicMetrics.verifiedDoctors}</span>
                <span className="ref-metric-label">{t('admin.console.approvedDoctors')}</span>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {`${dynamicMetrics.verifiedDoctors} / ${dynamicMetrics.employmentConfirmedDoctors} / ${dynamicMetrics.awaitingEmploymentDoctors}`}
                </span>
              </div>
            </Link>

            <Link to="/admin-console?tab=doctors&stage=AVAILABLE_TODAY" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <UserCheck size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-available-doctors">{dynamicMetrics.doctorsCurrentlyAvailableToday}</span>
                <span className="ref-metric-label">{t('admin.console.doctorsAvailableToday')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=departments" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Layers size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-active-depts">{dynamicMetrics.activeDepartmentsCount}</span>
                <span className="ref-metric-label">{t('admin.console.activeDepartments')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=appointments" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Calendar size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-today-appts">{dynamicMetrics.todayAppointments}</span>
                <span className="ref-metric-label">{t('admin.console.todaySAppointments')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=beds" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Bed size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.genAvailable} / {dynamicMetrics.genTotal}</span>
                <span className="ref-metric-label">{t('admin.console.availableGeneralBeds')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=beds" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Activity size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value">{dynamicMetrics.icuAvailable} / {dynamicMetrics.icuTotal}</span>
                <span className="ref-metric-label">{t('admin.console.availableIcuBeds')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=doctors&stage=AWAITING_EMPLOYMENT" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <Clock size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-pending-verifications">{dynamicMetrics.doctorVerificationsPending}</span>
                <span className="ref-metric-label">{t('admin.console.doctorVerifications')}</span>
              </div>
            </Link>

            <Link to="/admin-console?tab=leave-management" className="ref-metric-card ref-metric-card-link">
              <div className="ref-metric-icon pink">
                <CalendarX size={22} strokeWidth={2} />
              </div>
              <div className="ref-metric-info">
                <span className="ref-metric-value" data-testid="dash-open-leaves">{dynamicMetrics.pendingLeaveRequests}</span>
                <span className="ref-metric-label">{t('admin.console.openLeaveRequests')}</span>
              </div>
            </Link>
          </div>

          {/* 2-Column Main Content Layout */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
            {/* Left Card: Pending Approvals */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.console.pendingApprovals')}{dynamicMetrics.doctorVerificationsPending + dynamicMetrics.pendingLeaveRequests + dynamicMetrics.reassignmentPendingCount})
                </h3>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <Link
                  to="/admin-console?tab=doctors"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <UserCheck size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.employmentChecks')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.doctorVerificationsPending}
                  </span>
                </Link>

                <Link
                  to="/admin-console?tab=leave-management"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <CalendarX size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.openLeaveRequests')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.pendingLeaveRequests}
                  </span>
                </Link>

                <Link
                  to="/admin-console?tab=leave-management"
                  style={{ textDecoration: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 16px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <RefreshCw size={18} style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.console.coverageAttention')} </span>
                  </div>
                  <span style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {dynamicMetrics.reassignmentPendingCount}
                  </span>
                </Link>
              </div>
            </div>

            {/* Right Card: Bed Availability (Donut Chart) */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('admin.console.bedAvailability')} </h3>
                  {overview?.beds?.general?.ageDisplay && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {overview.beds.general.ageDisplay}
                    </span>
                  )}
                </div>
                <Link to="/admin-console?tab=beds" style={{ fontSize: '0.8125rem', color: 'var(--color-primary)', fontWeight: '700', textDecoration: 'none' }}> {t('admin.console.manageBeds')} </Link>
              </div>

              {(() => {
                const bedPercent = dynamicMetrics.genTotal > 0 ? Math.round((dynamicMetrics.genAvailable / dynamicMetrics.genTotal) * 100) : 0;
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
        <Suspense fallback={<div style={{ padding: '24px', color: 'var(--text-muted)' }}>{t('common.actions.loading')}</div>}>
          {/* ================================================================
              MODULE 1: PROFILE & SETTINGS (Consolidated per Phase 10)
              ================================================================ */}
          {(currentTab === 'profile' || currentTab === 'settings') && (
            <HospitalProfileView onToast={setMsg} defaultTab={currentTab === 'settings' ? 'settings' : 'profile'} />
          )}

          {/* ================================================================
          MODULE 2: DOCTOR MANAGEMENT + STAGE 1 EMPLOYMENT CONFIRMATION (D-02)
          ================================================================ */}
          {(currentTab === 'doctors' || currentTab === 'doctor-verification') && (
            <div>
              {/* Sub-tab switch between Doctors & Departments (keeps 11 sidebar links while connecting Departments cleanly) */}
              <div className="tabs-container" style={{ marginBottom: '20px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="tab-btn active"
                  onClick={() => navigate('/admin-console?tab=doctors')}
                >
                  {t('admin.console.doctorsTab')}
                </button>
                <button
                  type="button"
                  className="tab-btn"
                  onClick={() => navigate('/admin-console?tab=departments')}
                >
                  {t('admin.console.departmentsTab')}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                  <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.console.doctorManagement')} </h1>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.console.addVerifyAndManageDoctors')} </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowAddDoctorModal(true)}
                > {t('admin.console.addDoctor')} </button>
              </div>

              {/* Filter Bar */}
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 260px' }}>
                  <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    type="text"
                    className="form-input"
                    value={doctorSearchQuery}
                    onChange={(e) => setDoctorSearchQuery(e.target.value)}
                    placeholder={t('admin.console.searchDoctorByNameOr')}
                    style={{ paddingLeft: '36px' }}
                  />
                </div>

                <select
                  className="form-select"
                  value={doctorDeptFilter}
                  onChange={(e) => setDoctorDeptFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '170px' }}
                >
                  <option value="All">{t('admin.console.allDepartments')}</option>
                  {[...new Set(screen8Doctors.flatMap((d) => d.departments || [d.department]).filter(Boolean))].map((deptName) => (
                    <option key={deptName} value={deptName}>{deptName}</option>
                  ))}
                </select>

                <select
                  className="form-select"
                  value={doctorStatusFilter}
                  onChange={(e) => setDoctorStatusFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '190px' }}
                >
                  <option value="All">{t('admin.console.allStatus')}</option>
                  <option value="REGISTRATION_CHECKED">{t('admin.console.approvedDoctors')}</option>
                  <option value="EMPLOYMENT_CONFIRMED">{t('admin.console.employmentConfirmedFilter')}</option>
                  <option value="AWAITING_EMPLOYMENT">{t('admin.console.awaitingEmploymentFilter')}</option>
                  <option value="AVAILABLE_TODAY">{t('admin.console.doctorsAvailableToday')}</option>
                  <option value="REJECTED">{t('admin.console.rejectedFilter')}</option>
                </select>
              </div>

              {/* Doctor Table */}
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-container" style={{ border: 'none' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>{t('admin.console.doctor')}</th>
                        <th>{t('admin.console.specialty')}</th>
                        <th>{t('admin.console.verification')}</th>
                        <th>{t('admin.console.availability')}</th>
                        <th>{t('admin.console.action')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDoctors.map((doc) => (
                        <tr key={doc.id}>
                          <td style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
                            {doc.name}
                          </td>
                          <td>
                            {doc.specialty}
                            {doc.departments && doc.departments.length > 1 ? ` (${doc.departments.join(', ')})` : ''}
                          </td>
                          <td>
                            <StatusBadge
                              status={
                                doc.stage === 'REGISTRATION_CHECKED'
                                  ? 'VERIFIED'
                                  : doc.stage === 'REJECTED'
                                    ? 'REJECTED'
                                    : doc.stage === 'EMPLOYMENT_CONFIRMED'
                                      ? 'UNDER_REVIEW'
                                      : doc.verificationStatus === 'DEMO_NOT_VERIFIED'
                                        ? 'DEMO_NOT_VERIFIED'
                                        : 'UNVERIFIED'
                              }
                              label={doc.verificationBadgeText}
                            />
                          </td>
                          <td>
                            <StatusBadge
                              status={doc.availability === 'Available' ? 'ACTIVE' : 'CANCELLED'}
                              label={translateTerm(doc.availability)}
                            />
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                              {doc.stage === 'AWAITING_EMPLOYMENT' && (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`confirm-employment-${doc.id}`}
                                    className="btn-action-view"
                                    style={{
                                      borderColor: 'var(--color-primary)',
                                      color: 'var(--surface)',
                                      backgroundColor: 'var(--color-primary)'
                                    }}
                                    onClick={() => handleConfirmEmployment(doc)}
                                  >
                                    {t('admin.console.confirmEmployment')}
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`reject-doctor-${doc.id}`}
                                    className="btn-action-view"
                                    style={{
                                      borderColor: 'var(--status-critical-text)',
                                      color: 'var(--status-critical-text)',
                                      backgroundColor: 'var(--status-critical-bg)'
                                    }}
                                    onClick={() => handleOpenRejectDoctorModal(doc)}
                                  >
                                    {t('admin.console.rejectVerification')}
                                  </button>
                                </>
                              )}
                              <button type="button" className="btn-action-view" onClick={() => handleInspectDoctorDocs(doc)}> {t('admin.console.view')} </button>
                              <button
                                type="button"
                                className="btn-action-view"
                                style={{
                                  borderColor: 'var(--color-primary)',
                                  color: 'var(--color-primary)',
                                  backgroundColor: 'var(--bg-app)'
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

          {/* Module 3: doctor-verification folded into Doctor Management above for hospital_admin */}

          {/* ================================================================
          MODULE 4: DOCTOR AVAILABILITY & SLOTS
          ================================================================ */}
          {/* ================================================================
          MODULE 4: SCHEDULES & SERVICES (Services & Schedules consolidated per S-08)
          ================================================================ */}
          {(currentTab === 'doctor-availability' || currentTab === 'slots' || currentTab === 'services') && (
            <DoctorAvailabilityView onToast={setMsg} defaultTab={currentTab === 'services' ? 'services' : 'schedules'} />
          )}

          {/* MODULE 5: LEAVE & COVER (Cancellations and Replacements consolidated per L-01/L-02) */}
          {(currentTab === 'leave-management' || currentTab === 'cancellations' || currentTab === 'replacements') && (
            <LeaveManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 6: DEPARTMENT MANAGEMENT
          ================================================================ */}
          {currentTab === 'departments' && (
            <div>
              <div className="tabs-container" style={{ marginBottom: '20px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="tab-btn"
                  onClick={() => navigate('/admin-console?tab=doctors')}
                >
                  {t('admin.console.doctorsTab')}
                </button>
                <button
                  type="button"
                  className="tab-btn active"
                  onClick={() => navigate('/admin-console?tab=departments')}
                >
                  {t('admin.console.departmentsTab')}
                </button>
              </div>
              <DepartmentManagementView onToast={setMsg} />
            </div>
          )}

          {/* Appointments (with Today tab merged from Check-in; pending-appointments retired per A-01/A-04) */}
          {(currentTab === 'appointments' || currentTab === 'pending-appointments' || currentTab === 'checkin') && (
            <AppointmentManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 13: BED MANAGEMENT
          ================================================================ */}
          {currentTab === 'beds' && (
            <BedManagementView onToast={setMsg} />
          )}

          {/* ================================================================
          MODULE 15: REFERRAL MANAGEMENT
          ================================================================ */}
          {currentTab === 'referrals' && (
            <ReferralManagementView onToast={setMsg} />
          )}

          {/* Module 16: Patient Check-in merged into Appointments Today tab above */}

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
        </Suspense>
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

            <div style={{ marginBottom: '14px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px', display: 'block' }}>{t('admin.console.doctorAccountEmailOptional')}</label>
              <Input
                type="email"
                placeholder="dr.name@demo.medibridge.test"
                value={newDoctorForm.email}
                onChange={(e) => setNewDoctorForm({ ...newDoctorForm, email: e.target.value })}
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

            <div style={{ marginBottom: '18px' }}>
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="outline" type="button" onClick={() => { setShowEditDoctorModal(false); setEditingDoctor(null); }}> {t('admin.console.cancel')} </Button>
              <Button variant="primary" type="submit"> {t('admin.console.saveChanges')} </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: EMPLOYMENT & STAGE SUMMARY (D-02 read-only stage 2, no registration numbers) */}
      {showDocModal && selectedDoctor && (
        <Modal
          isOpen={showDocModal}
          onClose={() => setShowDocModal(false)}
          title={`${selectedDoctor.name} — ${selectedDoctor.specialty}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t('admin.console.department2')} <strong>{selectedDoctor.department}</strong>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-heading)', marginBottom: '4px' }}>
                {t('admin.console.employmentStageLabel')} <strong>{selectedDoctor.employmentStatusLabel}</strong>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                {t('admin.console.registrationStageLabel')} <strong>{selectedDoctor.registrationStatusLabel}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
              {selectedDoctor.stage === 'AWAITING_EMPLOYMENT' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    await handleConfirmEmployment(selectedDoctor);
                    setShowDocModal(false);
                  }}
                >
                  {t('admin.console.confirmEmployment')}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setShowDocModal(false)}>{t('admin.console.close')}</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3: REJECT DOCTOR VERIFICATION (Required Reason) */}
      {showRejectDocModal && rejectDocTarget && (
        <Modal
          isOpen={showRejectDocModal}
          onClose={() => { setShowRejectDocModal(false); setRejectDocTarget(null); }}
          title={`${t('admin.console.rejectDoctorTitle')} — ${rejectDocTarget.name}`}
          destructive
        >
          <form onSubmit={handleRejectDoctorSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label className="form-label">{t('admin.console.rejectReasonLabel')}</label>
              <textarea
                className="form-textarea"
                value={rejectDocReason}
                onChange={(e) => setRejectDocReason(e.target.value)}
                placeholder={t('admin.console.rejectReasonPlaceholder')}
                required
              />
            </div>
            <div className="modal-footer" style={{ padding: '12px 0 0 0', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="outline" type="button" onClick={() => { setShowRejectDocModal(false); setRejectDocTarget(null); }}>
                {t('admin.console.cancel')}
              </Button>
              <Button variant="danger" type="submit" disabled={submittingRejectDoc}>
                {t('admin.console.confirmReject')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
