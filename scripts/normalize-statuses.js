const path = require('path');

const BACKEND_DIR = path.resolve(__dirname, '../backend');
if (require.main === module && !process.env.MONGODB_URI && !process.env.DEMO_MODE) {
  const dotenvPath = require.resolve('dotenv', { paths: [BACKEND_DIR, __dirname] });
  require(dotenvPath).config({ path: path.resolve(__dirname, '../.env.demo') });
}

const mongoose = require(require.resolve('mongoose', { paths: [BACKEND_DIR, __dirname] }));
const { connectDB, disconnectDB } = require(path.join(BACKEND_DIR, 'src/config/database'));
const { assertDemoDatabaseSafe } = require(path.join(BACKEND_DIR, 'src/utils/demoGuard'));
const config = require(path.join(BACKEND_DIR, 'src/config'));
const Doctor = require(path.join(BACKEND_DIR, 'src/models/Doctor'));
const Appointment = require(path.join(BACKEND_DIR, 'src/models/Appointment'));
const DoctorLeaveRequest = require(path.join(BACKEND_DIR, 'src/models/DoctorLeaveRequest'));
const Referral = require(path.join(BACKEND_DIR, 'src/models/Referral'));
const {
  DOCTOR_VERIFICATION_STATUS,
  APPOINTMENT_STATUS,
  LEAVE_REQUEST_STATUS,
  REFERRAL_STATUS
} = require(path.join(BACKEND_DIR, 'src/constants/statuses'));

const VERIFICATION_ALIAS_MAP = {
  pending: DOCTOR_VERIFICATION_STATUS.SUBMITTED,
  submitted: DOCTOR_VERIFICATION_STATUS.SUBMITTED,
  under_review: DOCTOR_VERIFICATION_STATUS.UNDER_REVIEW,
  approved: DOCTOR_VERIFICATION_STATUS.VERIFIED,
  verified: DOCTOR_VERIFICATION_STATUS.VERIFIED,
  rejected: DOCTOR_VERIFICATION_STATUS.REJECTED,
  additional_info_required: DOCTOR_VERIFICATION_STATUS.ADDITIONAL_INFO_REQUIRED,
  demo_not_verified: DOCTOR_VERIFICATION_STATUS.DEMO_NOT_VERIFIED,
  profile_incomplete: DOCTOR_VERIFICATION_STATUS.PROFILE_INCOMPLETE,
  unverified: DOCTOR_VERIFICATION_STATUS.UNVERIFIED
};

const APPOINTMENT_ALIAS_MAP = {
  confirmed: APPOINTMENT_STATUS.CONFIRMED,
  completed: APPOINTMENT_STATUS.COMPLETED,
  cancelled: APPOINTMENT_STATUS.CANCELLED,
  canceled: APPOINTMENT_STATUS.CANCELLED,
  checked_in: APPOINTMENT_STATUS.CHECKED_IN,
  in_consultation: APPOINTMENT_STATUS.IN_CONSULTATION,
  no_show: APPOINTMENT_STATUS.NO_SHOW,
  reassignment_pending: APPOINTMENT_STATUS.REASSIGNMENT_PENDING,
  rescheduled: APPOINTMENT_STATUS.RESCHEDULED,
  reserved: APPOINTMENT_STATUS.RESERVED
};

const LEAVE_REQ_ALIAS_MAP = {
  submitted: LEAVE_REQUEST_STATUS.SUBMITTED,
  pending: LEAVE_REQUEST_STATUS.SUBMITTED,
  approved: LEAVE_REQUEST_STATUS.RECORDED_BY_ADMIN,
  recorded_by_admin: LEAVE_REQUEST_STATUS.RECORDED_BY_ADMIN,
  rejected: LEAVE_REQUEST_STATUS.DECLINED,
  declined: LEAVE_REQUEST_STATUS.DECLINED
};

const REFERRAL_ALIAS_MAP = Object.values(REFERRAL_STATUS).reduce((acc, val) => {
  acc[val.toLowerCase()] = val;
  return acc;
}, {});

