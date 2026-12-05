const { computeTwoStageSummary } = require('./doctorVerification');
const { formatPublicAuditEventType } = require('./piiMask');

function toInitials(fullName) {
  if (!fullName || typeof fullName !== 'string') return 'P.';
  // Strip any family relationship suffixes like "(Father)" or "(Mother)" (P-03)
  const cleaned = fullName.replace(/\([^)]*\)/g, ' ').trim();
  const parts = cleaned
    .replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'P.';
  return parts.map((p) => `${p[0].toUpperCase()}.`).join(' ');
}

function toAgeBand(ageOrDob) {
  if (ageOrDob === null || ageOrDob === undefined || ageOrDob === '') return 'Unknown';
  let age = null;
  if (typeof ageOrDob === 'number' && Number.isFinite(ageOrDob)) {
    age = Math.floor(ageOrDob);
  } else {
    const parsed = new Date(ageOrDob);
    if (!Number.isNaN(parsed.getTime())) {
      const diffMs = Date.now() - parsed.getTime();
      age = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000));
    } else if (!Number.isNaN(Number(ageOrDob))) {
      age = Math.floor(Number(ageOrDob));
    }
  }
  if (age === null || age < 0 || age > 120) return 'Unknown';
  if (age <= 12) return '0-12';
  if (age <= 17) return '13-17';
  if (age <= 29) return '18-29';
  if (age <= 44) return '30-44';
  if (age <= 59) return '45-59';
  return '60+';
}

function maskActorLabel(actorRole, actorId) {
  const roleMap = {
    patient: 'Patient',
    doctor: 'Doctor',
    hospital_admin: 'Hospital Admin',
    super_admin: 'Super Admin',
    system: 'System'
  };
  const roleLabel = roleMap[actorRole] || 'System';
  if (roleLabel === 'System' || !actorId) return roleLabel;
  const suffix = String(actorId).slice(-2).padStart(2, '0');
  return `${roleLabel} ••${suffix}`;
}

function toAdminHospitalDto(hospital) {
  if (!hospital) return null;
  return {
    _id: hospital._id,
    id: hospital._id,
    name: hospital.name,
    code: hospital.code || `DEMO-HOSP-${String(hospital._id).slice(-4).toUpperCase()}`,
    licenseNumber: hospital.licenseNumber,
    type: hospital.type,
    address: hospital.address || null,
    district: hospital.address?.district || null,
    city: hospital.address?.city || null,
    phone: hospital.phone || null,
    email: hospital.email || null,
    website: hospital.website || null,
    operatingHours: hospital.operatingHours || null,
    departments: Array.isArray(hospital.departments) ? hospital.departments : [],
    bedCapacity: hospital.bedCapacity || null,
    approvalStatus: hospital.approvalStatus,
    accountStatus: hospital.accountStatus,
    updatedAt: hospital.updatedAt
  };
}

function toAdminAppointmentDto(appt) {
  if (!appt) return null;
  const patient =
    appt.patientProfileId && typeof appt.patientProfileId === 'object' ? appt.patientProfileId : null;
  const doctor = appt.doctorId && typeof appt.doctorId === 'object' ? appt.doctorId : null;
  const service = appt.serviceId && typeof appt.serviceId === 'object' ? appt.serviceId : null;

  const patientInitials = toInitials(patient?.fullName);
  const patientAgeBand = toAgeBand(patient?.age ?? patient?.dateOfBirth);

  return {
    _id: appt._id,
    id: appt._id,
    referenceNumber: appt.referenceNumber,
    token: appt.referenceNumber,
    patientInitials,
    patientAgeBand,
    patientLabel: `${patientInitials} (${patientAgeBand})`,
    hospitalId: appt.hospitalId,
    doctorId: doctor ? doctor._id : appt.doctorId,
    doctorName: doctor?.name || 'Doctor',
    doctorSpecialty: doctor?.specialty || service?.department || 'General',
    doctorDepartment: doctor?.department || doctor?.specialty || service?.department || 'General',
    serviceId: service ? service._id : appt.serviceId,
    serviceName: service?.name || 'OPD Consultation',
    slotId: appt.slotId,
    date: appt.date,
    startTime: appt.startTime,
    endTime: appt.endTime,
    type: appt.type,
    mode: appt.type === 'consultation_tele' ? 'tele' : 'in_person',
    consultationFee: appt.consultationFee,
    schemeApplied: appt.schemeApplied,
    status: appt.status,
    coveringForDoctorId: appt.coveringForDoctorId || null,
    requiresAdminCoordination: Boolean(appt.requiresAdminCoordination),
    coordinationReason: appt.coordinationReason || null,
    statusHistory: Array.isArray(appt.statusHistory) ? appt.statusHistory.slice(-10) : [],
    createdAt: appt.createdAt,
    updatedAt: appt.updatedAt
  };
}

