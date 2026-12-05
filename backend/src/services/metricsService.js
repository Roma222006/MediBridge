const Appointment = require('../models/Appointment');
const BedReport = require('../models/BedReport');
const Doctor = require('../models/Doctor');
const DoctorLeave = require('../models/DoctorLeave');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
const AuditLog = require('../models/AuditLog');
const Referral = require('../models/Referral');
const Service = require('../models/Service');
const Slot = require('../models/Slot');
const { parsePeriodParam } = require('./platformMetricsService');
const { bedService, formatReportTimestamp } = require('./bedService');
const departmentService = require('./departmentService');
const { deriveDoctorStage, toAdminAuditLogDto } = require('../utils/adminDto');
const { computeTwoStageSummary } = require('../utils/doctorVerification');
const { getTodayIST, getDateDayOfWeek } = require('../utils/dateTime');
const {
  DOCTOR_VERIFICATION_STATUS,
  DOCTOR_STAGE,
  APPOINTMENT_STATUS,
  LEAVE_REQUEST_STATUS,
  LEAVE_STATUS,
  REFERRAL_STATUS
} = require('../constants/statuses');

function buildHospitalDoctorQuery(hospitalId, stageFilter = 'ALL') {
  const base = hospitalId ? { hospitalId } : {};
  const st = String(stageFilter || 'ALL').trim().toUpperCase();

  if (st === 'INACTIVE') {
    return { ...base, isActive: false };
  }

  const activeBase = { ...base, isActive: true };
  if (st === 'ALL' || !st) {
    return activeBase;
  }
  if (st === DOCTOR_STAGE.REGISTRATION_CHECKED || st === 'VERIFIED') {
    return {
      ...activeBase,
      $or: [
        { verificationStatus: DOCTOR_VERIFICATION_STATUS.VERIFIED },
        { registrationCheckedAt: { $ne: null } }
      ]
    };
  }
  if (st === DOCTOR_STAGE.REJECTED) {
    return { ...activeBase, verificationStatus: DOCTOR_VERIFICATION_STATUS.REJECTED };
  }
  if (st === DOCTOR_STAGE.EMPLOYMENT_CONFIRMED || st === 'PLATFORM_STAGE') {
    return {
      ...activeBase,
      verificationStatus: { $nin: [DOCTOR_VERIFICATION_STATUS.VERIFIED, DOCTOR_VERIFICATION_STATUS.REJECTED] },
      registrationCheckedAt: null,
      $or: [
        { employmentConfirmedAt: { $ne: null } },
        { reviewStage: 'PLATFORM_STAGE' },
        { verificationStatus: DOCTOR_VERIFICATION_STATUS.UNDER_REVIEW }
      ]
    };
  }
  if (st === DOCTOR_STAGE.AWAITING_EMPLOYMENT || st === 'HOSPITAL_STAGE') {
    return {
      ...activeBase,
      verificationStatus: {
        $nin: [
          DOCTOR_VERIFICATION_STATUS.VERIFIED,
          DOCTOR_VERIFICATION_STATUS.REJECTED,
          DOCTOR_VERIFICATION_STATUS.UNDER_REVIEW
        ]
      },
      registrationCheckedAt: null,
      employmentConfirmedAt: null,
      reviewStage: { $ne: 'PLATFORM_STAGE' }
    };
  }
  if (st === 'PENDING') {
    return {
      ...activeBase,
      verificationStatus: { $nin: [DOCTOR_VERIFICATION_STATUS.VERIFIED, DOCTOR_VERIFICATION_STATUS.REJECTED] },
      registrationCheckedAt: null
    };
  }
  return activeBase;
}

