const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const PatientProfile = require('../src/models/PatientProfile');
const Referral = require('../src/models/Referral');
const AuditLog = require('../src/models/AuditLog');
const { getTodayIST } = require('../src/utils/dateTime');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

function daysAgoDate(days) {
  return new Date(Date.now() - days * 86400 * 1000);
}

describe('Super-Admin Phase 2 Gate: Shared Metrics Service, Period Filtering, Bed Exclusions & PII-Free Export', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. Reports 30d/90d/all counts diverge strictly from backdated 10d, 50d, and 100d records and Dashboard matches Reports', async () => {
    const superAdmin = await User.create({
      email: 'sa.phase2@demo.medibridge.test',
      phone: '+91-9000009001',
      password: 'Password123!',
      role: 'super_admin'
    });
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa.phase2@demo.medibridge.test', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.tokens.accessToken;

    const patientUser = await User.create({
      email: 'pat.p2@demo.medibridge.test',
      phone: '+91-9000009002',
      password: 'Password123!',
      role: 'patient'
    });
    const profile = await PatientProfile.create({
      userId: patientUser._id,
      fullName: 'Phase Two Patient',
      dateOfBirth: new Date('1990-01-01'),
      gender: 'female',
      isDefault: true
    });

    // Seed hospitals with explicit backdated createdAt / approvedAt via raw collection insert
    const h10Id = new mongoose.Types.ObjectId();
    const h50Id = new mongoose.Types.ObjectId();
    const h100Id = new mongoose.Types.ObjectId();
    const hSuspId = new mongoose.Types.ObjectId();

    await Hospital.collection.insertMany([
      {
        _id: h10Id,
        name: 'Ten Days Hospital',
        licenseNumber: 'DEMO-LIC-P2-10',
        type: 'private',
        location: { type: 'Point', coordinates: [77.0, 11.0] },
        address: { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641001' },
        phone: '+91-422-0000010',
        approvalStatus: 'UNDER_REVIEW',
        accountStatus: 'ACTIVE',
        isVerified: false,
        bedCapacity: {
          general: { total: 50, occupied: 10, reserved: 0, available: 40, lastUpdated: new Date() },
          icu: { total: 10, occupied: 2, reserved: 0, available: 8, lastUpdated: new Date() }
        },
        createdAt: daysAgoDate(10),
        updatedAt: daysAgoDate(10)
      },
      {
        _id: h50Id,
        name: 'Fifty Days Approved Hospital',
        licenseNumber: 'DEMO-LIC-P2-50',
        type: 'tertiary',
        location: { type: 'Point', coordinates: [77.01, 11.01] },
        address: { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641002' },
        phone: '+91-422-0000050',
        approvalStatus: 'APPROVED',
        approvedAt: daysAgoDate(50),
        accountStatus: 'ACTIVE',
        isVerified: true,
        bedCapacity: {
          general: { total: 100, occupied: 20, reserved: 0, available: 80, lastUpdated: new Date() },
          icu: { total: 20, occupied: 5, reserved: 0, available: 15, lastUpdated: new Date() }
        },
        createdAt: daysAgoDate(50),
        updatedAt: daysAgoDate(50)
      },
      {
        _id: h100Id,
        name: 'Hundred Days Stale Hospital',
        licenseNumber: 'DEMO-LIC-P2-100',
        type: 'district_hq',
        location: { type: 'Point', coordinates: [77.02, 11.02] },
        address: { city: 'Pollachi', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '642001' },
        phone: '+91-422-0000100',
        approvalStatus: 'APPROVED',
        approvedAt: daysAgoDate(100),
        accountStatus: 'ACTIVE',
        isVerified: true,
        bedCapacity: {
          general: { total: 60, occupied: 30, reserved: 0, available: 30, lastUpdated: daysAgoDate(0.25) }, // 6h stale
          icu: { total: 10, occupied: 4, reserved: 0, available: 6, lastUpdated: daysAgoDate(0.25) }
        },
        createdAt: daysAgoDate(100),
        updatedAt: daysAgoDate(100)
      },
      {
        _id: hSuspId,
        name: 'Suspended Excluded Hospital',
        licenseNumber: 'DEMO-LIC-P2-SUSP',
        type: 'private',
        location: { type: 'Point', coordinates: [77.03, 11.03] },
        address: { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641003' },
        phone: '+91-422-0000099',
        approvalStatus: 'APPROVED',
        approvedAt: daysAgoDate(95),
        accountStatus: 'SUSPENDED',
        isVerified: true,
        bedCapacity: {
          general: { total: 999, occupied: 0, reserved: 0, available: 999, lastUpdated: new Date() },
          icu: { total: 99, occupied: 0, reserved: 0, available: 99, lastUpdated: new Date() }
        },
        createdAt: daysAgoDate(95),
        updatedAt: daysAgoDate(5)
      }
    ]);

    // Backdate Users created at 10d, 50d, 100d
    await User.collection.updateOne({ _id: superAdmin._id }, { $set: { createdAt: daysAgoDate(100) } });
    await User.collection.updateOne({ _id: patientUser._id }, { $set: { createdAt: daysAgoDate(10) } });
    const docUser1 = await User.create({
      email: 'doc1.p2@demo.medibridge.test',
      phone: '+91-9000009003',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: h50Id,
      accountStatus: 'SUSPENDED',
      isActive: false
    });
    await User.collection.updateOne({ _id: docUser1._id }, { $set: { createdAt: daysAgoDate(50) } });

    // Doctors (3 covering all 3 stage buckets: verified + Stage2 UNDER_REVIEW + awaiting employment)
    const d1 = await Doctor.create({
      userId: docUser1._id,
      hospitalId: h50Id,
      name: 'Dr. Verified P2',
      specialty: 'Cardiology',
      qualifications: 'MBBS',
      regNumber: 'DEMO-REG-2001',
      consultationFee: 500,
      verificationStatus: 'VERIFIED',
      reviewStage: 'COMPLETED',
      employmentConfirmedAt: daysAgoDate(50),
      registrationCheckedAt: daysAgoDate(20)
    });
    const d2 = await Doctor.create({
      userId: new mongoose.Types.ObjectId(),
      hospitalId: h50Id,
      name: 'Dr. Stage2 P2',
      specialty: 'Neurology',
      qualifications: 'MBBS',
      regNumber: 'DEMO-REG-2002',
      consultationFee: 500,
      verificationStatus: 'UNDER_REVIEW',
      reviewStage: 'PLATFORM_STAGE',
      employmentConfirmedAt: daysAgoDate(10)
    });
    await Doctor.create({
      userId: new mongoose.Types.ObjectId(),
      hospitalId: h100Id,
      name: 'Dr. EmpPending P2',
      specialty: 'General Medicine',
      qualifications: 'MBBS',
      regNumber: 'DEMO-REG-2003',
      consultationFee: 300,
      verificationStatus: 'DEMO_NOT_VERIFIED',
      reviewStage: 'NONE'
    });

    const svc = await Service.create({
      hospitalId: h50Id,
      name: 'Cardio OPD',
      code: 'P2-CARDIO',
      category: 'consultation',
      specialty: 'Cardiology',
      price: 500
    });

    const seedAppt = async (daysOffset, idx, status, type) => {
      const dateStr = getTodayIST(-daysOffset);
      const slot = await Slot.create({
        hospitalId: h50Id,
        doctorId: d1._id,
        serviceId: svc._id,
        date: dateStr,
        startTime: `0${9 + (idx % 3)}:00`,
        endTime: `0${9 + (idx % 3)}:30`,
        type,
        status: status === 'CANCELLED' ? 'AVAILABLE' : 'BOOKED'
      });
      await Appointment.create({
        referenceNumber: `MB-P2-${daysOffset}-${idx}`,
        hospitalId: h50Id,
        patientProfileId: profile._id,
        doctorId: d1._id,
        serviceId: svc._id,
        slotId: slot._id,
        date: dateStr,
        startTime: slot.startTime,
        endTime: slot.endTime,
        type,
        consultationFee: 500,
        status
      });
    };

    // 10d ago: 1 COMPLETED in-person, 1 CANCELLED tele
    await seedAppt(10, 1, 'COMPLETED', 'consultation_in_person');
    await seedAppt(10, 2, 'CANCELLED', 'consultation_tele');
    // 50d ago: 1 COMPLETED in-person
    await seedAppt(50, 1, 'COMPLETED', 'consultation_in_person');
    // 100d ago: 1 COMPLETED tele
    await seedAppt(100, 1, 'COMPLETED', 'consultation_tele');

    // Referrals at 10d (ACCEPTED), 50d (COMPLETED), 100d (SENT)
    await Referral.collection.insertMany([
      {
        referralNumber: 'REF-P2-10',
        dedupeKey: 'p2-ref-10',
        patientProfileId: profile._id,
        referringHospitalId: h100Id,
        referringDoctorId: d2._id,
        receivingHospitalId: h50Id,
        targetSpecialty: 'Cardiology',
        clinicalSummary: 'Synthetic',
        status: 'ACCEPTED',
        journeyMetrics: { sentAt: daysAgoDate(10) },
        createdAt: daysAgoDate(10),
        updatedAt: daysAgoDate(10)
      },
      {
        referralNumber: 'REF-P2-50',
        dedupeKey: 'p2-ref-50',
        patientProfileId: profile._id,
        referringHospitalId: h100Id,
        referringDoctorId: d2._id,
        receivingHospitalId: h50Id,
        targetSpecialty: 'Cardiology',
        clinicalSummary: 'Synthetic',
        status: 'COMPLETED',
        journeyMetrics: { sentAt: daysAgoDate(50) },
        createdAt: daysAgoDate(50),
        updatedAt: daysAgoDate(50)
      },
      {
        referralNumber: 'REF-P2-100',
        dedupeKey: 'p2-ref-100',
        patientProfileId: profile._id,
        referringHospitalId: h100Id,
        referringDoctorId: d2._id,
        receivingHospitalId: h50Id,
        targetSpecialty: 'Cardiology',
        clinicalSummary: 'Synthetic',
        status: 'SENT',
        journeyMetrics: { sentAt: daysAgoDate(100) },
        createdAt: daysAgoDate(100),
        updatedAt: daysAgoDate(100)
      }
    ]);

    const [rep30, rep90, repAll, dashRes] = await Promise.all([
      request(app).get('/api/v1/super-admin/reports?period=30d').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/v1/super-admin/reports?period=90d').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/v1/super-admin/reports?period=all').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/v1/super-admin/overview').set('Authorization', `Bearer ${token}`)
    ]);

    expect(rep30.status).toBe(200);
    expect(rep90.status).toBe(200);
    expect(repAll.status).toBe(200);
    expect(dashRes.status).toBe(200);

    const d30 = rep30.body.data;
    const d90 = rep90.body.data;
    const dAll = repAll.body.data;

    // Cumulative all-time invariant across periods
    expect(d30.hospitals.allTime.total).toBe(4);
    expect(d90.hospitals.allTime.total).toBe(4);
    expect(dAll.hospitals.allTime.total).toBe(4);

    // Period-filtered Hospitals submitted (10d=1, 50d=2, 100d+95d=4) & approved (30d=0, 90d=1, all=3)
    expect(d30.hospitals.inPeriod.submitted).toBe(1);
    expect(d90.hospitals.inPeriod.submitted).toBe(2);
    expect(dAll.hospitals.inPeriod.submitted).toBe(4);
    expect(d30.hospitals.inPeriod.approved).toBe(0);
    expect(d90.hospitals.inPeriod.approved).toBe(1);
    expect(dAll.hospitals.inPeriod.approved).toBe(3);

    // New Users in period (10d=1, 50d=2, 100d=3)
    expect(d30.users.inPeriod.total).toBe(1);
    expect(d90.users.inPeriod.total).toBe(2);
    expect(dAll.users.inPeriod.total).toBe(3);

    // Past Appointments by slot date & mode invariance
    expect(d30.appointments.inPeriod.pastTotal).toBe(2);
    expect(d30.appointments.inPeriod.completed).toBe(1);
    expect(d30.appointments.inPeriod.cancelled).toBe(1);
    expect(d30.appointments.inPeriod.cancellationRatePercent).toBe(50.0);
    expect(d30.appointments.inPeriod.inPerson).toBe(1);
    expect(d30.appointments.inPeriod.teleconsult).toBe(1);

    expect(d90.appointments.inPeriod.pastTotal).toBe(3);
    expect(d90.appointments.inPeriod.inPerson).toBe(2);
    expect(d90.appointments.inPeriod.teleconsult).toBe(1);
    expect(d90.appointments.inPeriod.completed + d90.appointments.inPeriod.cancelled).toBe(
      d90.appointments.inPeriod.pastTotal
    );

    expect(dAll.appointments.inPeriod.pastTotal).toBe(4);
    expect(dAll.appointments.inPeriod.inPerson).toBe(2);
    expect(dAll.appointments.inPeriod.teleconsult).toBe(2);

    // Referrals by dispatch date
    expect(d30.referrals.inPeriod.dispatched).toBe(1);
    expect(d90.referrals.inPeriod.dispatched).toBe(2);
    expect(dAll.referrals.inPeriod.dispatched).toBe(3);
    expect(d90.referrals.inPeriod.acceptedOrLater).toBe(2);
    expect(d90.referrals.inPeriod.completed).toBe(1);

    // Bed capacity strictly excludes SUSPENDED (999 beds) and UNAPPROVED (50 beds) => 100 + 60 = 160 gen, 20 + 10 = 30 ICU; 1 stale
    const dashM = dashRes.body.data.metrics;
    expect(dashM.totalGenBeds).toBe(160);
    expect(dashM.availGenBeds).toBe(110);
    expect(dashM.totalIcuBeds).toBe(30);
    expect(dashM.availIcuBeds).toBe(21);
    expect(dashM.staleHospitalsCount).toBe(1);

    // Suspended users & hospitals split & practitioner 3-bucket sum equals total
    expect(dashM.suspendedUsers).toBe(1);
    expect(dashM.suspendedHospitals).toBe(1);
    expect(
      dashM.registrationCheckedDoctors +
        dashM.awaitingRegistrationCheckDoctors +
        dashM.awaitingEmploymentConfirmationDoctors
    ).toBe(dashM.activeDoctors);
    expect(dashM.openReferrals).toBe(2); // ACCEPTED + SENT (excludes COMPLETED)

    // CSV Export is PII-free & audited
    const csvRes = await request(app)
      .get('/api/v1/super-admin/reports/export?period=30d')
      .set('Authorization', `Bearer ${token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('MediBridge Platform Aggregate Report');
    expect(csvRes.text).not.toContain('sa.phase2@demo.medibridge.test');
    expect(csvRes.text).not.toContain('pat.p2@demo.medibridge.test');
    expect(csvRes.text).not.toContain('+91-9000009002');
    const exportAudit = await AuditLog.findOne({ eventType: 'REPORT_EXPORTED' }).lean();
    expect(exportAudit).toBeTruthy();
    expect(exportAudit.actorRole).toBe('super_admin');
  });
});
