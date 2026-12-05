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
import { generatePrescriptionPDF } from '../utils/prescriptionPdf';
import {
  Calendar,
  Clock,
  Video,
  Building2,
  FileText,
  ShieldCheck,
  AlertTriangle,
  Send,
  Lock,
  User,
  CheckCircle,
  XCircle,
  Phone,
  Search,
  RefreshCw,
  PlusCircle,
  FileCheck,
  Eye,
  X,
  Stethoscope,
  Info,
  Check,
  UserCheck,
  Bell,
  Settings,
  Download,
  Trash2,
  CalendarCheck,
  PhoneCall,
  Activity,
  Layers,
  Sparkles,
  HelpCircle,
  ChevronRight,
  Filter,
  Save,
  Printer,
  Pill,
  Award,
  CheckSquare,
  MessageSquare
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatDate, formatTime, formatDateTime, formatSlotDateTime } from '../utils/formatters';
import { publishSync, subscribeSync } from '../utils/syncBus';

export default function DoctorPortalPage() {
  const { t } = useTranslation();
  const { user, updateUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Helper for computing dynamic doctor initials (e.g. "Dr. Ramesh Kumar" -> "RK", "Dr. Sundar" -> "SM" / "SU")
  const getDoctorInitials = (name) => {
    if (!name) return 'DR';
    const clean = name.replace(/^Dr\.?\s*/i, '').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    if (parts[0] && parts[0].length >= 2) {
      return parts[0].substring(0, 2).toUpperCase();
    }
    return (parts[0] ? parts[0][0] : 'D').toUpperCase();
  };

  // Tab from URL (?tab=desk, ?tab=availability, ?tab=prescriptions, ?tab=referrals, ?tab=followups, ?tab=notifications, ?tab=credentials, ?tab=settings)
  const searchParams = new URLSearchParams(location.search);
  const currentTab = searchParams.get('tab') || 'dashboard';

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);

  // ==========================================================================
  // 1. DASHBOARD & CLINICAL SCHEDULE (Loaded from MongoDB /api/v1/doctor/*)
  // ==========================================================================
  const [confirmedCount, setConfirmedCount] = useState(0);

  const [cancelModalAppt, setCancelModalAppt] = useState(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [cancelIdempotencyKey, setCancelIdempotencyKey] = useState('');
  const [cancellingAppt, setCancellingAppt] = useState(false);

  const handleDoctorApptStatus = async (apt, nextStatus, labelText) => {
    try {
      await api.patch(`/doctor/appointments/${apt.id}/status`, {
        status: nextStatus,
        version: apt.version,
        outcomeSummary: `Doctor updated status to ${nextStatus}`
      });
      await loadDoctorClinicalData();
      publishSync(['appointments', 'dashboard', 'notifications', 'reports']);
      setMsg({ type: 'success', text: labelText || `Updated ${apt.patient} to ${nextStatus}.` });
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Unable to update appointment status.' });
    }
  };

  const handleConfirmDoctorCancel = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!cancelModalAppt) return;
    if (cancelReasonInput.trim().length < 3) {
      setMsg({ type: 'error', text: t('doctor.portal.cancelReasonRequired') });
      return;
    }
    setCancellingAppt(true);
    try {
      const res = await api.post(`/doctor/appointments/${cancelModalAppt.id}/cancel`, {
        reason: cancelReasonInput.trim(),
        version: cancelModalAppt.version,
        idempotencyKey: cancelIdempotencyKey
      });
      if (!res.data?.success) {
        throw new Error(res.data?.error?.message || 'Unable to cancel appointment.');
      }
      await loadDoctorClinicalData();
      publishSync(['appointments', 'schedules', 'dashboard', 'notifications', 'reports']);
      setMsg({
        type: 'success',
        text: res.data?.message || `Cancelled appointment for ${cancelModalAppt.patient} and released slot.`
      });
      setCancelModalAppt(null);
      setCancelReasonInput('');
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || err.message || 'Unable to cancel appointment.'
      });
    } finally {
      setCancellingAppt(false);
    }
  };

  // ==========================================================================
  // 2. UNIFIED APPOINTMENTS & CLINICAL DESK
  // ==========================================================================
  const [apptSubTab, setApptSubTab] = useState('today'); // 'today', 'pending', 'teleconsult', 'history'
  const [screen5Appointments, setScreen5Appointments] = useState([]);

  // Active Patient for Clinical Consultation Desk (Room 204)
  const [activeDeskPatient, setActiveDeskPatient] = useState(null);

  // ==========================================================================
  // 3. AVAILABILITY & DUTY SCHEDULE (Loaded from /api/v1/doctor/leave-requests)
  // ==========================================================================
  const [isDoctorAvailable, setIsDoctorAvailable] = useState(true);
  const [togglingDuty, setTogglingDuty] = useState(false);

  const handleToggleDutyStatus = async () => {
    if (togglingDuty) return;
    setTogglingDuty(true);
    try {
      const nextDuty = !isDoctorAvailable;
      const res = await api.patch('/doctor/duty-status', { isOnDuty: nextDuty });
      if (!res.data?.success) {
        throw new Error(res.data?.error?.message || 'Unable to update duty status.');
      }
      setIsDoctorAvailable(res.data.data?.isOnDuty !== false);
      await loadDoctorClinicalData();
      publishSync(['doctors', 'schedules', 'dashboard', 'departments']);
      setMsg({
        type: 'success',
        text: res.data.message || t('doctor.portal.dutyStatusUpdated')
      });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || err.message || 'Unable to update duty status.'
      });
    } finally {
      setTogglingDuty(false);
    }
  };
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [doctorSlots, setDoctorSlots] = useState([]);
  const [slotInspectDate, setSlotInspectDate] = useState(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0]);
  const [savingScheduleCfg, setSavingScheduleCfg] = useState(false);
  const [scheduleCfgForm, setScheduleCfgForm] = useState({
    slotDurationMinutes: 30,
    morningEnabled: true,
    morningStart: '08:30',
    morningEnd: '12:00',
    afternoonEnabled: true,
    afternoonStart: '13:30',
    afternoonEnd: '16:00',
    eveningEnabled: true,
    eveningStart: '17:00',
    eveningEnd: '20:00'
  });

  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveType, setLeaveType] = useState('Casual / Personal Leave');
  const [leaveStartDate, setLeaveStartDate] = useState(() => new Date(Date.now() + 86400000).toISOString().split('T')[0]);
  const [leaveEndDate, setLeaveEndDate] = useState(() => new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0]);
  const [coveringDoctor, setCoveringDoctor] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [emergencyLeaveContact, setEmergencyLeaveContact] = useState(user?.phone || '');
  const [leavePreview, setLeavePreview] = useState({ affectedCount: 0, affectedAppointments: [], coveringCandidates: [] });
  const [leavePreviewLoading, setLeavePreviewLoading] = useState(false);

  const fetchLeavePreview = async (start, end) => {
    if (!start || !end) return;
    setLeavePreviewLoading(true);
    try {
      const res = await api.get('/doctor/leave-requests/preview', {
        params: { startDate: start, endDate: end }
      });
      if (res.data?.success && res.data?.data) {
        const previewData = res.data.data;
        setLeavePreview(previewData);
        const candidates = previewData.coveringCandidates || [];
        setCoveringDoctor((prev) => {
          if (prev && candidates.some((c) => String(c.id) === String(prev))) return prev;
          const best = candidates.find((c) => c.hasEnoughSlots) || candidates[0];
          return best ? String(best.id) : '';
        });
      }
    } catch {
      setLeavePreview({ affectedCount: 0, affectedAppointments: [], coveringCandidates: [] });
    } finally {
      setLeavePreviewLoading(false);
    }
  };

  useEffect(() => {
    if (showLeaveModal) {
      fetchLeavePreview(leaveStartDate, leaveEndDate);
    }
  }, [showLeaveModal, leaveStartDate, leaveEndDate]);

  const calculateLeaveDays = (start, end) => {
    if (!start || !end) return 1;
    const d1 = new Date(start);
    const d2 = new Date(end);
    const diff = Math.max(0, d2 - d1);
    return Math.ceil(diff / (1000 * 60 * 60 * 24)) + 1;
  };

  const handleRequestLeave = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!leaveStartDate || !leaveEndDate) {
      setMsg({ type: 'error', text: t('doctor.portal.pleaseSelectBothStartDate') });
      return;
    }

    const durationDays = calculateLeaveDays(leaveStartDate, leaveEndDate);
    try {
      await api.post('/doctor/leave-request', {
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        leaveType,
        coveringDoctorId: coveringDoctor || null,
        emergencyContact: emergencyLeaveContact,
        reason: leaveReason || `${leaveType} (${durationDays} day window)`,
        idempotencyKey: `lv-${leaveStartDate}-${leaveEndDate}-${Date.now()}`
      });
      await loadDoctorClinicalData();
      publishSync(['leaves', 'schedules', 'appointments', 'doctors', 'dashboard', 'notifications']);
      setShowLeaveModal(false);
      setLeaveReason('');
      setMsg({
        type: 'success',
        text: t('doctor.portal.leaveSubmittedMsg', {
          start: leaveStartDate,
          end: leaveEndDate,
          days: durationDays
        })
      });
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to submit leave request.' });
    }
  };

  // ==========================================================================
  // 4. PRESCRIPTIONS & CLINICAL DESK STATE (server-driven, empty by default)
  // ==========================================================================
  const [prescriptionsList, setPrescriptionsList] = useState([]);
  const [rxSearch, setRxSearch] = useState('');
  const [rxStatusFilter, setRxStatusFilter] = useState('ALL');
  const [selectedRxForView, setSelectedRxForView] = useState(null);
  const [showAddRxModal, setShowAddRxModal] = useState(false);
  const [newRxPatient, setNewRxPatient] = useState('');
  const [newRxDiagnosis, setNewRxDiagnosis] = useState('');
  const [newRxDrug, setNewRxDrug] = useState('');
  const [newRxDose, setNewRxDose] = useState('');
  const [newRxFreq, setNewRxFreq] = useState('');
  const [newRxDuration, setNewRxDuration] = useState('');

  const [deskNote, setDeskNote] = useState({
    chiefComplaint: '',
    diagnosis: '',
    examinationFindings: '',
    vitals: { bp: '', pulse: '', spO2: '', temp: '', weight: '' }
  });
  const [deskMedications, setDeskMedications] = useState([]);
  const [deskNewMed, setDeskNewMed] = useState({ name: '', dose: '', freq: '', duration: '' });
  const [deskVaultRecords, setDeskVaultRecords] = useState([]);
  const [deskVaultError, setDeskVaultError] = useState('');
  const [deskVaultLoading, setDeskVaultLoading] = useState(false);
  const [deskNoteSaving, setDeskNoteSaving] = useState(false);
  const [deskNoteSavedAt, setDeskNoteSavedAt] = useState(null);
  const [deskShowVault, setDeskShowVault] = useState(false);

  const openClinicalDesk = async (apt) => {
    setActiveDeskPatient(apt);
    setDeskNote({
      chiefComplaint: '',
      diagnosis: '',
      examinationFindings: '',
      vitals: { bp: '', pulse: '', spO2: '', temp: '', weight: '' }
    });
    setDeskNewMed({ name: '', dose: '', freq: '', duration: '' });
    setDeskVaultRecords([]);
    setDeskVaultError('');
    setDeskShowVault(false);
    setDeskNoteSavedAt(null);

    const existingRxForAppt = prescriptionsList.find((rx) => String(rx.appointmentId || '') === String(apt.id || ''));
    setDeskMedications(existingRxForAppt?.medications || []);

    if (/^[a-f\d]{24}$/i.test(String(apt.id))) {
      try {
        const res = await api.get(`/doctor/appointments/${apt.id}/notes`);
        const saved = res.data?.data?.note || res.data?.data;
        if (saved) {
          setDeskNote({
            chiefComplaint: saved.chiefComplaint || saved.content || '',
            diagnosis: saved.diagnosis || '',
            examinationFindings: saved.examinationFindings || '',
            vitals: {
              bp: saved.vitals?.bp || '',
              pulse: saved.vitals?.pulse || '',
              spO2: saved.vitals?.spO2 || '',
              temp: saved.vitals?.temp || '',
              weight: saved.vitals?.weight || ''
            }
          });
          setDeskNoteSavedAt(saved.updatedAt || saved.savedAt || null);
        }
      } catch {
        // Keep fields empty if none saved yet
      }
    }
  };

  const fetchDeskVault = async (patientProfileId) => {
    if (!patientProfileId) {
      setDeskVaultRecords([]);
      setDeskVaultError(t('doctor.portal.consentRequiredForVault'));
      return;
    }
    setDeskVaultLoading(true);
    setDeskVaultError('');
    try {
      const res = await api.get(`/vault/records?patientProfileId=${patientProfileId}`);
      const payloadData = res.data?.data;
      setDeskVaultRecords(Array.isArray(payloadData) ? payloadData : (payloadData?.records || []));
    } catch (err) {
      setDeskVaultRecords([]);
      setDeskVaultError(
        err.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault')
      );
    } finally {
      setDeskVaultLoading(false);
    }
  };

  const handleSaveDeskNotes = async () => {
    if (!activeDeskPatient?.id || !/^[a-f\d]{24}$/i.test(String(activeDeskPatient.id))) return false;
    setDeskNoteSaving(true);
    try {
      const res = await api.post(`/doctor/appointments/${activeDeskPatient.id}/notes`, {
        chiefComplaint: deskNote.chiefComplaint,
        diagnosis: deskNote.diagnosis,
        examinationFindings: deskNote.examinationFindings,
        vitals: deskNote.vitals,
        isDraft: false
      });
      setDeskNoteSavedAt(res.data?.data?.updatedAt || new Date().toISOString());
      setMsg({ type: 'success', text: t('doctor.portal.clinicalNotesSaved') });
      return true;
    } catch (err) {
      setMsg({ type: 'error', text: err.response?.data?.error?.message || t('doctor.portal.failedToSaveClinicalNotes') });
      return false;
    } finally {
      setDeskNoteSaving(false);
    }
  };

  // ==========================================================================
  // 5. FOLLOW-UPS DEMO DATA
  // ==========================================================================
  const [followupsList, setFollowupsList] = useState([]);
  const [isDemoModeRuntime, setIsDemoModeRuntime] = useState(false);

  const isFollowupTeleJoinable = (scheduledDate, scheduledTime) => {
    if (isDemoModeRuntime) return true;
    if (!scheduledDate || !scheduledTime) return false;
    const m = /^(\d{1,2}):(\d{2})/.exec(String(scheduledTime).trim());
    if (!m) return false;
    const startMs = new Date(`${String(scheduledDate).slice(0, 10)}T${m[1].padStart(2, '0')}:${m[2]}:00+05:30`).getTime();
    if (!Number.isFinite(startMs)) return false;
    const nowMs = Date.now();
    return nowMs >= startMs - 10 * 60 * 1000 && nowMs <= startMs + 90 * 60 * 1000;
  };

  // ==========================================================================
  // 6. REFERRALS (Loaded from MongoDB /api/v1/referrals)
  // ==========================================================================
  const [referralsList, setReferralsList] = useState([]);
  const [networkHospitals, setNetworkHospitals] = useState([]);
  const [showCreateRefModal, setShowCreateRefModal] = useState(false);
  const [refPatientProfileId, setRefPatientProfileId] = useState('');
  const [refDestination, setRefDestination] = useState('');
  const [refSpecialty, setRefSpecialty] = useState('Cardiology');
  const [refPriority, setRefPriority] = useState('ROUTINE');
  const [refClinicalSummary, setRefClinicalSummary] = useState('');
  const [refActionLoadingId, setRefActionLoadingId] = useState(null);
  const [sharedConsents, setSharedConsents] = useState([]);
  const [sharedAccessLogs, setSharedAccessLogs] = useState([]);
  const [activeConsentInspect, setActiveConsentInspect] = useState(null);
  const [sharedVaultRecords, setSharedVaultRecords] = useState([]);
  const [sharedVaultError, setSharedVaultError] = useState('');
  const [sharedVaultLoading, setSharedVaultLoading] = useState(false);

  const handleInspectSharedVault = async (consentItem) => {
    setActiveConsentInspect(consentItem);
    setSharedVaultRecords([]);
    setSharedVaultError('');
    setSharedVaultLoading(true);
    try {
      const res = await api.get(`/vault/records?patientProfileId=${consentItem.patientProfileId}`);
      const payloadData = res.data?.data;
      setSharedVaultRecords(Array.isArray(payloadData) ? payloadData : (payloadData?.records || []));
      const refreshConsents = await api.get('/doctor/consents').catch(() => null);
      if (refreshConsents?.data?.success && refreshConsents.data.data) {
        setSharedConsents(refreshConsents.data.data.consents || []);
        setSharedAccessLogs(refreshConsents.data.data.accessLogs || []);
      }
    } catch (err) {
      setSharedVaultError(err.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault'));
      const refreshConsents = await api.get('/doctor/consents').catch(() => null);
      if (refreshConsents?.data?.success && refreshConsents.data.data) {
        setSharedConsents(refreshConsents.data.data.consents || []);
        setSharedAccessLogs(refreshConsents.data.data.accessLogs || []);
      }
    } finally {
      setSharedVaultLoading(false);
    }
  };

  const handleReferralTransition = async (refItem, endpointAction, payload = {}) => {
    setRefActionLoadingId(refItem.id);
    try {
      await api.patch(`/referrals/${refItem.id}/${endpointAction}`, {
        ...payload,
        idempotencyKey: `ref-${endpointAction}-${refItem.id}-${refItem.status}`
      });
      await loadDoctorClinicalData();
      setMsg({
        type: 'success',
        text: t('doctor.portal.referralUpdatedMsg', { num: refItem.referralNo })
      });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || t('doctor.portal.failedToUpdateReferral')
      });
    } finally {
      setRefActionLoadingId(null);
    }
  };

  const loadDoctorClinicalData = async (overrideSlotDate) => {
    try {
      const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
      const activeSlotDate = overrideSlotDate || slotInspectDate || todayStr;
      const [schedRes, leaveRes, refOutRes, refInRes, hospRes, notifRes, cfgRes, slotsRes, rxRes, followUpsRes, docsRes, consentsRes, demoCfgRes] = await Promise.all([
        api.get('/doctor/schedule?tab=all').catch(() => null),
        api.get('/doctor/leave-requests').catch(() => null),
        api.get('/referrals?type=outgoing').catch(() => null),
        api.get('/referrals?type=incoming').catch(() => null),
        api.get('/search?limit=50').catch(() => null),
        api.get('/doctor/notifications').catch(() => null),
        api.get('/doctor/schedule-config').catch(() => null),
        api.get('/doctor/slots', { params: { date: activeSlotDate } }).catch(() => null),
        api.get('/doctor/prescriptions').catch(() => null),
        api.get('/doctor/followups').catch(() => null),
        api.get('/doctor/documents').catch(() => null),
        api.get('/doctor/consents').catch(() => null),
        api.get('/auth/demo-config').catch(() => null)
      ]);
      if (demoCfgRes?.data) {
        setIsDemoModeRuntime(Boolean(demoCfgRes.data.demoMode));
      }
      if (consentsRes?.data?.success && consentsRes.data.data) {
        setSharedConsents(consentsRes.data.data.consents || []);
        setSharedAccessLogs(consentsRes.data.data.accessLogs || []);
      }
      if (docsRes?.data?.success && Array.isArray(docsRes.data.data)) {
        setCredentialDocs(docsRes.data.data);
      }

      if (followUpsRes?.data?.success && Array.isArray(followUpsRes.data.data)) {
        const realFollowUps = followUpsRes.data.data.map((f) => {
          let ageYears = null;
          if (f.patientProfileId?.dateOfBirth) {
            const dob = new Date(f.patientProfileId.dateOfBirth);
            if (!Number.isNaN(dob.getTime())) {
              ageYears = Math.abs(new Date(Date.now() - dob.getTime()).getUTCFullYear() - 1970);
            }
          }
          const gStr = f.patientProfileId?.gender
            ? `${String(f.patientProfileId.gender).charAt(0).toUpperCase()}${String(f.patientProfileId.gender).slice(1).toLowerCase()}`
            : '';
          const ageLabel = [ageYears != null ? `${ageYears} yrs` : '', gStr].filter(Boolean).join(' • ') || t('doctor.portal.patient');
          return {
            id: f._id,
            appointmentId: f.appointmentId?._id || f.appointmentId || null,
            patientName: f.patientProfileId?.fullName || 'Patient',
            age: ageLabel,
            title: f.title,
            scheduledDate: f.scheduledDate,
            scheduledTime: f.scheduledTime,
            date: formatSlotDateTime(f.scheduledDate, f.scheduledTime) || `${f.scheduledDate}${f.scheduledTime ? `, ${f.scheduledTime}` : ''}`,
            mode: f.mode === 'teleconsult' ? 'Online' : 'In-Person',
            priority: f.priority === 'HIGH_PRIORITY' ? 'High Priority' : 'Routine',
            status: f.status === 'COMPLETED' ? 'Completed' : f.status === 'CANCELLED' ? 'Cancelled' : 'Scheduled',
            notes: f.instructions || ''
          };
        });
        setFollowupsList(realFollowUps);
      }

      if (schedRes?.data?.success) {
        const rawAppts = Array.isArray(schedRes.data.data)
          ? schedRes.data.data
          : schedRes.data.data?.appointments || [];
        const mappedAppts = rawAppts.map((a) => {
          const ageText = a.patientAge != null ? `${a.patientAge}` : '';
          const genderText = a.patientProfileId?.gender
            ? `${String(a.patientProfileId.gender).charAt(0).toUpperCase()}${String(a.patientProfileId.gender).slice(1).toLowerCase()}`
            : '';
          return {
            id: a._id,
            version: a.version,
            patientProfileId: a.patientProfileId?._id || a.patientProfileId,
            referenceNumber: a.referenceNumber,
            date: a.date,
            time: a.startTime,
            patient: a.patientProfileId?.fullName || 'Patient',
            patientAgeDisplay: [ageText, genderText].filter(Boolean).join(' / '),
            coveringForDoctorName: a.coveringForDoctorId?.name || '',
            mode: a.type === 'consultation_tele' || a.type === 'TELECONSULT' ? 'Online' : 'In-Person',
            reason: a.followUpNotes || a.serviceId?.name || a.referenceNumber || 'Consultation',
            status:
              a.status === 'COMPLETED'
                ? 'Completed'
                : a.status === 'IN_CONSULTATION'
                  ? 'In Progress'
                  : a.status === 'CANCELLED'
                    ? 'Cancelled'
                    : a.status === 'REASSIGNMENT_PENDING'
                      ? 'Pending'
                      : 'Confirmed',
            rawStatus: a.status,
            actionType: a.type === 'consultation_tele' || a.type === 'TELECONSULT' ? 'consult' : 'view',
            sub: a.date === todayStr ? 'today' : a.status === 'COMPLETED' ? 'history' : 'upcoming'
          };
        });
        setScreen5Appointments(mappedAppts);
        setConfirmedCount(rawAppts.filter((a) => ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED'].includes(a.status)).length);
        if (mappedAppts.length && !refPatientProfileId) {
          setRefPatientProfileId(mappedAppts[0].patientProfileId || '');
        }
      }

      if (leaveRes?.data?.success) {
        setLeaveRequests(
          (leaveRes.data.data || []).map((l) => ({
            id: l._id,
            startDate: l.startDate,
            endDate: l.endDate,
            dates: `${l.startDate} to ${l.endDate}`,
            type: l.leaveType || t('doctor.portal.leaveRequestDefaultType'),
            duration: calculateLeaveDays(l.startDate, l.endDate),
            reason: l.reason,
            status: l.status === 'RECORDED_BY_ADMIN' ? 'APPROVED' : l.status === 'DECLINED' ? 'REJECTED' : 'PENDING',
            coveringDoctor: l.coveringDoctorId?.name || l.coveringDoctorName || '',
            affectedCount: l.affectedAppointmentsCount || 0
          }))
        );
      }

      if (notifRes?.data?.success && Array.isArray(notifRes.data.data)) {
        const dbNotifs = notifRes.data.data.map((n) => ({
          id: n._id,
          type: n.type || 'APPOINTMENT',
          title: n.title,
          time: n.createdAt ? formatDateTime(n.createdAt) : '',
          message: n.message,
          read: Boolean(n.isRead)
        }));
        setNotificationsList(dbNotifs);
      }

      if (cfgRes?.data?.success && cfgRes.data.data?.scheduleConfig) {
        if (cfgRes.data.data.isOnDuty !== undefined) {
          setIsDoctorAvailable(cfgRes.data.data.isOnDuty !== false);
        }
        const sc = cfgRes.data.data.scheduleConfig;
        setScheduleCfgForm({
          slotDurationMinutes: sc.slotDurationMinutes || 30,
          morningEnabled: sc.sessions?.morning?.enabled !== false,
          morningStart: sc.sessions?.morning?.startTime || sc.sessions?.morning?.start || '08:30',
          morningEnd: sc.sessions?.morning?.endTime || sc.sessions?.morning?.end || '12:00',
          afternoonEnabled: sc.sessions?.afternoon?.enabled !== false,
          afternoonStart: sc.sessions?.afternoon?.startTime || sc.sessions?.afternoon?.start || '13:30',
          afternoonEnd: sc.sessions?.afternoon?.endTime || sc.sessions?.afternoon?.end || '16:00',
          eveningEnabled: sc.sessions?.evening?.enabled !== false,
          eveningStart: sc.sessions?.evening?.startTime || sc.sessions?.evening?.start || '17:00',
          eveningEnd: sc.sessions?.evening?.endTime || sc.sessions?.evening?.end || '20:00'
        });
      }

      if (slotsRes?.data?.success) {
        if (slotsRes.data.isOnDuty !== undefined) {
          setIsDoctorAvailable(slotsRes.data.isOnDuty !== false);
        }
        setDoctorSlots(slotsRes.data.data || []);
      }

      if (rxRes?.data?.success && Array.isArray(rxRes.data.data)) {
        const dbRx = rxRes.data.data.map((rx) => ({
          id: rx._id,
          appointmentId: rx.appointmentId || null,
          patientProfileId: rx.patientProfileId || null,
          patientCode: rx.patientCode || `MB-PAT-${String(rx.patientProfileId || rx._id).slice(-8).toUpperCase()}`,
          doctorName: rx.doctorName || '',
          rxNumber: rx.rxNumber,
          patientName: rx.patientName,
          patientAge: rx.patientAge || '—',
          date: rx.date,
          followUpDate: rx.followUpDate || '',
          diagnosis: rx.diagnosis,
          instructions: rx.instructions || '',
          status: rx.status || t('doctor.portal.savedToPatientVaultStatus'),
          isDemo: Boolean(rx.isDemo),
          medications: rx.medications || []
        }));
        setPrescriptionsList(dbRx);
      }

      const refOutRaw = refOutRes?.data?.data || [];
      const refInRaw = refInRes?.data?.data || [];
      const refInIds = new Set(refInRaw.map((r) => r._id));
      const combinedRefs = [...refInRaw, ...refOutRaw];
      const seenRef = new Set();
      const dedupRefs = [];
      for (const r of combinedRefs) {
        if (!seenRef.has(r._id)) {
          seenRef.add(r._id);
          const isTerminal = ['COMPLETED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'TRANSFERRED'].includes(r.status);
          const deadlineDate = r.responseDeadlineAt || r.slaDeadline;
          dedupRefs.push({
            id: r._id,
            referralNo: r.referralNumber,
            direction: refInIds.has(r._id) ? 'INCOMING' : 'OUTGOING',
            patientName: r.patientProfileId?.fullName || 'Patient',
            fromHospital: r.referringHospitalId?.name || 'Network Hospital',
            toHospital: r.receivingHospitalId?.name || 'Receiving Hospital',
            specialty: r.targetSpecialty,
            priority: r.priority || 'ROUTINE',
            isTerminal,
            slaCountdown: isTerminal
              ? ''
              : deadlineDate
                ? `${formatDate(deadlineDate)} ${formatTime(deadlineDate)}`
                : '',
            status: r.status
          });
        }
      }
      setReferralsList(dedupRefs);

      if (hospRes?.data?.success) {
        const hosps = (hospRes.data.data || []).map((h) => ({
          id: h.id || h._id,
          name: h.name,
          specialties: [
            ...(Array.isArray(h.specialties) ? h.specialties : []),
            ...(Array.isArray(h.departments) ? h.departments : [])
          ]
        }));
        setNetworkHospitals(hosps);
        if (hosps.length && !refDestination) {
          setRefDestination(hosps[0].id);
        }
      }
    } catch (err) {
      console.warn('[DoctorPortal] Clinical data fetch warning:', err.message);
    }
  };

  useEffect(() => {
    if (!user) return undefined;
    loadDoctorClinicalData();
    const onRealtime = () => loadDoctorClinicalData();
    const unsubSync = subscribeSync(['appointments', 'schedules', 'leaves', 'doctors', 'notifications'], onRealtime);
    window.addEventListener('focus', onRealtime);
    if (socket) {
      socket.on('appointment_updated', onRealtime);
      socket.on('slot_status_changed', onRealtime);
    }
    return () => {
      unsubSync();
      window.removeEventListener('focus', onRealtime);
      if (socket) {
        socket.off('appointment_updated', onRealtime);
        socket.off('slot_status_changed', onRealtime);
      }
    };
  }, [user?._id]);

  // ==========================================================================
  // 7. NOTIFICATIONS (Loaded from MongoDB /api/v1/doctor/notifications)
  // ==========================================================================
  const [notifFilter, setNotifFilter] = useState('all');
  const [notificationsList, setNotificationsList] = useState([]);
  const [credentialDocs, setCredentialDocs] = useState([]);

  const [doctorProfileLoaded, setDoctorProfileLoaded] = useState(false);
  const [doctorSettings, setDoctorSettings] = useState(() => ({
    fullName: user?.fullName || '',
    regNumber: '',
    councilName: '',
    councilState: '',
    qualifications: '',
    specialty: '',
    subSpecialty: '',
    designation: '',
    hospitalName: '',
    department: '',
    opdRoom: '',
    inPersonFee: '',
    teleconsultFee: '',
    slotDuration: '30 mins',
    maxDailyPatients: '24',
    officialEmail: user?.email || '',
    deskPhone: user?.phone || '',
    emergencyPhone: user?.phone || '',
    smsAlerts: true,
    whatsappLinks: true,
    emergencyTriageAlerts: true,
    twoFactorAuth: true,
    experienceYears: '',
    verificationStatus: '',
    reviewStage: 'NONE',
    employmentConfirmedAt: null,
    registrationCheckedAt: null,
    employmentStatusLabel: '',
    registrationStatusLabel: '',
    verificationBadgeText: '',
    verificationHistory: []
  }));

  const applyDoctorProfile = (doc, prevState = null) => {
    const base = prevState || doctorSettings;
    return {
      ...base,
      fullName: doc.name || base.fullName || user?.fullName || '',
      regNumber: doc.regNumber || '',
      councilName: doc.councilName || '',
      councilState: doc.councilState || '',
      qualifications: doc.qualifications || '',
      specialty: doc.specialty || '',
      subSpecialty: doc.subSpecialty || '',
      designation: doc.designation || '',
      hospitalName: doc.hospital?.name || base.hospitalName || '',
      department: doc.department || doc.specialty || '',
      opdRoom: doc.opdRoom !== undefined ? doc.opdRoom : (base.opdRoom || ''),
      inPersonFee: doc.consultationFee !== undefined ? String(doc.consultationFee) : base.inPersonFee,
      teleconsultFee: doc.teleconsultFee !== undefined ? String(doc.teleconsultFee) : (doc.consultationFee !== undefined ? String(doc.consultationFee) : base.teleconsultFee),
      officialEmail: doc.email || user?.email || base.officialEmail,
      deskPhone: doc.phone || user?.phone || base.deskPhone,
      experienceYears: doc.experienceYears !== undefined && doc.experienceYears !== null ? String(doc.experienceYears) : '',
      verificationStatus: doc.verificationStatus || 'DEMO_NOT_VERIFIED',
      reviewStage: doc.reviewStage || 'NONE',
      employmentConfirmedAt: doc.employmentConfirmedAt || null,
      registrationCheckedAt: doc.registrationCheckedAt || doc.verifiedAt || null,
      employmentStatusLabel: doc.employmentStatusLabel || '',
      registrationStatusLabel: doc.registrationStatusLabel || '',
      verificationBadgeText: doc.verificationBadgeText || 'Demo, not verified',
      verificationHistory: Array.isArray(doc.verificationHistory) ? doc.verificationHistory : []
    };
  };

  // Dynamically load doctor profile from backend database
  useEffect(() => {
    let isMounted = true;
    const loadDoctorProfile = async () => {
      try {
        const res = await api.get('/doctor/profile');
        if (res.data?.success && res.data?.data && isMounted) {
          const doc = res.data.data;
          setDoctorSettings((prev) => applyDoctorProfile(doc, prev));
          if (doc.isOnDuty !== undefined) {
            setIsDoctorAvailable(doc.isOnDuty !== false);
          }
          setDoctorProfileLoaded(true);
        }
      } catch (err) {
        if (user?.fullName && isMounted) {
          setDoctorSettings((prev) => ({
            ...prev,
            fullName: user.fullName,
            officialEmail: user.email || prev.officialEmail,
            deskPhone: user.phone || prev.deskPhone
          }));
        }
      }
    };

    if (user) {
      loadDoctorProfile();
    }
    return () => {
      isMounted = false;
    };
  }, [user?._id, user?.id, user?.fullName, user?.email]);

  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('identity'); // 'identity', 'fees', 'contact', 'alerts'

  const handleSaveDoctorSettings = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await api.patch('/doctor/profile', {
        name: doctorSettings.fullName,
        specialty: doctorSettings.specialty,
        subSpecialty: doctorSettings.subSpecialty,
        qualifications: doctorSettings.qualifications,
        regNumber: doctorSettings.regNumber,
        department: doctorSettings.department,
        opdRoom: doctorSettings.opdRoom,
        councilName: doctorSettings.councilName,
        councilState: doctorSettings.councilState,
        consultationFee: Number(doctorSettings.inPersonFee) || 500
      });
      if (!res.data?.success) {
        throw new Error(res.data?.error?.message || 'Unable to update doctor profile.');
      }
      if (res.data?.data) {
        setDoctorSettings((prev) => applyDoctorProfile(res.data.data, prev));
      }
      if (updateUser) {
        updateUser({ fullName: res.data?.data?.name || doctorSettings.fullName });
      }
      publishSync(['doctors', 'departments', 'dashboard']);
      setMsg({
        type: 'success',
        text: res.data?.message || t('doctor.portal.doctorProfilePracticeSettingsAnd')
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || err.message || 'Failed to save doctor profile settings.'
      });
    } finally {
      setSavingSettings(false);
    }
  };

  // ==========================================================================
  // 9. CREDENTIALS & VERIFICATION (Dedicated Verification Details Page)
  // ==========================================================================
  const [showUploadDocModal, setShowUploadDocModal] = useState(false);
  const [docUploadType, setDocUploadType] = useState('registration_certificate');
  const [docUploadFile, setDocUploadFile] = useState(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const handleUploadCredentialDocument = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!docUploadFile) {
      setMsg({ type: 'error', text: t('doctor.portal.selectFileBeforeUpload') });
      return;
    }
    setUploadingDoc(true);
    try {
      const formData = new FormData();
      formData.append('type', docUploadType);
      formData.append('file', docUploadFile);
      const res = await api.post('/doctor/documents', formData);
      if (!res.data?.success) {
        throw new Error(res.data?.error?.message || 'Document upload failed.');
      }
      await loadDoctorClinicalData();
      setShowUploadDocModal(false);
      setDocUploadFile(null);
      setMsg({ type: 'success', text: res.data?.message || t('doctor.portal.documentUploadedForHospitalCredential') });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || err.message || 'Unable to upload credential document.'
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const filteredNotifications = notificationsList.filter((n) => {
    if (notifFilter === 'critical') return n.type === 'CRITICAL' || n.type === 'URGENT';
    if (notifFilter === 'unread') return !n.read;
    return true;
  });

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '24px 16px' }}>
      {/* Toast Alert Banner */}
      {msg && (
        <div
          role="alert"
          style={{
            padding: '14px 20px',
            borderRadius: '8px',
            marginBottom: '20px',
            fontSize: '0.875rem',
            fontWeight: '600',
            backgroundColor: msg.type === 'success' ? 'var(--status-success-bg)' : 'var(--status-critical-bg)',
            color: msg.type === 'success' ? 'var(--status-success-text)' : 'var(--status-critical-text)',
            border: `1px solid ${msg.type === 'success' ? 'var(--status-success-accent)' : 'var(--status-critical-solid)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {msg.type === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
            <span>{msg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMsg(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '4px' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ================================================================
          1. DOCTOR DASHBOARD (SCREEN 4)
          ================================================================ */}
      {currentTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Welcome Header */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '28px 32px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                <h1 style={{ margin: 0, fontSize: '1.625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.welcome')} {localizeDisplayName(doctorSettings.fullName)}
                </h1>
                <span className={`badge badge-pill ${doctorSettings.verificationStatus === 'VERIFIED' ? 'badge-success' : 'badge-neutral'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }} data-testid="doctor-verification-badge">
                  {doctorSettings.verificationBadgeText || 'Demo, not verified'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.9375rem', color: 'var(--text-muted)' }}>
                {[
                  doctorSettings.specialty ? translateTerm(doctorSettings.specialty) : '',
                  doctorSettings.hospitalName ? localizeDisplayName(doctorSettings.hospitalName) : '',
                  doctorSettings.opdRoom || (doctorSettings.department && doctorSettings.department !== doctorSettings.specialty ? translateTerm(doctorSettings.department) : '')
                ].filter(Boolean).join(' • ')}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setShowLeaveModal(true)}
                className="btn btn-sm btn-outline"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Calendar size={14} />
                <span>{t('doctor.portal.requestLeave')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateRefModal(true)}
                className="btn btn-sm btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <PlusCircle size={14} />
                <span>{t('doctor.portal.dispatchReferral')}</span>
              </button>
            </div>
          </div>

          {/* 4 Metric Cards: Today's schedule, Next patient, Open referrals, Upcoming leave */}
          {(() => {
            const todayAppts = screen5Appointments
              .filter((a) => a.sub === 'today' && a.rawStatus !== 'CANCELLED')
              .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
            const todayIso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
            const nextAppt = screen5Appointments
              .filter((a) => ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'].includes(a.rawStatus) && String(a.date || '') >= todayIso)
              .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
            const openReferralsCount = referralsList.filter((r) => !['COMPLETED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'].includes(r.status)).length;
            const upcomingLeaves = leaveRequests.filter((l) => l.status !== 'REJECTED' && String(l.endDate || todayIso) >= todayIso);
            return (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
                  <div className="card" data-testid="doctor-kpi-today" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '22px 26px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                        {todayAppts.length}
                      </span>
                      <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-blush-pink)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
                        <Calendar size={18} />
                      </div>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('doctor.portal.todaySAppointments')} </div>
                  </div>

                  <div className="card" data-testid="doctor-kpi-next" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '22px 26px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {nextAppt ? localizeDisplayName(nextAppt.patient) : t('doctor.portal.noUpcomingPatient')}
                      </span>
                      <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--status-success-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--status-success-solid)', flexShrink: 0 }}>
                        <UserCheck size={18} />
                      </div>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}>
                      {t('doctor.portal.nextPatient')}{nextAppt ? ` • ${nextAppt.date} ${nextAppt.time}` : ''}
                    </div>
                  </div>

                  <div className="card" data-testid="doctor-kpi-referrals" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '22px 26px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                        {openReferralsCount}
                      </span>
                      <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-pale-rose)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
                        <Send size={18} />
                      </div>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('doctor.portal.openReferrals')} </div>
                  </div>

                  <div className="card" data-testid="doctor-kpi-leave" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '22px 26px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                        {upcomingLeaves.length}
                      </span>
                      <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: '#FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#B77A32' }}>
                        <Clock size={18} />
                      </div>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('doctor.portal.upcomingLeave')} </div>
                  </div>
                </div>

                {/* Today's Schedule Queue */}
                <div
                  className="card"
                  data-testid="doctor-dashboard-schedule"
                  style={{
                    padding: 0,
                    overflow: 'hidden',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                  }}
                >
                  <div
                    style={{
                      padding: '20px 24px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                        {`${t('doctor.portal.todaySScheduleHeading')} (${todayAppts.length})`}
                      </h3>
                      <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('doctor.portal.todaySScheduleSubheading')} </p>
                    </div>

                    <Link
                      to="/doctor-portal?tab=desk"
                      style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-primary)', textDecoration: 'none' }}
                    > {t('doctor.portal.viewAll')} </Link>
                  </div>

                  <div className="table-container">
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                      <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                        <tr>
                          <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.time')}</th>
                          <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patient')}</th>
                          <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.mode')}</th>
                          <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.status')}</th>
                          <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {todayAppts.length === 0 ? (
                          <tr>
                            <td colSpan="5" style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                              {t('doctor.portal.noAppointmentsScheduledToday')}
                            </td>
                          </tr>
                        ) : (
                          todayAppts.map((apt) => (
                            <tr key={apt.id} style={{ borderBottom: '1px solid var(--border)' }}>
                              <td style={{ padding: '14px 20px', fontWeight: '700', color: 'var(--color-heading)' }}>{apt.time}</td>
                              <td style={{ padding: '14px 20px', fontWeight: '700', color: 'var(--color-heading)' }}>
                                <div>{localizeDisplayName(apt.patient)}</div>
                                {apt.coveringForDoctorName && (
                                  <span data-testid="covering-for-badge" className="badge badge-pill badge-neutral" style={{ marginTop: '4px', fontSize: '0.7rem' }}>
                                    {t('doctor.portal.coveringForDoctorBadge', { name: localizeDisplayName(apt.coveringForDoctorName) })}
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '14px 20px' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '2px 10px',
                                    borderRadius: '6px',
                                    fontSize: '0.75rem',
                                    fontWeight: '700',
                                    backgroundColor: apt.mode === 'Online' ? '#F8DDE3' : '#F3F4F6',
                                    color: apt.mode === 'Online' ? 'var(--color-primary)' : 'var(--text)'
                                  }}
                                >
                                  {translateTerm(apt.mode)}
                                </span>
                              </td>
                              <td style={{ padding: '14px 20px' }}>
                                <span className={`badge badge-pill ${apt.status === 'Completed' ? 'badge-success' : apt.status === 'In Progress' ? 'badge-primary' : 'badge-neutral'}`}>
                                  {apt.status}
                                </span>
                              </td>
                              <td style={{ padding: '14px 20px' }}>
                                {apt.mode === 'Online' && (apt.status === 'Confirmed' || apt.status === 'In Progress') ? (
                                  <Link
                                    to={`/teleconsult/room/${apt.id}`}
                                    className="btn btn-sm btn-primary"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
                                  >
                                    <Video size={13} />
                                    <span>{t('doctor.portal.joinVideoConsult')}</span>
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openClinicalDesk(apt)}
                                    className="btn btn-sm btn-outline"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                  >
                                    <Stethoscope size={13} />
                                    <span>{t('doctor.portal.openDesk')}</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* ================================================================
          2. UNIFIED APPOINTMENTS & CLINICAL DESK (Merged Module)
          ================================================================ */}
      {(currentTab === 'desk' || currentTab === 'appointments') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.appointmentsClinicalDesk')} </h1>
                <span className="badge badge-pill badge-neutral" data-testid="doctor-desk-identity">
                  {[
                    doctorSettings.fullName ? localizeDisplayName(doctorSettings.fullName) : '',
                    doctorSettings.regNumber || '',
                    doctorSettings.opdRoom || ''
                  ].filter(Boolean).join(' • ')}
                </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.integratedPatientConsultationQueueClinical')} </p>
            </div>
          </div>

          {/* Sub-tabs pills */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 'today', label: `${t('doctor.portal.todaySScheduleHeading')} (${screen5Appointments.length})` },
              { id: 'teleconsult', label: `${t('doctor.portal.onlineTeleconsultationsLabel')} (${screen5Appointments.filter((a) => a.mode === 'Online').length})` },
              { id: 'history', label: `${t('doctor.portal.pastConsultationsLabel')} (${screen5Appointments.filter((a) => a.status === 'Completed').length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setApptSubTab(tab.id)}
                style={{
                  padding: '7px 18px',
                  borderRadius: '6px',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: apptSubTab === tab.id ? 'var(--color-primary)' : 'var(--border)',
                  backgroundColor: apptSubTab === tab.id ? 'var(--color-primary)' : '#FFFFFF',
                  color: apptSubTab === tab.id ? '#FFFFFF' : 'var(--color-heading)'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab 1 & Tab 3: Appointments List Table */}
          {(apptSubTab === 'today' || apptSubTab === 'teleconsult' || apptSubTab === 'history') && (
            <div
              className="card"
              style={{
                padding: 0,
                overflow: 'hidden',
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '8px',
              }}
            >
              <div className="table-container">
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                    <tr>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.time')}</th>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patient')}</th>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.mode')}</th>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.reason')}</th>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.status')}</th>
                      <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {screen5Appointments
                      .filter((apt) => {
                        if (apptSubTab === 'teleconsult') return apt.mode === 'Online';
                        if (apptSubTab === 'history') return apt.status === 'Completed';
                        return true;
                      })
                      .map((apt) => (
                        <tr key={apt.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '14px 20px', fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                            {apt.time}
                          </td>
                          <td style={{ padding: '14px 20px', fontWeight: '600', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                            <div>{apt.patient}</div>
                            {apt.coveringForDoctorName && (
                              <span data-testid="covering-for-badge" className="badge badge-pill badge-neutral" style={{ marginTop: '4px', fontSize: '0.7rem' }}>
                                {t('doctor.portal.coveringForDoctorBadge', { name: localizeDisplayName(apt.coveringForDoctorName) })}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 10px',
                                borderRadius: '6px',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                backgroundColor: apt.mode === 'Online' ? '#F8DDE3' : '#F3F4F6',
                                color: apt.mode === 'Online' ? 'var(--color-primary)' : 'var(--text)'
                              }}
                            >
                              {apt.mode}
                            </span>
                          </td>
                          <td style={{ padding: '14px 20px', fontSize: '0.8125rem' }}>
                            {apt.reason}
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <span
                              className={`badge badge-pill ${apt.status === 'Completed' ? 'badge-success' : apt.status === 'In Progress' ? 'badge-primary' : 'badge-neutral'}`}
                            >
                              {apt.status}
                            </span>
                          </td>
                          <td style={{ padding: '14px 20px' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                              {apt.mode === 'Online' && (apt.status === 'Confirmed' || apt.status === 'In Progress') ? (
                                <Link
                                  to={`/teleconsult/room/${apt.id}`}
                                  className="btn btn-sm btn-primary"
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
                                >
                                  <Video size={13} />
                                  <span>{t('doctor.portal.joinVideoConsult')}</span>
                                </Link>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openClinicalDesk(apt)}
                                  className="btn btn-sm btn-outline"
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                >
                                  <Stethoscope size={13} />
                                  <span>{t('doctor.portal.openDesk')}</span>
                                </button>
                              )}
                              {(apt.rawStatus === 'CONFIRMED' || apt.rawStatus === 'CHECKED_IN') && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  onClick={() => handleDoctorApptStatus(apt, 'IN_CONSULTATION', `Started consultation for ${apt.patient}.`)}
                                >
                                  {t('common.status.IN_CONSULTATION')}
                                </button>
                              )}
                              {apt.rawStatus === 'IN_CONSULTATION' && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  onClick={() => handleDoctorApptStatus(apt, 'COMPLETED', `Completed consultation for ${apt.patient}.`)}
                                >
                                  {t('common.status.COMPLETED')}
                                </button>
                              )}
                              {['CONFIRMED', 'CHECKED_IN'].includes(apt.rawStatus) && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  data-testid={`cancel-appt-btn-${apt.id}`}
                                  style={{ color: '#C44752', borderColor: '#C44752' }}
                                  onClick={() => {
                                    setCancelModalAppt(apt);
                                    setCancelReasonInput('');
                                    setCancelIdempotencyKey(`doc-cancel-${apt.id}-${Date.now()}`);
                                  }}
                                >
                                  {t('common.actions.cancel')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================
          3. AVAILABILITY & DUTY SCHEDULE (Demo Data)
          ================================================================ */}
      {(currentTab === 'availability' || currentTab === 'leave') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.clinicalAvailabilityDutySchedule')} </h1>
                <span className={`badge badge-pill ${isDoctorAvailable ? 'badge-success' : 'badge-danger'}`} data-testid="doctor-duty-badge">
                  {isDoctorAvailable ? t('doctor.portal.availableOnDuty') : t('doctor.portal.offDutyOnLeave')}
                </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.configureOpdHospitalTimingsTelemedicine')} </p>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                disabled={togglingDuty}
                data-testid="toggle-duty-btn"
                onClick={handleToggleDutyStatus}
                className="btn btn-sm btn-outline"
              > {togglingDuty ? t('common.actions.loading') : t('doctor.portal.toggleDutyStatus')} </button>
              <button
                type="button"
                onClick={() => setShowLeaveModal(true)}
                className="btn btn-sm btn-primary"
              > {t('doctor.portal.requestLeave2')} </button>
            </div>
          </div>

          {/* Multi-Session Schedule Configuration & Live MongoDB Slots */}
          <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('doctor.portal.clinicalAvailabilityDutySchedule')}
              </h3>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="date"
                  value={slotInspectDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setSlotInspectDate(nextDate);
                    loadDoctorClinicalData(nextDate);
                  }}
                  style={{ padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
                <button
                  type="button"
                  disabled={savingScheduleCfg}
                  onClick={async () => {
                    setSavingScheduleCfg(true);
                    try {
                      const cfgPayload = {
                        slotDurationMinutes: Number(scheduleCfgForm.slotDurationMinutes) || 30,
                        sessions: {
                          morning: { enabled: scheduleCfgForm.morningEnabled, startTime: scheduleCfgForm.morningStart, endTime: scheduleCfgForm.morningEnd },
                          afternoon: { enabled: scheduleCfgForm.afternoonEnabled, startTime: scheduleCfgForm.afternoonStart, endTime: scheduleCfgForm.afternoonEnd },
                          evening: { enabled: scheduleCfgForm.eveningEnabled, startTime: scheduleCfgForm.eveningStart, endTime: scheduleCfgForm.eveningEnd }
                        }
                      };
                      await api.patch('/doctor/schedule-config', { scheduleConfig: cfgPayload });
                      const genRes = await api.post('/doctor/generate-slots', {
                        startDate: slotInspectDate,
                        daysCount: 3,
                        scheduleConfig: cfgPayload
                      });
                      await loadDoctorClinicalData(slotInspectDate);
                      publishSync(['schedules', 'appointments', 'dashboard']);
                      setMsg({
                        type: 'success',
                        text: `Schedule saved and ${genRes.data?.data?.createdCount ?? 0} multi-session slots generated starting ${slotInspectDate}.`
                      });
                    } catch (err) {
                      setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to save schedule.' });
                    } finally {
                      setSavingScheduleCfg(false);
                    }
                  }}
                  className="btn btn-sm btn-primary"
                >
                  {savingScheduleCfg ? t('common.actions.loading') : t('common.actions.saveChanges')}
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '16px' }}>
              {[
                { key: 'morning', label: t('patient.hospitalDetails.morningSlots'), enabledKey: 'morningEnabled', startKey: 'morningStart', endKey: 'morningEnd' },
                { key: 'afternoon', label: t('patient.hospitalDetails.afternoonSlots'), enabledKey: 'afternoonEnabled', startKey: 'afternoonStart', endKey: 'afternoonEnd' },
                { key: 'evening', label: t('patient.hospitalDetails.eveningSlots'), enabledKey: 'eveningEnabled', startKey: 'eveningStart', endKey: 'eveningEnd' }
              ].map((sess) => (
                <div key={sess.key} style={{ padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: scheduleCfgForm[sess.enabledKey] ? 'var(--surface-subtle)' : '#F9FAFB' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)', cursor: 'pointer', marginBottom: '8px' }}>
                    <input
                      type="checkbox"
                      checked={scheduleCfgForm[sess.enabledKey]}
                      onChange={(e) => setScheduleCfgForm((prev) => ({ ...prev, [sess.enabledKey]: e.target.checked }))}
                    />
                    <span>{sess.label}</span>
                  </label>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="time"
                      value={scheduleCfgForm[sess.startKey]}
                      onChange={(e) => setScheduleCfgForm((prev) => ({ ...prev, [sess.startKey]: e.target.value }))}
                      style={{ flex: 1, padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8rem' }}
                    />
                    <span>{'-'}</span>
                    <input
                      type="time"
                      value={scheduleCfgForm[sess.endKey]}
                      onChange={(e) => setScheduleCfgForm((prev) => ({ ...prev, [sess.endKey]: e.target.value }))}
                      style={{ flex: 1, padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8rem' }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }} data-testid="doctor-slots-grid">
              {doctorSlots.length === 0 ? (
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('common.actions.noDataAvailable')}
                </span>
              ) : (
                doctorSlots.map((sl) => {
                  const displayStatus = sl.effectiveStatus || sl.status;
                  const badgeClass =
                    displayStatus === 'AVAILABLE'
                      ? 'badge-success'
                      : displayStatus === 'BOOKED'
                        ? 'badge-danger'
                        : 'badge-neutral';
                  return (
                    <span
                      key={sl._id}
                      data-testid={`slot-chip-${sl._id}`}
                      className={`badge badge-pill ${badgeClass}`}
                      style={{ fontSize: '0.75rem', padding: '5px 10px' }}
                    >
                      {`${sl.startTime} - ${sl.endTime} (${displayStatus})`}
                    </span>
                  );
                })
              )}
            </div>
          </div>

          {/* Leave History Table */}
          <div
            className="card"
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
            }}
          >
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.scheduledLeavesOutOfOffice')} </h3>
            </div>
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.dates')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.duration')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.leaveType')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.handoverPhysician')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.reasonJustification')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.approvalStatus')}</th>
                  </tr>
                </thead>
                <tbody data-testid="doctor-leave-history-tbody">
                  {leaveRequests.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '24px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                        {t('doctor.portal.noLeaveRequestsYet')}
                      </td>
                    </tr>
                  ) : (
                    leaveRequests.map((l) => (
                      <tr key={l.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '14px 20px', fontWeight: '700', color: 'var(--color-heading)' }}>{l.dates}</td>
                        <td style={{ padding: '14px 20px', fontWeight: '600', color: 'var(--color-primary)' }}>
                          {l.duration} {t('doctor.portal.days')}
                        </td>
                        <td style={{ padding: '14px 20px' }}>{l.type}</td>
                        <td style={{ padding: '14px 20px', fontSize: '0.8125rem' }}>{l.coveringDoctor ? localizeDisplayName(l.coveringDoctor) : '—'}</td>
                        <td style={{ padding: '14px 20px', fontSize: '0.8125rem' }}>{l.reason}</td>
                        <td style={{ padding: '14px 20px' }}>
                          <span className={`badge badge-pill ${l.status === 'APPROVED' ? 'badge-success' : l.status === 'REJECTED' ? 'badge-danger' : 'badge-warning'}`}>
                            {l.status === 'APPROVED'
                              ? t('doctor.portal.leaveStatusApproved')
                              : l.status === 'REJECTED'
                                ? t('doctor.portal.leaveStatusDeclined')
                                : t('doctor.portal.leaveStatusPending')}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          4. PRESCRIPTIONS DEMO DATA
          ================================================================ */}
      {currentTab === 'prescriptions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.digitalPrescriptionsMedicationOrders')}{prescriptionsList.length})
                </h1>
                <span className="badge badge-pill badge-neutral">{t('doctor.portal.clinicianSigned')}</span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.ePrescriptionsVaultSummary')} </p>
            </div>

            <button
              type="button"
              onClick={() => setShowAddRxModal(true)}
              className="btn btn-primary"
            > {t('doctor.portal.writeNewPrescription')} </button>
          </div>

          <div
            className="card"
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
            }}
          >
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', backgroundColor: '#FAF6F7' }}>
              <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '200px' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} aria-hidden="true" />
                <input
                  type="text"
                  data-testid="rx-search-input"
                  value={rxSearch}
                  onChange={(e) => setRxSearch(e.target.value)}
                  placeholder={t('doctor.portal.rxSearchPlaceholder')}
                  style={{ width: '100%', height: '36px', padding: '0 12px 0 32px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem', backgroundColor: '#FFFFFF' }}
                />
              </div>
              <select
                data-testid="rx-status-filter"
                value={rxStatusFilter}
                onChange={(e) => setRxStatusFilter(e.target.value)}
                style={{ height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem', backgroundColor: '#FFFFFF', color: 'var(--text)' }}
              >
                <option value="ALL">{t('doctor.portal.allStatusesFilter')}</option>
                {Array.from(new Set(prescriptionsList.map((r) => r.status).filter(Boolean))).map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.rxReference')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patientDetails')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.diagnosis')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.medicationsList')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.status')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const q = rxSearch.trim().toLowerCase();
                    const filteredRx = prescriptionsList.filter((rx) => {
                      if (rxStatusFilter !== 'ALL' && rx.status !== rxStatusFilter) return false;
                      if (!q) return true;
                      const hay = [
                        rx.rxNumber,
                        rx.patientName,
                        rx.patientCode,
                        rx.doctorName,
                        rx.diagnosis,
                        rx.instructions,
                        ...(rx.medications || []).map((m) => `${m.name} ${m.dose} ${m.freq}`)
                      ].join(' ').toLowerCase();
                      return hay.includes(q);
                    });
                    if (filteredRx.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} style={{ padding: '28px 20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                            {t('doctor.portal.noPrescriptionsIssuedYet')}
                          </td>
                        </tr>
                      );
                    }
                    return filteredRx.map((rx) => (
                      <tr key={rx.id} data-testid={`rx-row-${rx.rxNumber || rx.id}`} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '14px 20px' }}>
                          <div style={{ fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-heading)' }}>{rx.rxNumber}</div>
                          {rx.doctorName && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px' }}>{localizeDisplayName(rx.doctorName)}</div>
                          )}
                          {rx.isDemo && (
                            <span className="badge badge-pill badge-neutral" style={{ marginTop: '4px', fontSize: '0.65rem' }}>
                              {t('doctor.portal.syntheticDemoTag')}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{localizeDisplayName(rx.patientName)}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{rx.patientCode}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {rx.patientAge && rx.patientAge !== '—' ? `${rx.patientAge} • ` : ''}{rx.date}
                          </div>
                          {rx.followUpDate && (
                            <div style={{ fontSize: '0.7rem', color: 'var(--color-primary)', fontWeight: '600', marginTop: '2px' }}>
                              {t('doctor.portal.followUpDateLabel')} {rx.followUpDate}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '14px 20px', fontSize: '0.8125rem' }}>
                          <div>{rx.diagnosis || '—'}</div>
                          {rx.instructions && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '4px' }}>{rx.instructions}</div>
                          )}
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {(rx.medications || []).map((m, idx) => (
                              <div key={idx} style={{ fontSize: '0.75rem' }}>
                                <span style={{ fontWeight: '600', color: 'var(--color-heading)' }}>
                                  {'•'} {m.name}{m.dose ? ` (${m.dose})` : ''}{m.freq ? ` - ${m.freq}` : ''}{m.duration ? ` • ${m.duration}` : ''}
                                </span>
                                {m.instructions && (
                                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', paddingLeft: '10px' }}>{m.instructions}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <span className="badge badge-pill badge-success">{rx.status}</span>
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => setSelectedRxForView(rx)}
                              className="btn btn-sm btn-outline"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                              <Eye size={13} aria-hidden="true" />
                              <span>{t('doctor.portal.viewAction')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                generatePrescriptionPDF(rx, { ...doctorSettings, fullName: rx.doctorName || doctorSettings.fullName });
                                setMsg({ type: 'success', text: `Generated & downloaded demonstration prescription PDF for ${rx.rxNumber} (${rx.patientName}).` });
                              }}
                              className="btn btn-sm btn-outline"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                              <Download size={13} aria-hidden="true" />
                              <span>{t('doctor.portal.pdf')}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
          {selectedRxForView && (
            <Modal
              isOpen={Boolean(selectedRxForView)}
              onClose={() => setSelectedRxForView(null)}
              title={`${t('doctor.portal.rxDetailsModalTitle')} — ${selectedRxForView.rxNumber}`}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.875rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border)' }}>
                  <div><strong>{t('doctor.portal.patientName')}:</strong> {localizeDisplayName(selectedRxForView.patientName)}</div>
                  <div><strong>{t('doctor.portal.patientIdLabel')}:</strong> {selectedRxForView.patientCode}</div>
                  <div><strong>{t('doctor.portal.prescribedByDoctorLabel')}:</strong> {localizeDisplayName(selectedRxForView.doctorName || doctorSettings.fullName)}</div>
                  <div><strong>{t('doctor.portal.rxReference')}:</strong> {selectedRxForView.rxNumber}</div>
                  <div><strong>{t('doctor.portal.rxDateLabel')}:</strong> {selectedRxForView.date}</div>
                  <div><strong>{t('doctor.portal.followUpDateLabel')}</strong> {selectedRxForView.followUpDate || '—'}</div>
                </div>
                <div><strong>{t('doctor.portal.diagnosis')}:</strong> {selectedRxForView.diagnosis}</div>
                {selectedRxForView.instructions && (
                  <div><strong>{t('doctor.portal.instructionsLabel')}:</strong> {selectedRxForView.instructions}</div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(selectedRxForView.medications || []).map((m, idx) => (
                    <div key={idx} style={{ padding: '8px 10px', borderRadius: '6px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)' }}>
                      <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{idx + 1}. {m.name} {m.dose}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {[m.freq, m.duration, m.instructions].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border)' }}>
                  <Button type="button" variant="outline" icon={Printer} onClick={() => window.print()}>
                    {t('doctor.portal.printAction')}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    icon={Download}
                    onClick={() => generatePrescriptionPDF(selectedRxForView, { ...doctorSettings, fullName: selectedRxForView.doctorName || doctorSettings.fullName })}
                  >
                    {t('doctor.portal.downloadPrescriptionPdf')}
                  </Button>
                </div>
              </div>
            </Modal>
          )}
        </div>
      )}

      {/* ================================================================
          5. FOLLOW-UPS DEMO DATA
          ================================================================ */}
      {currentTab === 'followups' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.doctorSPatientFollowUp')}{followupsList.length})
                </h1>
                <span className="badge badge-pill badge-primary">{t('doctor.portal.activeCarePlans')}</span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.trackRecoveryMilestonesVitalParameter')} </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {followupsList.length === 0 ? (
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                {t('doctor.portal.noFollowUpsScheduled')}
              </div>
            ) : (
              followupsList.map((fol) => (
              <div
                key={fol.id}
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '24px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '16px'
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {localizeDisplayName(fol.patientName)} ({fol.age})
                    </h3>
                    <span className={`badge badge-pill ${fol.status === 'Completed' ? 'badge-success' : 'badge-primary'}`}>
                      {translateTerm(fol.status)}
                    </span>
                    {fol.priority === 'High Priority' && (
                      <span className="badge badge-pill badge-danger">{t('doctor.portal.highPriority')}</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-primary)', marginTop: '4px' }}>
                    {fol.title}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {fol.notes}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {fol.date}
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('doctor.portal.mode2')} {translateTerm(fol.mode)}
                    </span>
                  </div>

                  {fol.mode === 'Online' && fol.status === 'Scheduled' && fol.appointmentId && (
                    isFollowupTeleJoinable(fol.scheduledDate, fol.scheduledTime) ? (
                      <Link
                        to={`/teleconsult/room/${fol.appointmentId}`}
                        className="btn btn-sm btn-primary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
                      >
                        <Video size={14} />
                        <span>{t('doctor.portal.startVideoConsult')}</span>
                      </Link>
                    ) : (
                      <span className="badge badge-pill badge-neutral">
                        {t('doctor.portal.opensBeforeStartLabel')}
                      </span>
                    )
                  )}
                  {fol.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.patch(`/doctor/followups/${fol.id}`, { status: 'COMPLETED' });
                          setFollowupsList((prev) => prev.map((f) => (f.id === fol.id ? { ...f, status: 'Completed' } : f)));
                          setMsg({ type: 'success', text: `Marked follow-up completed for ${fol.patientName}.` });
                        } catch (err) {
                          setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Unable to update follow-up status.' });
                        }
                      }}
                      className="btn btn-sm btn-outline"
                    > {t('doctor.portal.markCompleted')} </button>
                  )}
                </div>
              </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================
          6. REFERRALS DEMO DATA
          ================================================================ */}
      {currentTab === 'referrals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.interHospitalSpecialtyReferrals')}{referralsList.length})
                </h1>
                <span className="badge badge-pill badge-neutral">{t('doctor.portal.targetResponseTime')}</span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.crossHospitalPatientHandoversWith')} </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateRefModal(true)}
              className="btn btn-primary"
            > {t('doctor.portal.dispatchReferral2')} </button>
          </div>

          <div
            className="card"
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
            }}
          >
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }} data-testid="doctor-referrals-table">
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.referralNo')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.directionLabel')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patient')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.referringFacility')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.destination')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.prioritySla')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.status')}</th>
                    <th style={{ padding: '12px 16px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {referralsList.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                        {t('doctor.portal.noReferralsYet')}
                      </td>
                    </tr>
                  ) : (
                    referralsList.map((ref) => {
                      const statusLabelKey = `doctor.portal.refStatus_${ref.status}`;
                      const humanizedStatus = t(statusLabelKey, { defaultValue: translateTerm(ref.status) });
                      const busy = refActionLoadingId === ref.id;
                      return (
                        <tr key={ref.id} data-testid={`referral-row-${ref.referralNo}`} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '14px 16px', fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-heading)' }}>
                            {ref.referralNo}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span className={`badge badge-pill ${ref.direction === 'INCOMING' ? 'badge-primary' : 'badge-neutral'}`}>
                              {ref.direction === 'INCOMING' ? t('doctor.portal.directionIncoming') : t('doctor.portal.directionOutgoing')}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px', fontWeight: '700' }}>
                            {localizeDisplayName(ref.patientName)}
                            <div style={{ fontSize: '0.75rem', fontWeight: '500', color: 'var(--text-muted)' }}>
                              {translateTerm(ref.specialty)}
                            </div>
                          </td>
                          <td style={{ padding: '14px 16px', fontSize: '0.8125rem' }}>
                            {localizeDisplayName(ref.fromHospital)}
                          </td>
                          <td style={{ padding: '14px 16px', fontSize: '0.8125rem' }}>
                            {localizeDisplayName(ref.toHospital)}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span className={`badge badge-pill ${ref.priority === 'CRITICAL' ? 'badge-danger' : ref.priority === 'URGENT' ? 'badge-warning' : 'badge-neutral'}`}>
                              {ref.priority}{ref.slaCountdown ? ` • ${ref.slaCountdown}` : ''}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span className={`badge badge-pill ${ref.status === 'COMPLETED' ? 'badge-success' : ref.status === 'REJECTED' || ref.status === 'WITHDRAWN' ? 'badge-neutral' : 'badge-primary'}`}>
                              {humanizedStatus}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {ref.direction === 'INCOMING' && ref.status === 'SENT' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  data-testid={`ref-receive-btn-${ref.referralNo}`}
                                  onClick={() => handleReferralTransition(ref, 'receive')}
                                  className="btn btn-sm btn-outline"
                                >
                                  {t('doctor.portal.refActionReceive')}
                                </button>
                              )}
                              {ref.direction === 'INCOMING' && ['SENT', 'RECEIVED', 'UNDER_REVIEW'].includes(ref.status) && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    data-testid={`ref-accept-btn-${ref.referralNo}`}
                                    onClick={() => handleReferralTransition(ref, 'accept')}
                                    className="btn btn-sm btn-primary"
                                  >
                                    {t('doctor.portal.refActionAccept')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    data-testid={`ref-reject-btn-${ref.referralNo}`}
                                    onClick={() => handleReferralTransition(ref, 'reject', { reason: 'Insufficient specialty slot capacity' })}
                                    className="btn btn-sm btn-outline"
                                  >
                                    {t('doctor.portal.refActionReject')}
                                  </button>
                                </>
                              )}
                              {ref.direction === 'INCOMING' && ['ACCEPTED', 'PATIENT_NOTIFIED'].includes(ref.status) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  data-testid={`ref-arrive-btn-${ref.referralNo}`}
                                  onClick={() => handleReferralTransition(ref, 'arrive')}
                                  className="btn btn-sm btn-primary"
                                >
                                  {t('doctor.portal.refActionMarkArrived')}
                                </button>
                              )}
                              {ref.direction === 'INCOMING' && ref.status === 'ARRIVED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  data-testid={`ref-complete-btn-${ref.referralNo}`}
                                  onClick={() => handleReferralTransition(ref, 'complete', { outcomeSummary: 'Referred specialist care completed' })}
                                  className="btn btn-sm btn-success"
                                >
                                  {t('doctor.portal.refActionComplete')}
                                </button>
                              )}
                              {ref.direction === 'OUTGOING' && ['SENT', 'RECEIVED', 'UNDER_REVIEW'].includes(ref.status) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  data-testid={`ref-withdraw-btn-${ref.referralNo}`}
                                  onClick={() => handleReferralTransition(ref, 'withdraw', { reason: 'Withdrawn by referring doctor' })}
                                  className="btn btn-sm btn-outline"
                                >
                                  {t('doctor.portal.refActionWithdraw')}
                                </button>
                              )}
                              {ref.isTerminal && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{'—'}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          7. NOTIFICATIONS DEMO DATA
          ================================================================ */}
      {currentTab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.clinicalNotificationsUrgentAlerts')}{notificationsList.length})
                </h1>
                <span className="badge badge-pill badge-danger">{t('doctor.portal.realTimeFeed')}</span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.notificationsSubtitleClean')} </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                const unreadDbIds = notificationsList
                  .filter((n) => !n.read && /^[a-f\d]{24}$/i.test(String(n.id)))
                  .map((n) => n.id);
                if (unreadDbIds.length > 0) {
                  await Promise.all(
                    unreadDbIds.map((nid) => api.patch(`/doctor/notifications/${nid}/read`).catch(() => null))
                  );
                }
                setNotificationsList((prev) => prev.map((n) => ({ ...n, read: true })));
                setMsg({ type: 'success', text: t('doctor.portal.allClinicalAlertsMarkedAs') });
              }}
              className="btn btn-sm btn-outline"
            > {t('doctor.portal.markAllAsRead')} </button>
          </div>

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '8px' }}>
            {['all', 'critical', 'unread'].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setNotifFilter(f)}
                style={{
                  padding: '6px 16px',
                  borderRadius: '6px',
                  border: '1px solid',
                  borderColor: notifFilter === f ? 'var(--color-primary)' : 'var(--border)',
                  backgroundColor: notifFilter === f ? 'var(--color-primary)' : '#FFFFFF',
                  color: notifFilter === f ? '#FFFFFF' : 'var(--color-heading)',
                  fontSize: '0.75rem',
                  fontWeight: '700',
                  textTransform: 'capitalize',
                  cursor: 'pointer'
                }}
              >
                {f} {t('doctor.portal.alerts')} </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filteredNotifications.map((notif) => (
              <div
                key={notif.id}
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: notif.type === 'CRITICAL' ? '2px solid #C44752' : '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '18px 22px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '16px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '50%',
                      backgroundColor: notif.type === 'CRITICAL' ? '#FEE2E2' : 'var(--color-blush-pink)',
                      color: notif.type === 'CRITICAL' ? '#C44752' : 'var(--color-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <Bell size={18} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                        {notif.localizedTitle || notif.title}
                      </span>
                      <span className={`badge badge-pill ${notif.type === 'CRITICAL' ? 'badge-danger' : notif.type === 'URGENT' ? 'badge-warning' : 'badge-neutral'}`}>
                        {notif.type}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {notif.localizedMessage || notif.message}
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>
                    {notif.time}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================
          7B. SHARED WITH ME (CONSENT GRANTS & APPEND-ONLY ACCESS LOGS)
          ================================================================ */}
      {currentTab === 'shared-records' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('doctor.portal.sharedWithMeTitle')} ({sharedConsents.length})
              </h1>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                {t('doctor.portal.sharedWithMeSubtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={loadDoctorClinicalData}
              className="btn btn-sm btn-outline"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} />
              <span>{t('doctor.portal.refreshGrants')}</span>
            </button>
          </div>

          <div
            className="card"
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px'
            }}
          >
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }} data-testid="doctor-shared-consents-table">
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patient')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.consentPurposeLabel')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.consentScopeLabel')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.expiresAtLabel')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.status')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sharedConsents.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                        {t('doctor.portal.noSharedConsentsYet')}
                      </td>
                    </tr>
                  ) : (
                    sharedConsents.map((c) => (
                      <tr key={c._id} data-testid={`shared-consent-row-${c.patientProfileId}`} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '14px 18px', fontWeight: '700', color: 'var(--color-heading)' }}>
                          {localizeDisplayName(c.patientName)}
                        </td>
                        <td style={{ padding: '14px 18px', fontSize: '0.8125rem' }}>{c.purpose}</td>
                        <td style={{ padding: '14px 18px', fontSize: '0.8125rem' }}>
                          {c.scope === 'SELECTED_RECORDS'
                            ? t('doctor.portal.selectedRecordsScope', { count: c.allowedRecordCount })
                            : t('doctor.portal.allRecordsScope')}
                        </td>
                        <td style={{ padding: '14px 18px', fontSize: '0.8125rem' }}>
                          {c.expiresAt ? `${formatDate(c.expiresAt)} ${formatTime(c.expiresAt)}` : '—'}
                        </td>
                        <td style={{ padding: '14px 18px' }}>
                          <span className={`badge badge-pill ${c.effectiveStatus === 'ACTIVE' ? 'badge-success' : c.effectiveStatus === 'REVOKED' ? 'badge-danger' : 'badge-neutral'}`}>
                            {c.effectiveStatus === 'ACTIVE'
                              ? t('doctor.portal.consentActiveLabel')
                              : c.effectiveStatus === 'REVOKED'
                                ? t('doctor.portal.consentRevokedLabel')
                                : t('doctor.portal.consentExpiredLabel')}
                          </span>
                        </td>
                        <td style={{ padding: '14px 18px' }}>
                          <button
                            type="button"
                            data-testid={`open-shared-vault-btn-${c.patientProfileId}`}
                            onClick={() => handleInspectSharedVault(c)}
                            className="btn btn-sm btn-outline"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                          >
                            <Eye size={13} />
                            <span>{t('doctor.portal.openSharedVaultBtn')}</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {activeConsentInspect && (
            <div
              className="card"
              data-testid="shared-vault-records-panel"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '20px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                  {t('doctor.portal.sharedVaultRecordsHeader', { name: localizeDisplayName(activeConsentInspect.patientName) })}
                </h3>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setActiveConsentInspect(null)}
                >
                  {t('doctor.portal.closeDesk')}
                </button>
              </div>
              {sharedVaultLoading ? (
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>{t('doctor.portal.loadingVaultRecords')}</p>
              ) : sharedVaultError ? (
                <div
                  data-testid="shared-vault-denied-banner"
                  style={{ padding: '12px', borderRadius: '8px', backgroundColor: '#FFF5F5', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.875rem', fontWeight: '600' }}
                >
                  {sharedVaultError}
                </div>
              ) : sharedVaultRecords.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>{t('doctor.portal.noVaultRecordsUploaded')}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {sharedVaultRecords.map((rec) => (
                    <div
                      key={rec._id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        backgroundColor: '#FAF6F7',
                        borderRadius: '8px',
                        border: '1px solid var(--border)'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: '700', color: 'var(--color-heading)', fontSize: '0.875rem' }}>{rec.title || rec.fileName}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {rec.category} {'•'} {rec.recordDate ? formatDate(rec.recordDate) : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          try {
                            const dlRes = await api.get(`/vault/records/${rec._id}/download-url`);
                            const url = dlRes.data?.data?.downloadUrl;
                            if (url) window.open(url, '_blank', 'noopener,noreferrer');
                          } catch (dlErr) {
                            setSharedVaultError(dlErr.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault'));
                          }
                        }}
                      >
                        {t('doctor.portal.viewRecord')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Append-only access history */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '20px 24px'
            }}
          >
            <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}>
              {t('doctor.portal.accessLogHistoryTitle')}
            </h3>
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }} data-testid="doctor-shared-access-logs">
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '10px 14px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.time')}</th>
                    <th style={{ padding: '10px 14px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.patient')}</th>
                    <th style={{ padding: '10px 14px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.action')}</th>
                    <th style={{ padding: '10px 14px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.outcomeLabel')}</th>
                    <th style={{ padding: '10px 14px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('doctor.portal.purposeNotesLabel')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sharedAccessLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
                        {t('doctor.portal.noAccessEventsYet')}
                      </td>
                    </tr>
                  ) : (
                    sharedAccessLogs.map((log) => (
                      <tr key={log._id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '10px 14px', fontSize: '0.8125rem' }}>
                          {log.timestamp ? `${formatDate(log.timestamp)} ${formatTime(log.timestamp)}` : '—'}
                        </td>
                        <td style={{ padding: '10px 14px', fontWeight: '600', fontSize: '0.8125rem' }}>{localizeDisplayName(log.patientName)}</td>
                        <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontSize: '0.75rem' }}>{log.action}</td>
                        <td style={{ padding: '10px 14px' }}>
                          <span className={`badge badge-pill ${log.accessGranted ? 'badge-success' : 'badge-danger'}`}>
                            {log.accessGranted ? t('doctor.portal.accessAllowedLabel') : t('doctor.portal.accessDeniedLabel')}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {log.denialReason || log.clinicalPurpose || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          8. CREDENTIALS & VERIFICATION (Dedicated Verification Details Page)
          ================================================================ */}
      {currentTab === 'credentials' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('doctor.portal.doctorCredentialsVerification')} </h1>
                <span className={`badge badge-pill ${doctorSettings.verificationStatus === 'VERIFIED' ? 'badge-success' : 'badge-neutral'}`}>
                  {doctorSettings.verificationBadgeText || 'Demo, not verified'}
                </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('doctor.portal.medicalCouncilCertificationsUniversityDegree')} </p>
            </div>
            <button
              type="button"
              onClick={() => setShowUploadDocModal(true)}
              className="btn btn-primary"
            > {t('doctor.portal.uploadCredentialDocument')} </button>
          </div>

          {/* Stepper Progress Bar (Derived strictly from server status) */}
          <div className="ref-stepper" style={{ backgroundColor: '#FFFFFF', padding: '20px', borderRadius: '8px', border: '1px solid var(--border)' }}>
            <div className={`ref-step ${doctorSettings.regNumber ? 'done' : 'pending'}`}>
              <div className="ref-step-circle">
                <Check size={16} strokeWidth={2.5} />
              </div>
              <span className="ref-step-label">{t('doctor.portal.profileCompleted')}</span>
              <div className="ref-step-line" />
            </div>

            <div className={`ref-step ${credentialDocs.length > 0 ? 'done' : 'pending'}`}>
              <div className="ref-step-circle">
                <Check size={16} strokeWidth={2.5} />
              </div>
              <span className="ref-step-label">{t('doctor.portal.documentsUploaded')}</span>
              <div className="ref-step-line" />
            </div>

            <div className={`ref-step ${(Boolean(doctorSettings.employmentConfirmedAt) || ['UNDER_REVIEW', 'VERIFIED'].includes(doctorSettings.verificationStatus)) ? 'done' : 'pending'}`}>
              <div className="ref-step-circle">
                <Check size={16} strokeWidth={2.5} />
              </div>
              <span className="ref-step-label">{t('doctor.portal.employmentStageLabel')}</span>
              <div className="ref-step-line" />
            </div>

            <div className={`ref-step ${doctorSettings.verificationStatus === 'VERIFIED' ? 'done' : 'pending'}`}>
              <div className="ref-step-circle">
                <Check size={16} strokeWidth={2.5} />
              </div>
              <span className="ref-step-label">{t('doctor.portal.registrationStageLabel')}</span>
            </div>
          </div>

          {/* Two-Stage Verification Summary Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '18px 20px' }} data-testid="stage1-employment-card">
              <div style={{ fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px' }}>
                {t('doctor.portal.stage1EmploymentLabel')}
              </div>
              <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                {doctorSettings.employmentStatusLabel || (doctorSettings.employmentConfirmedAt ? `Employment confirmed on ${formatDate(doctorSettings.employmentConfirmedAt, { lng: 'en' })}` : t('doctor.portal.pendingHospitalConfirmation'))}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {doctorSettings.hospitalName ? localizeDisplayName(doctorSettings.hospitalName) : '—'}
              </div>
            </div>

            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '18px 20px' }} data-testid="stage2-registration-card">
              <div style={{ fontSize: '0.75rem', fontWeight: '700', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '6px' }}>
                {t('doctor.portal.stage2RegistrationLabel')}
              </div>
              <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                {doctorSettings.registrationStatusLabel || doctorSettings.verificationBadgeText || 'Demo, not verified'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                {doctorSettings.regNumber || '—'} {doctorSettings.councilName ? `(${doctorSettings.councilName})` : ''}
              </div>
            </div>
          </div>

          {/* Verification Details & Documents Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '20px' }}>
            {/* Card 1: Verification Details from Server */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}> {t('doctor.portal.medicalCouncilVerificationDetails')} </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('doctor.portal.registrationNumber')}</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: '800', color: 'var(--color-heading)' }} lang="en">{doctorSettings.regNumber || '—'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('doctor.portal.registeredCouncil')}</span>
                  <span style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{doctorSettings.councilName || '—'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('doctor.portal.recognizedQualifications')}</span>
                  <span style={{ fontWeight: '600' }} lang="en">{doctorSettings.qualifications || '—'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('doctor.portal.clinicalVerificationStatus')}</span>
                  <span className={`badge badge-pill ${doctorSettings.verificationStatus === 'VERIFIED' ? 'badge-success' : 'badge-neutral'}`}>
                    {doctorSettings.verificationBadgeText || 'Demo, not verified'}
                  </span>
                </div>
                {credentialDocs[0]?.sha256 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #FAF6F7', paddingBottom: '8px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>{t('doctor.portal.verificationHash')}</span>
                    <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', color: 'var(--color-primary)' }} lang="en">{`SHA256: ${String(credentialDocs[0].sha256).slice(0, 16)}...`}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Uploaded Certificates from Server */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}> {t('doctor.portal.uploadedCertificatesAccreditationLetters')} </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {credentialDocs.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>{t('common.actions.noRecordsFound')}</p>
                ) : (
                  credentialDocs.map((doc) => (
                    <div
                      key={doc.id}
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        backgroundColor: '#FAF6F7',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)', wordBreak: 'break-word' }}>
                          {doc.fileName}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>
                          {doc.type} {'•'} {doc.uploadedAt ? formatDate(doc.uploadedAt) : ''}
                        </div>
                        {doc.sha256 && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace' }} lang="en">
                            {`SHA-256: ${String(doc.sha256).slice(0, 24)}...`}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await api.get(`/doctor/documents/${doc.id}/download-url`);
                            const dlUrl = res.data?.data?.downloadUrl;
                            if (dlUrl) {
                              const baseOrigin = (api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
                              window.open(`${baseOrigin}${dlUrl}`, '_blank', 'noopener,noreferrer');
                            }
                          } catch (err) {
                            setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Unable to download file.' });
                          }
                        }}
                        className="btn btn-sm btn-outline"
                        style={{ fontSize: '0.75rem', padding: '4px 10px', flexShrink: 0 }}
                      > {t('doctor.portal.download')} </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          9. DOCTOR PROFILE & SETTINGS (Unified Module as Requested)
          ================================================================ */}
      {(currentTab === 'profile' || currentTab === 'settings') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Executive Doctor Hero Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '24px 28px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '20px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
              <div
                style={{
                  width: '68px',
                  height: '68px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-blush-pink)',
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: '800',
                  fontSize: '1.5rem',
                  border: '2px solid var(--border)',
                  position: 'relative'
                }}
              >
                {getDoctorInitials(doctorSettings.fullName)}
                <div
                  style={{
                    position: 'absolute',
                    bottom: '-4px',
                    right: '-4px',
                    width: '20px',
                    height: '20px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--status-success-solid)',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <Check size={12} strokeWidth={3} />
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {localizeDisplayName(doctorSettings.fullName)}
                  </h1>
                  <span className="badge badge-pill badge-primary">{t('doctor.portal.consultantSpecialist')}</span>
                  <span className={`badge badge-pill ${doctorSettings.verificationStatus === 'VERIFIED' ? 'badge-success' : 'badge-neutral'}`}>{doctorSettings.verificationBadgeText || 'Demo, not verified'}</span>
                </div>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--color-heading)', fontWeight: '600' }}>
                  {translateTerm(doctorSettings.specialty)} {doctorSettings.subSpecialty ? `(${translateTerm(doctorSettings.subSpecialty)})` : ''} {'•'} {localizeDisplayName(doctorSettings.hospitalName)}
                </p>
                <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '6px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  <span><strong>{t('doctor.portal.councilReg')}</strong> {doctorSettings.regNumber || '—'}{doctorSettings.councilName ? ` (${doctorSettings.councilName})` : ''}</span>
                  <span><strong>{t('doctor.portal.qualifications')}</strong> {doctorSettings.qualifications || '—'}</span>
                  <span><strong>{t('doctor.portal.clinic')}</strong> {doctorSettings.opdRoom || doctorSettings.department || '—'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveDoctorSettings}
              disabled={savingSettings}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 22px' }}
            >
              <Save size={16} />
              <span>{savingSettings ? t('doctor.portal.savingSettings') : t('doctor.portal.saveProfileSettings')}</span>
            </button>
          </div>

          {/* Quick Metrics Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-pale-rose)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Clock size={20} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>{t('doctor.portal.clinicalExperience')}</span>
                <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>{doctorSettings.experienceYears ? `${doctorSettings.experienceYears} yrs` : '—'}</div>
              </div>
            </div>

            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-pale-rose)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <UserCheck size={20} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>{t('doctor.portal.confirmedAppointments')}</span>
                <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>{confirmedCount}</div>
              </div>
            </div>

            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-pale-rose)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ShieldCheck size={20} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>{t('doctor.portal.clinicalVerificationStatus')}</span>
                <div style={{ fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>{doctorSettings.verificationBadgeText || 'Demo, not verified'}</div>
              </div>
            </div>

            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'var(--color-pale-rose)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Building2 size={20} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '700', textTransform: 'uppercase' }}>{t('doctor.portal.opdLocation')}</span>
                <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>{doctorSettings.department || 'Consultation OPD'}</div>
              </div>
            </div>
          </div>

          {/* Sub-Tabs Pills */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 'identity', label: t('doctor.portal.k1ProfessionalIdentityCredentials') },
              { id: 'fees', label: t('doctor.portal.k2ConsultationFeesOpdRules') },
              { id: 'contact', label: t('doctor.portal.k3HospitalExtensionsCommunications') },
              { id: 'alerts', label: t('doctor.portal.k4PracticeAlertsSecurity') }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSettingsTab(tab.id)}
                style={{
                  padding: '8px 20px',
                  borderRadius: '6px',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: settingsTab === tab.id ? 'var(--color-primary)' : 'var(--border)',
                  backgroundColor: settingsTab === tab.id ? 'var(--color-primary)' : '#FFFFFF',
                  color: settingsTab === tab.id ? '#FFFFFF' : 'var(--color-heading)'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSaveDoctorSettings} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* SUB-TAB 1: PROFESSIONAL IDENTITY */}
            {settingsTab === 'identity' && (
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}> {t('doctor.portal.professionalMedicalCredentials')} </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.doctorFullNameHonorific')}</label>
                    <input
                      type="text"
                      value={doctorSettings.fullName}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, fullName: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.stateMedicalCouncilRegistrationNo')}</label>
                    <input
                      type="text"
                      value={doctorSettings.regNumber}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, regNumber: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem', fontFamily: 'monospace' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.stateMedicalCouncil')}</label>
                    <input
                      type="text"
                      value={doctorSettings.councilName}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, councilName: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.clinicalQualificationsFellowships')}</label>
                    <input
                      type="text"
                      value={doctorSettings.qualifications}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, qualifications: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.primarySpecialty')}</label>
                    <input
                      type="text"
                      value={doctorSettings.specialty}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, specialty: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.subSpecialtySuperSpecialization')}</label>
                    <input
                      type="text"
                      value={doctorSettings.subSpecialty}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, subSpecialty: e.target.value })}
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.affiliatedHospitalNetwork')}</label>
                    <input
                      type="text"
                      value={doctorSettings.hospitalName}
                      readOnly
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FAF6F7', color: 'var(--text-muted)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.hospitalDepartmentOpdRoom')}</label>
                    <input
                      type="text"
                      value={doctorSettings.opdRoom}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, opdRoom: e.target.value })}
                      placeholder={doctorSettings.department || ''}
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB 2: CONSULTATION FEES & PRICING */}
            {settingsTab === 'fees' && (
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}> {t('doctor.portal.consultationPricingSlotRules')} </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '18px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.inPersonOpdConsultationFee')}</label>
                    <input
                      type="number"
                      value={doctorSettings.inPersonFee}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, inPersonFee: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.onlineHdTeleconsultationFee')}</label>
                    <input
                      type="number"
                      value={doctorSettings.teleconsultFee}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, teleconsultFee: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.opdConsultationSlotDuration')}</label>
                    <select
                      className="form-select"
                      value={doctorSettings.slotDuration}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, slotDuration: e.target.value })}
                      style={{ width: '100%', height: '42px', borderRadius: '8px' }}
                    >
                      <option value="15 mins">{t('doctor.portal.k15MinutesFastTrackFollow')}</option>
                      <option value="20 mins">{t('doctor.portal.k20MinutesStandardReview')}</option>
                      <option value="30 mins">{t('doctor.portal.k30MinutesComprehensiveCardiacEvaluation')}</option>
                      <option value="45 mins">{t('doctor.portal.k45MinutesInitialSuperSpecialty')}</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.maximumDailyOpdPatientQuota')}</label>
                    <input
                      type="number"
                      value={doctorSettings.maxDailyPatients}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, maxDailyPatients: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB 3: HOSPITAL EXTENSIONS & COMMUNICATIONS */}
            {settingsTab === 'contact' && (
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}> {t('doctor.portal.hospitalInternalCommunicationsExtensions')} </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.officialClinicalEmail')}</label>
                    <input
                      type="email"
                      value={doctorSettings.officialEmail}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, officialEmail: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.clinicalDeskPhoneEpabx')}</label>
                    <input
                      type="text"
                      value={doctorSettings.deskPhone}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, deskPhone: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.emergencyOnCallMobilePhysician')}</label>
                    <input
                      type="text"
                      value={doctorSettings.emergencyPhone}
                      onChange={(e) => setDoctorSettings({ ...doctorSettings, emergencyPhone: e.target.value })}
                      required
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>{t('doctor.portal.hospitalDepartmentOpdRoom')}</label>
                    <input
                      type="text"
                      value={doctorSettings.opdRoom || doctorSettings.department || '—'}
                      readOnly
                      style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem', backgroundColor: '#FAF6F7' }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB 4: PRACTICE ALERTS & SECURITY */}
            {settingsTab === 'alerts' && (
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '8px', padding: '24px' }}>
                <h3 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}> {t('doctor.portal.practiceNotificationsClinicalSafetyAlerts')} </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>{t('doctor.portal.smsNotificationsForUrgentOpd')}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('doctor.portal.receiveImmediateSmsAlertsOn')}</div>
                    </div>
                    <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={doctorSettings.smsAlerts}
                        onChange={(e) => setDoctorSettings({ ...doctorSettings, smsAlerts: e.target.checked })}
                        style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
                      />
                      <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: doctorSettings.smsAlerts ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                        {doctorSettings.smsAlerts ? t('doctor.portal.enabled') : t('doctor.portal.disabled')}
                      </span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>{t('doctor.portal.whatsappDirectTeleconsultationRoomLink')}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('doctor.portal.receiveDirectEncryptedWebrtcRoom')}</div>
                    </div>
                    <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={doctorSettings.whatsappLinks}
                        onChange={(e) => setDoctorSettings({ ...doctorSettings, whatsappLinks: e.target.checked })}
                        style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
                      />
                      <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: doctorSettings.whatsappLinks ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                        {doctorSettings.whatsappLinks ? t('doctor.portal.enabled') : t('doctor.portal.disabled')}
                      </span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>{t('doctor.portal.criticalDiagnosticLabPanicValue')}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('doctor.portal.immediatePushNotificationWhenHigh')}</div>
                    </div>
                    <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={doctorSettings.emergencyTriageAlerts}
                        onChange={(e) => setDoctorSettings({ ...doctorSettings, emergencyTriageAlerts: e.target.checked })}
                        style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
                      />
                      <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: doctorSettings.emergencyTriageAlerts ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                        {doctorSettings.emergencyTriageAlerts ? t('doctor.portal.enabled') : t('doctor.portal.disabled')}
                      </span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>{t('doctor.portal.emergencyTriageNotificationsLabel')}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('doctor.portal.mandatoryEmergencyAlertsForInbound')}</div>
                    </div>
                    <span className="badge badge-pill badge-primary">{t('doctor.portal.active')}</span>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="submit"
                disabled={savingSettings}
                className="btn btn-primary"
                style={{ minWidth: '200px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
              >
                <Save size={16} />
                <span>{savingSettings ? t('doctor.portal.savingSettings') : t('doctor.portal.saveProfileSettings')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 1: REQUEST LEAVE (Enhanced with Persistence, Validation & Handover) */}
      {showLeaveModal && (
        <Modal
          isOpen={showLeaveModal}
          onClose={() => setShowLeaveModal(false)}
          title={t('doctor.portal.requestOutOfOfficeLeave')}
          maxWidth="640px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <form
              onSubmit={handleRequestLeave}
              style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.leaveType')} </label>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value)}
                  className="form-select"
                  style={{ width: '100%', height: '42px', borderRadius: '8px' }}
                  required
                >
                  <option value="Casual / Personal Leave">{t('doctor.portal.casualPersonalLeaveLabel')}</option>
                  <option value="Sick / Medical Leave">{t('doctor.portal.sickMedicalLeaveLabel')}</option>
                  <option value="CME Conference Leave">{t('doctor.portal.cmeAcademicConferenceLeaveLabel')}</option>
                  <option value="Academic & Clinical Training">{t('doctor.portal.academicClinicalTrainingDuty')}</option>
                  <option value="Emergency Personal Leave">{t('doctor.portal.emergencyPersonalLeave')}</option>
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.startDate')} </label>
                  <input
                    type="date"
                    value={leaveStartDate}
                    onChange={(e) => setLeaveStartDate(e.target.value)}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.endDate')} </label>
                  <input
                    type="date"
                    value={leaveEndDate}
                    onChange={(e) => setLeaveEndDate(e.target.value)}
                    required
                    style={{
                      width: '100%',
                      height: '42px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border)',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
              </div>

              {/* Calculated duration & live affected patient preview */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px 12px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Clock size={15} style={{ color: 'var(--color-primary)' }} />
                  <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('doctor.portal.calculatedDuration')} {calculateLeaveDays(leaveStartDate, leaveEndDate)} {t('doctor.portal.days')} </span>
                </div>
                <div data-testid="leave-affected-count" style={{ fontSize: '0.8125rem', color: 'var(--text)', fontWeight: '600' }}>
                  {leavePreviewLoading
                    ? t('doctor.portal.checkingAffectedBookings')
                    : t('doctor.portal.affectedConfirmedPatientsCount', { count: leavePreview.affectedCount || 0 })}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.coveringRelievingPhysicianOpdHandover')} </label>
                <select
                  data-testid="leave-covering-doctor-select"
                  value={coveringDoctor}
                  onChange={(e) => setCoveringDoctor(e.target.value)}
                  className="form-select"
                  style={{ width: '100%', height: '42px', borderRadius: '8px' }}
                >
                  <option value="">{t('doctor.portal.noCoveringDoctorSelected')}</option>
                  {(leavePreview.coveringCandidates || []).map((cand) => (
                    <option
                      key={cand.id}
                      value={cand.id}
                      disabled={(leavePreview.affectedCount || 0) > 0 && !cand.hasEnoughSlots}
                    >
                      {`${localizeDisplayName(cand.name)} (${cand.specialty}) — ${cand.freeSlotsCount} ${t('doctor.portal.freeSlotsSuffix')}${!cand.hasEnoughSlots && (leavePreview.affectedCount || 0) > 0 ? ` • ${t('doctor.portal.insufficientSlotsLabel')}` : ''}`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.reasonClinicalJustification')} </label>
                <textarea
                  rows="3"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder={t('doctor.portal.stateReasonForAbsenceOr')}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    fontSize: '0.875rem',
                    fontFamily: 'inherit'
                  }}
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.emergencyContactDuringLeave')} </label>
                <input
                  type="text"
                  value={emergencyLeaveContact}
                  onChange={(e) => setEmergencyLeaveContact(e.target.value)}
                  placeholder={t('doctor.portal.emergencyContactPlaceholder')}
                  style={{
                    width: '100%',
                    height: '42px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border)',
                    fontSize: '0.875rem'
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <Button type="button" variant="outline" onClick={() => setShowLeaveModal(false)}> {t('doctor.portal.cancel')} </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={handleRequestLeave}
                > {t('doctor.portal.submitLeaveRequest')} </Button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* MODAL: OPD CLINICAL CONSULTATION DESK */}
      {activeDeskPatient && (
        <Modal
          isOpen={Boolean(activeDeskPatient)}
          onClose={() => setActiveDeskPatient(null)}
          title={`${t('doctor.portal.appointmentsClinicalDesk')} • ${activeDeskPatient.patient}${doctorSettings.opdRoom ? ` (${doctorSettings.opdRoom})` : ''}`}
          maxWidth="860px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} data-testid="clinical-desk-modal">
            {/* Patient Demographic Banner */}
            <div
              style={{
                backgroundColor: 'var(--color-pale-rose)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '16px 20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div
                  style={{
                    width: '46px',
                    height: '46px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-blush-pink)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '800',
                    fontSize: '1.125rem'
                  }}
                >
                  {activeDeskPatient.patient?.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {activeDeskPatient.patient}
                    </h3>
                    {activeDeskPatient.referenceNumber && (
                      <span className="badge badge-pill badge-neutral">{activeDeskPatient.referenceNumber}</span>
                    )}
                  </div>
                  <p style={{ margin: '3px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                    {activeDeskPatient.patientAgeDisplay ? `${activeDeskPatient.patientAgeDisplay} • ` : ''}
                    {activeDeskPatient.date} {'•'} {activeDeskPatient.time} {'•'} {translateTerm(activeDeskPatient.mode)}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  data-testid="desk-vault-toggle"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    const next = !deskShowVault;
                    setDeskShowVault(next);
                    if (next) {
                      fetchDeskVault(activeDeskPatient.patientProfileId);
                    }
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <Lock size={13} />
                  <span>{t('doctor.portal.patientVaultTab')}</span>
                </button>
                <span className={`badge badge-pill ${activeDeskPatient.status === 'Completed' ? 'badge-success' : 'badge-primary'}`}>
                  {translateTerm(activeDeskPatient.status)}
                </span>
              </div>
            </div>

            {deskShowVault && (
              <div
                data-testid="desk-vault-panel"
                style={{
                  backgroundColor: '#FAF6F7',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {t('doctor.portal.consentGatedHealthVault')}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => fetchDeskVault(activeDeskPatient.patientProfileId)}
                    style={{ fontSize: '0.75rem', padding: '4px 8px' }}
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
                {deskVaultLoading ? (
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('doctor.portal.loadingVaultRecords')}</p>
                ) : deskVaultError ? (
                  <div
                    data-testid="desk-vault-denied"
                    style={{ padding: '10px 12px', borderRadius: '6px', backgroundColor: '#FFF5F5', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.8125rem', fontWeight: '600' }}
                  >
                    {deskVaultError}
                  </div>
                ) : deskVaultRecords.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('doctor.portal.noVaultRecordsUploaded')}</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {deskVaultRecords.map((rec) => (
                      <div
                        key={rec._id || rec.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 12px',
                          borderRadius: '6px',
                          backgroundColor: '#FFFFFF',
                          border: '1px solid var(--border)',
                          fontSize: '0.8125rem'
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{rec.title || rec.fileName}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {rec.category} {'•'} {rec.recordDate ? formatDate(rec.recordDate) : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={async () => {
                            try {
                              const dlRes = await api.get(`/vault/records/${rec._id || rec.id}/download-url`);
                              const url = dlRes.data?.data?.downloadUrl;
                              if (url) window.open(url, '_blank', 'noopener,noreferrer');
                            } catch (dlErr) {
                              setDeskVaultError(dlErr.response?.data?.error?.message || t('doctor.portal.consentRequiredForVault'));
                            }
                          }}
                        >
                          {t('doctor.portal.viewRecord')}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Editable Vitals Strip (starts empty unless recorded on server) */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '12px 16px',
                display: 'grid',
                gridTemplateColumns: 'repeat(5, 1fr)',
                gap: '10px'
              }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '0.6875rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>{t('doctor.portal.bloodPressure')}</label>
                <input
                  type="text"
                  data-testid="desk-vital-bp"
                  value={deskNote.vitals.bp}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, vitals: { ...prev.vitals, bp: e.target.value } }))}
                  placeholder="—"
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.6875rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>{t('doctor.portal.heartRate')}</label>
                <input
                  type="text"
                  data-testid="desk-vital-pulse"
                  value={deskNote.vitals.pulse}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, vitals: { ...prev.vitals, pulse: e.target.value } }))}
                  placeholder="—"
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.6875rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>SpO2</label>
                <input
                  type="text"
                  data-testid="desk-vital-spo2"
                  value={deskNote.vitals.spO2}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, vitals: { ...prev.vitals, spO2: e.target.value } }))}
                  placeholder="—"
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.6875rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>{t('doctor.portal.temp')}</label>
                <input
                  type="text"
                  data-testid="desk-vital-temp"
                  value={deskNote.vitals.temp}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, vitals: { ...prev.vitals, temp: e.target.value } }))}
                  placeholder="—"
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.6875rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px' }}>{t('doctor.portal.weightBmi')}</label>
                <input
                  type="text"
                  data-testid="desk-vital-weight"
                  value={deskNote.vitals.weight}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, vitals: { ...prev.vitals, weight: e.target.value } }))}
                  placeholder="—"
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>
            </div>

            {/* Clinical Evaluation Grid (all empty by default) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.chiefComplaintsClinicalPresentation')} </label>
                <textarea
                  rows="3"
                  data-testid="desk-chief-complaint"
                  value={deskNote.chiefComplaint}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, chiefComplaint: e.target.value }))}
                  placeholder={t('doctor.portal.enterClinicalNotesPlaceholder')}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}> {t('doctor.portal.provisionalDiagnosisIcd10')} </label>
                <input
                  type="text"
                  data-testid="desk-diagnosis"
                  value={deskNote.diagnosis}
                  onChange={(e) => setDeskNote((prev) => ({ ...prev, diagnosis: e.target.value }))}
                  placeholder={t('doctor.portal.enterDiagnosisPlaceholder')}
                  style={{ width: '100%', height: '42px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem', fontWeight: '600' }}
                />
                <div style={{ marginTop: '8px' }}>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}> {t('doctor.portal.physicalExaminationFindings')} </label>
                  <input
                    type="text"
                    data-testid="desk-exam-findings"
                    value={deskNote.examinationFindings}
                    onChange={(e) => setDeskNote((prev) => ({ ...prev, examinationFindings: e.target.value }))}
                    placeholder={t('doctor.portal.enterExamPlaceholder')}
                    style={{ width: '100%', height: '36px', padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                  />
                </div>
              </div>
            </div>

            {/* Prescriptions Section in Desk (starts empty unless issued) */}
            <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '14px', backgroundColor: '#FFFFFF' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Stethoscope size={16} style={{ color: 'var(--color-primary)' }} />
                  <span style={{ fontSize: '0.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>{t('doctor.portal.prescribedMedicationsRxPad')}</span>
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {doctorSettings.fullName ? `${localizeDisplayName(doctorSettings.fullName)} (${doctorSettings.regNumber || '—'})` : ''}
                </span>
              </div>

              {deskMedications.length === 0 ? (
                <p style={{ margin: '0 0 10px 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('doctor.portal.noMedicationsAddedYet')}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                  {deskMedications.map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: '#FAF6F7',
                        borderRadius: '8px',
                        fontSize: '0.8125rem'
                      }}
                    >
                      <span style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
                        {idx + 1}. {m.name}{m.dose ? ` (${m.dose})` : ''}
                      </span>
                      <span style={{ color: 'var(--text)' }}>{m.freq || '—'}</span>
                      <span style={{ fontWeight: '600', color: 'var(--color-primary)' }}>{m.duration || '—'}</span>
                      <button
                        type="button"
                        onClick={() => setDeskMedications((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--status-critical-solid)' }}
                        aria-label={t('doctor.portal.removeMedication')}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1.2fr 1fr auto', gap: '6px', alignItems: 'center' }}>
                <input
                  type="text"
                  data-testid="desk-med-name"
                  placeholder={t('doctor.portal.medNamePlaceholder')}
                  value={deskNewMed.name}
                  onChange={(e) => setDeskNewMed((prev) => ({ ...prev, name: e.target.value }))}
                  style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
                <input
                  type="text"
                  data-testid="desk-med-dose"
                  placeholder={t('doctor.portal.dosePlaceholder')}
                  value={deskNewMed.dose}
                  onChange={(e) => setDeskNewMed((prev) => ({ ...prev, dose: e.target.value }))}
                  style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
                <input
                  type="text"
                  data-testid="desk-med-freq"
                  placeholder={t('doctor.portal.freqPlaceholder')}
                  value={deskNewMed.freq}
                  onChange={(e) => setDeskNewMed((prev) => ({ ...prev, freq: e.target.value }))}
                  style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
                <input
                  type="text"
                  data-testid="desk-med-duration"
                  placeholder={t('doctor.portal.durationPlaceholder')}
                  value={deskNewMed.duration}
                  onChange={(e) => setDeskNewMed((prev) => ({ ...prev, duration: e.target.value }))}
                  style={{ padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                />
                <button
                  type="button"
                  data-testid="desk-med-add"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    if (!deskNewMed.name.trim()) return;
                    setDeskMedications((prev) => [
                      ...prev,
                      {
                        name: deskNewMed.name.trim(),
                        dose: deskNewMed.dose.trim(),
                        freq: deskNewMed.freq.trim(),
                        duration: deskNewMed.duration.trim()
                      }
                    ]);
                    setDeskNewMed({ name: '', dose: '', freq: '', duration: '' });
                  }}
                >
                  <PlusCircle size={14} />
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    generatePrescriptionPDF(
                      {
                        id: activeDeskPatient.id,
                        patientProfileId: activeDeskPatient.patientProfileId,
                        rxNumber: activeDeskPatient.referenceNumber || 'DRAFT',
                        patientName: activeDeskPatient.patient,
                        patientAge: activeDeskPatient.patientAgeDisplay || '',
                        opdRoom: doctorSettings.opdRoom || '',
                        date: formatDate(new Date(), { lng: 'en' }),
                        diagnosis: deskNote.diagnosis || '',
                        vitals: deskNote.vitals,
                        medications: deskMedications
                      },
                      doctorSettings
                    );
                  }}
                  icon={Download}
                > {t('doctor.portal.downloadPrescriptionPdf')} </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="desk-save-notes-btn"
                  disabled={deskNoteSaving}
                  onClick={handleSaveDeskNotes}
                  icon={Save}
                >
                  {deskNoteSaving ? t('doctor.portal.savingLabel') : t('doctor.portal.saveClinicalNotes')}
                </Button>
                {deskNoteSavedAt && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--status-success-text)', fontWeight: '600' }}>
                    {t('doctor.portal.savedLabel')}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <Button type="button" variant="tertiary" onClick={() => setActiveDeskPatient(null)}> {t('doctor.portal.closeDesk')} </Button>
                <Button
                  type="button"
                  variant="primary"
                  data-testid="desk-complete-visit-btn"
                  icon={CheckCircle}
                  onClick={async () => {
                    const isObjId = /^[a-f\d]{24}$/i.test(String(activeDeskPatient.id));
                    const hasNoteContent =
                      deskNote.chiefComplaint.trim() ||
                      deskNote.diagnosis.trim() ||
                      deskNote.examinationFindings.trim() ||
                      Object.values(deskNote.vitals).some((v) => String(v || '').trim());

                    if (isObjId && hasNoteContent) {
                      const savedOk = await handleSaveDeskNotes();
                      if (!savedOk) return;
                    }

                    if (isObjId) {
                      try {
                        await api.patch(`/doctor/appointments/${activeDeskPatient.id}/status`, {
                          status: 'COMPLETED',
                          notes: deskNote.diagnosis.trim() || deskNote.chiefComplaint.trim() || 'Consultation completed via Doctor Desk'
                        });
                      } catch (err) {
                        setMsg({
                          type: 'error',
                          text: err.response?.data?.error?.message || t('doctor.portal.failedToCompleteConsultation')
                        });
                        return;
                      }
                    }

                    const updated = screen5Appointments.map((a) =>
                      a.id === activeDeskPatient.id ? { ...a, status: 'Completed', rawStatus: 'COMPLETED' } : a
                    );
                    setScreen5Appointments(updated);

                    if (deskMedications.length > 0 || deskNote.diagnosis.trim()) {
                      const newRxPayload = {
                        patientProfileId: activeDeskPatient.patientProfileId || null,
                        appointmentId: isObjId ? activeDeskPatient.id : null,
                        patientName: activeDeskPatient.patient,
                        patientAge: activeDeskPatient.patientAgeDisplay || '',
                        date: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0],
                        diagnosis: deskNote.diagnosis.trim() || deskNote.chiefComplaint.trim() || 'Clinical Consultation Summary',
                        medications: deskMedications
                      };
                      try {
                        const createdRxRes = await api.post('/doctor/prescriptions', newRxPayload);
                        if (createdRxRes.data?.data) {
                          const created = createdRxRes.data.data;
                          setPrescriptionsList((prev) => [{ id: created._id, ...created }, ...prev]);
                        }
                      } catch (rxErr) {
                        setMsg({
                          type: 'error',
                          text: rxErr.response?.data?.error?.message || t('doctor.portal.failedToSavePrescription')
                        });
                      }
                    }

                    setActiveDeskPatient(null);
                    publishSync(['appointments', 'dashboard', 'notifications', 'reports']);
                    setMsg({
                      type: 'success',
                      text: t('doctor.portal.consultationCompletedForPatient', { name: activeDeskPatient.patient })
                    });
                  }}
                > {t('doctor.portal.completeVisitIssueRx')} </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 2: DISPATCH REFERRAL */}
      {showCreateRefModal && (
        <Modal
          isOpen={showCreateRefModal}
          onClose={() => setShowCreateRefModal(false)}
          title={t('doctor.portal.dispatchInterHospitalReferral')}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!refPatientProfileId || !refDestination || !refClinicalSummary.trim()) {
                setMsg({ type: 'error', text: t('doctor.portal.referralRequiredFieldsError') });
                return;
              }
              try {
                const res = await api.post('/referrals', {
                  patientProfileId: refPatientProfileId,
                  receivingHospitalId: refDestination,
                  targetSpecialty: refSpecialty,
                  clinicalSummary: refClinicalSummary.trim(),
                  priority: refPriority,
                  dedupeKey: `ref-${refPatientProfileId}-${refDestination}-${refSpecialty}-${Date.now()}`
                });
                await loadDoctorClinicalData();
                setShowCreateRefModal(false);
                setRefClinicalSummary('');
                setMsg({
                  type: 'success',
                  text: `Referral ${res.data?.data?.referralNumber || ''} dispatched successfully.`
                });
              } catch (err) {
                setMsg({
                  type: 'error',
                  text: err.response?.data?.error?.message || 'Could not dispatch referral.'
                });
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.patientName')}</label>
              <select
                className="form-select"
                value={refPatientProfileId}
                onChange={(e) => setRefPatientProfileId(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '8px' }}
                required
              >
                {Array.from(
                  new Map(
                    screen5Appointments
                      .filter((a) => a.patientProfileId)
                      .map((a) => [String(a.patientProfileId), a.patient])
                  ).entries()
                ).map(([pid, pname]) => (
                  <option key={pid} value={pid}>
                    {pname}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.targetSpecialty')}</label>
                <Input type="text" value={refSpecialty} onChange={(e) => setRefSpecialty(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.priority')}</label>
                <select
                  className="form-select"
                  value={refPriority}
                  onChange={(e) => setRefPriority(e.target.value)}
                  style={{ width: '100%', height: '40px', borderRadius: '8px' }}
                >
                  <option value="ROUTINE">ROUTINE</option>
                  <option value="URGENT">URGENT</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.destinationHospital')}</label>
              <select
                className="form-select"
                value={refDestination}
                onChange={(e) => setRefDestination(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '8px' }}
                required
              >
                {(() => {
                  const specLower = refSpecialty.trim().toLowerCase();
                  const filtered = networkHospitals.filter((h) => {
                    if (doctorSettings.hospitalId && String(h.id) === String(doctorSettings.hospitalId)) return false;
                    if (!specLower || !Array.isArray(h.specialties) || h.specialties.length === 0) return true;
                    return h.specialties.some((s) => String(s).toLowerCase().includes(specLower));
                  });
                  const listToShow = filtered.length > 0 ? filtered : networkHospitals;
                  return listToShow.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ));
                })()}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.clinicalSummaryLabel')}</label>
              <textarea
                rows="3"
                data-testid="referral-clinical-summary-input"
                placeholder={t('doctor.portal.referralClinicalSummaryPlaceholder')}
                value={refClinicalSummary}
                onChange={(e) => setRefClinicalSummary(e.target.value)}
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8125rem' }}
                required
              />
              <p style={{ margin: '6px 0 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {t('doctor.portal.referralConsentReminder')}
              </p>
            </div>
            <Button type="submit" variant="primary">{t('doctor.portal.dispatchReferralHandover')}</Button>
          </form>
        </Modal>
      )}

      {/* MODAL 3: WRITE NEW PRESCRIPTION */}
      {showAddRxModal && (
        <Modal
          isOpen={showAddRxModal}
          onClose={() => setShowAddRxModal(false)}
          title={t('doctor.portal.writeDigitalEPrescription')}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const matchedAppt = screen5Appointments.find(
                (a) => a.patient?.trim().toLowerCase() === newRxPatient.trim().toLowerCase()
              );
              const payload = {
                patientProfileId: matchedAppt?.patientProfileId || null,
                appointmentId: matchedAppt?.id && /^[a-f\d]{24}$/i.test(String(matchedAppt.id)) ? matchedAppt.id : null,
                patientName: newRxPatient.trim(),
                patientAge: matchedAppt?.patientAgeDisplay || '',
                date: new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0],
                diagnosis: newRxDiagnosis.trim(),
                medications: [
                  {
                    name: newRxDrug.trim(),
                    dose: newRxDose.trim(),
                    freq: newRxFreq.trim(),
                    duration: newRxDuration.trim()
                  }
                ]
              };
              try {
                const res = await api.post('/doctor/prescriptions', payload);
                const created = res.data?.data;
                setPrescriptionsList((prev) => [
                  {
                    id: created?._id || `rx-${Date.now()}`,
                    appointmentId: created?.appointmentId || payload.appointmentId,
                    patientProfileId: created?.patientProfileId || payload.patientProfileId,
                    patientCode: created?.patientCode || `MB-PAT-${String(created?.patientProfileId || created?._id || '').slice(-8).toUpperCase()}`,
                    doctorName: created?.doctorName || doctorSettings.fullName || '',
                    rxNumber: created?.rxNumber || '',
                    patientName: created?.patientName || payload.patientName,
                    patientAge: created?.patientAge || payload.patientAge || '—',
                    date: created?.date || payload.date,
                    followUpDate: created?.followUpDate || '',
                    diagnosis: created?.diagnosis || payload.diagnosis,
                    instructions: created?.instructions || '',
                    status: created?.status || t('doctor.portal.savedToPatientVaultStatus'),
                    isDemo: Boolean(created?.isDemo),
                    medications: created?.medications || payload.medications
                  },
                  ...prev
                ]);
                setShowAddRxModal(false);
                setNewRxPatient('');
                setNewRxDiagnosis('');
                setNewRxDrug('');
                setNewRxDose('');
                setNewRxFreq('');
                setNewRxDuration('');
                setMsg({ type: 'success', text: `Demonstration prescription saved to patient vault for ${payload.patientName}.` });
              } catch (err) {
                setMsg({ type: 'error', text: err.response?.data?.error?.message || 'Failed to save prescription.' });
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.patientName')}</label>
              <Input
                type="text"
                placeholder="e.g. Suresh V"
                value={newRxPatient}
                onChange={(e) => setNewRxPatient(e.target.value)}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.clinicalDiagnosis')}</label>
              <Input
                type="text"
                placeholder={t('doctor.portal.eGAcuteCoronarySyndrome')}
                value={newRxDiagnosis}
                onChange={(e) => setNewRxDiagnosis(e.target.value)}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.primaryMedication')}</label>
              <Input
                type="text"
                placeholder={t('doctor.portal.eGTabAtorvastatin20mg')}
                value={newRxDrug}
                onChange={(e) => setNewRxDrug(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', marginBottom: '4px' }}>{t('doctor.portal.doseLabel')}</label>
                <Input
                  type="text"
                  placeholder={t('doctor.portal.dosePlaceholder')}
                  value={newRxDose}
                  onChange={(e) => setNewRxDose(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', marginBottom: '4px' }}>{t('doctor.portal.freqLabel')}</label>
                <Input
                  type="text"
                  placeholder={t('doctor.portal.freqPlaceholder')}
                  value={newRxFreq}
                  onChange={(e) => setNewRxFreq(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', marginBottom: '4px' }}>{t('doctor.portal.durationLabel')}</label>
                <Input
                  type="text"
                  placeholder={t('doctor.portal.durationPlaceholder')}
                  value={newRxDuration}
                  onChange={(e) => setNewRxDuration(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" variant="primary">{t('doctor.portal.saveToPatientVaultBtn')}</Button>
          </form>
        </Modal>
      )}

      {/* MODAL 4: UPLOAD CREDENTIAL DOCUMENT */}
      {showUploadDocModal && (
        <Modal
          isOpen={showUploadDocModal}
          onClose={() => {
            setShowUploadDocModal(false);
            setDocUploadFile(null);
          }}
          title={t('doctor.portal.uploadMedicalCredentialDocument')}
        >
          <form onSubmit={handleUploadCredentialDocument} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.documentCategory')}</label>
              <select
                className="form-select"
                value={docUploadType}
                onChange={(e) => setDocUploadType(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '8px' }}
              >
                <option value="registration_certificate">{t('doctor.portal.stateMedicalCouncilRegistrationCertificate')}</option>
                <option value="degree_certificate">{t('doctor.portal.mbbsDegreeCertificate')}</option>
                <option value="other">{t('doctor.portal.otherCredentialDocument')}</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '4px' }}>{t('doctor.portal.selectPdfOrScannedCertificate')}</label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => setDocUploadFile(e.target.files?.[0] || null)}
                style={{ width: '100%', padding: '8px', border: '1px solid var(--border)', borderRadius: '8px' }}
                required
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={uploadingDoc}
            > {uploadingDoc ? t('doctor.portal.savingSettings') : t('doctor.portal.uploadCertificate')} </Button>
          </form>
        </Modal>
      )}

      {/* MODAL 5: DOCTOR CANCEL APPOINTMENT WITH REASON */}
      {cancelModalAppt && (
        <Modal
          isOpen={Boolean(cancelModalAppt)}
          onClose={() => {
            setCancelModalAppt(null);
            setCancelReasonInput('');
          }}
          title={`${t('doctor.portal.cancelAppointmentTitle')} • ${cancelModalAppt.patient}`}
        >
          <form onSubmit={handleConfirmDoctorCancel} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              {`${cancelModalAppt.date} • ${cancelModalAppt.time} (${cancelModalAppt.referenceNumber || ''})`}
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px' }}>
                {t('doctor.portal.cancelReasonLabel')}
              </label>
              <textarea
                rows={3}
                value={cancelReasonInput}
                onChange={(e) => setCancelReasonInput(e.target.value)}
                placeholder={t('doctor.portal.cancelReasonPlaceholder')}
                required
                data-testid="doctor-cancel-reason-input"
                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.875rem' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCancelModalAppt(null);
                  setCancelReasonInput('');
                }}
              >
                {t('common.actions.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={cancellingAppt}
                data-testid="confirm-doctor-cancel-btn"
              >
                {cancellingAppt ? t('common.actions.loading') : t('doctor.portal.confirmCancelAppointmentBtn')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