function deriveDoctorStage(doc, summary) {
  if (doc?.verificationStatus === 'REJECTED') {
    return 'REJECTED';
  }
  if (summary?.registrationCheckedAt || doc.verificationStatus === 'VERIFIED') {
    return 'REGISTRATION_CHECKED';
  }
  if (summary?.employmentConfirmedAt || doc.reviewStage === 'PLATFORM_STAGE' || doc.verificationStatus === 'UNDER_REVIEW') {
    return 'EMPLOYMENT_CONFIRMED';
  }
  return 'AWAITING_EMPLOYMENT';
}

function toAdminDoctorDto(doc, actorRole = 'hospital_admin') {
  if (!doc) return null;
  const summary = computeTwoStageSummary(doc);
  const stage = deriveDoctorStage(doc, summary);
  const hospital = doc.hospitalId && typeof doc.hospitalId === 'object' ? doc.hospitalId : null;

  const base = {
    _id: doc._id,
    id: doc._id,
    userId: doc.userId,
    hospitalId: hospital ? hospital._id : doc.hospitalId,
    hospitalName: hospital?.name || null,
    name: doc.name,
    specialty: doc.specialty,
    subSpecialty: doc.subSpecialty || null,
    department: doc.department || doc.specialty,
    departments: Array.isArray(doc.departments) && doc.departments.length > 0 ? doc.departments : [doc.department || doc.specialty].filter(Boolean),
    designation: doc.designation || 'Consultant',
    opdRoom: doc.opdRoom || '',
    experienceYears: doc.experienceYears,
    consultationFee: doc.consultationFee,
    availableDays: doc.availableDays,
    consultModes: doc.consultModes,
    scheduleConfig: doc.scheduleConfig,
    isActive: doc.isActive !== false,
    isOnDuty: doc.isOnDuty !== false,
    stage,
    verificationStatus: doc.verificationStatus,
    reviewStage: doc.reviewStage,
    employmentConfirmedAt: summary.employmentConfirmedAt,
    registrationCheckedAt: summary.registrationCheckedAt,
    employmentStatusLabel: summary.employmentStatusLabel,
    registrationStatusLabel: summary.registrationStatusLabel,
    verificationBadgeText: summary.verificationBadgeText,
    verificationHistory: Array.isArray(doc.verificationHistory) ? doc.verificationHistory.slice(-10) : [],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };

  if (actorRole === 'super_admin') {
    base.qualifications = doc.qualifications;
    base.regNumber = doc.regNumber;
    base.councilName = doc.councilName;
    base.councilState = doc.councilState;
  }

  return base;
}

function toAdminLeaveRequestDto(reqDoc, liveStats = null) {
  if (!reqDoc) return null;
  const doc = reqDoc.doctorId && typeof reqDoc.doctorId === 'object' ? reqDoc.doctorId : null;
  const covering =
    reqDoc.coveringDoctorId && typeof reqDoc.coveringDoctorId === 'object' ? reqDoc.coveringDoctorId : null;

  const affectedBookingsCount = liveStats?.affectedBookingsCount ?? reqDoc.affectedAppointmentsCount ?? reqDoc.affectedBookingsCount ?? 0;
  const coveredCount = liveStats?.coveredCount ?? reqDoc.reassignedCount ?? 0;
  const pendingReassignmentCount = liveStats?.pendingReassignmentCount ?? reqDoc.unmatchedCount ?? 0;
  const inConsultationConflictCount = liveStats?.inConsultationConflictCount ?? 0;

  let daysCount = reqDoc.daysCount;
  if (!daysCount && reqDoc.startDate && reqDoc.endDate) {
    const startMs = Date.parse(`${reqDoc.startDate}T00:00:00Z`);
    const endMs = Date.parse(`${reqDoc.endDate}T00:00:00Z`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      daysCount = Math.round((endMs - startMs) / 86400000) + 1;
    } else {
      daysCount = 1;
    }
  }

  let coverageState = 'COVERED_NONE';
  if (reqDoc.status === 'DECLINED') {
    coverageState = 'DECLINED';
  } else if (reqDoc.status === 'SUBMITTED') {
    coverageState = affectedBookingsCount > 0 ? 'NEEDS_COVER' : 'COVERED_NONE';
  } else if (pendingReassignmentCount > 0) {
    coverageState = 'ACTION_REQUIRED';
  } else if (coveredCount > 0) {
    coverageState = 'ACTIVE_COVERAGE';
  }

  return {
    _id: reqDoc._id,
    id: reqDoc._id,
    hospitalId: reqDoc.hospitalId,
    doctorId: doc ? doc._id : reqDoc.doctorId,
    doctorName: doc?.name || null,
    doctorSpecialty: doc?.specialty || null,
    coveringDoctorId: covering ? covering._id : reqDoc.coveringDoctorId || null,
    coveringDoctorName: covering?.name || reqDoc.coveringDoctorName || null,
    coveringDoctorSpecialty: covering?.specialty || null,
    startDate: reqDoc.startDate,
    endDate: reqDoc.endDate,
    daysCount: daysCount || 1,
    startTime: reqDoc.startTime || null,
    endTime: reqDoc.endTime || null,
    leaveType: reqDoc.leaveType || 'Doctor Leave Request',
    reason: reqDoc.reason || null,
    status: reqDoc.status,
    recordedEventId: reqDoc.recordedEventId || null,
    adminDecisionReason: reqDoc.adminNotes || null,
    affectedBookingsCount,
    reassignedCount: coveredCount,
    unmatchedCount: pendingReassignmentCount,
    inConsultationConflictCount,
    coverageState,
    requestedAt: reqDoc.requestedAt || reqDoc.createdAt,
    reviewedAt: reqDoc.reviewedAt || null,
    createdAt: reqDoc.createdAt,
    updatedAt: reqDoc.updatedAt
  };
}

