const Appointment = require('../models/Appointment');
const BedReport = require('../models/BedReport');
const Doctor = require('../models/Doctor');
const DoctorLeave = require('../models/DoctorLeave');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
const Referral = require('../models/Referral');
const Service = require('../models/Service');
const { parsePeriodParam } = require('./platformMetricsService');
const { bedService, formatReportTimestamp } = require('./bedService');
const { deriveDoctorStage } = require('../utils/adminDto');

async function computeHospitalReport(hospitalId, { period = '30d', department = 'All' } = {}) {
  const window = parsePeriodParam(period);
  const dept = department && department !== 'All' ? String(department).trim() : null;

  let doctorFilter = { hospitalId };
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
  for (const d of allDoctors) {
    const stage = deriveDoctorStage(d);
    if (stage === 'REGISTRATION_CHECKED') registrationChecked++;
    else if (stage === 'EMPLOYMENT_CONFIRMED') employmentConfirmedOnly++;
    else awaitingEmploymentConfirmation++;
  }
  const docStages = {
    total: allDoctors.length,
    checked: registrationChecked,
    employmentConfirmedOnly,
    awaitingEmploymentConfirmation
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
  computeHospitalReport
};