async function computeHospitalDashboardMetrics(
  hospitalId,
  { todayMatchOverride = null, hospitalDoc = null } = {}
) {
  const todayIST = getTodayIST(0);
  const todayUTC = new Date().toISOString().split('T')[0];
  const todayMatch =
    todayMatchOverride ||
    (process.env.NODE_ENV === 'test' && todayIST !== todayUTC
      ? { $in: [todayIST, todayUTC] }
      : todayIST);
  const todayDow = getDateDayOfWeek(todayIST);

  const [
    bedsSummary,
    slotsToday,
    pendingReferrals,
    activeLeavesDocs,
    recentAudit,
    allHospitalDoctors,
    todayAppointments,
    apptStatusRows,
    pendingLeaveRequests,
    reassignmentPendingCount,
    suspendedHospitalAlertsCount
  ] = await Promise.all([
    bedService.getLatestBedSummary(hospitalId),
    Slot.find({ hospitalId, date: todayMatch }).select('doctorId status').lean(),
    Referral.countDocuments({
      receivingHospitalId: hospitalId,
      status: { $in: [REFERRAL_STATUS.SENT, REFERRAL_STATUS.RECEIVED, REFERRAL_STATUS.UNDER_REVIEW] }
    }),
    DoctorLeave.find({
      hospitalId,
      startDate: { $lte: todayIST },
      endDate: { $gte: todayIST },
      status: LEAVE_STATUS.ACTIVE
    })
      .select('doctorId')
      .lean(),
    AuditLog.find({ hospitalId }).sort({ timestamp: -1, _id: -1 }).limit(20).lean(),
    Doctor.find({ hospitalId })
      .select(
        'name specialty department departments opdRoom verificationStatus reviewStage employmentConfirmedAt registrationCheckedAt verifiedAt isActive isOnDuty availableDays'
      )
      .lean(),
    Appointment.countDocuments({
      hospitalId,
      date: todayMatch,
      status: { $ne: APPOINTMENT_STATUS.CANCELLED }
    }),
    Appointment.aggregate([{ $match: { hospitalId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    DoctorLeaveRequest.countDocuments({ hospitalId, status: LEAVE_REQUEST_STATUS.SUBMITTED }),
    Appointment.countDocuments({ hospitalId, status: APPOINTMENT_STATUS.REASSIGNMENT_PENDING }),
    Appointment.countDocuments({
      hospitalId,
      requiresAdminCoordination: true,
      coordinationReason: 'HOSPITAL_SUSPENDED'
    })
  ]);

  const deptSummaryResult = await departmentService.getHospitalDepartmentsSummary(hospitalId, {
    hospitalDoc,
    doctorsList: allHospitalDoctors
  });

  const activeDoctors = allHospitalDoctors.filter((d) => d.isActive !== false);
  const inactiveDoctors = allHospitalDoctors.length - activeDoctors.length;

  let registrationCheckedDoctors = 0;
  let employmentConfirmedDoctors = 0;
  let awaitingEmploymentDoctors = 0;
  let rejectedDoctors = 0;

  const leaveDocIds = new Set(activeLeavesDocs.map((l) => String(l.doctorId)));
  const docsWithOpenSlotToday = new Set(
    slotsToday.filter((s) => s.status === 'AVAILABLE' && s.doctorId).map((s) => String(s.doctorId))
  );

  let doctorsCurrentlyAvailableToday = 0;

  for (const d of activeDoctors) {
    const st = deriveDoctorStage(d, computeTwoStageSummary(d));
    if (st === DOCTOR_STAGE.REGISTRATION_CHECKED) registrationCheckedDoctors += 1;
    else if (st === DOCTOR_STAGE.EMPLOYMENT_CONFIRMED) employmentConfirmedDoctors += 1;
    else if (st === DOCTOR_STAGE.REJECTED) rejectedDoctors += 1;
    else awaitingEmploymentDoctors += 1;

    const isBookable =
      d.verificationStatus === DOCTOR_VERIFICATION_STATUS.VERIFIED ||
      d.verificationStatus === DOCTOR_VERIFICATION_STATUS.DEMO_NOT_VERIFIED;
    const isOnDuty = d.isOnDuty !== false;
    const notOnLeaveToday = !leaveDocIds.has(String(d._id));
    const availDays = Array.isArray(d.availableDays) && d.availableDays.length ? d.availableDays : [1, 2, 3, 4, 5, 6];
    const hasScheduleToday =
      docsWithOpenSlotToday.has(String(d._id)) || (todayDow !== null && availDays.includes(todayDow));

    if (isBookable && isOnDuty && notOnLeaveToday && hasScheduleToday) {
      doctorsCurrentlyAvailableToday += 1;
    }
  }

  const appointmentsByStatus = {};
  let totalAppointments = 0;
  for (const row of apptStatusRows) {
    appointmentsByStatus[row._id] = row.count;
    totalAppointments += row.count;
  }

  const totalSlotsToday = slotsToday.length;
  const availableSlotsToday = slotsToday.filter((s) => s.status === 'AVAILABLE').length;
  const bookedSlotsToday = slotsToday.filter((s) => s.status === 'BOOKED').length;

  return {
    bedsSummary,
    slots: {
      total: totalSlotsToday,
      available: availableSlotsToday,
      booked: bookedSlotsToday
    },
    metrics: {
      totalDoctors: activeDoctors.length,
      inactiveDoctors,
      rejectedDoctors,
      verifiedDoctors: registrationCheckedDoctors,
      pendingDoctorVerifications: awaitingEmploymentDoctors,
      pendingVerificationTotal: awaitingEmploymentDoctors + employmentConfirmedDoctors,
      doctorsCurrentlyAvailableToday,
      doctorStages: {
        registrationChecked: registrationCheckedDoctors,
        employmentConfirmed: employmentConfirmedDoctors,
        awaitingEmployment: awaitingEmploymentDoctors
      },
      activeDepartmentsCount: deptSummaryResult.summary.activeDepartmentsCount,
      departmentAssociatedDoctors: deptSummaryResult.summary.departmentAssociatedDoctors,
      todayAppointments,
      totalAppointments,
      appointmentsByStatus,
      pendingRequests: pendingLeaveRequests + pendingReferrals,
      pendingLeaveRequests,
      pendingReferrals,
      activeLeaves: leaveDocIds.size,
      reassignmentPendingCount,
      suspendedHospitalAlertsCount
    },
    pendingReferrals,
    activeLeaves: leaveDocIds.size,
    recentAudit: recentAudit.map(toAdminAuditLogDto)
  };
}

async function computeHospitalReport(hospitalId, { period = '30d', department = 'All' } = {}) {
  const window = parsePeriodParam(period);
  const dept = department && department !== 'All' ? String(department).trim() : null;

  let doctorFilter = { hospitalId, isActive: true };
  let serviceFilter = { hospitalId };
  if (dept) {
    const deptRegex = new RegExp(`^${dept.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    doctorFilter.$or = [{ specialty: deptRegex }, { department: deptRegex }];
    serviceFilter.specialty = deptRegex;
  }

  const [matchingDoctors, matchingServices] = dept
    ? await Promise.all([
        Doctor.find(doctorFilter).select('_id').lean(),
        Service.find(serviceFilter).select('_id').lean()
      ])
    : [null, null];

  const apptDeptClause = dept
    ? {
        $or: [
          { doctorId: { $in: matchingDoctors.map((d) => d._id) } },
          { serviceId: { $in: matchingServices.map((s) => s._id) } }
        ]
      }
    : {};

  // Match platformMetricsService exact past appointment period definition so sums equal Super-Admin totals
  const pastApptFilter = {
    hospitalId,
    ...apptDeptClause,
    date: window.fromDateStr ? { $gte: window.fromDateStr, $lte: window.todayIST } : { $lte: window.todayIST },
    status: { $in: ['COMPLETED', 'CANCELLED'] }
  };

  const allApptWindowFilter = {
    hospitalId,
    ...apptDeptClause,
    ...(window.fromDateStr ? { date: { $gte: window.fromDateStr, $lte: window.todayIST } } : {})
  };

  const leavePeriodFilter = window.from
    ? { hospitalId, createdAt: { $gte: window.from, $lte: window.to } }
    : { hospitalId };

  const referralPeriodFilter = window.from
    ? {
        receivingHospitalId: hospitalId,
        ...(dept ? { targetSpecialty: new RegExp(`^${dept.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } : {}),
        $expr: {
          $and: [
            { $gte: [{ $ifNull: ['$journeyMetrics.sentAt', '$createdAt'] }, window.from] },
            { $lte: [{ $ifNull: ['$journeyMetrics.sentAt', '$createdAt'] }, window.to] }
          ]
        }
      }
    : {
        receivingHospitalId: hospitalId,
        ...(dept ? { targetSpecialty: new RegExp(`^${dept.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } : {})
      };

  const [
    totalAllStatuses,
    todayActive,
    upcomingConfirmed,
    pastCompleted,
    pastCancelled,
    pastInPerson,
    pastTeleconsult,
    movedToCoverCount,
    rescheduledCount,
    bedSummary,
    last5BedReports,
    allDoctors,
    leavesHandled,
    pendingLeaveRequests,
    referralsInPeriod
  ] = await Promise.all([
    Appointment.countDocuments(allApptWindowFilter),
    Appointment.countDocuments({ hospitalId, ...apptDeptClause, date: window.todayIST, status: { $ne: 'CANCELLED' } }),
    Appointment.countDocuments({
      hospitalId,
      ...apptDeptClause,
      status: { $in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] }
    }),
    Appointment.countDocuments({ ...pastApptFilter, status: 'COMPLETED' }),
    Appointment.countDocuments({ ...pastApptFilter, status: 'CANCELLED' }),
    Appointment.countDocuments({ ...pastApptFilter, type: 'consultation_in_person' }),
    Appointment.countDocuments({ ...pastApptFilter, type: 'consultation_tele' }),
    Appointment.countDocuments({
      hospitalId,
      ...apptDeptClause,
      ...(window.fromDateStr ? { date: { $gte: window.fromDateStr, $lte: window.todayIST } } : {}),
      'reassignmentDetails.resolutionChoice': 'AUTO_COVER_MOVED'
    }),
    Appointment.countDocuments({
      hospitalId,
      ...apptDeptClause,
      ...(window.fromDateStr ? { date: { $gte: window.fromDateStr, $lte: window.todayIST } } : {}),
      rescheduledFromSlotId: { $ne: null }
    }),
    bedService.getLatestBedSummary(hospitalId),
    BedReport.find({ hospitalId }).sort({ reportedAt: -1 }).limit(5).lean(),
    Doctor.find(doctorFilter).select('verificationStatus reviewStage employmentConfirmedAt verifiedAt verificationBadgeText').lean(),
    DoctorLeave.countDocuments(leavePeriodFilter),
    DoctorLeaveRequest.countDocuments({ hospitalId, status: 'SUBMITTED' }),
    Referral.find(referralPeriodFilter).select('status journeyMetrics createdAt').lean()
  ]);

  const pastTotal = pastCompleted + pastCancelled;
  const cancellationRatePercent =
    pastTotal > 0 ? Number(((pastCancelled / pastTotal) * 100).toFixed(1)) : 0;

  let registrationChecked = 0;
  let employmentConfirmedOnly = 0;
  let awaitingEmploymentConfirmation = 0;
  let rejected = 0;
  for (const d of allDoctors) {
    const stage = deriveDoctorStage(d);
    if (stage === 'REGISTRATION_CHECKED') registrationChecked++;
    else if (stage === 'EMPLOYMENT_CONFIRMED') employmentConfirmedOnly++;
    else if (stage === 'REJECTED') rejected++;
    else awaitingEmploymentConfirmation++;
  }
  const docStages = {
    total: allDoctors.length,
    checked: registrationChecked,
    employmentConfirmedOnly,
    awaitingEmploymentConfirmation,
    rejected
  };

  const referralCounts = {
    dispatched: referralsInPeriod.length,
    sent: 0,
    received: 0,
    underReview: 0,
    acceptedOrLater: 0,
    arrived: 0,
    completed: 0,
    rejected: 0,
    expired: 0,
    withdrawn: 0
  };
  let acceptLatencySumMs = 0;
  let acceptLatencyCount = 0;

  for (const r of referralsInPeriod) {
    const st = r.status;
    if (st === 'SENT') referralCounts.sent++;
    else if (st === 'RECEIVED') referralCounts.received++;
    else if (st === 'UNDER_REVIEW') referralCounts.underReview++;
    else if (st === 'ACCEPTED' || st === 'PATIENT_NOTIFIED') referralCounts.acceptedOrLater++;
    else if (st === 'ARRIVED') {
      referralCounts.acceptedOrLater++;
      referralCounts.arrived++;
    } else if (st === 'COMPLETED') {
      referralCounts.acceptedOrLater++;
      referralCounts.completed++;
    } else if (st === 'REJECTED') referralCounts.rejected++;
    else if (st === 'EXPIRED') referralCounts.expired++;
    else if (st === 'WITHDRAWN') referralCounts.withdrawn++;

    const sentTs = r.journeyMetrics?.sentAt || r.createdAt;
    const accTs = r.journeyMetrics?.acceptedAt;
    if (sentTs && accTs) {
      const diffMs = new Date(accTs).getTime() - new Date(sentTs).getTime();
      if (diffMs >= 0) {
        acceptLatencySumMs += diffMs;
        acceptLatencyCount++;
      }
    }
  }

  const avgSentToAcceptMinutes =
    acceptLatencyCount > 0 ? Math.round(acceptLatencySumMs / acceptLatencyCount / 60000) : null;

  const genTotal = bedSummary?.general?.total || 0;
  const genOccupied = bedSummary?.general?.occupied ?? Math.max(0, genTotal - (bedSummary?.general?.available || 0));
  const icuTotal = bedSummary?.icu?.total || 0;
  const icuOccupied = bedSummary?.icu?.occupied ?? Math.max(0, icuTotal - (bedSummary?.icu?.available || 0));

  const serverTime = new Date().toISOString();

  return {
    period: window.period,
    department: dept || 'All',
    periodRange: {
      from: window.fromDateStr,
      to: window.todayIST
    },
    serverTime,
    serverTimeDisplay: formatReportTimestamp(serverTime),
    appointments: {
      totalAllStatuses,
      todayActive,
      upcomingConfirmed,
      pastTotal,
      completed: pastCompleted,
      cancelled: pastCancelled,
      inPerson: pastInPerson,
      teleconsult: pastTeleconsult,
      cancellationRatePercent,
      movedToCoverCount,
      rescheduledCount
    },
    beds: {
      general: {
        ...(bedSummary?.general || { total: 0, available: 0 }),
        occupied: genOccupied,
        occupancyPct: genTotal > 0 ? Number(((genOccupied / genTotal) * 100).toFixed(1)) : 0
      },
      icu: {
        ...(bedSummary?.icu || { total: 0, available: 0 }),
        occupied: icuOccupied,
        occupancyPct: icuTotal > 0 ? Number(((icuOccupied / icuTotal) * 100).toFixed(1)) : 0
      },
      reportedAt: bedSummary?.reportedAt || null,
      ageDisplay: bedSummary?.ageDisplay || null,
      last5Reports: last5BedReports.map((br) => ({
        _id: br._id,
        general: br.general,
        icu: br.icu,
        reportedAt: br.reportedAt,
        reportedAtDisplay: formatReportTimestamp(br.reportedAt),
        reportedByRole: br.reportedByRole || 'hospital_admin'
      }))
    },
    doctors: {
      total: docStages.total,
      registrationChecked: docStages.checked,
      employmentConfirmedOnly: docStages.employmentConfirmedOnly,
      awaitingEmploymentConfirmation: docStages.awaitingEmploymentConfirmation,
      leavesHandled,
      pendingLeaveRequests
    },
    referrals: {
      ...referralCounts,
      avgSentToAcceptMinutes
    }
  };
}

module.exports = {
  buildHospitalDoctorQuery,
  computeHospitalDashboardMetrics,
  computeHospitalReport
};
