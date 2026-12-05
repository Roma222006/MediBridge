const mongoose = require('mongoose');
const config = require('../config');
const { connectDB, disconnectDB } = require('../config/database');

const User = require('../models/User');
const Hospital = require('../models/Hospital');
const Doctor = require('../models/Doctor');
const Service = require('../models/Service');
const Slot = require('../models/Slot');
const Appointment = require('../models/Appointment');
const PatientProfile = require('../models/PatientProfile');
const Referral = require('../models/Referral');
const HealthRecord = require('../models/HealthRecord');
const ConsentArtifact = require('../models/ConsentArtifact');
const DoctorLeave = require('../models/DoctorLeave');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
const metricsService = require('../services/metricsService');
const departmentService = require('../services/departmentService');
const {
  DOCTOR_VERIFICATION_STATUS,
  APPOINTMENT_STATUS,
  LEAVE_REQUEST_STATUS,
  REFERRAL_STATUS,
  isValidEnumValue
} = require('../constants/statuses');

function intervalsOverlap(start1, end1, start2, end2) {
  const toMin = (s) => {
    const [h, m] = String(s).split(':').map(Number);
    return h * 60 + m;
  };
  return Math.max(toMin(start1), toMin(start2)) < Math.min(toMin(end1), toMin(end2));
}

function getDayOfWeek(dateStr) {
  return new Date(`${dateStr}T10:00:00Z`).getUTCDay();
}