function normalizeValue(raw, validEnum, aliasMap) {
  if (!raw) return { normalized: null, changed: false, unknown: true };
  const validValues = Object.values(validEnum);
  if (validValues.includes(raw)) return { normalized: raw, changed: false, unknown: false };
  const mapped = aliasMap[String(raw).trim().toLowerCase()];
  if (mapped) return { normalized: mapped, changed: true, unknown: false };
  return { normalized: raw, changed: false, unknown: true };
}

async function runNormalize({ apply = false, allowTestDb = true, mongoUri = null } = {}) {
  const uri = mongoUri || process.env.MONGODB_URI || config.mongoUri;
  const dbName = assertDemoDatabaseSafe(uri, { allowTestDb });

  const shouldManageConn = mongoose.connection.readyState !== 1;
  if (shouldManageConn) {
    await connectDB(uri);
  }

  const report = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    dbName,
    doctors: { checked: 0, toUpdate: 0, updated: 0, unknown: [] },
    appointments: { checked: 0, toUpdate: 0, updated: 0, unknown: [] },
    leaveRequests: { checked: 0, toUpdate: 0, updated: 0, unknown: [] },
    referrals: { checked: 0, toUpdate: 0, updated: 0, unknown: [] }
  };

  const [doctors, appointments, leaveRequests, referrals] = await Promise.all([
    Doctor.collection.find({}, { projection: { verificationStatus: 1 } }).toArray(),
    Appointment.collection.find({}, { projection: { status: 1 } }).toArray(),
    DoctorLeaveRequest.collection.find({}, { projection: { status: 1 } }).toArray(),
    Referral.collection.find({}, { projection: { status: 1 } }).toArray()
  ]);

  report.doctors.checked = doctors.length;
  for (const doc of doctors) {
    const res = normalizeValue(doc.verificationStatus, DOCTOR_VERIFICATION_STATUS, VERIFICATION_ALIAS_MAP);
    if (res.unknown) report.doctors.unknown.push({ id: String(doc._id), value: doc.verificationStatus });
    else if (res.changed) {
      report.doctors.toUpdate += 1;
      if (apply) {
        await Doctor.collection.updateOne({ _id: doc._id }, { $set: { verificationStatus: res.normalized } });
        report.doctors.updated += 1;
      }
    }
  }

  report.appointments.checked = appointments.length;
  for (const appt of appointments) {
    const res = normalizeValue(appt.status, APPOINTMENT_STATUS, APPOINTMENT_ALIAS_MAP);
    if (res.unknown) report.appointments.unknown.push({ id: String(appt._id), value: appt.status });
    else if (res.changed) {
      report.appointments.toUpdate += 1;
      if (apply) {
        await Appointment.collection.updateOne({ _id: appt._id }, { $set: { status: res.normalized } });
        report.appointments.updated += 1;
      }
    }
  }

  report.leaveRequests.checked = leaveRequests.length;
  for (const lr of leaveRequests) {
    const res = normalizeValue(lr.status, LEAVE_REQUEST_STATUS, LEAVE_REQ_ALIAS_MAP);
    if (res.unknown) report.leaveRequests.unknown.push({ id: String(lr._id), value: lr.status });
    else if (res.changed) {
      report.leaveRequests.toUpdate += 1;
      if (apply) {
        await DoctorLeaveRequest.collection.updateOne({ _id: lr._id }, { $set: { status: res.normalized } });
        report.leaveRequests.updated += 1;
      }
    }
  }

  report.referrals.checked = referrals.length;
  for (const r of referrals) {
    const res = normalizeValue(r.status, REFERRAL_STATUS, REFERRAL_ALIAS_MAP);
    if (res.unknown) report.referrals.unknown.push({ id: String(r._id), value: r.status });
    else if (res.changed) {
      report.referrals.toUpdate += 1;
      if (apply) {
        await Referral.collection.updateOne({ _id: r._id }, { $set: { status: res.normalized } });
        report.referrals.updated += 1;
      }
    }
  }

  if (shouldManageConn) {
    await disconnectDB();
  }

  return report;
}

if (require.main === module) {
  const applyFlag = process.argv.includes('--apply');
  const allowDryRunOnly = !applyFlag;
  runNormalize({ apply: !allowDryRunOnly, allowTestDb: false })
    .then((rep) => {
      console.log(JSON.stringify(rep, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('[NormalizeStatuses] Error:', err.message || err);
      process.exit(1);
    });
}

module.exports = {
  runNormalize
};
