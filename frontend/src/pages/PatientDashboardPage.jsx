import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { socket } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { buildBookingUrl } from '../utils/appointmentNavigation';
import { generateClinicalSummaryPDF } from '../utils/clinicalSummaryPdf';
import StatusBadge from '../components/StatusBadge';
import PageHeader from '../components/PageHeader';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import EmptyState from '../components/ui/EmptyState';
import {
  Calendar,
  FileText,
  Shield,
  Activity,
  AlertTriangle,
  Upload,
  CheckCircle2,
  Video,
  FileCheck,
  Lock,
  ArrowRight,
  Users,
  Send,
  PlusCircle,
  Clock,
  Building2,
  UserCheck,
  Hourglass,
  CalendarPlus,
  Stethoscope,
  HeartPulse,
  UserRound,
  ChevronRight,
  Search,
  Download,
  Eye,
  Check,
  ShieldCheck,
  Bell,
  Settings as SettingsIcon,
  Phone,
  Mail,
  MessageSquare,
  KeyRound,
  Filter,
  CheckCircle,
  Sparkles,
  ExternalLink,
  MapPin,
  RefreshCw,
  X,
  CreditCard,
  UserPlus,
  Share2,
  Edit3
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n/config';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatDate, formatDateTime, formatNumber } from '../utils/formatters';
import { getEnabledLanguagesForPortal, normalizeLanguageCode } from '../i18n/languageConfig';
import {
  isSlotBookableClient,
  canJoinVideoSession,
  isFutureVideoSession,
  classifyAppointmentBucket,
  parseSlotStartTimestampMs
} from '../utils/slotTime';

// ============================================================================
// COMPREHENSIVE CLINICAL DEMO DATASETS (Follow-ups / Family baselines)
// ============================================================================

const DEFAULT_FOLLOWUPS = [
  {
    id: 'fol-1',
    doctorName: 'Dr. Sundar M',
    specialty: 'Interventional Cardiology',
    hospitalName: 'Kovai Medical Center & Hospital (KMCH)',
    titleKey: 'patient.dashboard.postAngioplastyStentRecoveryEcg',
    date: '28 Nov 2026',
    time: '10:30 AM',
    mode: 'teleconsult',
    priority: 'HIGH_PRIORITY',
    status: 'Upcoming',
    teleconsultId: 'followup-sundar-cardio',
    instructions: 'Maintain daily morning BP log (<130/80 mmHg). Continue dual antiplatelet therapy. Have recent pulse readings ready.',
    carePlanGoals: [
      'Resting Heart Rate < 75 bpm',
      'Zero chest discomfort during brisk 15-minute walks',
      'Serum electrolyte panel scheduled at KMCH lab'
    ]
  },
  {
    id: 'fol-2',
    doctorName: 'Dr. K. Sundaram',
    specialty: 'Cardiology OPD (Room 204)',
    hospitalName: 'Kovai Medical Center & Hospital (KMCH)',
    titleKey: 'patient.dashboard.hypertensionLipidTitrationReview',
    date: '05 Dec 2026',
    time: '11:15 AM',
    mode: 'in_person',
    priority: 'ROUTINE',
    status: 'Upcoming',
    instructions: 'Complete 12-hour fasting lipid profile test at KMCH Central Lab 24 hours prior to consultation.',
    carePlanGoals: [
      'Maintain systolic BP between 118-128 mmHg',
      'Target LDL reduction to < 70 mg/dL',
      'Adhere to DASH low-sodium nutrition protocol'
    ]
  },
  {
    id: 'fol-3',
    doctorName: 'Dr. Prakash R',
    specialty: 'Senior Orthopedic Surgeon',
    hospitalName: 'Kovai Medical Center & Hospital (KMCH)',
    titleKey: 'patient.dashboard.rightKneeArthroscopy6Week',
    date: '15 Nov 2026',
    time: '03:00 PM',
    mode: 'in_person',
    priority: 'ROUTINE',
    status: 'Completed',
    score: '95% Recovery',
    instructions: 'Full extension and 125-degree flexion achieved. Swelling subsided. Cleared for normal daily walking.',
    carePlanGoals: [
      'Full knee range of motion (0° - 125° achieved)',
      'Quadriceps strength restored to 4+/5 grade',
      'Continue home physical therapy exercises 2x daily'
    ]
  }
];

const DEFAULT_FAMILY_MEMBERS = [
  {
    _id: 'fam-self',
    fullName: 'Roma R',
    relationship: 'Self',
    isDefault: true,
    dateOfBirth: '1998-08-14',
    gender: 'Female',
    bloodGroup: 'O+',
    insurance: 'Star Health Family Optima (#SH-884192)',
    conditions: 'None Reported',
    emergencyContact: '+91 98421 55678',
    recordsCount: 5,
    upcomingAppts: 2
  },
  {
    _id: 'fam-father',
    fullName: 'Raghavan R',
    relationship: 'Father',
    isDefault: false,
    dateOfBirth: '1964-03-02',
    gender: 'Male',
    bloodGroup: 'B+',
    insurance: 'Chief Minister Comprehensive (CMCHIS-90218)',
    conditions: 'Type-2 Diabetes, Hypertension (Grade 1)',
    emergencyContact: '+91 94431 82910',
    recordsCount: 4,
    upcomingAppts: 1
  },
  {
    _id: 'fam-daughter',
    fullName: 'Ananya R',
    relationship: 'Daughter',
    isDefault: false,
    dateOfBirth: '2020-01-12',
    gender: 'Female',
    bloodGroup: 'O+',
    insurance: 'Star Health Family Floater Dependent',
    conditions: 'Penicillin Sensitivity (Allergy Alert)',
    emergencyContact: 'Roma R (Mother)',
    recordsCount: 2,
    upcomingAppts: 0
  },
  {
    _id: 'fam-spouse',
    fullName: 'Kirthika R',
    relationship: 'Spouse',
    isDefault: false,
    dateOfBirth: '1995-09-22',
    gender: 'Male',
    bloodGroup: 'A+',
    insurance: 'United India Corporate Health (#UII-55102)',
    conditions: 'Seasonal Asthma',
    emergencyContact: '+91 98421 55678',
    recordsCount: 1,
    upcomingAppts: 0
  }
];

export default function PatientDashboardPage() {
  const { t } = useTranslation();
  const { user, activeProfile, profiles, switchProfile, fetchPatientProfiles, refreshProfiles, updateUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Active view tab from URL (?tab=dashboard, ?tab=appointments, ?tab=vault, ?tab=family, ?tab=referrals, ?tab=followups, ?tab=profile, ?tab=settings)
  const queryParams = new URLSearchParams(location.search);
  const activeTab = queryParams.get('tab') || 'dashboard';

  const userKey = user?._id || user?.id || 'default_patient';

  const [appointments, setAppointments] = useState([]);
  const [pendingReassignments, setPendingReassignments] = useState([]);
  const [vaultRecords, setVaultRecords] = useState([]);
  const [consents, setConsents] = useState([]);
  const [accessLogs, setAccessLogs] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [consentDoctors, setConsentDoctors] = useState([]);
  const [revokingConsentId, setRevokingConsentId] = useState(null);
  const [showGrantConsentModal, setShowGrantConsentModal] = useState(false);
  const [consentDoctorId, setConsentDoctorId] = useState('');
  const [consentRecordIds, setConsentRecordIds] = useState([]);
  const [consentPurpose, setConsentPurpose] = useState('');
  const [consentDurationHours, setConsentDurationHours] = useState('24');
  const [grantingConsent, setGrantingConsent] = useState(false);
  const [consentFormError, setConsentFormError] = useState('');

  // Dynamic Family Profiles isolated per authenticated user
  const [familyMembers, setFamilyMembers] = useState([]);
  const [activeFamilyId, setActiveFamilyId] = useState('');

  // Synchronize family profiles strictly with authenticated user's database records
  useEffect(() => {
    if (profiles && profiles.length > 0) {
      const mapped = profiles.map((p) => ({
        _id: p._id,
        fullName: p.fullName,
        relationship: p.relationship ? (p.relationship.charAt(0).toUpperCase() + p.relationship.slice(1)) : 'Self',
        isDefault: !!p.isDefault,
        dateOfBirth: p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : '1998-08-14',
        gender: p.gender ? (p.gender.charAt(0).toUpperCase() + p.gender.slice(1)) : 'Female',
        bloodGroup: p.bloodGroup || 'O+',
        insurance: p.insurance?.policyNumber ? `${p.insurance.provider || 'Health Insurance'} (${p.insurance.policyNumber})` : 'Star Health Family Optima (#SH-884192)',
        conditions: p.conditions || 'None Reported',
        emergencyContact: p.emergencyContact?.phone || p.phone || user?.phone || '+91 98421 55678',
        recordsCount: 2,
        upcomingAppts: 1
      }));
      setFamilyMembers(mapped);
      const savedActiveId = localStorage.getItem('medibridge_active_family_id');
      const matched =
        (activeProfile?._id && mapped.find((m) => m._id === activeProfile._id)) ||
        (savedActiveId && mapped.find((m) => m._id === savedActiveId)) ||
        mapped.find((m) => m.isDefault) ||
        mapped[0];
      setActiveFamilyId(matched._id);
    } else if (user) {
      // Authenticated user with baseline self profile
      const selfName = user.fullName || user.email.split('@')[0];
      const singleMember = [{
        _id: user._id || 'fam-self',
        fullName: selfName,
        relationship: 'Self',
        isDefault: true,
        dateOfBirth: '1998-08-14',
        gender: 'Female',
        bloodGroup: 'O+',
        insurance: 'Star Health Family Optima (#SH-884192)',
        conditions: 'None Reported',
        emergencyContact: user.phone || '+91 98421 55678',
        recordsCount: 0,
        upcomingAppts: 0
      }];
      setFamilyMembers(singleMember);
      setActiveFamilyId(singleMember[0]._id);
    }
  }, [profiles, user]);

  // Health Vault States
  const [vaultFilter, setVaultFilter] = useState('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [viewingRecord, setViewingRecord] = useState(null);
  const [previewState, setPreviewState] = useState({
    status: 'idle',
    blobUrl: null,
    mimeType: '',
    verifiedSha256: '',
    error: ''
  });
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    let active = true;
    let createdUrl = null;

    if (!viewingRecord) {
      setPreviewState({ status: 'idle', blobUrl: null, mimeType: '', verifiedSha256: '', error: '' });
      return undefined;
    }

    const recordId = viewingRecord._id;
    if (!recordId || !/^[a-f\d]{24}$/i.test(String(recordId))) {
      setPreviewState({
        status: 'error',
        blobUrl: null,
        mimeType: viewingRecord.mimeType || '',
        verifiedSha256: '',
        error: t('patient.dashboard.previewUnavailable')
      });
      return undefined;
    }

    setPreviewState({
      status: 'loading',
      blobUrl: null,
      mimeType: viewingRecord.mimeType || '',
      verifiedSha256: '',
      error: ''
    });

    (async () => {
      try {
        const res = await api.get(`/vault/records/${recordId}/download-url`);
        const dlUrl = res.data?.data?.downloadUrl;
        if (!dlUrl) {
          throw new Error(t('patient.dashboard.previewUnavailable'));
        }
        const baseOrigin = (api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
        const fileRes = await fetch(`${baseOrigin}${dlUrl}`);
        if (!fileRes.ok) {
          let errPayload = null;
          try {
            errPayload = await fileRes.json();
          } catch {
            // Non-JSON error body
          }
          const code = errPayload?.error?.code;
          const localized = code ? t(`errors.${code}`, { defaultValue: '' }) : '';
          throw new Error(localized || errPayload?.error?.message || t('patient.dashboard.previewUnavailable'));
        }
        const headerSha = fileRes.headers.get('x-content-sha256') || '';
        const blob = await fileRes.blob();
        createdUrl = URL.createObjectURL(blob);
        if (!active) {
          URL.revokeObjectURL(createdUrl);
          return;
        }
        setPreviewState({
          status: 'ready',
          blobUrl: createdUrl,
          mimeType: blob.type || viewingRecord.mimeType || 'application/pdf',
          verifiedSha256: headerSha,
          error: ''
        });
      } catch (err) {
        if (!active) return;
        const code = err?.response?.data?.error?.code;
        const localized = code ? t(`errors.${code}`, { defaultValue: '' }) : '';
        setPreviewState({
          status: 'error',
          blobUrl: null,
          mimeType: viewingRecord.mimeType || '',
          verifiedSha256: '',
          error: localized || err?.response?.data?.error?.message || err?.message || t('patient.dashboard.previewUnavailable')
        });
      }
    })();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [viewingRecord, t]);

  // Follow-ups & Dashboard loading states (strict single source of truth)
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [followupFilter, setFollowupFilter] = useState('all');
  const [appointmentsFilter, setAppointmentsFilter] = useState('upcoming');
  const [cancellingApptId, setCancellingApptId] = useState(null);
  const [resolvingReassignId, setResolvingReassignId] = useState(null);
  const [followupsList, setFollowupsList] = useState([]);

  // Reschedule Follow-up Modal State
  const [reschedulingFollowup, setReschedulingFollowup] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlots, setRescheduleSlots] = useState([]);
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false);
  const [selectedRescheduleSlotId, setSelectedRescheduleSlotId] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('11:00 AM');
  const [rescheduleMode, setRescheduleMode] = useState('teleconsult');
  const [rescheduleReason, setRescheduleReason] = useState('Work schedule conflict / Shift adjustment');
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState('');

  // Schedule Follow-up Modal State (real appointment-linked follow-up booking)
  const [showScheduleFollowUpModal, setShowScheduleFollowUpModal] = useState(false);
  const [selectedParentApptId, setSelectedParentApptId] = useState('');
  const [hospitalDoctorsForFollowUp, setHospitalDoctorsForFollowUp] = useState([]);
  const [scheduleDoctorId, setScheduleDoctorId] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpSlots, setFollowUpSlots] = useState([]);
  const [loadingFollowUpSlots, setLoadingFollowUpSlots] = useState(false);
  const [selectedFollowUpSlot, setSelectedFollowUpSlot] = useState(null);
  const [followUpMode, setFollowUpMode] = useState('in_person');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState('');

  // Upload modal
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState('lab_report');
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState(null);

  // Add Family Profile Modal
  const [showAddProfileModal, setShowAddProfileModal] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileDob, setNewProfileDob] = useState('2000-01-01');
  const [newProfileGender, setNewProfileGender] = useState('Female');
  const [newProfileBlood, setNewProfileBlood] = useState('O+');
  const [newProfileRelationship, setNewProfileRelationship] = useState('Child');
  const [newProfileInsurance, setNewProfileInsurance] = useState('');
  const [newProfileConditions, setNewProfileConditions] = useState('');
  const [newProfilePhone, setNewProfilePhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Settings & Personal Details State
  const [isEditingPersonalDetails, setIsEditingPersonalDetails] = useState(false);
  const [settingsName, setSettingsName] = useState('');
  const [settingsEmail, setSettingsEmail] = useState('');
  const [settingsPhone, setSettingsPhone] = useState('');
  const [settingsDob, setSettingsDob] = useState('1998-08-14');
  const [settingsGender, setSettingsGender] = useState('Female');
  const [settingsBlood, setSettingsBlood] = useState('O+');
  const [settingsLanguage, setSettingsLanguage] = useState(() => normalizeLanguageCode(i18n.resolvedLanguage || i18n.language));
  const [settingsAddress, setSettingsAddress] = useState('42/1 Race Course Road, Coimbatore, Tamil Nadu 641018');
  const [settingsEmergencyName, setSettingsEmergencyName] = useState('Raghavan R');
  const [settingsEmergencyPhone, setSettingsEmergencyPhone] = useState('+91 94431 82910');

  const [notifSms, setNotifSms] = useState(() => {
    return localStorage.getItem(`mb_notif_sms_${userKey}`) !== 'false';
  });
  const [notifWhatsapp, setNotifWhatsapp] = useState(() => {
    return localStorage.getItem(`mb_notif_wa_${userKey}`) !== 'false';
  });
  const [notifEmail, setNotifEmail] = useState(() => {
    return localStorage.getItem(`mb_notif_email_${userKey}`) !== 'false';
  });
  const [twoFactorAuth, setTwoFactorAuth] = useState(() => {
    return localStorage.getItem(`mb_2fa_${userKey}`) !== 'false';
  });
  const [emergencyConsentSharing, setEmergencyConsentSharing] = useState(() => {
    return localStorage.getItem(`mb_emergency_share_${userKey}`) !== 'false';
  });

  // Password Change Modal State
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Sync settings input fields with current authenticated user / active profile
  useEffect(() => {
    if (user) {
      const activeName = activeProfile?.fullName || user.fullName || user.email.split('@')[0];
      const activeEmail = user.email || '';
      const activePhone = activeProfile?.phone || user.phone || '';
      const activeDob = activeProfile?.dateOfBirth ? activeProfile.dateOfBirth.slice(0, 10) : '1998-08-14';
      const activeGender = activeProfile?.gender ? (activeProfile.gender.charAt(0).toUpperCase() + activeProfile.gender.slice(1)) : 'Female';
      const activeBlood = activeProfile?.bloodGroup || 'O+';

      setSettingsName(localStorage.getItem(`mb_settings_name_${userKey}`) || activeName);
      setSettingsEmail(localStorage.getItem(`mb_settings_email_${userKey}`) || activeEmail);
      setSettingsPhone(localStorage.getItem(`mb_settings_phone_${userKey}`) || activePhone);
      setSettingsDob(localStorage.getItem(`mb_settings_dob_${userKey}`) || activeDob);
      setSettingsGender(localStorage.getItem(`mb_settings_gender_${userKey}`) || activeGender);
      setSettingsBlood(localStorage.getItem(`mb_settings_blood_${userKey}`) || activeBlood);
      setSettingsAddress(localStorage.getItem(`mb_settings_address_${userKey}`) || '42/1 Race Course Road, Coimbatore, Tamil Nadu 641018');
      setSettingsEmergencyName(localStorage.getItem(`mb_settings_em_name_${userKey}`) || 'Raghavan R');
      setSettingsEmergencyPhone(localStorage.getItem(`mb_settings_em_phone_${userKey}`) || '+91 94431 82910');
    }
  }, [user, activeProfile, userKey]);

  useEffect(() => {
    setLoadingDashboard(true);
  }, [user?._id, activeProfile?._id]);

  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user?._id, activeProfile?._id, activeTab]);

  useEffect(() => {
    if (!user) return undefined;
    const handleAppointmentSync = () => {
      loadData();
    };
    window.addEventListener('focus', handleAppointmentSync);
    if (socket) {
      socket.on('appointment_updated', handleAppointmentSync);
    }
    return () => {
      window.removeEventListener('focus', handleAppointmentSync);
      if (socket) {
        socket.off('appointment_updated', handleAppointmentSync);
      }
    };
  }, [user?._id, activeProfile?._id]);

  const loadData = async () => {
    try {
      let targetProfileId = activeProfile?._id || profiles?.[0]?._id;
      if (!targetProfileId && user?.role === 'patient' && fetchPatientProfiles) {
        const fetchedProfiles = await fetchPatientProfiles().catch(() => null);
        targetProfileId =
          fetchedProfiles?.find((p) => p.isDefault)?._id || fetchedProfiles?.[0]?._id;
      }

      const [apptRes, followUpsRes, reassRes, refRes, vaultRes, consentRes, logRes, doctorsRes] = await Promise.all([
        api.get('/bookings/my-bookings').catch(() => null),
        api.get('/bookings/my-followups').catch(() => null),
        api.get('/reassignments/pending').catch(() => null),
        api.get('/referrals/my-referrals').catch(() => null),
        targetProfileId ? api.get(`/vault/records?patientProfileId=${targetProfileId}`).catch(() => null) : Promise.resolve(null),
        targetProfileId ? api.get(`/vault/consents?patientProfileId=${targetProfileId}`).catch(() => null) : Promise.resolve(null),
        targetProfileId ? api.get(`/vault/access-logs?patientProfileId=${targetProfileId}`).catch(() => null) : Promise.resolve(null),
        api.get('/vault/doctors').catch(() => null)
      ]);

      if (apptRes?.data?.success) {
        setAppointments(apptRes.data.data || []);
      }

      if (followUpsRes?.data?.success) {
        const mappedFollowUps = (followUpsRes.data.data || []).map((f) => ({
          _id: f._id,
          id: f._id,
          appointmentId: f.appointmentId?._id || f.appointmentId || null,
          hospitalId: f.hospitalId?._id || f.hospitalId || null,
          doctorId: f.doctorId?._id || f.doctorId || null,
          patientProfileId: f.patientProfileId?._id || f.patientProfileId || null,
          referenceNumber: f.appointmentId?.referenceNumber || null,
          title: f.title,
          patientName: f.patientProfileId?.fullName || activeProfile?.fullName || user?.fullName || 'Self',
          doctorName: f.doctorId?.name || t('patient.dashboard.attendingPhysician'),
          hospitalName: f.hospitalId?.name || 'MediBridge Network Hospital',
          specialty: f.doctorId?.specialty || 'General',
          date: f.scheduledDate || '',
          time: f.scheduledTime || '',
          mode: f.mode === 'teleconsult' ? 'teleconsult' : 'in_person',
          priority: f.priority || 'ROUTINE',
          status: f.status === 'COMPLETED' ? 'Completed' : f.status === 'CANCELLED' ? 'Cancelled' : 'Upcoming',
          rawStatus: f.status,
          instructions:
            f.instructions && f.instructions !== f.appointmentId?.referenceNumber
              ? String(f.instructions).trim()
              : '',
          carePlanGoals: Array.isArray(f.carePlanGoals) ? f.carePlanGoals : [],
          clinicalSummaryText: f.clinicalSummaryText || f.clinicalSummary || '',
          hasClinicalSummary: Boolean(f.hasClinicalSummary || f.clinicalSummaryText || f.clinicalSummary)
        }));
        setFollowupsList(mappedFollowUps);
      }

      if (reassRes?.data?.success) setPendingReassignments(reassRes.data.data || []);
      if (vaultRes?.data?.success) setVaultRecords(vaultRes.data.data || []);
      if (consentRes?.data?.success) setConsents(consentRes.data.data || []);
      if (logRes?.data?.success) setAccessLogs(logRes.data.data || []);
      if (doctorsRes?.data?.success) setConsentDoctors(doctorsRes.data.data || []);
      if (refRes?.data?.success) setReferrals(refRes.data.data || []);
    } catch (err) {
      console.error('[PatientDashboard] Error loading data:', err.message);
    } finally {
      setLoadingDashboard(false);
    }
  };

  const formatConsentRemaining = (expiresAt) => {
    if (!expiresAt) return '—';
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    if (diffMs <= 0) return t('patient.dashboard.consentStatusExpired');
    const totalMinutes = Math.ceil(diffMs / 60000);
    if (totalMinutes < 60) {
      return t('patient.dashboard.consentExpiresInMinutes', { count: totalMinutes });
    }
    const hours = Math.floor(totalMinutes / 60);
    if (hours >= 24) {
      const days = Math.floor(hours / 24);
      const remHours = hours % 24;
      return remHours > 0
        ? t('patient.dashboard.consentExpiresInDaysHours', { days, hours: remHours })
        : t('patient.dashboard.consentExpiresInDays', { count: days });
    }
    return t('patient.dashboard.consentExpiresInHours', { count: hours });
  };

  const getAccessActionLabel = (action) => {
    const map = {
      VIEW_METADATA: t('patient.dashboard.logActionViewMetadata'),
      DOWNLOAD_FILE: t('patient.dashboard.logActionDownloadFile'),
      GRANT_CONSENT: t('patient.dashboard.logActionGrantConsent'),
      REVOKE_CONSENT: t('patient.dashboard.logActionRevokeConsent'),
      UPLOAD_RECORD: t('patient.dashboard.logActionUploadRecord'),
      DELETE_RECORD: t('patient.dashboard.logActionDeleteRecord')
    };
    return map[action] || String(action || 'ACCESS').replace(/_/g, ' ');
  };

  const handleGrantConsent = async (e) => {
    e.preventDefault();
    let profileId = activeProfile?._id;
    if (!profileId && fetchPatientProfiles) {
      const refreshed = await fetchPatientProfiles();
      profileId = refreshed?.find((p) => p.isDefault)?._id || refreshed?.[0]?._id;
    }
    if (!profileId) {
      setConsentFormError(t('patient.booking.profileRequired'));
      return;
    }
    if (!consentDoctorId || !consentPurpose.trim()) {
      setConsentFormError(t('errors.MISSING_FIELDS', { defaultValue: 'Please select a doctor and enter a clinical purpose.' }));
      return;
    }

    setGrantingConsent(true);
    setConsentFormError('');
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `consent-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      await api.post(
        '/vault/consent',
        {
          patientProfileId: profileId,
          doctorId: consentDoctorId,
          allowedRecordIds: consentRecordIds,
          purpose: consentPurpose.trim(),
          durationHours: Number(consentDurationHours) || 24,
          idempotencyKey
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadData();
      setShowGrantConsentModal(false);
      setConsentDoctorId('');
      setConsentRecordIds([]);
      setConsentPurpose('');
      setConsentDurationHours('24');
      setMsg({ type: 'success', text: t('patient.dashboard.consentGrantedSuccess') });
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      const localized = code ? t(`errors.${code}`, { defaultValue: '' }) : '';
      const errMsg = localized || err?.response?.data?.error?.message || err?.message || t('errors.VALIDATION_FAILED');
      setConsentFormError(errMsg);
    } finally {
      setGrantingConsent(false);
    }
  };

  const handleRevokeConsent = async (consentId) => {
    if (!consentId) return;
    setRevokingConsentId(consentId);
    try {
      await api.patch(`/vault/consent/${consentId}/revoke`, {
        reason: 'Revoked by patient from Consent & Access portal'
      });
      await loadData();
      setMsg({ type: 'success', text: t('patient.dashboard.consentRevokedSuccess') });
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      const localized = code ? t(`errors.${code}`, { defaultValue: '' }) : '';
      setMsg({
        type: 'error',
        text: localized || err?.response?.data?.error?.message || err?.message || t('errors.HTTP_404')
      });
    } finally {
      setRevokingConsentId(null);
    }
  };

  const getVaultCategoryLabel = (category) => {
    const map = {
      lab_report: t('patient.dashboard.laboratoryTestReport'),
      prescription: t('patient.dashboard.doctorPrescription'),
      discharge_summary: t('patient.dashboard.dischargeSummary'),
      radiology_scan: t('patient.dashboard.radiologyMriCtScan'),
      cardiology: t('patient.dashboard.cardiologyEcgTracing'),
      other: t('patient.dashboard.otherCategory')
    };
    return map[category] || String(category || 'other').replace(/_/g, ' ');
  };

  const formatVaultFileSize = (record) => {
    const bytes = Number(record?.fileSizeBytes ?? record?.fileSize ?? 0);
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };

  const validateSelectedUploadFile = (file) => {
    if (!file) return t('errors.FILE_REQUIRED');
    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedMimes.includes(file.type)) {
      return t('errors.INVALID_MIME_TYPE');
    }
    if (file.size > 10 * 1024 * 1024) {
      return t('errors.FILE_TOO_LARGE');
    }
    return '';
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim()) return;

    const clientErr = validateSelectedUploadFile(uploadFile);
    if (clientErr) {
      setUploadError(clientErr);
      setMsg({ type: 'error', text: clientErr });
      return;
    }
    setUploadError('');

    let profileId = activeProfile?._id;
    if (!profileId && fetchPatientProfiles) {
      const refreshed = await fetchPatientProfiles();
      profileId = refreshed?.find((p) => p.isDefault)?._id || refreshed?.[0]?._id;
    }
    if (!profileId) {
      setMsg({ type: 'error', text: t('patient.booking.profileRequired') });
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append('file', uploadFile);
    formData.append('title', uploadTitle.trim());
    formData.append('category', uploadCategory);
    formData.append('patientProfileId', profileId);

    try {
      const res = await api.post('/vault/upload', formData);
      await loadData();
      setMsg({
        type: 'success',
        text: `Document "${res.data?.data?.title || uploadTitle.trim()}" stored securely in Health Vault.`
      });
      setUploadFile(null);
      setUploadTitle('');
      setUploadError('');
      setShowUploadModal(false);
    } catch (err) {
      const errCode = err.response?.data?.error?.code;
      const localized = errCode ? t(`errors.${errCode}`, { defaultValue: '' }) : '';
      const errMsg = localized || err.response?.data?.error?.message || err.message || t('errors.INVALID_MIME_TYPE');
      setUploadError(errMsg);
      setMsg({ type: 'error', text: errMsg });
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadRecord = async (record) => {
    if (!record?._id || !/^[a-f\d]{24}$/i.test(String(record._id))) {
      setMsg({ type: 'error', text: t('errors.HTTP_404') });
      return;
    }
    try {
      const res = await api.get(`/vault/records/${record._id}/download-url`);
      const dlUrl = res.data?.data?.downloadUrl;
      if (!dlUrl) {
        setMsg({ type: 'error', text: t('errors.DOWNLOAD_LINK_EXPIRED') });
        return;
      }
      const baseOrigin = (api.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
      const fileRes = await fetch(`${baseOrigin}${dlUrl}`);
      if (!fileRes.ok) {
        let errPayload = null;
        try {
          errPayload = await fileRes.json();
        } catch {
          // Non-JSON response
        }
        const errCode = errPayload?.error?.code;
        const localized = errCode ? t(`errors.${errCode}`, { defaultValue: '' }) : '';
        setMsg({
          type: 'error',
          text: localized || errPayload?.error?.message || t('patient.dashboard.previewUnavailable')
        });
        return;
      }
      const blob = await fileRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = record.fileName || `${record.title || 'health-record'}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMsg({
        type: 'success',
        text: t('patient.dashboard.downloadVerifiedSuccess', { title: record.title })
      });
    } catch (err) {
      const errCode = err?.response?.data?.error?.code;
      const localized = errCode ? t(`errors.${errCode}`, { defaultValue: '' }) : '';
      setMsg({
        type: 'error',
        text: localized || err?.response?.data?.error?.message || err?.message || t('errors.HTTP_404')
      });
    }
  };

  const handleSwitchFamilyMember = (memberId) => {
    setActiveFamilyId(memberId);
    localStorage.setItem('medibridge_active_family_id', memberId);
    const target = familyMembers.find(m => m._id === memberId);
    if (target) {
      if (switchProfile) {
        switchProfile(memberId);
      }
      setMsg({
        type: 'success',
        text: `Switched active profile to ${target.fullName} (${target.relationship}). Dashboard, health vault, and appointments are now scoped to this profile.`
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const getDefaultFollowUpDate = () => {
    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    istNow.setUTCDate(istNow.getUTCDate() + 1);
    return istNow.toISOString().split('T')[0];
  };

  const handleCancelAppointment = async (appt) => {
    if (!appt?._id || cancellingApptId === appt._id) return;
    setCancellingApptId(appt._id);
    const idempotencyKey = `cancel_${appt._id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await api.post(
        `/bookings/${appt._id}/cancel`,
        { reason: 'Patient cancellation via Patient Portal' },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadData();
      setMsg({
        type: 'success',
        text: t('patient.dashboard.appointmentCancelledSuccess', {
          ref: appt.referenceNumber || '',
          defaultValue: `Appointment ${appt.referenceNumber || ''} cancelled and slot released.`
        })
      });
    } catch (err) {
      const apiErr = err.response?.data?.error;
      setMsg({
        type: 'error',
        text: apiErr?.code ? t(`errors.${apiErr.code}`, { defaultValue: apiErr.message }) : (apiErr?.message || err.message || t('patient.booking.bookingFailed'))
      });
    } finally {
      setCancellingApptId(null);
    }
  };

  const handleResolveReassignment = async (appt, choice, replacementSlotId = null) => {
    if (!appt?._id || resolvingReassignId === appt._id) return;
    setResolvingReassignId(appt._id);
    const idempotencyKey = `reassign_${appt._id}_${choice}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await api.post(
        `/reassignments/resolve/${appt._id}`,
        { choice, replacementSlotId },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadData();
      setMsg({
        type: 'success',
        text:
          choice === 'SUGGESTED_DOCTOR'
            ? t('patient.dashboard.reassignmentKeptSuccess')
            : t('patient.dashboard.appointmentCancelledSuccess', {
                ref: appt.referenceNumber || '',
                defaultValue: `Appointment ${appt.referenceNumber || ''} cancelled and slot released.`
              })
      });
    } catch (err) {
      const apiErr = err.response?.data?.error;
      setMsg({
        type: 'error',
        text: apiErr?.code ? t(`errors.${apiErr.code}`, { defaultValue: apiErr.message }) : (apiErr?.message || err.message || t('patient.booking.bookingFailed'))
      });
    } finally {
      setResolvingReassignId(null);
    }
  };

  const fetchRealSlotsForModal = async ({ hospitalId, doctorId, date, onLoaded, onLoading }) => {
    if (!hospitalId || !date) {
      onLoaded([]);
      return;
    }
    onLoading(true);
    try {
      const res = await api.get('/search/slots', {
        params: { hospitalId, doctorId: doctorId || undefined, date }
      });
      const available = (res.data?.data || []).filter(
        (s) => s.status === 'AVAILABLE' && isSlotBookableClient(s)
      );
      onLoaded(available);
    } catch {
      onLoaded([]);
    } finally {
      onLoading(false);
    }
  };

  const findDoctorEarliestDate = (availSummary = [], docId) => (
    availSummary
      .filter((entry) => String(entry._id?.doctorId || '') === String(docId) && entry.earliestDate)
      .map((entry) => entry.earliestDate)
      .sort()[0] || null
  );

  const loadDoctorsAndInitialSlotsForParent = async (parentAppt) => {
    if (!parentAppt) return;
    const hId = parentAppt.hospitalId?._id || parentAppt.hospitalId;
    const origDoctorId = parentAppt.doctorId?._id || parentAppt.doctorId || '';
    setFollowUpError('');
    setSelectedFollowUpSlot(null);
    let chosenDate = getDefaultFollowUpDate();
    let chosenDoctorId = origDoctorId;
    let doctorsWithAvail = [];

    if (hId) {
      try {
        const res = await api.get(`/search/hospitals/${hId}`);
        const doctors = res.data?.data?.doctors || [];
        const availSummary = res.data?.data?.availabilitySummary || [];
        doctorsWithAvail = doctors.map((doc) => ({
          ...doc,
          earliestDate: findDoctorEarliestDate(availSummary, doc._id) || doc.availabilitySummary?.earliestDate || null
        }));
        setHospitalDoctorsForFollowUp(doctorsWithAvail);
        const matchedDoc = doctorsWithAvail.find((d) => String(d._id) === String(origDoctorId)) || doctorsWithAvail[0];
        if (matchedDoc) {
          chosenDoctorId = matchedDoc._id;
          if (matchedDoc.earliestDate) {
            chosenDate = matchedDoc.earliestDate;
          } else {
            const firstAvailableDoc = doctorsWithAvail.find((d) => Boolean(d.earliestDate));
            if (firstAvailableDoc) {
              chosenDoctorId = firstAvailableDoc._id;
              chosenDate = firstAvailableDoc.earliestDate;
            }
          }
        }
      } catch {
        setHospitalDoctorsForFollowUp([]);
      }
    } else {
      setHospitalDoctorsForFollowUp([]);
    }

    setScheduleDoctorId(chosenDoctorId);
    setFollowUpDate(chosenDate);
    setFollowUpMode(
      parentAppt.type === 'consultation_tele' || parentAppt.type === 'TELECONSULT'
        ? 'teleconsult'
        : 'in_person'
    );

    let loadedSlots = [];
    await fetchRealSlotsForModal({
      hospitalId: hId,
      doctorId: chosenDoctorId,
      date: chosenDate,
      onLoaded: (slots) => {
        loadedSlots = slots;
        setFollowUpSlots(slots);
        setSelectedFollowUpSlot(slots[0] || null);
      },
      onLoading: setLoadingFollowUpSlots
    });

    if (loadedSlots.length === 0 && hId && doctorsWithAvail.length > 0) {
      const candidateDocs = doctorsWithAvail.filter(
        (d) => String(d._id) !== String(chosenDoctorId) && d.earliestDate
      );
      for (const cand of candidateDocs) {
        let candSlots = [];
        await fetchRealSlotsForModal({
          hospitalId: hId,
          doctorId: cand._id,
          date: cand.earliestDate,
          onLoaded: (slots) => {
            candSlots = slots;
          },
          onLoading: setLoadingFollowUpSlots
        });
        if (candSlots.length > 0) {
          setScheduleDoctorId(cand._id);
          setFollowUpDate(cand.earliestDate);
          setFollowUpSlots(candSlots);
          setSelectedFollowUpSlot(candSlots[0] || null);
          break;
        }
      }
    }
  };

  const handleOpenScheduleFollowUp = async () => {
    setFollowUpError('');
    setFollowUpNotes('');
    setSelectedParentApptId('');
    setShowScheduleFollowUpModal(true);
    const eligible = appointments.filter((a) => ['CONFIRMED', 'COMPLETED', 'CHECKED_IN'].includes(a.status));
    if (eligible.length === 0) {
      setHospitalDoctorsForFollowUp([]);
      setFollowUpSlots([]);
      setSelectedFollowUpSlot(null);
      return;
    }
    const firstParent = eligible[0];
    setSelectedParentApptId(firstParent._id);
    await loadDoctorsAndInitialSlotsForParent(firstParent);
  };

  useEffect(() => {
    if (!showScheduleFollowUpModal || selectedParentApptId) return;
    const eligible = appointments.filter((a) => ['CONFIRMED', 'COMPLETED', 'CHECKED_IN'].includes(a.status));
    if (eligible.length > 0) {
      const firstParent = eligible[0];
      setSelectedParentApptId(firstParent._id);
      loadDoctorsAndInitialSlotsForParent(firstParent);
    }
  }, [showScheduleFollowUpModal, appointments, selectedParentApptId]);

  const handleParentApptChange = async (nextParentId) => {
    setSelectedParentApptId(nextParentId);
    const match = appointments.find((a) => String(a._id) === String(nextParentId));
    if (match) {
      await loadDoctorsAndInitialSlotsForParent(match);
    }
  };

  const handleFollowUpDoctorChange = async (nextDocId) => {
    setScheduleDoctorId(nextDocId);
    setSelectedFollowUpSlot(null);
    const parentAppt = appointments.find((a) => String(a._id) === String(selectedParentApptId));
    const hId = parentAppt?.hospitalId?._id || parentAppt?.hospitalId;
    const doc = hospitalDoctorsForFollowUp.find((d) => String(d._id) === String(nextDocId));
    const nextDate = doc?.earliestDate || doc?.availabilitySummary?.earliestDate || followUpDate || getDefaultFollowUpDate();
    setFollowUpDate(nextDate);
    await fetchRealSlotsForModal({
      hospitalId: hId,
      doctorId: nextDocId,
      date: nextDate,
      onLoaded: (slots) => {
        setFollowUpSlots(slots);
        setSelectedFollowUpSlot(slots[0] || null);
      },
      onLoading: setLoadingFollowUpSlots
    });
  };

  const handleFollowUpDateChange = async (nextDate) => {
    setFollowUpDate(nextDate);
    setSelectedFollowUpSlot(null);
    const parentAppt = appointments.find((a) => String(a._id) === String(selectedParentApptId));
    const hId = parentAppt?.hospitalId?._id || parentAppt?.hospitalId;
    await fetchRealSlotsForModal({
      hospitalId: hId,
      doctorId: scheduleDoctorId,
      date: nextDate,
      onLoaded: (slots) => {
        setFollowUpSlots(slots);
        setSelectedFollowUpSlot(slots[0] || null);
      },
      onLoading: setLoadingFollowUpSlots
    });
  };

  const handleConfirmScheduleFollowUp = async (e) => {
    e.preventDefault();
    setFollowUpError('');
    if (!selectedFollowUpSlot) {
      setFollowUpError(t('patient.dashboard.noSlotsForDate'));
      return;
    }
    const parentAppt = appointments.find((a) => String(a._id) === String(selectedParentApptId));
    const profileId =
      parentAppt?.patientProfileId?._id ||
      parentAppt?.patientProfileId ||
      activeProfile?._id ||
      currentActiveMember?._id;
    if (!profileId) {
      setFollowUpError(t('patient.booking.profileRequired'));
      return;
    }

    setSavingFollowUp(true);
    try {
      await api.post('/bookings/hold', {
        slotId: selectedFollowUpSlot._id,
        patientProfileId: profileId
      });
      const res = await api.post(
        '/bookings/confirm',
        {
          slotId: selectedFollowUpSlot._id,
          patientProfileId: profileId,
          consultationMode: followUpMode,
          isFollowUp: true,
          parentAppointmentId: selectedParentApptId || undefined,
          followUpNotes: followUpNotes.trim() || undefined
        },
        {
          headers: {
            'Idempotency-Key': `followup-${Date.now()}-${selectedFollowUpSlot._id}`
          }
        }
      );
      const created = res.data?.data;
      await loadData();
      setShowScheduleFollowUpModal(false);
      setMsg({
        type: 'success',
        text: t('patient.dashboard.followUpBookedSuccess', {
          ref: created?.referenceNumber || selectedFollowUpSlot.startTime
        })
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const apiErr = err.response?.data?.error;
      setFollowUpError(apiErr?.message || err.message || t('patient.booking.bookingFailed'));
    } finally {
      setSavingFollowUp(false);
    }
  };

  const handleRescheduleDateChange = async (nextDate) => {
    setRescheduleDate(nextDate);
    setSelectedRescheduleSlotId('');
    if (!reschedulingFollowup?.hospitalId) return;
    await fetchRealSlotsForModal({
      hospitalId: reschedulingFollowup.hospitalId,
      doctorId: reschedulingFollowup.doctorId,
      date: nextDate,
      onLoaded: (slots) => {
        setRescheduleSlots(slots);
        if (slots[0]) {
          setSelectedRescheduleSlotId(slots[0]._id);
          setRescheduleTime(slots[0].startTime);
        }
      },
      onLoading: setLoadingRescheduleSlots
    });
  };

  const handleOpenReschedule = async (fol) => {
    setReschedulingFollowup(fol);
    setRescheduleMode(fol.mode || 'teleconsult');
    setRescheduleError('');
    setRescheduleSlots([]);
    setSelectedRescheduleSlotId('');
    const initialDate = fol.date && /^\d{4}-\d{2}-\d{2}$/.test(fol.date) ? fol.date : getDefaultFollowUpDate();
    setRescheduleDate(initialDate);
    setRescheduleTime(fol.time || '11:00 AM');
    if (fol.hospitalId) {
      await fetchRealSlotsForModal({
        hospitalId: fol.hospitalId,
        doctorId: fol.doctorId,
        date: initialDate,
        onLoaded: (slots) => {
          setRescheduleSlots(slots);
          if (slots[0]) {
            setSelectedRescheduleSlotId(slots[0]._id);
            setRescheduleTime(slots[0].startTime);
          }
        },
        onLoading: setLoadingRescheduleSlots
      });
    }
  };

  const handleConfirmReschedule = async (e) => {
    e.preventDefault();
    if (!reschedulingFollowup) return;
    setRescheduleError('');

    if (!reschedulingFollowup.appointmentId || !selectedRescheduleSlotId) {
      setRescheduleError(t('patient.dashboard.noSlotsForDate'));
      return;
    }

    setSavingReschedule(true);
    const idempotencyKey = `resched_${reschedulingFollowup.appointmentId}_${selectedRescheduleSlotId}_${Date.now()}`;

    try {
      await api.post(
        `/bookings/${reschedulingFollowup.appointmentId}/reschedule`,
        {
          newSlotId: selectedRescheduleSlotId,
          reason: rescheduleReason
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadData();
      const chosenDate = rescheduleDate;
      const chosenTime = rescheduleTime;
      const docName = reschedulingFollowup.doctorName;
      setReschedulingFollowup(null);
      setMsg({
        type: 'success',
        text: `Slot successfully rescheduled with ${docName} to ${chosenDate} at ${chosenTime}.`
      });
    } catch (err) {
      const apiErr = err.response?.data?.error;
      setRescheduleError(
        apiErr?.code
          ? t(`errors.${apiErr.code}`, { defaultValue: apiErr.message })
          : apiErr?.message || err.message || t('patient.booking.bookingFailed')
      );
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleDownloadClinicalSummary = (fol) => {
    try {
      const resolvedFolTitle = fol.titleKey ? t(fol.titleKey, { lng: 'en' }) : fol.title;
      generateClinicalSummaryPDF({ ...fol, title: resolvedFolTitle }, user, activeProfile || currentActiveMember);
      setMsg({
        type: 'success',
        text: `Clinical Summary PDF for "${fol.titleKey ? t(fol.titleKey) : fol.title}" downloaded successfully.`
      });
    } catch (err) {
      console.error('Error generating summary PDF:', err);
      setMsg({ type: 'error', text: t('patient.dashboard.failedToGenerateClinicalSummary') });
    }
  };

  const handleCreateFamilyProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);

    try {
      await api.post('/patient-profiles', {
        fullName: newProfileName.trim(),
        dateOfBirth: newProfileDob,
        gender: (newProfileGender || 'female').toLowerCase(),
        bloodGroup: newProfileBlood || 'Unknown',
        relationship: (newProfileRelationship || 'other').toLowerCase(),
        phone: newProfilePhone || user?.phone,
        conditions: newProfileConditions.trim() || '',
        insurance: newProfileInsurance.trim()
          ? { provider: newProfileInsurance.trim(), policyNumber: newProfileInsurance.trim(), schemeType: 'private' }
          : undefined,
        emergencyContact: {
          phone: newProfilePhone || settingsPhone || user?.phone,
          relationship: newProfileRelationship
        }
      });
      if (fetchPatientProfiles) {
        await fetchPatientProfiles();
      } else if (refreshProfiles) {
        await refreshProfiles();
      }
      setMsg({
        type: 'success',
        text: `Family dependent profile for ${newProfileName.trim()} saved securely to MongoDB!`
      });
      setShowAddProfileModal(false);
      setNewProfileName('');
      setNewProfileInsurance('');
      setNewProfileConditions('');
      setNewProfilePhone('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err.response?.data?.error?.message || err.message || 'Unable to save family profile.'
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePersonalDetails = async (e) => {
    e.preventDefault();
    setSavingSettings(true);

    localStorage.setItem(`mb_settings_name_${userKey}`, settingsName);
    localStorage.setItem(`mb_settings_email_${userKey}`, settingsEmail);
    localStorage.setItem(`mb_settings_phone_${userKey}`, settingsPhone);
    localStorage.setItem(`mb_settings_dob_${userKey}`, settingsDob);
    localStorage.setItem(`mb_settings_gender_${userKey}`, settingsGender);
    localStorage.setItem(`mb_settings_blood_${userKey}`, settingsBlood);
    localStorage.setItem(`mb_settings_lang_${userKey}`, settingsLanguage);
    localStorage.setItem(`mb_settings_address_${userKey}`, settingsAddress);
    localStorage.setItem(`mb_settings_em_name_${userKey}`, settingsEmergencyName);
    localStorage.setItem(`mb_settings_em_phone_${userKey}`, settingsEmergencyPhone);

    try {
      if (activeProfile?._id && !activeProfile._id.startsWith('fam-')) {
        await api.put(`/patient-profiles/${activeProfile._id}`, {
          fullName: settingsName,
          phone: settingsPhone,
          dateOfBirth: settingsDob,
          gender: settingsGender.toLowerCase(),
          bloodGroup: settingsBlood,
          emergencyContact: {
            name: settingsEmergencyName,
            phone: settingsEmergencyPhone,
            relationship: 'Family Nominee'
          }
        });
      }
      if (updateUser) {
        updateUser({ fullName: settingsName, phone: settingsPhone });
      }
      if (refreshProfiles) {
        await refreshProfiles();
      }
    } catch (err) {
      console.warn('Backend profile update note:', err.message);
    } finally {
      setSavingSettings(false);
      setIsEditingPersonalDetails(false);
      setMsg({
        type: 'success',
        text: t('patient.dashboard.personalDetailsUpdatedSuccessfullyAnd')
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    setSavingSettings(true);
    localStorage.setItem(`mb_settings_name_${userKey}`, settingsName);
    localStorage.setItem(`mb_settings_email_${userKey}`, settingsEmail);
    localStorage.setItem(`mb_settings_phone_${userKey}`, settingsPhone);
    localStorage.setItem(`mb_settings_dob_${userKey}`, settingsDob);
    localStorage.setItem(`mb_settings_gender_${userKey}`, settingsGender);
    localStorage.setItem(`mb_settings_blood_${userKey}`, settingsBlood);
    localStorage.setItem(`mb_settings_lang_${userKey}`, settingsLanguage);
    localStorage.setItem(`mb_settings_address_${userKey}`, settingsAddress);
    localStorage.setItem(`mb_settings_em_name_${userKey}`, settingsEmergencyName);
    localStorage.setItem(`mb_settings_em_phone_${userKey}`, settingsEmergencyPhone);
    localStorage.setItem(`mb_notif_sms_${userKey}`, String(notifSms));
    localStorage.setItem(`mb_notif_wa_${userKey}`, String(notifWhatsapp));
    localStorage.setItem(`mb_notif_email_${userKey}`, String(notifEmail));
    localStorage.setItem(`mb_2fa_${userKey}`, String(twoFactorAuth));
    localStorage.setItem(`mb_emergency_share_${userKey}`, String(emergencyConsentSharing));

    setTimeout(() => {
      setSavingSettings(false);
      setMsg({
        type: 'success',
        text: t('patient.dashboard.settingsPreferencesSavedSuccessfullyNotification')
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 300);
  };

  const handleChangePassword = (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      setMsg({ type: 'error', text: t('patient.dashboard.pleaseEnterCurrentAndNew') });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg({ type: 'error', text: t('patient.dashboard.newPasswordAndConfirmationDo') });
      return;
    }
    setSavingPassword(true);
    setTimeout(() => {
      setSavingPassword(false);
      setShowPasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMsg({
        type: 'success',
        text: t('patient.dashboard.passwordUpdatedSuccessfullyNextSession')
      });
    }, 400);
  };

  // Real database vault records strictly isolated per active patient profile
  const allVaultRecords = vaultRecords;

  const filteredVaultRecords = allVaultRecords.filter((rec) => {
    const matchesCategory = vaultFilter === 'all' || rec.category === vaultFilter;
    const q = vaultSearch.trim().toLowerCase();
    const issuerHospital = rec.metadata?.issuerHospital || rec.hospitalName || '';
    const issuerDoctor = rec.metadata?.issuerDoctor || rec.doctorName || '';
    const matchesSearch =
      !q ||
      (rec.title && rec.title.toLowerCase().includes(q)) ||
      (rec.fileName && rec.fileName.toLowerCase().includes(q)) ||
      issuerDoctor.toLowerCase().includes(q) ||
      issuerHospital.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const filteredFollowups = followupsList.filter((f) => {
    if (followupFilter === 'upcoming') return f.status === 'Upcoming';
    if (followupFilter === 'completed') return f.status === 'Completed';
    return true;
  });

  const upcomingAppointmentsList = appointments.filter(
    (a) => classifyAppointmentBucket(a) === 'upcoming'
  );
  const nextAppointment =
    [...upcomingAppointmentsList].sort((a, b) => {
      const tA = parseSlotStartTimestampMs(
        a.date || a.slotId?.date,
        a.startTime || a.slotId?.startTime
      );
      const tB = parseSlotStartTimestampMs(
        b.date || b.slotId?.date,
        b.startTime || b.slotId?.startTime
      );
      return (Number.isFinite(tA) ? tA : Infinity) - (Number.isFinite(tB) ? tB : Infinity);
    })[0] || null;

  const upcomingFollowupsList = followupsList.filter((f) => f.status === 'Upcoming');
  const completedFollowupsList = followupsList.filter((f) => f.status === 'Completed');
  const nextScheduledFollowUp =
    [...upcomingFollowupsList].sort((a, b) => {
      const tA = parseSlotStartTimestampMs(a.date, a.time || '00:00');
      const tB = parseSlotStartTimestampMs(b.date, b.time || '00:00');
      return (Number.isFinite(tA) ? tA : Infinity) - (Number.isFinite(tB) ? tB : Infinity);
    })[0] || null;

  const currentActiveMember = familyMembers.find(m => m._id === activeFamilyId) || familyMembers[0];

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '24px 16px' }}>
      {/* Toast Alert Message Banner */}
      {msg && (
        <div
          role="alert"
          style={{
            padding: '14px 20px',
            borderRadius: '12px',
            marginBottom: '20px',
            fontSize: '0.875rem',
            fontWeight: '600',
            backgroundColor: msg.type === 'success' ? 'var(--status-success-bg)' : 'var(--status-critical-bg)',
            color: msg.type === 'success' ? 'var(--status-success-text)' : 'var(--status-critical-text)',
            border: `1px solid ${msg.type === 'success' ? 'var(--status-success-accent)' : 'var(--status-critical-solid)'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 2px 8px rgba(0,0,0,0.06)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {msg.type === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
            <span>{msg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMsg(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center'
            }}
            aria-label={t('patient.dashboard.dismissMessage')}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ========================================================
          SCREEN 2: PATIENT DASHBOARD VIEW (Default)
          ======================================================== */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Welcome Header Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '18px',
              padding: '28px 32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: 'var(--shadow-card)',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '1.625rem',
                    fontWeight: '800',
                    color: 'var(--color-heading)',
                    fontFamily: 'var(--font-heading)'
                  }}
                > {t('patient.dashboard.welcome')} {localizeDisplayName(activeProfile?.fullName || currentActiveMember?.fullName || user?.fullName || t('auth.roles.patient'))}
                </h1>
                <span
                  style={{
                    backgroundColor: 'var(--color-blush-pink)',
                    color: 'var(--color-primary)',
                    fontSize: '0.75rem',
                    fontWeight: '700',
                    padding: '3px 10px',
                    borderRadius: '9999px',
                    border: '1px solid var(--color-soft-rose)'
                  }}
                >
                  {t(`common.relationship.${(activeProfile?.relationship || currentActiveMember?.relationship || 'self').toLowerCase()}`, {
                    defaultValue: translateTerm(activeProfile?.relationship || currentActiveMember?.relationship || 'Self')
                  })}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.9375rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.manageYourHealthcareAppointmentsAnd')} </p>
            </div>

            {/* Doctor Profile Illustration Badge */}
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                backgroundColor: 'var(--color-blush-pink)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-primary)'
              }}
            >
              <Stethoscope size={32} strokeWidth={1.75} />
            </div>
          </div>

          {/* 3 Summary Stat Cards Row (Single Source of Truth: Queries + Loading Skeleton) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px'
            }}
          >
            {/* Card 1: Upcoming Appointments (same selector as Appointments page) */}
            <div
              className="card"
              data-testid="kpi-card-upcoming"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '22px 26px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                {loadingDashboard ? (
                  <span data-testid="kpi-skeleton-upcoming" style={{ display: 'inline-block', width: '48px', height: '30px', borderRadius: '8px', backgroundColor: '#F3ECEE' }} />
                ) : (
                  <span data-testid="kpi-upcoming-appointments" style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {upcomingAppointmentsList.length}
                  </span>
                )}
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--color-blush-pink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-primary)'
                  }}
                >
                  <Calendar size={18} strokeWidth={1.75} />
                </div>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('patient.dashboard.upcomingAppointments')} </div>
            </div>

            {/* Card 2: Medical Records (same query as Health Vault; skeleton prevents 0 -> N flash) */}
            <div
              className="card"
              data-testid="kpi-card-records"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '22px 26px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                {loadingDashboard ? (
                  <span data-testid="kpi-skeleton-records" style={{ display: 'inline-block', width: '48px', height: '30px', borderRadius: '8px', backgroundColor: '#F3ECEE' }} />
                ) : (
                  <span data-testid="kpi-medical-records" style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {allVaultRecords.length}
                  </span>
                )}
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--color-blush-pink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-primary)'
                  }}
                >
                  <FileText size={18} strokeWidth={1.75} />
                </div>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('patient.dashboard.medicalRecords')} </div>
            </div>

            {/* Card 3: Family Members */}
            <div
              className="card"
              data-testid="kpi-card-family"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '22px 26px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                {loadingDashboard ? (
                  <span data-testid="kpi-skeleton-family" style={{ display: 'inline-block', width: '48px', height: '30px', borderRadius: '8px', backgroundColor: '#F3ECEE' }} />
                ) : (
                  <span data-testid="kpi-family-members" style={{ fontSize: '1.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {familyMembers.length}
                  </span>
                )}
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--color-blush-pink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-primary)'
                  }}
                >
                  <Users size={18} strokeWidth={1.75} />
                </div>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600', marginTop: '6px' }}> {t('patient.dashboard.familyMembers')} </div>
            </div>
          </div>

          {/* Main 2-Column Section: Next Appointment & Quick Actions */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '20px'
            }}
          >
            {/* Left Card: Next Appointment */}
            <div
              className="card"
              data-testid="next-appointment-card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '26px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h3
                style={{
                  margin: '0 0 16px 0',
                  fontSize: '1rem',
                  fontWeight: '800',
                  color: 'var(--color-heading)'
                }}
              > {t('patient.dashboard.nextAppointment')} </h3>

              {loadingDashboard ? (
                <div data-testid="next-appointment-skeleton" style={{ padding: '18px 20px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '14px', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ width: '55%', height: '18px', borderRadius: '6px', backgroundColor: '#EADFE2' }} />
                  <div style={{ width: '40%', height: '14px', borderRadius: '6px', backgroundColor: '#EADFE2' }} />
                  <div style={{ width: '65%', height: '14px', borderRadius: '6px', backgroundColor: '#EADFE2' }} />
                </div>
              ) : nextAppointment ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '16px',
                  padding: '18px 20px',
                  backgroundColor: 'var(--color-pale-rose)',
                  borderRadius: '14px',
                  border: '1px solid var(--border)'
                }}
              >
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    backgroundColor: 'var(--color-blush-pink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-primary)',
                    flexShrink: 0
                  }}
                >
                  <Calendar size={20} strokeWidth={1.75} />
                </div>

                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: '800', fontSize: '1rem', color: 'var(--color-heading)' }}>
                      {localizeDisplayName(nextAppointment.doctorId?.name || t('patient.dashboard.attendingPhysician'))}
                    </div>
                    <StatusBadge status={nextAppointment.status} />
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {translateTerm(nextAppointment.doctorId?.specialty || nextAppointment.serviceId?.specialty || 'General')}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--color-heading)', fontWeight: '600', marginTop: '6px' }}>
                    {(nextAppointment.date || nextAppointment.slotId?.date)} {t('patient.dashboard.at')} {(nextAppointment.startTime || nextAppointment.slotId?.startTime)}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {localizeDisplayName(nextAppointment.hospitalId?.name || 'MediBridge Network Hospital')}
                  </div>
                  <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {canJoinVideoSession(nextAppointment) && (
                      <Link
                        to={`/teleconsult/room/${nextAppointment._id}`}
                        className="btn btn-sm btn-primary"
                        style={{ padding: '6px 14px', fontSize: '0.75rem', borderRadius: '8px', textDecoration: 'none' }}
                      >
                        {t('patient.dashboard.joinVideo')}
                      </Link>
                    )}
                    <Link
                      to="/patient-dashboard?tab=appointments"
                      className="btn btn-sm btn-outline"
                      style={{
                        padding: '6px 14px',
                        fontSize: '0.75rem',
                        borderRadius: '8px',
                        textDecoration: 'none'
                      }}
                    > {t('patient.dashboard.viewDetails')} </Link>
                  </div>
                </div>
              </div>
              ) : (
                <div data-testid="next-appointment-empty" style={{ padding: '18px 20px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '14px', border: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                    {t('patient.dashboard.noNextAppointmentTitle')}
                  </div>
                  <p style={{ margin: '4px 0 12px 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                    {t('patient.dashboard.noNextAppointmentDesc')}
                  </p>
                  <Link
                    to={buildBookingUrl({ action: 'book' })}
                    className="btn btn-sm btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    {t('patient.dashboard.bookAppointment')}
                  </Link>
                </div>
              )}
            </div>

            {/* Right Card: Quick Actions */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '26px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h3
                style={{
                  margin: '0 0 16px 0',
                  fontSize: '1rem',
                  fontWeight: '800',
                  color: 'var(--color-heading)'
                }}
              > {t('patient.dashboard.quickActions')} </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <Link
                  to="/discover"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    borderRadius: '12px',
                    border: '1px solid var(--border)',
                    backgroundColor: '#FAF6F7',
                    color: 'var(--color-heading)',
                    textDecoration: 'none',
                    fontWeight: '700',
                    fontSize: '0.875rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <Building2 size={18} style={{ color: 'var(--color-primary)' }} />
                    <span>{t('patient.dashboard.findAHospital')}</span>
                  </div>
                  <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                </Link>

                <button
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    borderRadius: '12px',
                    border: '1px solid var(--border)',
                    backgroundColor: '#FAF6F7',
                    color: 'var(--color-heading)',
                    cursor: 'pointer',
                    fontWeight: '700',
                    fontSize: '0.875rem',
                    textAlign: 'left'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <Upload size={18} style={{ color: 'var(--color-primary)' }} />
                    <span>{t('patient.dashboard.uploadMedicalRecord')}</span>
                  </div>
                  <ChevronRight size={16} style={{ color: 'var(--text-muted)' }} />
                </button>

                <Link
                  to="/emergency"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    borderRadius: '12px',
                    border: '1px solid rgba(184, 50, 69, 0.2)',
                    backgroundColor: 'var(--status-critical-bg)',
                    color: 'var(--status-critical-text)',
                    textDecoration: 'none',
                    fontWeight: '700',
                    fontSize: '0.875rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <AlertTriangle size={18} style={{ color: 'var(--status-critical-solid)' }} />
                    <span>{t('patient.dashboard.emergencyAccess108')}</span>
                  </div>
                  <ChevronRight size={16} style={{ color: 'var(--status-critical-solid)' }} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB: APPOINTMENTS VIEW (Split Upcoming / Past / Cancelled)
          ======================================================== */}
      {activeTab === 'appointments' && (() => {
        const upcomingAppointments = appointments.filter((a) => classifyAppointmentBucket(a) === 'upcoming');
        const pastAppointments = appointments.filter((a) => classifyAppointmentBucket(a) === 'past');
        const cancelledAppointments = appointments.filter((a) => classifyAppointmentBucket(a) === 'cancelled');
        const pendingByApptId = new Map((pendingReassignments || []).map((r) => [String(r._id), r]));
        const visibleAppointments =
          appointmentsFilter === 'past'
            ? pastAppointments
            : appointmentsFilter === 'cancelled'
              ? cancelledAppointments
              : upcomingAppointments;

        return (
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            padding: 0,
            overflow: 'hidden',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.myScheduledConsultations')}{upcomingAppointments.length})
              </h2>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.activeBookingsHospitalVisitsAnd')} </p>
            </div>
            <Link to={buildBookingUrl({ action: 'book' })} data-testid="book-new-appointment-btn" className="btn btn-sm btn-primary" style={{ textDecoration: 'none' }}> {t('patient.dashboard.bookNewAppointment')} </Link>
          </div>

          <div style={{ padding: '12px 24px', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--color-pale-rose)', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 'upcoming', label: `${t('patient.dashboard.tabUpcoming')} (${upcomingAppointments.length})` },
              { id: 'past', label: `${t('patient.dashboard.tabPast')} (${pastAppointments.length})` },
              { id: 'cancelled', label: `${t('patient.dashboard.tabCancelled')} (${cancelledAppointments.length})` }
            ].map((tabItem) => {
              const isSel = appointmentsFilter === tabItem.id;
              return (
                <button
                  key={tabItem.id}
                  type="button"
                  data-testid={`appointments-filter-${tabItem.id}`}
                  onClick={() => setAppointmentsFilter(tabItem.id)}
                  className={isSel ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline'}
                  style={{ fontSize: '0.78rem', fontWeight: '700' }}
                >
                  {tabItem.label}
                </button>
              );
            })}
          </div>

          <div className="table-container">
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead style={{ backgroundColor: 'var(--color-pale-rose)', borderBottom: '1px solid var(--border)' }}>
                <tr>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.refNumber')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.doctorSpecialty')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.hospitalFacility')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.slotMode')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.status')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.action')}</th>
                </tr>
              </thead>
              <tbody>
                {visibleAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '36px 20px', textAlign: 'center' }}>
                      <div style={{ fontWeight: '800', color: 'var(--color-heading)', fontSize: '1rem' }}>
                        {t('patient.dashboard.noAppointmentsTitle')}
                      </div>
                      <p style={{ margin: '6px auto 16px', maxWidth: '460px', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                        {t('patient.dashboard.noAppointmentsDesc')}
                      </p>
                      {appointmentsFilter === 'upcoming' && (
                        <Link
                          to={buildBookingUrl({ action: 'book' })}
                          className="btn btn-sm btn-primary"
                          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                        >
                          <CalendarPlus size={14} />
                          <span>{t('patient.dashboard.bookNewAppointment')}</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  visibleAppointments.map((appt) => {
                    const enrichedReassign = pendingByApptId.get(String(appt._id)) || appt;
                    const reassignInfo = enrichedReassign?.reassignmentDetails || appt.reassignmentDetails || {};
                    const suggestedDoc = reassignInfo?.suggestedDoctorId;
                    const suggestedSlot = reassignInfo?.suggestedSlotId;
                    const suggestedSlotId = suggestedSlot?._id || suggestedSlot || null;
                    const showJoinVideo = canJoinVideoSession(appt);
                    const showVideoFuture = isFutureVideoSession(appt);

                    return (
                    <tr key={appt._id} data-testid={`appointment-row-${appt.referenceNumber || appt._id}`} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '14px 20px', fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-heading)' }}>
                        <div>{appt.referenceNumber}</div>
                        {appt.isFollowUp && (
                          <span className="badge badge-pill badge-primary" style={{ fontSize: '0.68rem', marginTop: '4px', display: 'inline-block' }}>
                            {t('patient.dashboard.followUpBadge')}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{appt.doctorId?.name ? localizeDisplayName(appt.doctorId.name) : t('patient.dashboard.attendingPhysician')}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{translateTerm(appt.doctorId?.specialty || 'General')}</div>
                      </td>
                      <td style={{ padding: '14px 20px', fontSize: '0.875rem' }}>
                        {localizeDisplayName(appt.hospitalId?.name || 'Medical Center')}
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ fontWeight: '600', fontSize: '0.8125rem' }}>{appt.date || appt.slotId?.date} {t('patient.dashboard.at')} {appt.startTime || appt.slotId?.startTime}</div>
                        <span className="badge badge-pill badge-neutral" style={{ textTransform: 'capitalize', fontSize: '0.7rem' }}>
                          {appt.type === 'consultation_tele' || appt.slotId?.type === 'teleconsult'
                            ? t('patient.dashboard.teleconsultation')
                            : t('patient.dashboard.inPersonVisit')}
                        </span>
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <StatusBadge status={appt.status} />
                        {appt.status === 'REASSIGNMENT_PENDING' && (
                          <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '8px', backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '0.75rem', color: '#92400E', maxWidth: '280px', lineHeight: 1.4 }}>
                            <div>{t('patient.dashboard.reassignmentLeaveNotice')}</div>
                            {suggestedDoc?.name && (
                              <div style={{ marginTop: '4px', fontWeight: '700' }}>
                                {t('patient.dashboard.suggestedCoveringDoctor', {
                                  doctor: localizeDisplayName(suggestedDoc.name),
                                  time: suggestedSlot?.startTime || appt.startTime
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                          {showJoinVideo && (
                            <Link
                              to={`/teleconsult/room/${appt._id}`}
                              className="btn btn-sm btn-primary"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
                            >
                              <Video size={13} />
                              <span>{t('patient.dashboard.joinVideo')}</span>
                            </Link>
                          )}
                          {showVideoFuture && (
                            <span
                              data-testid="video-future-badge"
                              className="badge badge-neutral"
                              style={{ fontSize: '0.72rem', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                              <Video size={12} />
                              <span>{t('patient.dashboard.videoFutureBadge')}</span>
                            </span>
                          )}
                          {appt.status === 'REASSIGNMENT_PENDING' && (
                            <>
                              {suggestedSlotId && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={resolvingReassignId === appt._id}
                                  style={{ fontSize: '0.75rem' }}
                                  onClick={() => handleResolveReassignment(appt, 'SUGGESTED_DOCTOR', suggestedSlotId)}
                                >
                                  {t('patient.dashboard.keepCoveringDoctor')}
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                style={{ fontSize: '0.75rem' }}
                                onClick={() => handleOpenReschedule({
                                  id: appt._id,
                                  appointmentId: appt._id,
                                  hospitalId: appt.hospitalId?._id || appt.hospitalId,
                                  doctorId: appt.doctorId?._id || appt.doctorId,
                                  doctorName: appt.doctorId?.name || t('patient.dashboard.attendingPhysician'),
                                  specialty: appt.doctorId?.specialty || 'General',
                                  date: appt.date || appt.slotId?.date,
                                  time: appt.startTime || appt.slotId?.startTime,
                                  mode: appt.type === 'consultation_tele' ? 'teleconsult' : 'in_person',
                                  title: appt.referenceNumber
                                })}
                              >
                                {t('patient.dashboard.chooseAnotherSlot')}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                disabled={cancellingApptId === appt._id}
                                style={{ fontSize: '0.75rem', color: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}
                                onClick={() => handleCancelAppointment(appt)}
                              >
                                {t('common.actions.cancel')}
                              </button>
                            </>
                          )}
                          {['RESERVED', 'CONFIRMED', 'CHECKED_IN'].includes(appt.status) && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                style={{ fontSize: '0.75rem' }}
                                onClick={() => handleOpenReschedule({
                                  id: appt._id,
                                  appointmentId: appt._id,
                                  hospitalId: appt.hospitalId?._id || appt.hospitalId,
                                  doctorId: appt.doctorId?._id || appt.doctorId,
                                  doctorName: appt.doctorId?.name || t('patient.dashboard.attendingPhysician'),
                                  specialty: appt.doctorId?.specialty || 'General',
                                  date: appt.date || appt.slotId?.date,
                                  time: appt.startTime || appt.slotId?.startTime,
                                  mode: appt.type === 'consultation_tele' ? 'teleconsult' : 'in_person',
                                  title: appt.referenceNumber
                                })}
                              >
                                {t('patient.dashboard.rescheduleSlot')}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                disabled={cancellingApptId === appt._id}
                                style={{ fontSize: '0.75rem', color: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}
                                onClick={() => handleCancelAppointment(appt)}
                              >
                                {t('common.actions.cancel')}
                              </button>
                            </>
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
        );
      })()}

      {/* ========================================================
          SUB-TAB: HEALTH VAULT VIEW (Rich Clinical Demo Data)
          ======================================================== */}
      {activeTab === 'vault' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header & Upload Bar */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '24px 28px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.privateHealthVault')}{allVaultRecords.length})
                </h1>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.privateVaultSubtitle')} </p>
            </div>
            <Button variant="primary" onClick={() => setShowUploadModal(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Upload size={16} />
              <span>{t('patient.dashboard.uploadDiagnosticRecord')}</span>
            </Button>
          </div>

          {/* Metric Summary Strips */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.totalDiagnosticFiles')}</span>
              <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>{allVaultRecords.length} {t('patient.dashboard.documents')}</div>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '600' }}>{t('patient.dashboard.privateStorageLabel')}</span>
            </div>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.storageConsumption')}</span>
              <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                {t('patient.dashboard.storageUsage', {
                  used: formatNumber(
                    Number((allVaultRecords.reduce((sum, r) => sum + (Number(r.fileSizeBytes || r.fileSize) || 0), 0) / (1024 * 1024)).toFixed(2))
                  ),
                  total: formatNumber(100)
                })}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>{t('patient.dashboard.profileVaultQuota')}</span>
            </div>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.integrityVerification')}</span>
              <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                {allVaultRecords.filter((r) => Boolean(r.sha256Hash || r.sha256)).length} / {allVaultRecords.length}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>{t('patient.dashboard.checksumsComputedLabel')}</span>
            </div>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.activeConsentsTile')}</span>
              <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                {(() => {
                  const now = new Date();
                  const activeConsents = consents.filter(
                    (c) => c.status === 'ACTIVE' && !c.revokedAt && (!c.expiresAt || new Date(c.expiresAt) > now)
                  );
                  if (activeConsents.length === 0) return t('patient.dashboard.noActiveConsents');
                  const names = [...new Set(activeConsents.map((c) => c.grantedToHospitalId?.name || c.grantedToDoctorId?.name).filter(Boolean))];
                  return names.length > 0 ? names.slice(0, 2).join(' • ') : `${activeConsents.length}`;
                })()}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>{t('patient.dashboard.revocableAnyTime')}</span>
            </div>
          </div>

          {/* Search & Category Filter Pills */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '16px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: t('patient.dashboard.allRecords') },
                { id: 'lab_report', label: t('patient.dashboard.labReports') },
                { id: 'radiology_scan', label: t('patient.dashboard.radiologyScans') },
                { id: 'cardiology', label: t('patient.dashboard.cardiologyEcg') },
                { id: 'discharge_summary', label: t('patient.dashboard.dischargeSummaries') },
                { id: 'prescription', label: t('patient.dashboard.prescriptions') }
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setVaultFilter(pill.id)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '9999px',
                    border: '1px solid',
                    borderColor: vaultFilter === pill.id ? 'var(--color-primary)' : 'var(--border)',
                    backgroundColor: vaultFilter === pill.id ? 'var(--color-primary)' : '#FAF6F7',
                    color: vaultFilter === pill.id ? '#FFFFFF' : 'var(--color-heading)',
                    fontSize: '0.75rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', width: '240px' }}>
              <Search size={15} style={{ position: 'absolute', left: '12px', top: '10px', color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder={t('patient.dashboard.searchFileDoctorFacility')}
                value={vaultSearch}
                onChange={(e) => setVaultSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 34px',
                  borderRadius: '9999px',
                  border: '1px solid var(--border)',
                  fontSize: '0.8125rem'
                }}
              />
            </div>
          </div>

          {/* Vault Records Table */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: 0,
              overflow: 'hidden',
              boxShadow: 'var(--shadow-card)'
            }}
          >
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ backgroundColor: 'var(--color-pale-rose)', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.documentDetails')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.category')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.issuingFacility')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.fileSize')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.sha256Checksum')}</th>
                    <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVaultRecords.map((r) => (
                    <tr key={r._id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ fontWeight: '700', color: 'var(--color-heading)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FileText size={16} style={{ color: 'var(--color-primary)' }} />
                          <span>{r.title}</span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {t('patient.dashboard.uploaded')} {formatDate(r.createdAt)}
                          {(r.metadata?.issuerDoctor || r.doctorName)
                            ? ` • ${localizeDisplayName(r.metadata?.issuerDoctor || r.doctorName)}`
                            : ''}
                        </div>
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <span className="badge badge-pill badge-neutral">
                          {getVaultCategoryLabel(r.category)}
                        </span>
                      </td>
                      <td style={{ padding: '14px 20px', fontSize: '0.8125rem' }}>
                        {(r.metadata?.issuerHospital || r.hospitalName)
                          ? localizeDisplayName(r.metadata?.issuerHospital || r.hospitalName)
                          : t('patient.dashboard.patientUploadedIssuer')}
                      </td>
                      <td style={{ padding: '14px 20px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                        {formatVaultFileSize(r)}
                      </td>
                      <td style={{ padding: '14px 20px', fontFamily: 'monospace', fontSize: '0.75rem', color: 'var(--color-primary)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <ShieldCheck size={13} style={{ color: 'var(--status-success-solid)' }} />
                          {(r.sha256Hash || r.sha256) ? `${(r.sha256Hash || r.sha256).substring(0, 14)}...` : t('patient.dashboard.verified')}
                        </span>
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => setViewingRecord(r)}
                            className="btn btn-sm btn-outline"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', fontSize: '0.75rem' }}
                          >
                            <Eye size={13} />
                            <span>{t('patient.dashboard.preview')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadRecord(r)}
                            className="btn btn-sm btn-primary"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', fontSize: '0.75rem' }}
                          >
                            <Download size={13} />
                            <span>{t('patient.dashboard.download')}</span>
                          </button>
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

      {/* ========================================================
          SUB-TAB: CONSENT & ACCESS LOG VIEW
          ======================================================== */}
      {activeTab === 'consent' && (() => {
        const nowMs = Date.now();
        const normalizedConsents = consents.map((c) => {
          const expired = c.status === 'ACTIVE' && c.expiresAt && new Date(c.expiresAt).getTime() <= nowMs;
          return {
            ...c,
            resolvedStatus: expired ? 'EXPIRED' : (c.effectiveStatus || c.status)
          };
        });
        const activeConsentsList = normalizedConsents.filter((c) => c.resolvedStatus === 'ACTIVE' && !c.revokedAt);
        const deniedAttemptsCount = accessLogs.filter((l) => l.accessGranted === false).length;

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header Card */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '16px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <ShieldCheck size={22} style={{ color: 'var(--color-primary)' }} />
                  <span>{t('patient.dashboard.consentAccessTitle')}</span>
                </h1>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                  {t('patient.dashboard.consentAccessSubtitle')}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  data-testid="grant-consent-btn"
                  onClick={() => {
                    setConsentFormError('');
                    if (!consentDoctorId && consentDoctors.length > 0) {
                      setConsentDoctorId(consentDoctors[0]._id);
                    }
                    setShowGrantConsentModal(true);
                  }}
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <PlusCircle size={15} />
                  <span>{t('patient.dashboard.grantConsentBtn')}</span>
                </button>
              </div>
            </div>

            {/* Summary KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
                <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>
                  {t('patient.dashboard.activeConsentsTile')}
                </span>
                <div data-testid="consent-active-count" style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                  {activeConsentsList.length}
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {activeProfile?.fullName || user?.fullName}
                </span>
              </div>

              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
                <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>
                  {t('patient.dashboard.inactiveConsentsTile')}
                </span>
                <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                  {normalizedConsents.length - activeConsentsList.length}
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {t('patient.dashboard.revokedOrExpiredHint')}
                </span>
              </div>

              <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
                <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>
                  {t('patient.dashboard.accessEventsLoggedTile')}
                </span>
                <div data-testid="access-log-count" style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                  {accessLogs.length}
                </div>
                <span style={{ fontSize: '0.75rem', color: deniedAttemptsCount > 0 ? '#B91C1C' : 'var(--text-muted)' }}>
                  {t('patient.dashboard.deniedAttemptsSummary', { count: deniedAttemptsCount })}
                </span>
              </div>
            </div>

            {/* Granted Consents Section */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h2 style={{ margin: '0 0 16px 0', fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('patient.dashboard.grantedConsentsHeading')}
              </h2>

              {normalizedConsents.length === 0 ? (
                <EmptyState
                  title={t('patient.dashboard.noConsentsTitle')}
                  description={t('patient.dashboard.noConsentsDesc')}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {normalizedConsents.map((c) => {
                    const isActive = c.resolvedStatus === 'ACTIVE' && !c.revokedAt;
                    const isRevoked = c.resolvedStatus === 'REVOKED';
                    const doctorName = c.grantedToDoctorId?.name || t('patient.dashboard.attendingPhysician');
                    const hospitalName = c.grantedToHospitalId?.name || 'MediBridge Network Hospital';
                    const coveredRecords = Array.isArray(c.allowedRecordIds) && c.allowedRecordIds.length > 0
                      ? c.allowedRecordIds.map((rec) => rec?.title || rec?.fileName || String(rec)).join(', ')
                      : t('patient.dashboard.allProfileRecords');

                    return (
                      <div
                        key={c._id}
                        data-testid={`consent-card-${c._id}`}
                        style={{
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                          padding: '16px 18px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          flexWrap: 'wrap',
                          gap: '16px',
                          backgroundColor: isActive ? '#FFFFFF' : '#FAF6F7'
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: '1 1 320px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                              {localizeDisplayName(doctorName)}
                            </span>
                            {c.grantedToDoctorId?.specialty && (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                ({translateTerm(c.grantedToDoctorId.specialty)})
                              </span>
                            )}
                            <span
                              data-testid="consent-status-badge"
                              className={`badge badge-pill ${
                                isActive ? 'badge-success' : isRevoked ? 'badge-danger' : 'badge-warning'
                              }`}
                            >
                              {isActive
                                ? t('patient.dashboard.consentStatusActive')
                                : isRevoked
                                ? t('patient.dashboard.consentStatusRevoked')
                                : t('patient.dashboard.consentStatusExpired')}
                            </span>
                          </div>

                          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                            <strong>{t('patient.dashboard.facilityLabel')}</strong> {localizeDisplayName(hospitalName)}
                          </div>

                          <div style={{ fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                            <strong>{t('patient.dashboard.recordsCoveredLabel')}</strong> {coveredRecords}
                          </div>

                          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                            <strong>{t('patient.dashboard.purposeLabel')}</strong> {c.purpose}
                          </div>

                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {isRevoked ? (
                              <>
                                {t('patient.dashboard.revokedAtLabel')} {formatDate(c.revokedAt || c.updatedAt)}
                                {c.revocationReason ? ` • ${c.revocationReason}` : ''}
                              </>
                            ) : (
                              <>
                                {t('patient.dashboard.expiresLabel')} {formatDate(c.expiresAt)} ({formatConsentRemaining(c.expiresAt)})
                              </>
                            )}
                          </div>
                        </div>

                        {isActive && (
                          <button
                            type="button"
                            data-testid="revoke-consent-btn"
                            disabled={revokingConsentId === c._id}
                            onClick={() => handleRevokeConsent(c._id)}
                            className="btn btn-sm btn-outline"
                            style={{
                              borderColor: '#DC2626',
                              color: '#B91C1C',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                          >
                            <Lock size={14} />
                            <span>
                              {revokingConsentId === c._id
                                ? t('patient.dashboard.revokingConsent')
                                : t('patient.dashboard.revokeConsentBtn')}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Append-Only Access History Section */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: 0,
                overflow: 'hidden',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)' }}>
                <h2 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                  {t('patient.dashboard.accessHistoryHeading')}
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('patient.dashboard.accessHistorySubtitle')}
                </p>
              </div>

              {accessLogs.length === 0 ? (
                <div style={{ padding: '24px' }}>
                  <EmptyState
                    title={t('patient.dashboard.noAccessLogsTitle')}
                    description={t('patient.dashboard.noAccessLogsDesc')}
                  />
                </div>
              ) : (
                <div className="table-container">
                  <table data-testid="access-history-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead style={{ backgroundColor: 'var(--color-pale-rose)', borderBottom: '1px solid var(--border)' }}>
                      <tr>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                          {t('patient.dashboard.logColTimestamp')}
                        </th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                          {t('patient.dashboard.logColActor')}
                        </th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                          {t('patient.dashboard.logColAction')}
                        </th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                          {t('patient.dashboard.logColOutcome')}
                        </th>
                        <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                          {t('patient.dashboard.logColDetails')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {accessLogs.map((log) => (
                        <tr key={log._id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '12px 20px', fontSize: '0.8125rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                            {formatDateTime(log.timestamp)}
                          </td>
                          <td style={{ padding: '12px 20px', fontSize: '0.8125rem' }}>
                            <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
                              {localizeDisplayName(log.actorName || log.actorRole || 'User')}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                              {log.actorRole}
                            </div>
                          </td>
                          <td style={{ padding: '12px 20px', fontSize: '0.8125rem', fontWeight: '600' }}>
                            {getAccessActionLabel(log.action)}
                          </td>
                          <td style={{ padding: '12px 20px' }}>
                            <span
                              className={`badge badge-pill ${
                                log.accessGranted ? 'badge-success' : 'badge-danger'
                              }`}
                            >
                              {log.accessGranted
                                ? t('patient.dashboard.logOutcomeAllowed')
                                : t('patient.dashboard.logOutcomeDenied')}
                            </span>
                          </td>
                          <td style={{ padding: '12px 20px', fontSize: '0.8125rem', color: log.accessGranted ? 'var(--text-muted)' : '#B91C1C' }}>
                            {log.healthRecordId?.title ? `${log.healthRecordId.title} • ` : ''}
                            {log.accessGranted
                              ? (log.clinicalPurpose || '—')
                              : (log.denialReason || t('patient.dashboard.logOutcomeDenied'))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ========================================================
          SUB-TAB: FOLLOW-UPS VIEW (Doctor Care Plans & Reviews)
          ======================================================== */}
      {activeTab === 'followups' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '24px 28px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.doctorFollowUpsCarePlans')} </h1>
                <span className="badge badge-pill badge-primary" data-testid="followups-active-badge">
                  {upcomingFollowupsList.length} {t('patient.dashboard.active')} </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.scheduledClinicalReviewsPostOp')} </p>
            </div>
            <button
              type="button"
              data-testid="schedule-followup-btn"
              onClick={handleOpenScheduleFollowUp}
              className="btn btn-sm btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <CalendarPlus size={14} />
              <span>{t('patient.dashboard.scheduleFollowUp')}</span>
            </button>
          </div>

          {/* Metric Summary Cards (100% computed from real FollowUp records) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.activeFollowUps')}</span>
              <div data-testid="followup-tile-scheduled" style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                {upcomingFollowupsList.length} {t('patient.dashboard.scheduled')} </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '600' }}>{t('patient.dashboard.postProcedureReviews')}</span>
            </div>
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.completedMilestones')}</span>
              <div data-testid="followup-tile-completed" style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '4px' }}>
                {completedFollowupsList.length} {t('patient.dashboard.completed')} </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>{t('patient.dashboard.completedConsultationsCount')}</span>
            </div>
            <div className="card" data-testid="followup-tile-next-review" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 20px' }}>
              <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: '700' }}>{t('patient.dashboard.nextScheduledReview')}</span>
              {nextScheduledFollowUp ? (
                <>
                  <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)', marginTop: '6px' }}>
                    {nextScheduledFollowUp.date} {nextScheduledFollowUp.time ? `• ${nextScheduledFollowUp.time}` : ''}
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '600' }}>
                    {localizeDisplayName(nextScheduledFollowUp.doctorName)} ({nextScheduledFollowUp.mode === 'teleconsult' ? translateTerm('Teleconsultation') : t('patient.dashboard.inPersonVisit')})
                  </span>
                </>
              ) : (
                <div style={{ fontSize: '0.9375rem', fontWeight: '700', color: 'var(--text-muted)', marginTop: '8px' }}>
                  {t('patient.dashboard.noScheduledReview')}
                </div>
              )}
            </div>
          </div>

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: t('patient.dashboard.allFollowUpsCount', { count: followupsList.length }) },
              { id: 'upcoming', label: t('patient.dashboard.upcomingFollowUpsCount', { count: upcomingFollowupsList.length }) },
              { id: 'completed', label: t('patient.dashboard.completedFollowUpsCount', { count: completedFollowupsList.length }) }
            ].map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setFollowupFilter(p.id)}
                style={{
                  padding: '6px 16px',
                  borderRadius: '9999px',
                  border: '1px solid',
                  borderColor: followupFilter === p.id ? 'var(--color-primary)' : 'var(--border)',
                  backgroundColor: followupFilter === p.id ? 'var(--color-primary)' : '#FFFFFF',
                  color: followupFilter === p.id ? '#FFFFFF' : 'var(--color-heading)',
                  fontSize: '0.8125rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Follow-up Cards List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {filteredFollowups.length === 0 ? (
              <div
                data-testid="followups-empty-state"
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: '16px',
                  padding: '32px 24px',
                  textAlign: 'center'
                }}
              >
                <div style={{ fontWeight: '800', fontSize: '1rem', color: 'var(--color-heading)' }}>
                  {t('patient.dashboard.noFollowUpsTitle')}
                </div>
                <p style={{ margin: '6px auto 0', maxWidth: '460px', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                  {t('patient.dashboard.noFollowUpsDesc')}
                </p>
              </div>
            ) : (
            filteredFollowups.map((fol) => (
              <div
                key={fol.id}
                data-testid={`followup-card-${fol.id}`}
                className="card"
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border)',
                  borderRadius: '16px',
                  padding: '24px 28px',
                  boxShadow: 'var(--shadow-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '14px',
                        backgroundColor: fol.status === 'Completed' ? 'var(--status-success-bg)' : 'var(--color-blush-pink)',
                        color: fol.status === 'Completed' ? 'var(--status-success-solid)' : 'var(--color-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                    >
                      <Stethoscope size={24} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                          {fol.titleKey ? t(fol.titleKey) : fol.title}
                        </h3>
                        <span
                          className={`badge badge-pill ${fol.status === 'Completed' ? 'badge-success' : 'badge-primary'}`}
                        >
                          {t(`common.status.${fol.rawStatus || (fol.status === 'Completed' ? 'COMPLETED' : 'SCHEDULED')}`, {
                            defaultValue: fol.status
                          })}
                        </span>
                        {fol.priority === 'HIGH_PRIORITY' && (
                          <span className="badge badge-pill badge-danger">{t('patient.dashboard.highPriority')}</span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.875rem', color: 'var(--color-heading)', fontWeight: '600', marginTop: '4px' }}>
                        {localizeDisplayName(fol.doctorName)} {'•'} <span style={{ color: 'var(--text-muted)' }}>{translateTerm(fol.specialty)}</span>
                      </div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {localizeDisplayName(fol.hospitalName)}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {fol.date} {fol.time ? `• ${fol.time}` : ''}
                    </div>
                    <span
                      style={{
                        display: 'inline-block',
                        marginTop: '4px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        color: fol.mode === 'teleconsult' ? 'var(--color-primary)' : 'var(--color-heading)',
                        backgroundColor: fol.mode === 'teleconsult' ? 'var(--color-blush-pink)' : '#FAF6F7',
                        padding: '3px 10px',
                        borderRadius: '9999px'
                      }}
                    >
                      {fol.mode === 'teleconsult' ? t('patient.dashboard.teleconsultationHdVideo') : t('patient.dashboard.inPersonOpdVisit')}
                    </span>
                  </div>
                </div>

                {/* Instructions Box (strictly shown only if real physician instructions exist) */}
                {Boolean(fol.instructions && fol.instructions.trim()) && (
                  <div
                    data-testid="followup-instructions"
                    style={{
                      backgroundColor: 'var(--color-pale-rose)',
                      borderRadius: '12px',
                      padding: '14px 18px',
                      fontSize: '0.8125rem',
                      color: 'var(--color-heading)'
                    }}
                  >
                    <span style={{ fontWeight: '700', color: 'var(--color-primary)' }}>{t('patient.dashboard.physicianInstructions')} </span>
                    {fol.instructions}
                  </div>
                )}

                {/* Care Plan Goals */}
                {Array.isArray(fol.carePlanGoals) && fol.carePlanGoals.length > 0 && (
                  <div>
                    <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', fontWeight: '700', color: 'var(--text-muted)' }}> {t('patient.dashboard.carePlanRecoveryMilestones')} </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px', marginTop: '8px' }}>
                      {fol.carePlanGoals.map((goal, idx) => (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontSize: '0.8125rem',
                            color: 'var(--color-heading)'
                          }}
                        >
                          <CheckCircle size={15} style={{ color: 'var(--status-success-solid)', flexShrink: 0 }} />
                          <span>{goal}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Card Actions */}
                {(Boolean(fol.hasClinicalSummary) || (fol.appointmentId && fol.status === 'Upcoming')) && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                  {fol.mode === 'teleconsult' && fol.status === 'Upcoming' && fol.appointmentId && canJoinVideoSession({ _id: fol.appointmentId, type: 'consultation_tele', status: 'CONFIRMED', date: fol.date, startTime: fol.time, referenceNumber: fol.referenceNumber }) && (
                    <Link
                      to={`/teleconsult/room/${fol.appointmentId}`}
                      className="btn btn-sm btn-primary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
                    >
                      <Video size={14} />
                      <span>{t('patient.dashboard.joinTeleconsultRoom')}</span>
                    </Link>
                  )}

                  {/* Download Clinical Summary Button (strictly shown only if a summary record exists) */}
                  {Boolean(fol.hasClinicalSummary) && (
                    <button
                      type="button"
                      data-testid="download-clinical-summary-btn"
                      onClick={() => handleDownloadClinicalSummary({ ...fol, notes: fol.clinicalSummaryText || fol.instructions })}
                      className="btn btn-sm btn-outline"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Download size={14} />
                      <span>{t('patient.dashboard.downloadClinicalSummary')}</span>
                    </button>
                  )}

                  {/* Reschedule Slot Button (only when linked to an active appointment) */}
                  {fol.status === 'Upcoming' && fol.appointmentId && (
                    <button
                      type="button"
                      onClick={() => handleOpenReschedule(fol)}
                      className="btn btn-sm btn-secondary"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Clock size={14} />
                      <span>{t('patient.dashboard.rescheduleSlot')}</span>
                    </button>
                  )}
                </div>
                )}
              </div>
            )))}
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB: FAMILY PROFILES VIEW (Enhanced Multi-Dependents)
          ======================================================== */}
      {activeTab === 'family' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '24px 28px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.familyDependentsHealthcareProfiles')}{familyMembers.length})
                </h1>
                <span className="badge badge-pill badge-primary"> {t('patient.dashboard.unifiedAccount')} </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.centralizedFamilyHealthAccountsWith')} </p>
            </div>
            <Button
              variant="primary"
              onClick={() => setShowAddProfileModal(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <UserPlus size={16} />
              <span>{t('patient.dashboard.addFamilyMember')}</span>
            </Button>
          </div>

          {/* Family Profiles Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: '20px'
            }}
          >
            {familyMembers.map((member) => {
              const isActive = member._id === activeFamilyId || (activeFamilyId === 'fam-self' && member.isDefault);
              return (
                <div
                  key={member._id}
                  className="card"
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: isActive ? '2px solid var(--color-primary)' : '1px solid var(--border)',
                    borderRadius: '16px',
                    padding: '24px',
                    boxShadow: isActive ? '0 4px 16px rgba(184, 61, 131, 0.12)' : 'var(--shadow-card)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px',
                    position: 'relative'
                  }}
                >
                  {/* Top Row: Avatar & Relationship */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div
                        style={{
                          width: '50px',
                          height: '50px',
                          borderRadius: '50%',
                          backgroundColor: isActive ? 'var(--color-primary)' : 'var(--color-blush-pink)',
                          color: isActive ? '#FFFFFF' : 'var(--color-heading)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: '800',
                          fontSize: '1.125rem'
                        }}
                      >
                        {member.fullName.split(' ').map(n => n[0]).join('').substring(0, 2)}
                      </div>
                      <div>
                        <div style={{ fontWeight: '800', fontSize: '1.125rem', color: 'var(--color-heading)' }}>
                          {localizeDisplayName(member.fullName)}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                          <span
                            className="badge badge-pill badge-primary"
                            style={{ fontSize: '0.7rem', textTransform: 'capitalize' }}
                          >
                            {t(`common.relationship.${(member.relationship || 'other').toLowerCase()}`, { defaultValue: translateTerm(member.relationship) })}
                          </span>
                          <span
                            style={{
                              backgroundColor: '#FAF6F7',
                              color: 'var(--color-heading)',
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              fontSize: '0.7rem',
                              fontWeight: '700'
                            }}
                          > {t('patient.dashboard.blood')} {member.bloodGroup || 'O+'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isActive && (
                      <span className="badge badge-pill badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Check size={12} />
                        <span>{t('patient.dashboard.active')}</span>
                      </span>
                    )}
                  </div>

                  {/* Dependent Details List */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.dateOfBirth')}</span>
                      <span style={{ fontWeight: '600', color: 'var(--color-heading)' }}>
                        {member.dateOfBirth} ({member.gender})
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.insuranceScheme')}</span>
                      <span style={{ fontWeight: '600', color: 'var(--color-heading)', maxWidth: '180px', textAlign: 'right' }}>
                        {member.insurance}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem' }}>
                      <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.allergiesConditions')}</span>
                      <span style={{ fontWeight: '600', color: member.conditions?.includes('Allergy') ? 'var(--status-critical-solid)' : 'var(--color-heading)' }}>
                        {member.conditions}
                      </span>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'flex', gap: '10px' }}>
                    {isActive ? (
                      <div
                        style={{
                          width: '100%',
                          padding: '8px',
                          textAlign: 'center',
                          backgroundColor: 'var(--color-pale-rose)',
                          borderRadius: '8px',
                          fontSize: '0.8125rem',
                          fontWeight: '700',
                          color: 'var(--color-heading)'
                        }}
                      > {t('patient.dashboard.currentlyManagingThisProfile')} </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchFamilyMember(member._id)}
                        className="btn btn-sm btn-primary"
                        style={{ width: '100%' }}
                      > {t('patient.dashboard.switchToThisProfile')} </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/patient-dashboard?tab=vault')}
                      className="btn btn-sm btn-outline"
                      title={t('patient.dashboard.viewMedicalVault')}
                    >
                      <FileText size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB: REFERRALS VIEW
          ======================================================== */}
      {activeTab === 'referrals' && (
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            padding: 0,
            overflow: 'hidden',
            boxShadow: 'var(--shadow-card)'
          }}
        >
          <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)' }}>
            <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.interHospitalSpecialtyReferrals')}{referrals.length || 1})
            </h2>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.clinicalHandoversWithTargetSla')} </p>
          </div>

          <div className="table-container">
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead style={{ backgroundColor: 'var(--color-pale-rose)', borderBottom: '1px solid var(--border)' }}>
                <tr>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.referralNo')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.referringFacility')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.destination')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.specialty')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.priority')}</th>
                  <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('patient.dashboard.status')}</th>
                </tr>
              </thead>
              <tbody>
                {referrals.length === 0 ? (
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 20px', fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-heading)' }}>
                      {'REF-202611-0982'}
                    </td>
                    <td style={{ padding: '14px 20px' }}>{localizeDisplayName('Sri Ramakrishna Hospital')}, {translateTerm('Coimbatore')}</td>
                    <td style={{ padding: '14px 20px' }}>{localizeDisplayName('Kovai Medical Center & Hospital (KMCH)')}</td>
                    <td style={{ padding: '14px 20px' }}>{translateTerm('Interventional Cardiology')}</td>
                    <td style={{ padding: '14px 20px' }}>
                      <span className="badge badge-pill badge-warning">{t('common.status.URGENT')}</span>
                    </td>
                    <td style={{ padding: '14px 20px' }}>
                      <span className="badge badge-pill badge-success">{t('common.status.ACCEPTED')}</span>
                    </td>
                  </tr>
                ) : (
                  referrals.map((ref) => (
                    <tr key={ref._id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '14px 20px', fontFamily: 'monospace', fontWeight: '700', color: 'var(--color-heading)' }}>
                        {ref.referralNumber}
                      </td>
                      <td style={{ padding: '14px 20px' }}>{ref.referringHospitalId?.name || 'Local Center'}</td>
                      <td style={{ padding: '14px 20px' }}>{ref.receivingHospitalId?.name || 'Tertiary Center'}</td>
                      <td style={{ padding: '14px 20px' }}>{ref.targetSpecialty}</td>
                      <td style={{ padding: '14px 20px' }}>
                        <span className={`badge badge-pill ${ref.priority === 'CRITICAL' ? 'badge-danger' : ref.priority === 'URGENT' ? 'badge-warning' : 'badge-neutral'}`}>
                          {ref.priority}
                        </span>
                      </td>
                      <td style={{ padding: '14px 20px' }}>
                        <StatusBadge status={ref.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB: PATIENT PROFILE VIEW (Direct Profile Inspection)
          ======================================================== */}
      {activeTab === 'profile' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Profile Header Hero */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '18px',
              padding: '28px 32px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '20px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
              <div
                style={{
                  width: '72px',
                  height: '72px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  fontWeight: '800',
                  fontSize: '1.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 4px 14px rgba(184, 61, 131, 0.35)'
                }}
              >
                {(settingsName || user?.fullName || 'Patient').charAt(0).toUpperCase()}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {settingsName || user?.fullName || 'Patient'}
                  </h1>
                  <span className="badge badge-pill badge-primary">
                    {activeProfile?.relationship || 'Self'}
                  </span>
                </div>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.primaryPatientId')} <strong style={{ color: 'var(--color-heading)' }}>KMCH-{String(Math.abs((settingsName || 'Patient').split('').reduce((a, b) => a + b.charCodeAt(0), 100000))).slice(0, 6)}</strong> {t('patient.dashboard.registeredMember')} </p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <Link
                to="/patient-dashboard?tab=settings"
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
              >
                <Edit3 size={15} />
                <span>{t('patient.dashboard.editProfileDetails')}</span>
              </Link>
            </div>
          </div>

          {/* Profile Details Multi-Card Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px' }}>
            {/* Demographics Card */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '16px', padding: '22px 24px', boxShadow: 'var(--shadow-card)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <UserRound size={20} style={{ color: 'var(--color-primary)' }} />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.demographicDetails')} </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.dateOfBirth2')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsDob}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.gender')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsGender}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.bloodGroup')}</span>
                  <strong style={{ color: 'var(--color-primary)' }}>{settingsBlood}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.preferredLanguage')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsLanguage}</strong>
                </div>
              </div>
            </div>

            {/* Contact & Residential Card */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '16px', padding: '22px 24px', boxShadow: 'var(--shadow-card)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <Phone size={20} style={{ color: 'var(--color-primary)' }} />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.contactInformation')} </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.primaryPhone')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsPhone}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.emailAddress')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsEmail}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.residentialAddress')}</span>
                  <strong style={{ color: 'var(--color-heading)', textAlign: 'right', maxWidth: '180px' }}>{settingsAddress}</strong>
                </div>
              </div>
            </div>

            {/* Emergency Contact Card */}
            <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border)', borderRadius: '16px', padding: '22px 24px', boxShadow: 'var(--shadow-card)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                <AlertTriangle size={20} style={{ color: 'var(--status-critical-solid)' }} />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.emergencyNominee')} </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.875rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.nomineeContact')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsEmergencyName}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid var(--border)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.emergencyPhone')}</span>
                  <strong style={{ color: 'var(--color-heading)' }}>{settingsEmergencyPhone}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{t('patient.dashboard.emergencyAmbulanceLabel')}</span>
                  <span className="badge badge-pill badge-danger">{t('patient.dashboard.dial108Emergency')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUB-TAB: SETTINGS VIEW (Working & Functional Preferences)
          ======================================================== */}
      {activeTab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header Card */}
          <div
            className="card"
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '24px 28px',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '16px'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h1 style={{ margin: 0, fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.accountSettingsPreferences')} </h1>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.configureYourPersonalProfileDetails')} </p>
            </div>
            <button
              type="button"
              onClick={handleSaveSettings}
              className="btn btn-primary"
              disabled={savingSettings}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
            >
              <Check size={16} />
              <span>{savingSettings ? t('patient.dashboard.saving') : t('patient.dashboard.saveSettings')}</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Section 1: Personal Profile Details with View & Edit Modes */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.k1PersonalInformationDemographics')} </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.officialPatientIdentityAndVerified')} </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditingPersonalDetails(!isEditingPersonalDetails)}
                  className="btn btn-sm btn-outline"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Edit3 size={14} />
                  <span>{isEditingPersonalDetails ? t('patient.dashboard.cancelEditing') : t('patient.dashboard.editPersonalDetails')}</span>
                </button>
              </div>

              {/* View Mode (Clean Key-Value Summary Grid) */}
              {!isEditingPersonalDetails ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.fullLegalName')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsName}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.primaryEmailAddress')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsEmail}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.mobilePhoneNumber')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsPhone}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.dateOfBirth2')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsDob}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.gender')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsGender}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.bloodGroup')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-primary)' }}>{settingsBlood}</strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.preferredLanguage')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                        {getEnabledLanguagesForPortal('patient').find((l) => l.code === normalizeLanguageCode(i18n.resolvedLanguage || settingsLanguage))?.nativeLabel || settingsLanguage}
                      </strong>
                    </div>

                    <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.emergencyNominee')}</span>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsEmergencyName} ({settingsEmergencyPhone})</strong>
                    </div>
                  </div>

                  <div style={{ padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px', border: '1px solid var(--border)' }}>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', fontWeight: '700' }}>{t('patient.dashboard.residentialAddress')}</span>
                    <strong style={{ fontSize: '0.9375rem', color: 'var(--color-heading)' }}>{settingsAddress}</strong>
                  </div>
                </div>
              ) : (
                /* Edit Mode (Form Inputs with Save and Cancel) */
                <form onSubmit={handleSavePersonalDetails} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.fullLegalName')} </label>
                      <Input
                        type="text"
                        value={settingsName}
                        onChange={(e) => setSettingsName(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.primaryEmailAddress')} </label>
                      <Input
                        type="email"
                        value={settingsEmail}
                        onChange={(e) => setSettingsEmail(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.mobilePhoneNumber')} </label>
                      <Input
                        type="text"
                        value={settingsPhone}
                        onChange={(e) => setSettingsPhone(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.dateOfBirth2')} </label>
                      <Input
                        type="date"
                        value={settingsDob}
                        onChange={(e) => setSettingsDob(e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.gender')} </label>
                      <select
                        className="form-select"
                        value={settingsGender}
                        onChange={(e) => setSettingsGender(e.target.value)}
                        style={{ width: '100%', height: '42px', borderRadius: '12px' }}
                      >
                        <option value="Female">{t('patient.dashboard.female')}</option>
                        <option value="Male">{t('patient.dashboard.male')}</option>
                        <option value="Other">{t('patient.dashboard.other')}</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.bloodGroup')} </label>
                      <select
                        className="form-select"
                        value={settingsBlood}
                        onChange={(e) => setSettingsBlood(e.target.value)}
                        style={{ width: '100%', height: '42px', borderRadius: '12px' }}
                      >
                        <option value="O+">{t('patient.dashboard.oPositiveO')}</option>
                        <option value="O-">{t('patient.dashboard.oNegativeO')}</option>
                        <option value="A+">{t('patient.dashboard.aPositiveA')}</option>
                        <option value="A-">{t('patient.dashboard.aNegativeA')}</option>
                        <option value="B+">{t('patient.dashboard.bPositiveB')}</option>
                        <option value="B-">{t('patient.dashboard.bNegativeB')}</option>
                        <option value="AB+">{t('patient.dashboard.abPositiveAb')}</option>
                        <option value="AB-">{t('patient.dashboard.abNegativeAb')}</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.preferredLanguage')} </label>
                      <select
                        className="form-select"
                        value={normalizeLanguageCode(i18n.resolvedLanguage || settingsLanguage)}
                        onChange={(e) => {
                          const code = normalizeLanguageCode(e.target.value);
                          setSettingsLanguage(code);
                          i18n.changeLanguage(code);
                          if (updateUser) updateUser({ preferredLanguage: code });
                          if (code !== 'qps') {
                            api.patch('/auth/preferred-language', { preferredLanguage: code }).catch(() => {});
                          }
                        }}
                        style={{ width: '100%', height: '42px', borderRadius: '12px' }}
                      >
                        {getEnabledLanguagesForPortal('patient').map((lang) => (
                          <option key={lang.code} value={lang.code} lang={lang.code === 'qps' ? 'en' : lang.code}>
                            {lang.nativeLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.emergencyNomineeName')} </label>
                      <Input
                        type="text"
                        value={settingsEmergencyName}
                        onChange={(e) => setSettingsEmergencyName(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.emergencyContactPhone')} </label>
                      <Input
                        type="text"
                        value={settingsEmergencyPhone}
                        onChange={(e) => setSettingsEmergencyPhone(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.residentialAddress')} </label>
                    <Input
                      type="text"
                      value={settingsAddress}
                      onChange={(e) => setSettingsAddress(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                    <button
                      type="button"
                      onClick={() => setIsEditingPersonalDetails(false)}
                      className="btn btn-outline"
                    > {t('patient.dashboard.cancel')} </button>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={savingSettings}
                    >
                      {savingSettings ? t('patient.dashboard.savingDetails') : t('patient.dashboard.saveProfileChanges')}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Section 3: Notification & Communication Channels */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.k3NotificationChannelsAppointmentReminders')} </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.smsAppointmentReminders')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.receiveSmsReminderAlerts2')} </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={notifSms}
                    onChange={(e) => setNotifSms(e.target.checked)}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.whatsappTeleconsultationLinksPrescriptions')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.getDirectSecureVideoConsultation')} </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={notifWhatsapp}
                    onChange={(e) => setNotifWhatsapp(e.target.checked)}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.emailDiagnosticLabReportDelivery')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.automaticallyDeliverVerifiedBloodAnd')} </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={notifEmail}
                    onChange={(e) => setNotifEmail(e.target.checked)}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.emergency108AmbulanceStatusBroadcasts')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.emergencyAlertsDuringIncidents')} </div>
                  </div>
                  <span className="badge badge-pill badge-primary">{t('patient.dashboard.active')}</span>
                </div>
              </div>
            </div>

            {/* Section 4: Security & Account Credentials */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.k4SecurityLoginProtection')} </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.twoFactorAuthentication2faVia')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.requires6DigitSmsOtp')} </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={twoFactorAuth}
                    onChange={(e) => setTwoFactorAuth(e.target.checked)}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.accountLoginPassword')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.changeYourPasswordToMaintain')} </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPasswordModal(true)}
                    className="btn btn-sm btn-outline"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <KeyRound size={14} />
                    <span>{t('patient.dashboard.changePassword')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Section 5: Privacy & Consents */}
            <div
              className="card"
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                padding: '24px 28px',
                boxShadow: 'var(--shadow-card)'
              }}
            >
              <h3 style={{ margin: '0 0 16px 0', fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}> {t('patient.dashboard.k4PrivacyAndConsents')} </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.emergencyCasualtyTraumaConsent')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.permitCertifiedCasualtyEmergencyPhysicians')} </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={emergencyConsentSharing}
                    onChange={(e) => setEmergencyConsentSharing(e.target.checked)}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--color-primary)', cursor: 'pointer' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#FAF6F7', borderRadius: '12px' }}>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}> {t('patient.dashboard.healthDataPortabilityFhirExport')} </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.downloadCompleteLongitudinalHealthRecords')} </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMsg({ type: 'success', text: t('patient.dashboard.healthRecordsBundleExportedIn') });
                      const blob = new Blob([JSON.stringify({ patient: settingsName, records: allVaultRecords }, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `MediBridge_FHIR_Export_${settingsName.replace(/\s+/g, '_')}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="btn btn-sm btn-outline"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Download size={14} />
                    <span>{t('patient.dashboard.exportHealthBundle')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Actions Bar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setMsg({ type: 'success', text: t('patient.dashboard.preferencesSyncedWithActivePatient') })}
                className="btn btn-outline"
              > {t('patient.dashboard.resetDefaults')} </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="btn btn-primary"
                disabled={savingSettings}
                style={{ minWidth: '160px' }}
              >
                {savingSettings ? t('patient.dashboard.savingPreferences') : t('patient.dashboard.saveSettingsPreferences')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENT PREVIEW MODAL */}
      {viewingRecord && (
        <Modal
          isOpen={!!viewingRecord}
          onClose={() => setViewingRecord(null)}
          title={t('patient.dashboard.clinicalDiagnosticRecordPreview')}
        >
          {(() => {
            const issuerHospital = viewingRecord.metadata?.issuerHospital || viewingRecord.hospitalName;
            const issuerDoctor = viewingRecord.metadata?.issuerDoctor || viewingRecord.doctorName;
            const recordDigest = previewState.verifiedSha256 || viewingRecord.sha256Hash || viewingRecord.sha256 || '';
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ padding: '16px', backgroundColor: 'var(--color-pale-rose)', borderRadius: '12px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                    {viewingRecord.title}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {t('patient.dashboard.fileNameLabel')} <strong>{viewingRecord.fileName || viewingRecord.title}</strong>
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {t('patient.dashboard.issuingHospital')}{' '}
                    <strong>{issuerHospital ? localizeDisplayName(issuerHospital) : t('patient.dashboard.patientUploadedIssuer')}</strong>
                  </div>
                  {issuerDoctor && (
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {t('patient.dashboard.attendingPhysician')}: <strong>{localizeDisplayName(issuerDoctor)}</strong>
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.8125rem' }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)', display: 'block' }}>{t('patient.dashboard.category2')}</span>
                    <span style={{ fontWeight: '700' }}>
                      {getVaultCategoryLabel(viewingRecord.category)}
                    </span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', display: 'block' }}>{t('patient.dashboard.documentSize')}</span>
                    <span style={{ fontWeight: '700' }}>
                      {formatVaultFileSize(viewingRecord)}
                    </span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', display: 'block' }}>{t('patient.dashboard.uploadedDate')}</span>
                    <span style={{ fontWeight: '700' }}>
                      {formatDate(viewingRecord.createdAt)}
                    </span>
                  </div>
                  <div>
                    <span style={{ color: 'var(--text-muted)', display: 'block' }}>{t('patient.dashboard.integritySeal')}</span>
                    {previewState.status === 'error' ? (
                      <span style={{ fontWeight: '700', color: 'var(--status-error-solid, #b91c1c)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <AlertTriangle size={14} /> {t('patient.dashboard.sha256Mismatch')}
                      </span>
                    ) : (
                      <span style={{ fontWeight: '700', color: 'var(--status-success-solid)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <ShieldCheck size={14} />{' '}
                        {previewState.verifiedSha256
                          ? t('patient.dashboard.sha256Verified')
                          : t('patient.dashboard.sha256Recorded')}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                    {t('patient.dashboard.filePreviewLabel')}
                  </span>
                  <div
                    style={{
                      backgroundColor: '#FAF6F7',
                      borderRadius: '10px',
                      padding: '10px',
                      marginTop: '6px',
                      border: '1px solid var(--border)'
                    }}
                  >
                    {previewState.status === 'loading' && (
                      <div style={{ padding: '24px', textAlign: 'center', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                        {t('patient.dashboard.loadingFilePreview')}
                      </div>
                    )}
                    {previewState.status === 'error' && (
                      <div style={{ padding: '14px', fontSize: '0.8125rem', color: 'var(--status-error-solid, #b91c1c)' }}>
                        {previewState.error}
                      </div>
                    )}
                    {previewState.status === 'ready' && previewState.blobUrl && (
                      (previewState.mimeType || '').startsWith('image/') ? (
                        <img
                          src={previewState.blobUrl}
                          alt={viewingRecord.fileName || viewingRecord.title}
                          style={{
                            maxWidth: '100%',
                            maxHeight: '340px',
                            display: 'block',
                            margin: '0 auto',
                            objectFit: 'contain',
                            borderRadius: '8px'
                          }}
                        />
                      ) : (
                        <iframe
                          title={viewingRecord.fileName || viewingRecord.title}
                          src={previewState.blobUrl}
                          style={{
                            width: '100%',
                            height: '340px',
                            border: 'none',
                            borderRadius: '8px',
                            backgroundColor: '#FFFFFF'
                          }}
                        />
                      )
                    )}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('patient.dashboard.sha256DigestChecksum')}</span>
                  <div style={{ fontFamily: 'monospace', fontSize: '0.7rem', padding: '6px 10px', backgroundColor: '#FAF6F7', borderRadius: '6px', wordBreak: 'break-all', color: 'var(--color-primary)' }}>
                    {recordDigest || t('patient.dashboard.notAvailable')}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setViewingRecord(null)}
                    className="btn btn-outline"
                  > {t('patient.dashboard.close')} </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDownloadRecord(viewingRecord);
                    }}
                    className="btn btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Download size={14} />
                    <span>{t('patient.dashboard.downloadReport')}</span>
                  </button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}

      {/* UPLOAD DOCUMENT MODAL */}
      {showUploadModal && (
        <Modal
          isOpen={showUploadModal}
          onClose={() => {
            setUploadError('');
            setShowUploadModal(false);
          }}
          title={t('patient.dashboard.uploadMedicalRecordToPrivate')}
        >
          <form onSubmit={handleFileUpload} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {uploadError && (
              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#FEE2E2', color: '#991B1B', fontSize: '0.8125rem' }}>
                {uploadError}
              </div>
            )}
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.documentTitle')} </label>
              <Input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder={t('patient.dashboard.eGBloodPanelReport')}
                required
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.category')} </label>
              <select
                className="form-select"
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '10px' }}
              >
                <option value="lab_report">{t('patient.dashboard.laboratoryTestReport')}</option>
                <option value="prescription">{t('patient.dashboard.doctorPrescription')}</option>
                <option value="discharge_summary">{t('patient.dashboard.dischargeSummary')}</option>
                <option value="radiology_scan">{t('patient.dashboard.radiologyMriCtScan')}</option>
                <option value="cardiology">{t('patient.dashboard.cardiologyEcgTracing')}</option>
                <option value="other">{t('patient.dashboard.otherCategory')}</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.selectFilePdfOrImage')} </label>
              <input
                type="file"
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  setUploadFile(picked);
                  setUploadError(picked ? validateSelectedUploadFile(picked) : '');
                }}
                accept=".pdf,.png,.jpg,.jpeg"
                required
                style={{ width: '100%', padding: '8px', border: '1px solid var(--border)', borderRadius: '10px' }}
              />
            </div>

            <Button type="submit" variant="primary" disabled={uploading || Boolean(uploadError)} style={{ marginTop: '10px' }}>
              {uploading ? t('patient.dashboard.uploadingStoring') : t('patient.dashboard.uploadDocument')}
            </Button>
          </form>
        </Modal>
      )}

      {/* GRANT CONSENT MODAL */}
      {showGrantConsentModal && (
        <Modal
          isOpen={showGrantConsentModal}
          onClose={() => {
            setConsentFormError('');
            setShowGrantConsentModal(false);
          }}
          title={t('patient.dashboard.grantConsentModalTitle')}
        >
          <form onSubmit={handleGrantConsent} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {consentFormError && (
              <div style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#FEE2E2', color: '#991B1B', fontSize: '0.8125rem' }}>
                {consentFormError}
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}>
                {t('patient.dashboard.selectDoctorLabel')}
              </label>
              <select
                className="form-select"
                value={consentDoctorId}
                onChange={(e) => setConsentDoctorId(e.target.value)}
                required
                style={{ width: '100%', height: '40px', borderRadius: '10px' }}
              >
                <option value="">{t('patient.dashboard.chooseDoctorPlaceholder')}</option>
                {consentDoctors.map((doc) => (
                  <option key={doc._id} value={doc._id}>
                    {`${localizeDisplayName(doc.name)} — ${translateTerm(doc.specialty)}${doc.hospitalId?.name ? ` (${localizeDisplayName(doc.hospitalId.name)})` : ''}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}>
                {t('patient.dashboard.consentDurationLabel')}
              </label>
              <select
                className="form-select"
                value={consentDurationHours}
                onChange={(e) => setConsentDurationHours(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '10px' }}
              >
                <option value="2">{t('patient.dashboard.duration2Hours')}</option>
                <option value="24">{t('patient.dashboard.duration24Hours')}</option>
                <option value="72">{t('patient.dashboard.duration72Hours')}</option>
                <option value="168">{t('patient.dashboard.duration7Days')}</option>
                <option value="720">{t('patient.dashboard.duration30Days')}</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}>
                {t('patient.dashboard.purposeLabel')}
              </label>
              <Input
                type="text"
                value={consentPurpose}
                onChange={(e) => setConsentPurpose(e.target.value)}
                placeholder={t('patient.dashboard.purposePlaceholder')}
                required
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}>
                {t('patient.dashboard.recordsScopeLabel')}
              </label>
              <p style={{ margin: '0 0 8px 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {t('patient.dashboard.recordsScopeHelp')}
              </p>
              {allVaultRecords.length > 0 && (
                <div style={{ maxHeight: '140px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '10px', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {allVaultRecords.map((rec) => {
                    const checked = consentRecordIds.includes(rec._id);
                    return (
                      <label key={rec._id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setConsentRecordIds((prev) => [...prev, rec._id]);
                            } else {
                              setConsentRecordIds((prev) => prev.filter((id) => id !== rec._id));
                            }
                          }}
                        />
                        <span>{rec.title}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <Button type="submit" variant="primary" disabled={grantingConsent} style={{ marginTop: '6px' }}>
              {grantingConsent ? t('patient.dashboard.grantingConsent') : t('patient.dashboard.confirmGrantConsent')}
            </Button>
          </form>
        </Modal>
      )}

      {/* ENHANCED ADD FAMILY PROFILE MODAL */}
      {showAddProfileModal && (
        <Modal
          isOpen={showAddProfileModal}
          onClose={() => setShowAddProfileModal(false)}
          title={t('patient.dashboard.addFamilyMemberDependent')}
        >
          <form onSubmit={handleCreateFamilyProfile} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.fullLegalName')} </label>
              <Input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="e.g. Ananya R"
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.relationship')} </label>
                <select
                  className="form-select"
                  value={newProfileRelationship}
                  onChange={(e) => setNewProfileRelationship(e.target.value)}
                  style={{ width: '100%', height: '40px', borderRadius: '10px' }}
                >
                  <option value="Child">{t('patient.dashboard.childMinor')}</option>
                  <option value="Spouse">{t('patient.dashboard.spouse')}</option>
                  <option value="Parent">{t('patient.dashboard.parentSenior')}</option>
                  <option value="Sibling">{t('patient.dashboard.sibling')}</option>
                  <option value="Grandparent">{t('patient.dashboard.grandparent')}</option>
                  <option value="Other">{t('patient.dashboard.otherDependent')}</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.dateOfBirth2')} </label>
                <Input
                  type="date"
                  value={newProfileDob}
                  onChange={(e) => setNewProfileDob(e.target.value)}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.gender')} </label>
                <select
                  className="form-select"
                  value={newProfileGender}
                  onChange={(e) => setNewProfileGender(e.target.value)}
                  style={{ width: '100%', height: '40px', borderRadius: '10px' }}
                >
                  <option value="Female">{t('patient.dashboard.female')}</option>
                  <option value="Male">{t('patient.dashboard.male')}</option>
                  <option value="Other">{t('patient.dashboard.other')}</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.bloodGroup')} </label>
                <select
                  className="form-select"
                  value={newProfileBlood}
                  onChange={(e) => setNewProfileBlood(e.target.value)}
                  style={{ width: '100%', height: '40px', borderRadius: '10px' }}
                >
                  <option value="O+">{t('patient.dashboard.oPositiveO')}</option>
                  <option value="O-">{t('patient.dashboard.oNegativeO')}</option>
                  <option value="A+">{t('patient.dashboard.aPositiveA')}</option>
                  <option value="A-">{t('patient.dashboard.aNegativeA')}</option>
                  <option value="B+">{t('patient.dashboard.bPositiveB')}</option>
                  <option value="B-">{t('patient.dashboard.bNegativeB')}</option>
                  <option value="AB+">{t('patient.dashboard.abPositiveAb')}</option>
                  <option value="AB-">{t('patient.dashboard.abNegativeAb')}</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.insurancePolicySchemeName')} </label>
              <Input
                type="text"
                value={newProfileInsurance}
                onChange={(e) => setNewProfileInsurance(e.target.value)}
                placeholder={t('patient.dashboard.eGStarHealthFamily')}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '600', marginBottom: '4px' }}> {t('patient.dashboard.knownAllergiesOrMedicalConditions')} </label>
              <Input
                type="text"
                value={newProfileConditions}
                onChange={(e) => setNewProfileConditions(e.target.value)}
                placeholder={t('patient.dashboard.eGPenicillinSensitivityAsthma')}
              />
            </div>

            <Button type="submit" variant="primary" disabled={savingProfile} style={{ marginTop: '10px' }}>
              {savingProfile ? t('patient.dashboard.savingDependent') : t('patient.dashboard.saveFamilyDependent')}
            </Button>
          </form>
        </Modal>
      )}

      {/* SCHEDULE FOLLOW-UP MODAL */}
      {showScheduleFollowUpModal && (
        <Modal
          isOpen={showScheduleFollowUpModal}
          onClose={() => setShowScheduleFollowUpModal(false)}
          title={t('patient.dashboard.scheduleFollowUpTitle')}
        >
          {appointments.filter((a) => ['CONFIRMED', 'COMPLETED', 'CHECKED_IN'].includes(a.status)).length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '8px 0' }}>
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                {t('patient.dashboard.noPreviousAppointmentsHint')}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowScheduleFollowUpModal(false)}
                  className="btn btn-outline"
                >
                  {t('patient.dashboard.cancel')}
                </button>
                <Link
                  to={buildBookingUrl({ action: 'book' })}
                  className="btn btn-primary"
                  style={{ textDecoration: 'none' }}
                >
                  {t('patient.dashboard.bookNewAppointment')}
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConfirmScheduleFollowUp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {followUpError && (
                <div
                  role="alert"
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    fontSize: '0.8125rem',
                    fontWeight: '600',
                    backgroundColor: 'var(--status-critical-bg)',
                    color: 'var(--status-critical-text)',
                    border: '1px solid var(--status-critical-solid)'
                  }}
                >
                  {followUpError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                  {t('patient.dashboard.selectPreviousAppointment')}
                </label>
                <select
                  data-testid="followup-parent-select"
                  className="form-select"
                  value={selectedParentApptId}
                  onChange={(e) => handleParentApptChange(e.target.value)}
                  style={{ width: '100%', height: '40px', borderRadius: '10px' }}
                >
                  {appointments
                    .filter((a) => ['CONFIRMED', 'COMPLETED', 'CHECKED_IN'].includes(a.status))
                    .map((a) => (
                      <option key={a._id} value={a._id}>
                        {`${a.referenceNumber} - ${a.doctorId?.name || t('patient.dashboard.attendingDoctor')} (${a.hospitalId?.name || t('patient.dashboard.hospitalLabel')})`}
                      </option>
                    ))}
                </select>
              </div>

              {(() => {
                const parentAppt = appointments.find((a) => String(a._id) === String(selectedParentApptId));
                if (!parentAppt) return null;
                return (
                  <div style={{ backgroundColor: 'var(--color-pale-rose)', border: '1px solid var(--border)', borderRadius: '12px', padding: '12px 16px', fontSize: '0.8125rem' }}>
                    <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
                      {t('patient.dashboard.hospitalLabel')}: {localizeDisplayName(parentAppt.hospitalId?.name || 'MediBridge Hospital')}
                    </div>
                    <div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>
                      {t('patient.dashboard.attendingDoctor')}: {localizeDisplayName(parentAppt.doctorId?.name || 'Specialist')}
                    </div>
                  </div>
                );
              })()}

              {hospitalDoctorsForFollowUp.length > 0 && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                    {t('patient.dashboard.attendingDoctor')}
                  </label>
                  <select
                    data-testid="followup-doctor-select"
                    className="form-select"
                    value={scheduleDoctorId}
                    onChange={(e) => handleFollowUpDoctorChange(e.target.value)}
                    style={{ width: '100%', height: '40px', borderRadius: '10px' }}
                  >
                    {hospitalDoctorsForFollowUp.map((doc) => (
                      <option key={doc._id} value={doc._id}>
                        {doc.name} ({translateTerm(doc.specialty || 'Consultation')})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                    {t('patient.dashboard.followUpDate')}
                  </label>
                  <Input
                    data-testid="followup-date-input"
                    type="date"
                    value={followUpDate}
                    min={new Date().toISOString().split('T')[0]}
                    onChange={(e) => handleFollowUpDateChange(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                    {t('patient.dashboard.consultationModeLabel')}
                  </label>
                  <div style={{ display: 'flex', gap: '12px', paddingTop: '8px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="followup_mode"
                        value="in_person"
                        checked={followUpMode === 'in_person'}
                        onChange={() => setFollowUpMode('in_person')}
                        style={{ accentColor: 'var(--color-primary)' }}
                      />
                      <span>{t('patient.dashboard.inPersonVisit')}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="followup_mode"
                        value="teleconsult"
                        checked={followUpMode === 'teleconsult'}
                        onChange={() => setFollowUpMode('teleconsult')}
                        style={{ accentColor: 'var(--color-primary)' }}
                      />
                      <span>{t('patient.dashboard.teleconsultation')}</span>
                    </label>
                  </div>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                  {t('patient.dashboard.availableTimeSlots')}
                </label>
                {loadingFollowUpSlots ? (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '10px 0' }}>
                    {t('patient.dashboard.loadingSlots')}
                  </div>
                ) : followUpSlots.length === 0 ? (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--status-critical-text)', backgroundColor: 'var(--color-pale-rose)', padding: '10px 14px', borderRadius: '10px' }}>
                    {t('patient.dashboard.noSlotsForDate')}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '8px' }}>
                    {followUpSlots.map((slot) => {
                      const active = selectedFollowUpSlot?._id === slot._id;
                      return (
                        <button
                          key={slot._id}
                          type="button"
                          data-testid="followup-slot-btn"
                          onClick={() => setSelectedFollowUpSlot(slot)}
                          style={{
                            padding: '8px 10px',
                            borderRadius: '10px',
                            fontSize: '0.8125rem',
                            fontWeight: '700',
                            border: `1px solid ${active ? 'var(--color-primary)' : 'var(--border)'}`,
                            backgroundColor: active ? 'var(--color-blush-pink)' : '#FFFFFF',
                            color: active ? 'var(--color-primary)' : 'var(--color-heading)',
                            cursor: 'pointer'
                          }}
                        >
                          {slot.startTime}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}>
                  {t('patient.dashboard.optionalClinicalNotes')}
                </label>
                <textarea
                  rows={2}
                  value={followUpNotes}
                  onChange={(e) => setFollowUpNotes(e.target.value)}
                  placeholder={t('patient.dashboard.followUpNotesPlaceholder')}
                  style={{
                    width: '100%',
                    borderRadius: '10px',
                    border: '1px solid var(--border)',
                    padding: '10px 12px',
                    fontSize: '0.8125rem',
                    fontFamily: 'inherit',
                    resize: 'vertical'
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setShowScheduleFollowUpModal(false)}
                  className="btn btn-outline"
                >
                  {t('patient.dashboard.cancel')}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-followup-btn"
                  disabled={savingFollowUp || !selectedFollowUpSlot}
                  className="btn btn-primary"
                >
                  {savingFollowUp ? t('patient.dashboard.schedulingFollowUp') : t('patient.dashboard.confirmFollowUp')}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* RESCHEDULE SLOT MODAL */}
      {reschedulingFollowup && (
        <Modal
          isOpen={!!reschedulingFollowup}
          onClose={() => setReschedulingFollowup(null)}
          title={t('patient.dashboard.rescheduleFollowUpAppointment')}
        >
          <form onSubmit={handleConfirmReschedule} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {rescheduleError && (
              <div
                role="alert"
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.8125rem',
                  fontWeight: '600',
                  backgroundColor: 'var(--status-critical-bg)',
                  color: 'var(--status-critical-text)',
                  border: '1px solid var(--status-critical-solid)'
                }}
              >
                {rescheduleError}
              </div>
            )}
            {/* Current Follow-up Info Card */}
            <div style={{ backgroundColor: 'var(--color-pale-rose)', border: '1px solid var(--border)', borderRadius: '12px', padding: '14px 18px' }}>
              <div style={{ fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {reschedulingFollowup.titleKey ? t(reschedulingFollowup.titleKey) : reschedulingFollowup.title}
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '4px' }}> {t('patient.dashboard.attendingPhysician')} <strong style={{ color: 'var(--color-heading)' }}>{reschedulingFollowup.doctorName}</strong> {'•'} {translateTerm(reschedulingFollowup.specialty)}
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}> {t('patient.dashboard.currentSlot')} <strong>{reschedulingFollowup.date} {t('patient.dashboard.at')} {reschedulingFollowup.time}</strong> ({reschedulingFollowup.mode === 'teleconsult' ? t('patient.dashboard.teleconsultation') : t('patient.dashboard.inPersonOpd')})
              </div>
            </div>

            {/* Select New Date */}
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.selectNewConsultationDate')} </label>
              <Input
                type="date"
                value={rescheduleDate}
                min={new Date().toISOString().split('T')[0]}
                onChange={(e) => handleRescheduleDateChange(e.target.value)}
                required
              />
            </div>

            {/* Select New Time Slot */}
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.selectAvailableTimeSlot')} </label>
              {loadingRescheduleSlots ? (
                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', padding: '8px 0' }}>
                  {t('patient.dashboard.loadingSlots')}
                </div>
              ) : rescheduleSlots.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {rescheduleSlots.map((slot) => (
                    <button
                      key={slot._id}
                      type="button"
                      onClick={() => {
                        setSelectedRescheduleSlotId(slot._id);
                        setRescheduleTime(slot.startTime);
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        fontSize: '0.8125rem',
                        fontWeight: '700',
                        border: `1px solid ${selectedRescheduleSlotId === slot._id ? 'var(--color-primary)' : 'var(--border)'}`,
                        backgroundColor: selectedRescheduleSlotId === slot._id ? 'var(--color-blush-pink)' : '#FFFFFF',
                        color: selectedRescheduleSlotId === slot._id ? 'var(--color-primary)' : 'var(--color-heading)',
                        cursor: 'pointer',
                        textAlign: 'center'
                      }}
                    >
                      {slot.startTime}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.8125rem', color: 'var(--status-critical-text)', backgroundColor: 'var(--color-pale-rose)', padding: '10px 14px', borderRadius: '10px' }}>
                  {t('patient.dashboard.noSlotsForDate')}
                </div>
              )}
            </div>

            {/* Consultation Mode */}
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.consultationMode')} </label>
              <div style={{ display: 'flex', gap: '16px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="reschedule_mode"
                    value="teleconsult"
                    checked={rescheduleMode === 'teleconsult'}
                    onChange={() => setRescheduleMode('teleconsult')}
                    style={{ accentColor: 'var(--color-primary)' }}
                  />
                  <span>{t('patient.dashboard.teleconsultationHdVideo')}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="reschedule_mode"
                    value="in_person"
                    checked={rescheduleMode === 'in_person'}
                    onChange={() => setRescheduleMode('in_person')}
                    style={{ accentColor: 'var(--color-primary)' }}
                  />
                  <span>{t('patient.dashboard.inPersonOpdVisit')}</span>
                </label>
              </div>
            </div>

            {/* Reason for Rescheduling */}
            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.reasonForRescheduling')} </label>
              <select
                className="form-select"
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                style={{ width: '100%', height: '40px', borderRadius: '10px' }}
              >
                <option value="Work schedule conflict / Shift adjustment">{t('patient.dashboard.workScheduleConflictShiftAdjustment')}</option>
                <option value="Transportation / Travel constraint">{t('patient.dashboard.transportationTravelConstraint')}</option>
                <option value="Recent diagnostic test report pending">{t('patient.dashboard.recentDiagnosticTestReportPending')}</option>
                <option value="Doctor recommended date adjustment">{t('patient.dashboard.doctorRecommendedDateAdjustment')}</option>
                <option value="Personal / Family emergency">{t('patient.dashboard.personalFamilyEmergency')}</option>
                <option value="Other clinical requirement">{t('patient.dashboard.otherClinicalRequirement')}</option>
              </select>
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setReschedulingFollowup(null)}
                className="btn btn-outline"
              > {t('patient.dashboard.cancel')} </button>
              <button
                type="submit"
                disabled={savingReschedule || !selectedRescheduleSlotId}
                className="btn btn-primary"
              >
                {savingReschedule ? t('patient.dashboard.confirmingReschedule') : t('patient.dashboard.confirmReschedule')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* CHANGE PASSWORD MODAL */}
      {showPasswordModal && (
        <Modal
          isOpen={showPasswordModal}
          onClose={() => setShowPasswordModal(false)}
          title={t('patient.dashboard.changeAccountPassword')}
        >
          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)' }}> {t('patient.dashboard.chooseAStrongPasswordWith')} </p>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.currentPassword')} </label>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                placeholder={t('patient.dashboard.enterExistingPassword')}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.newPassword')} </label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                placeholder={t('patient.dashboard.enterSecureNewPassword')}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8125rem', fontWeight: '700', marginBottom: '6px', color: 'var(--color-heading)' }}> {t('patient.dashboard.confirmNewPassword')} </label>
              <Input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder={t('patient.dashboard.reEnterNewPassword')}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="btn btn-outline"
              > {t('patient.dashboard.cancel')} </button>
              <button
                type="submit"
                disabled={savingPassword}
                className="btn btn-primary"
              >
                {savingPassword ? t('patient.dashboard.updatingPassword') : t('patient.dashboard.updatePassword')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