async function verifySeedIntegrity(options = {}) {
  const shouldManageConn = mongoose.connection.readyState !== 1;
  if (shouldManageConn) {
    await connectDB(config.mongoUri);
  }

  const errors = [];
  const todayStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];

  const [
    hospitals,
    doctors,
    services,
    slots,
    appointments,
    profiles,
    referrals,
    records,
    consents,
    leaves,
    leaveRequests
  ] = await Promise.all([
    Hospital.find({}).lean(),
    Doctor.find({}).lean(),
    Service.find({}).lean(),
    Slot.find({}).lean(),
    Appointment.find({}).lean(),
    PatientProfile.find({}).lean(),
    Referral.find({}).lean(),
    HealthRecord.find({}).lean(),
    ConsentArtifact.find({}).lean(),
    DoctorLeave.find({}).lean(),
    DoctorLeaveRequest.find({}).lean()
  ]);

  const hospitalIds = new Set(hospitals.map((h) => h._id.toString()));
  const doctorMap = new Map(doctors.map((d) => [d._id.toString(), d]));
  const serviceIds = new Set(services.map((s) => s._id.toString()));
  const slotMap = new Map(slots.map((s) => [s._id.toString(), s]));
  const profileIds = new Set(profiles.map((p) => p._id.toString()));

  // 1. Hospital bed capacity invariants
  for (const h of hospitals) {
    for (const ward of ['general', 'icu']) {
      const cap = h.bedCapacity?.[ward] || {};
      const total = cap.total || 0;
      const occ = cap.occupied || 0;
      const res = cap.reserved || 0;
      const avail = cap.available || 0;
      if (occ + res > total) {
        errors.push(`Hospital "${h.name}" ${ward} occupied(${occ}) + reserved(${res}) > total(${total}).`);
      }
      if (avail < 0 || avail > total) {
        errors.push(`Hospital "${h.name}" ${ward} available(${avail}) out of bounds [0, ${total}].`);
      }
    }
  }

  // 2. Doctor hospital linkage
  for (const d of doctors) {
    if (!d.hospitalId || !hospitalIds.has(d.hospitalId.toString())) {
      errors.push(`Doctor "${d.name}" references missing hospitalId=${d.hospitalId}.`);
    }
  }

  // 3. Slots outside doctor's schedule or broken references
  for (const s of slots) {
    if (!hospitalIds.has(s.hospitalId.toString())) {
      errors.push(`Slot ${s._id} references missing hospitalId=${s.hospitalId}.`);
    }
    if (!s.serviceId || !serviceIds.has(s.serviceId.toString())) {
      errors.push(`Slot ${s._id} references missing serviceId=${s.serviceId}.`);
    }
    if (s.doctorId) {
      const doc = doctorMap.get(s.doctorId.toString());
      if (!doc) {
        errors.push(`Slot ${s._id} references missing doctorId=${s.doctorId}.`);
      } else if (Array.isArray(doc.availableDays) && doc.availableDays.length > 0) {
        const dow = getDayOfWeek(s.date);
        if (!doc.availableDays.includes(dow)) {
          errors.push(`Slot ${s._id} date ${s.date} (day ${dow}) falls outside Dr. ${doc.name} availableDays [${doc.availableDays.join(',')}].`);
        }
      }
    }
  }

  // 4. Appointments broken refs, status/date contradictions, slot contention & overlaps per profile + per doctor
  const activeByProfileDate = new Map();
  const activeByDoctorDate = new Map();
  const activeSlotOwners = new Map();
  for (const a of appointments) {
    if (!hospitalIds.has(a.hospitalId.toString())) {
      errors.push(`Appointment ${a.referenceNumber} has orphan hospitalId=${a.hospitalId}.`);
    }
    if (!profileIds.has(a.patientProfileId.toString())) {
      errors.push(`Appointment ${a.referenceNumber} has orphan patientProfileId=${a.patientProfileId}.`);
    }
    if (a.doctorId && !doctorMap.has(a.doctorId.toString())) {
      errors.push(`Appointment ${a.referenceNumber} has orphan doctorId=${a.doctorId}.`);
    }
    if (!serviceIds.has(a.serviceId.toString())) {
      errors.push(`Appointment ${a.referenceNumber} has orphan serviceId=${a.serviceId}.`);
    }
    const slot = slotMap.get(a.slotId.toString());
    if (!slot) {
      errors.push(`Appointment ${a.referenceNumber} references missing slotId=${a.slotId}.`);
    }

    // Status vs date contradictions
    if ((a.status === 'COMPLETED' || a.status === 'NO_SHOW') && a.date > todayStr) {
      errors.push(`Appointment ${a.referenceNumber} has status=${a.status} in the future (${a.date} > ${todayStr}).`);
    }
    if (['CONFIRMED', 'RESERVED', 'REASSIGNMENT_PENDING'].includes(a.status) && a.date < todayStr) {
      errors.push(`Appointment ${a.referenceNumber} has active status=${a.status} in the past (${a.date} < ${todayStr}).`);
    }

    // Check active single slot uniqueness & patient profile + doctor time overlaps
    if (['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION', 'RESERVED', 'REASSIGNMENT_PENDING'].includes(a.status)) {
      const sKey = a.slotId.toString();
      if (activeSlotOwners.has(sKey)) {
        errors.push(`Slot ${sKey} claimed by multiple active appointments (${activeSlotOwners.get(sKey)} and ${a.referenceNumber}).`);
      }
      activeSlotOwners.set(sKey, a.referenceNumber);

      const pKey = `${a.patientProfileId}:${a.date}`;
      const list = activeByProfileDate.get(pKey) || [];
      for (const prev of list) {
        if (intervalsOverlap(prev.startTime, prev.endTime, a.startTime, a.endTime)) {
          errors.push(`Overlapping active appointments for profile ${a.patientProfileId} on ${a.date}: ${prev.referenceNumber} & ${a.referenceNumber}.`);
        }
      }
      list.push(a);
      activeByProfileDate.set(pKey, list);

      if (a.doctorId) {
        const dKey = `${a.doctorId}:${a.date}`;
        const dList = activeByDoctorDate.get(dKey) || [];
        for (const prevDoc of dList) {
          if (intervalsOverlap(prevDoc.startTime, prevDoc.endTime, a.startTime, a.endTime)) {
            errors.push(`Overlapping active appointments for doctor ${a.doctorId} on ${a.date}: ${prevDoc.referenceNumber} & ${a.referenceNumber}.`);
          }
        }
        dList.push(a);
        activeByDoctorDate.set(dKey, dList);
      }
    }
  }

  // 5. Referrals, HealthRecords, ConsentArtifacts orphan check
  for (const r of referrals) {
    if (!profileIds.has(r.patientProfileId.toString()) || !hospitalIds.has(r.referringHospitalId.toString()) || !hospitalIds.has(r.receivingHospitalId.toString())) {
      errors.push(`Referral ${r.referralNumber} contains orphan references.`);
    }
  }
  for (const hr of records) {
    if (!profileIds.has(hr.patientProfileId.toString())) {
      errors.push(`HealthRecord ${hr._id} contains orphan patientProfileId.`);
    }
  }
  for (const c of consents) {
    if (!profileIds.has(c.patientProfileId.toString()) || !doctorMap.has(c.grantedToDoctorId.toString())) {
      errors.push(`ConsentArtifact ${c._id} contains orphan references.`);
    }
  }

  // 6. SuperAdmin overview count consistency vs direct DB query
  const directHospTotal = await Hospital.countDocuments({});
  const directDocTotal = await Doctor.countDocuments({});
  if (directHospTotal !== hospitals.length || directDocTotal !== doctors.length) {
    errors.push('Dashboard aggregate count mismatch against direct Hospital/Doctor collections.');
  }

  // 7. Duplicate doctor checks (regNumber or same name+hospital) & status constant checks
  const seenRegs = new Set();
  const seenDocNameHosp = new Set();
  for (const d of doctors) {
    if (d.regNumber) {
      if (seenRegs.has(d.regNumber)) errors.push(`Duplicate doctor regNumber: ${d.regNumber}`);
      seenRegs.add(d.regNumber);
    }
    const nhKey = `${String(d.hospitalId)}:${String(d.name || '').trim().toLowerCase()}`;
    if (seenDocNameHosp.has(nhKey)) errors.push(`Duplicate doctor in hospital: ${nhKey}`);
    seenDocNameHosp.add(nhKey);
    if (!isValidEnumValue(DOCTOR_VERIFICATION_STATUS, d.verificationStatus)) {
      errors.push(`Doctor ${d._id} has unknown verificationStatus "${d.verificationStatus}".`);
    }
  }
  for (const a of appointments) {
    if (!isValidEnumValue(APPOINTMENT_STATUS, a.status)) {
      errors.push(`Appointment ${a.referenceNumber} has unknown status "${a.status}".`);
    }
  }
  for (const lr of leaveRequests) {
    if (!isValidEnumValue(LEAVE_REQUEST_STATUS, lr.status)) {
      errors.push(`DoctorLeaveRequest ${lr._id} has unknown status "${lr.status}".`);
    }
  }
  for (const r of referrals) {
    if (!isValidEnumValue(REFERRAL_STATUS, r.status)) {
      errors.push(`Referral ${r.referralNumber} has unknown status "${r.status}".`);
    }
  }

  // 8. Overlapping active DoctorLeave check per doctor
  const leavesByDoctor = new Map();
  for (const l of leaves.filter((x) => x.status === 'ACTIVE')) {
    const key = String(l.doctorId);
    const prevList = leavesByDoctor.get(key) || [];
    for (const prev of prevList) {
      if (l.startDate <= prev.endDate && l.endDate >= prev.startDate) {
        errors.push(`Overlapping ACTIVE leaves for doctor ${key}: ${prev.eventId} and ${l.eventId}.`);
      }
    }
    prevList.push(l);
    leavesByDoctor.set(key, prevList);
  }

  // 9. Hospital Admin dashboard parity vs direct DB & department distinct count check
  for (const h of hospitals.filter((x) => x.approvalStatus === 'APPROVED' && x.accountStatus === 'ACTIVE')) {
    const [dashMetrics, deptSummary, directActiveDocs] = await Promise.all([
      metricsService.computeHospitalDashboardMetrics(h._id),
      departmentService.getHospitalDepartmentsSummary(h._id),
      Doctor.countDocuments({ hospitalId: h._id, isActive: true })
    ]);
    if (dashMetrics.metrics.totalDoctors !== directActiveDocs) {
      errors.push(`Hospital ${h.name} dashboard totalDoctors (${dashMetrics.metrics.totalDoctors}) != DB count (${directActiveDocs}).`);
    }
    if (deptSummary.summary.uniqueDoctorsTotal !== directActiveDocs) {
      errors.push(`Hospital ${h.name} department uniqueDoctorsTotal (${deptSummary.summary.uniqueDoctorsTotal}) != DB count (${directActiveDocs}).`);
    }
    if (dashMetrics.metrics.activeDepartmentsCount !== deptSummary.summary.activeDepartmentsCount) {
      errors.push(`Hospital ${h.name} activeDepartmentsCount mismatch.`);
    }
  }

  const summary = {
    passed: errors.length === 0,
    errorCount: errors.length,
    errors,
    counts: {
      hospitals: hospitals.length,
      doctors: doctors.length,
      services: services.length,
      slots: slots.length,
      appointments: appointments.length,
      patientProfiles: profiles.length,
      referrals: referrals.length,
      healthRecords: records.length,
      consents: consents.length
    }
  };

  if (shouldManageConn) {
    await disconnectDB();
  }

  return summary;
}

if (require.main === module) {
  verifySeedIntegrity()
    .then((res) => {
      console.log('[IntegrityCheck]', JSON.stringify(res, null, 2));
      if (!res.passed) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[IntegrityCheck] Failed:', err);
      process.exit(1);
    });
}

module.exports = verifySeedIntegrity;
