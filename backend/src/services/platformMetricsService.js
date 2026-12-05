const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const Referral = require('../models/Referral');
const AuditLog = require('../models/AuditLog');
const OutboxEvent = require('../models/OutboxEvent');
const PlatformIncident = require('../models/PlatformIncident');
const SystemSetting = require('../models/SystemSetting');
const { getBedStaleThresholdMinutes } = require('../utils/operationalSettings');
const { getTodayIST, addDaysToDateStr } = require('../utils/dateTime');
const { formatPublicAuditEventType } = require('../utils/piiMask');

const VALID_PERIODS = {
  '7': 7,
  '7d': 7,
  '30': 30,
  '30d': 30,
  '90': 90,
  '90d': 90,
  '365': 365,
  '365d': 365,
  all: null
};

function parsePeriodParam(raw) {
  const key = String(raw || '30d').trim().toLowerCase();
  const days = Object.prototype.hasOwnProperty.call(VALID_PERIODS, key) ? VALID_PERIODS[key] : 30;
  const normalizedPeriod = days === null ? 'all' : `${days}d`;
  const to = new Date();
  const todayIST = getTodayIST(0);

  if (days === null) {
    return {
      period: 'all',
      days: null,
      from: null,
      to,
      fromDateStr: null,
      todayIST
    };
  }

  const from = new Date(to.getTime() - days * 86400 * 1000);
  const fromDateStr = addDaysToDateStr(todayIST, -days);
  return {
    period: normalizedPeriod,
    days,
    from,
    to,
    fromDateStr,
    todayIST
  };
}

async function getConfiguredStaleThresholdMinutes() {
  return getBedStaleThresholdMinutes();
}