function toAdminReferralDto(refDoc) {
  if (!refDoc) return null;
  const patient =
    refDoc.patientProfileId && typeof refDoc.patientProfileId === 'object' ? refDoc.patientProfileId : null;
  const refHosp =
    refDoc.referringHospitalId && typeof refDoc.referringHospitalId === 'object' ? refDoc.referringHospitalId : null;
  const recHosp =
    refDoc.receivingHospitalId && typeof refDoc.receivingHospitalId === 'object' ? refDoc.receivingHospitalId : null;
  const refDocObj =
    refDoc.referringDoctorId && typeof refDoc.referringDoctorId === 'object' ? refDoc.referringDoctorId : null;

  const patientInitials = toInitials(patient?.fullName);
  const patientAgeBand = toAgeBand(patient?.age ?? patient?.dateOfBirth);

  return {
    _id: refDoc._id,
    id: refDoc._id,
    referralNumber: refDoc.referralNumber,
    patientInitials,
    patientAgeBand,
    patientLabel: `${patientInitials} (${patientAgeBand})`,
    referringHospitalId: refHosp
      ? { _id: refHosp._id, name: refHosp.name, city: refHosp.address?.city || null }
      : refDoc.referringHospitalId,
    receivingHospitalId: recHosp
      ? { _id: recHosp._id, name: recHosp.name, city: recHosp.address?.city || null }
      : refDoc.receivingHospitalId,
    referringDoctorName: refDocObj?.name || null,
    targetSpecialty: refDoc.targetSpecialty,
    priority: refDoc.priority,
    status: refDoc.status,
    responseDeadlineAt: refDoc.responseDeadlineAt || null,
    bedReserved: Boolean(refDoc.bedReserved),
    appointmentId: refDoc.appointmentId || null,
    createdAt: refDoc.createdAt,
    updatedAt: refDoc.updatedAt
  };
}

function sanitizeStateObject(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const BLOCKED_KEY_RE = /(phone|mobile|email|dob|gender|complaint|vitals|bp|spo2|diagnosis|clinicalSummary|notes)/i;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!BLOCKED_KEY_RE.test(k)) {
      out[k] = v;
    }
  }
  return out;
}

function formatAuditTimestampDisplay(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mmm = months[ist.getUTCMonth()];
  const yyyy = ist.getUTCFullYear();
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy}, ${hh}:${mm}`;
}

function toAdminAuditLogDto(entry) {
  if (!entry) return null;
  const ts = entry.timestamp || entry.createdAt;
  return {
    _id: entry._id,
    id: entry._id,
    eventType: formatPublicAuditEventType(entry.eventType),
    action: entry.action,
    status: entry.status === 'EXECUTED' ? 'ALLOWED' : entry.status || 'ALLOWED',
    actorRole: entry.actorRole || 'system',
    actorLabel: maskActorLabel(entry.actorRole, entry.actorId),
    hospitalId: entry.hospitalId || null,
    resourceType: entry.resourceType || null,
    resourceId: entry.resourceId || null,
    beforeState: sanitizeStateObject(entry.beforeState),
    afterState: sanitizeStateObject(entry.afterState),
    hash: entry.hash || null,
    prevHash: entry.prevHash || null,
    timestamp: ts,
    timestampDisplay: formatAuditTimestampDisplay(ts),
    createdAt: entry.createdAt
  };
}

module.exports = {
  toInitials,
  toAgeBand,
  maskActorLabel,
  deriveDoctorStage,
  toAdminHospitalDto,
  toAdminAppointmentDto,
  toAdminDoctorDto,
  toAdminLeaveRequestDto,
  toAdminReferralDto,
  toAdminAuditLogDto
};