async function computeHospitalMetrics(window) {
  const createdPeriodFilter = window.from ? { createdAt: { $gte: window.from, $lte: window.to } } : {};
  const approvedPeriodFilter = window.from
    ? {
        approvalStatus: 'APPROVED',
        $expr: {
          $and: [
            { $gte: [{ $ifNull: ['$approvedAt', '$createdAt'] }, window.from] },
            { $lte: [{ $ifNull: ['$approvedAt', '$createdAt'] }, window.to] }
          ]
        }
      }
    : { approvalStatus: 'APPROVED' };

  const [
    totalAll,
    approvedAll,
    pendingAll,
    rejectedAll,
    suspendedAll,
    activeApprovedAll,
    submittedInPeriod,
    approvedInPeriod,
    distributionAll,
    distributionPeriod
  ] = await Promise.all([
    Hospital.countDocuments({}),
    Hospital.countDocuments({ approvalStatus: 'APPROVED' }),
    Hospital.countDocuments({ approvalStatus: { $in: ['PENDING', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'] } }),
    Hospital.countDocuments({ approvalStatus: 'REJECTED' }),
    Hospital.countDocuments({ accountStatus: 'SUSPENDED' }),
    Hospital.countDocuments({ approvalStatus: 'APPROVED', accountStatus: 'ACTIVE' }),
    Hospital.countDocuments(createdPeriodFilter),
    Hospital.countDocuments(approvedPeriodFilter),
    Hospital.aggregate([{ $group: { _id: '$type', count: { $sum: 1 } } }]),
    Hospital.aggregate([{ $match: createdPeriodFilter }, { $group: { _id: '$type', count: { $sum: 1 } } }])
  ]);

  return {
    allTime: {
      total: totalAll,
      approved: approvedAll,
      activeApproved: activeApprovedAll,
      pending: pendingAll,
      rejected: rejectedAll,
      suspended: suspendedAll,
      distribution: distributionAll
    },
    inPeriod: {
      submitted: submittedInPeriod,
      approved: approvedInPeriod,
      distribution: distributionPeriod
    }
  };
}

async function computeUserMetrics(window) {
  const periodFilter = window.from ? { createdAt: { $gte: window.from, $lte: window.to } } : {};

  const [
    totalAll,
    patientsAll,
    doctorsAll,
    adminsAll,
    superAdminsAll,
    activeAll,
    suspendedAll,
    newTotal,
    newPatients,
    newDoctors,
    newAdmins
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ role: 'patient' }),
    User.countDocuments({ role: 'doctor' }),
    User.countDocuments({ role: 'hospital_admin' }),
    User.countDocuments({ role: 'super_admin' }),
    User.countDocuments({ accountStatus: 'ACTIVE', isActive: true }),
    User.countDocuments({ $or: [{ accountStatus: 'SUSPENDED' }, { isActive: false }] }),
    User.countDocuments(periodFilter),
    User.countDocuments({ ...periodFilter, role: 'patient' }),
    User.countDocuments({ ...periodFilter, role: 'doctor' }),
    User.countDocuments({ ...periodFilter, role: 'hospital_admin' })
  ]);

  return {
    allTime: {
      total: totalAll,
      patients: patientsAll,
      doctors: doctorsAll,
      hospitalAdmins: adminsAll,
      superAdmins: superAdminsAll,
      active: activeAll,
      suspended: suspendedAll
    },
    inPeriod: {
      total: newTotal,
      patients: newPatients,
      doctors: newDoctors,
      hospitalAdmins: newAdmins
    }
  };
}

async function computePractitionerStageMetrics(window) {
  const periodFilter = window.from ? { createdAt: { $gte: window.from, $lte: window.to } } : {};

  const [
    totalDoctors,
    registrationCheckedAll,
    awaitingRegCheckAll,
    rejectedAll,
    newDoctorsInPeriod,
    checkedInPeriod
  ] = await Promise.all([
    Doctor.countDocuments({}),
    Doctor.countDocuments({
      $or: [{ verificationStatus: 'VERIFIED' }, { registrationCheckedAt: { $ne: null } }]
    }),
    Doctor.countDocuments({
      verificationStatus: { $ne: 'VERIFIED' },
      registrationCheckedAt: null,
      $or: [
        { reviewStage: 'PLATFORM_STAGE' },
        { verificationStatus: 'UNDER_REVIEW' },
        { employmentConfirmedAt: { $ne: null } }
      ]
    }),
    Doctor.countDocuments({ verificationStatus: 'REJECTED' }),
    Doctor.countDocuments(periodFilter),
    window.from
      ? Doctor.countDocuments({
          $or: [{ verificationStatus: 'VERIFIED' }, { registrationCheckedAt: { $ne: null } }],
          $expr: {
            $and: [
              { $gte: [{ $ifNull: ['$registrationCheckedAt', { $ifNull: ['$verifiedAt', '$updatedAt'] }] }, window.from] },
              { $lte: [{ $ifNull: ['$registrationCheckedAt', { $ifNull: ['$verifiedAt', '$updatedAt'] }] }, window.to] }
            ]
          }
        })
      : Doctor.countDocuments({
          $or: [{ verificationStatus: 'VERIFIED' }, { registrationCheckedAt: { $ne: null } }]
        })
  ]);

  // Ensure the 4 buckets strictly partition totalDoctors (excluding REJECTED from awaitingEmployment)
  const awaitingEmploymentAll = Math.max(0, totalDoctors - registrationCheckedAll - awaitingRegCheckAll - rejectedAll);

  return {
    allTime: {
      total: totalDoctors,
      registrationChecked: registrationCheckedAll,
      awaitingRegistrationCheck: awaitingRegCheckAll,
      awaitingEmploymentConfirmation: awaitingEmploymentAll,
      rejected: rejectedAll
    },
    inPeriod: {
      newPractitioners: newDoctorsInPeriod,
      registrationChecked: checkedInPeriod
    }
  };
}

async function computeAppointmentMetrics(window) {
  // Past appointments are scoped strictly by slot date <= todayIST and resolved past outcomes (COMPLETED / CANCELLED)
  const pastBaseFilter = {
    date: window.fromDateStr
      ? { $gte: window.fromDateStr, $lte: window.todayIST }
      : { $lte: window.todayIST },
    status: { $in: ['COMPLETED', 'CANCELLED'] }
  };

  const allTimePastFilter = {
    date: { $lte: window.todayIST },
    status: { $in: ['COMPLETED', 'CANCELLED'] }
  };

  const [
    allTotalBookings,
    todayActiveBookings,
    upcomingConfirmedAll,
    allPastCompleted,
    allPastCancelled,
    allPastInPerson,
    allPastTele,
    periodPastCompleted,
    periodPastCancelled,
    periodPastInPerson,
    periodPastTele
  ] = await Promise.all([
    Appointment.countDocuments({}),
    Appointment.countDocuments({ date: window.todayIST, status: { $ne: 'CANCELLED' } }),
    Appointment.countDocuments({ status: { $in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'] } }),
    Appointment.countDocuments({ ...allTimePastFilter, status: 'COMPLETED' }),
    Appointment.countDocuments({ ...allTimePastFilter, status: 'CANCELLED' }),
    Appointment.countDocuments({ ...allTimePastFilter, type: 'consultation_in_person' }),
    Appointment.countDocuments({ ...allTimePastFilter, type: 'consultation_tele' }),
    Appointment.countDocuments({ ...pastBaseFilter, status: 'COMPLETED' }),
    Appointment.countDocuments({ ...pastBaseFilter, status: 'CANCELLED' }),
    Appointment.countDocuments({ ...pastBaseFilter, type: 'consultation_in_person' }),
    Appointment.countDocuments({ ...pastBaseFilter, type: 'consultation_tele' })
  ]);

  const allPastTotal = allPastCompleted + allPastCancelled;
  const allCancelRate =
    allPastTotal > 0 ? Number(((allPastCancelled / allPastTotal) * 100).toFixed(1)) : 0;

  const periodPastTotal = periodPastCompleted + periodPastCancelled;
  const periodCancelRate =
    periodPastTotal > 0 ? Number(((periodPastCancelled / periodPastTotal) * 100).toFixed(1)) : 0;

  return {
    cancellationRateDefinition: 'cancelled / (completed + cancelled)',
    allTime: {
      totalAllStatuses: allTotalBookings,
      todayActive: todayActiveBookings,
      upcomingConfirmed: upcomingConfirmedAll,
      pastTotal: allPastTotal,
      completed: allPastCompleted,
      cancelled: allPastCancelled,
      cancellationRatePercent: allCancelRate,
      inPerson: allPastInPerson,
      teleconsult: allPastTele
    },
    inPeriod: {
      pastTotal: periodPastTotal,
      completed: periodPastCompleted,
      cancelled: periodPastCancelled,
      cancellationRatePercent: periodCancelRate,
      inPerson: periodPastInPerson,
      teleconsult: periodPastTele
    }
  };
}

async function computeReferralMetrics(window) {
  const acceptedOrLaterStatuses = ['ACCEPTED', 'PATIENT_NOTIFIED', 'ARRIVED', 'COMPLETED'];
  const openStatuses = ['SENT', 'RECEIVED', 'UNDER_REVIEW', 'ACCEPTED', 'PATIENT_NOTIFIED', 'ARRIVED'];

  const periodExprFilter = window.from
    ? {
        $expr: {
          $and: [
            { $gte: [{ $ifNull: ['$journeyMetrics.sentAt', '$createdAt'] }, window.from] },
            { $lte: [{ $ifNull: ['$journeyMetrics.sentAt', '$createdAt'] }, window.to] }
          ]
        }
      }
    : {};

  const [
    allDispatched,
    allAcceptedOrLater,
    allCompleted,
    allOpen,
    periodDispatched,
    periodAcceptedOrLater,
    periodCompleted,
    periodRejectedOrExpired
  ] = await Promise.all([
    Referral.countDocuments({}),
    Referral.countDocuments({ status: { $in: acceptedOrLaterStatuses } }),
    Referral.countDocuments({ status: 'COMPLETED' }),
    Referral.countDocuments({ status: { $in: openStatuses } }),
    Referral.countDocuments(periodExprFilter),
    Referral.countDocuments({ ...periodExprFilter, status: { $in: acceptedOrLaterStatuses } }),
    Referral.countDocuments({ ...periodExprFilter, status: 'COMPLETED' }),
    Referral.countDocuments({ ...periodExprFilter, status: { $in: ['REJECTED', 'EXPIRED', 'WITHDRAWN'] } })
  ]);

  return {
    allTime: {
      dispatched: allDispatched,
      acceptedOrLater: allAcceptedOrLater,
      completed: allCompleted,
      open: allOpen
    },
    inPeriod: {
      dispatched: periodDispatched,
      acceptedOrLater: periodAcceptedOrLater,
      completed: periodCompleted,
      closedNonCompleted: periodRejectedOrExpired
    }
  };
}

async function computeBedCapacityMetrics() {
  const thresholdMinutes = await getConfiguredStaleThresholdMinutes();
  const activeApprovedHospitals = await Hospital.find({
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE'
  })
    .select('name bedCapacity updatedAt')
    .lean();

  let totalGenBeds = 0;
  let availGenBeds = 0;
  let totalIcuBeds = 0;
  let availIcuBeds = 0;
  let staleHospitalsCount = 0;
  const nowMs = Date.now();
  const staleHospitals = [];

  for (const h of activeApprovedHospitals) {
    totalGenBeds += h.bedCapacity?.general?.total || 0;
    availGenBeds += h.bedCapacity?.general?.available || 0;
    totalIcuBeds += h.bedCapacity?.icu?.total || 0;
    availIcuBeds += h.bedCapacity?.icu?.available || 0;

    const genTs = h.bedCapacity?.general?.lastUpdated || h.updatedAt;
    const icuTs = h.bedCapacity?.icu?.lastUpdated || h.updatedAt;
    const genAgeMin = genTs ? Math.max(0, Math.floor((nowMs - new Date(genTs).getTime()) / 60000)) : 0;
    const icuAgeMin = icuTs ? Math.max(0, Math.floor((nowMs - new Date(icuTs).getTime()) / 60000)) : 0;
    const maxAgeMin = Math.max(genAgeMin, icuAgeMin);
    if (maxAgeMin > thresholdMinutes) {
      staleHospitalsCount++;
      staleHospitals.push({ hospitalId: h._id, name: h.name, minutesAgo: maxAgeMin });
    }
  }

  return {
    activeApprovedHospitalsCount: activeApprovedHospitals.length,
    totalGenBeds,
    availGenBeds,
    totalIcuBeds,
    availIcuBeds,
    staleThresholdMinutes: thresholdMinutes,
    staleHospitalsCount,
    staleHospitals
  };
}

class PlatformMetricsService {
  async getPlatformReport(rawPeriod = '30d') {
    const window = parsePeriodParam(rawPeriod);
    const [hospitals, users, practitioners, appointments, referrals, beds] = await Promise.all([
      computeHospitalMetrics(window),
      computeUserMetrics(window),
      computePractitionerStageMetrics(window),
      computeAppointmentMetrics(window),
      computeReferralMetrics(window),
      computeBedCapacityMetrics()
    ]);

    return {
      period: window.period,
      from: window.from ? window.from.toISOString() : null,
      to: window.to.toISOString(),
      generatedAt: new Date().toISOString(),
      hospitals,
      users,
      practitioners,
      appointments,
      referrals,
      beds
    };
  }

  async getDashboardOverview() {
    const [report, pendingHospitalList, openIncidents, recentActivity, pendingOutboxCount] = await Promise.all([
      this.getPlatformReport('30d'),
      Hospital.find({
        approvalStatus: { $in: ['PENDING', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'] }
      })
        .select('name licenseNumber address approvalStatus createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      PlatformIncident.find({ status: { $in: ['OPEN', 'INVESTIGATING'] } })
        .sort({ severity: 1, firstDetectedAt: -1 })
        .limit(5)
        .lean(),
      AuditLog.find({})
        .sort({ timestamp: -1 })
        .limit(10)
        .populate('hospitalId', 'name')
        .select('eventType action actorId actorRole hospitalId resourceType resourceId status timestamp')
        .lean(),
      OutboxEvent.countDocuments({ status: 'PENDING' })
    ]);

    const dbConnected = mongoose.connection.readyState === 1;
    let dbPingMs = null;
    if (dbConnected && mongoose.connection.db?.admin) {
      const start = Date.now();
      await mongoose.connection.db.admin().ping().catch(() => {});
      dbPingMs = Date.now() - start;
    }

    return {
      metrics: {
        totalHospitals: report.hospitals.allTime.total,
        approvedHospitals: report.hospitals.allTime.approved,
        activeApprovedHospitals: report.hospitals.allTime.activeApproved,
        pendingApprovals: report.hospitals.allTime.pending,
        rejectedApplications: report.hospitals.allTime.rejected,
        suspendedHospitals: report.hospitals.allTime.suspended,
        totalUsers: report.users.allTime.total,
        totalPatients: report.users.allTime.patients,
        totalDoctors: report.users.allTime.doctors,
        totalHospitalAdmins: report.users.allTime.hospitalAdmins,
        totalSuperAdmins: report.users.allTime.superAdmins,
        activeUsers: report.users.allTime.active,
        suspendedUsers: report.users.allTime.suspended,
        activeDoctors: report.practitioners.allTime.total,
        registrationCheckedDoctors: report.practitioners.allTime.registrationChecked,
        awaitingRegistrationCheckDoctors: report.practitioners.allTime.awaitingRegistrationCheck,
        awaitingEmploymentConfirmationDoctors: report.practitioners.allTime.awaitingEmploymentConfirmation,
        totalAppointments: report.appointments.allTime.totalAllStatuses,
        todayAppointments: report.appointments.allTime.todayActive,
        confirmedAppointments: report.appointments.allTime.upcomingConfirmed,
        completedAppointments: report.appointments.allTime.completed,
        cancelledAppointments: report.appointments.allTime.cancelled,
        openReferrals: report.referrals.allTime.open,
        totalGenBeds: report.beds.totalGenBeds,
        availGenBeds: report.beds.availGenBeds,
        totalIcuBeds: report.beds.totalIcuBeds,
        availIcuBeds: report.beds.availIcuBeds,
        staleHospitalsCount: report.beds.staleHospitalsCount,
        staleThresholdMinutes: report.beds.staleThresholdMinutes
      },
      componentStatus: {
        api: 'OPERATIONAL',
        database: dbConnected ? 'OPERATIONAL' : 'UNAVAILABLE',
        dbPingMs,
        outboxWorker: 'OPERATIONAL',
        pendingOutboxCount
      },
      recentActivity: (recentActivity || []).map((entry) => ({
        ...entry,
        eventType: formatPublicAuditEventType(entry.eventType)
      })),
      pendingActions: {
        hospitals: pendingHospitalList,
        incidents: openIncidents
      }
    };
  }
}

module.exports = new PlatformMetricsService();
module.exports.parsePeriodParam = parsePeriodParam;
