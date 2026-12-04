const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const PatientProfile = require('../src/models/PatientProfile');
const Appointment = require('../src/models/Appointment');
const Referral = require('../src/models/Referral');
const DoctorLeaveRequest = require('../src/models/DoctorLeaveRequest');
const AuditLog = require('../src/models/AuditLog');
const BedReport = require('../src/models/BedReport');
const { formatBedAge } = require('../src/services/bedService');
const { ageDemoBeds } = require('../../scripts/demo-age-beds');
const { getTodayIST } = require('../src/utils/dateTime');

async function createLogin(userData) {
  await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Phase 4 Gate: Tenant Guard 404 Isolation & Unified BedReports', () => {
  beforeAll(async () => {
    await setupTestDB();
  }, 40000);

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('formatBedAge formats 4 min, 3 h, and 2 d 3 h accurately', () => {
    const now = Date.UTC(2026, 11, 5, 12, 0, 0);
    expect(formatBedAge(new Date(now - 4 * 60 * 1000), now)).toBe('4 min');
    expect(formatBedAge(new Date(now - 3 * 60 * 60 * 1000), now)).toBe('3 h');
    expect(formatBedAge(new Date(now - (2 * 24 + 3) * 60 * 60 * 1000), now)).toBe('2 d 3 h');
  });

  test('H1 admin gets 404 on every H2 resource and sees single-source beds, 422 validation, warnings & stale banner', async () => {
    const h1 = await Hospital.create({
      name: 'Riverside Care Hospital',
      licenseNumber: 'DEMO-LIC-0001',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [77.0, 11.0] },
      address: { street: '12 Demo St', city: 'Demo City', district: 'Demo District', pincode: '600001' },
      phone: '+91 00000 00001',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true,
      isDemo: true
    });

    const h2 = await Hospital.create({
      name: 'Lakeview Care Hospital',
      licenseNumber: 'DEMO-LIC-0002',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [77.2, 11.2] },
      address: { street: '24 Demo Ave', city: 'Demo City', district: 'Demo District', pincode: '600002' },
      phone: '+91 00000 00002',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true,
      isDemo: true
    });

    const h1AdminToken = await createLogin({
      email: 'admin.h1@demo.medibridge.test',
      phone: '+910000000101',
      password: 'DemoAdminPass123!',
      role: 'hospital_admin',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const h2DocUser = await User.create({
      email: 'doc.h2@demo.medibridge.test',
      phone: '+910000000201',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h2._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const h2Doctor = await Doctor.create({
      userId: h2DocUser._id,
      hospitalId: h2._id,
      name: 'Dr. Arun Pillai',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-0006',
      consultationFee: 600,
      isActive: true
    });

    const h2Service = await Service.create({
      hospitalId: h2._id,
      name: 'H2 Cardiology',
      code: 'DEMO-SRV-H2',
      category: 'consultation',
      specialty: 'Cardiology',
      price: 600,
      isActive: true
    });

    const today = getTodayIST(0);
    const h2Slot = await Slot.create({
      hospitalId: h2._id,
      serviceId: h2Service._id,
      doctorId: h2Doctor._id,
      date: today,
      startTime: '11:00',
      endTime: '11:30',
      status: 'BOOKED'
    });

    const patUser = await User.create({
      email: 'pat.h2@demo.medibridge.test',
      phone: '+910000000301',
      password: 'DemoPatPass123!',
      role: 'patient',
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const patProfile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Patient B',
      dateOfBirth: new Date('1990-01-01'),
      gender: 'female',
      phone: '+910000000301'
    });

    const h2Appt = await Appointment.create({
      referenceNumber: 'MB-H2-TEST-1',
      hospitalId: h2._id,
      patientProfileId: patProfile._id,
      doctorId: h2Doctor._id,
      serviceId: h2Service._id,
      slotId: h2Slot._id,
      date: today,
      startTime: '11:00',
      endTime: '11:30',
      consultationFee: 600,
      status: 'CONFIRMED'
    });

    const h2LeaveReq = await DoctorLeaveRequest.create({
      hospitalId: h2._id,
      doctorId: h2Doctor._id,
      startDate: today,
      endDate: today,
      reason: 'Leave',
      status: 'SUBMITTED'
    });

    const h2Referral = await Referral.create({
      referralNumber: 'REF-H2-001',
      referringHospitalId: new mongoose.Types.ObjectId(),
      receivingHospitalId: h2._id,
      referringDoctorId: new mongoose.Types.ObjectId(),
      patientProfileId: patProfile._id,
      targetSpecialty: 'Cardiology',
      priority: 'ROUTINE',
      clinicalSummary: 'H2 internal',
      status: 'SENT',
      dedupeKey: 'h2-ref-1',
      responseDeadlineAt: new Date(Date.now() + 3600000)
    });

    const h2BedReport = await BedReport.create({
      hospitalId: h2._id,
      ward: 'GENERAL',
      total: 90,
      available: 11,
      occupied: 79,
      reportedAt: new Date()
    });

    const h2Audit = await AuditLog.create({
      eventType: 'BED_REPORT_RECORDED',
      actorRole: 'hospital_admin',
      hospitalId: h2._id,
      resourceType: 'BedReport',
      resourceId: h2BedReport._id.toString(),
      action: 'RECORD_BED_REPORT',
      status: 'ALLOWED'
    });

    // 1. Platform overview forbidden for hospital_admin
    const platRes = await request(app)
      .get('/api/v1/admin/platform/overview')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(platRes.status).toBe(403);

    // 2. Foreign tenant objects MUST return 404
    const checks404 = [
      request(app).get(`/api/v1/admin/doctors/${h2Doctor._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).patch(`/api/v1/admin/doctors/${h2Doctor._id}`).set('Authorization', `Bearer ${h1AdminToken}`).send({ consultationFee: 100 }),
      request(app).get(`/api/v1/admin/appointments/${h2Appt._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).patch(`/api/v1/admin/appointments/${h2Appt._id}/status`).set('Authorization', `Bearer ${h1AdminToken}`).send({ status: 'CHECKED_IN' }),
      request(app).get(`/api/v1/admin/beds/${h2BedReport._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).get(`/api/v1/admin/beds?hospitalId=${h2._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).post('/api/v1/admin/beds').set('Authorization', `Bearer ${h1AdminToken}`).send({ hospitalId: h2._id, ward: 'GENERAL', total: 10, available: 5 }),
      request(app).patch(`/api/v1/search/hospitals/${h2._id}/bed-capacity`).set('Authorization', `Bearer ${h1AdminToken}`).send({ general: { total: 10, available: 5 } }),
      request(app).get(`/api/v1/admin/leave-requests/${h2LeaveReq._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).patch(`/api/v1/admin/leave-requests/${h2LeaveReq._id}/decline`).set('Authorization', `Bearer ${h1AdminToken}`).send({ reason: 'x' }),
      request(app).get(`/api/v1/admin/audit-logs/${h2Audit._id}`).set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).patch(`/api/v1/referrals/${h2Referral._id}/accept`).set('Authorization', `Bearer ${h1AdminToken}`).send({ idempotencyKey: 'x-tenant' }),
      request(app).post('/api/v1/admin/slots').set('Authorization', `Bearer ${h1AdminToken}`).send({ serviceId: h2Service._id, doctorId: h2Doctor._id, date: today, startTime: '12:00', endTime: '12:30' })
    ];
    const results = await Promise.all(checks404);
    for (const r of results) {
      expect(r.status).toBe(404);
    }

    // 3. Invalid bed counts -> 422
    const invalid1 = await request(app)
      .post('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ ward: 'GENERAL', total: 100, available: 120 });
    expect(invalid1.status).toBe(422);

    const invalid2 = await request(app)
      .post('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ ward: 'ICU', total: 24, available: -1 });
    expect(invalid2.status).toBe(422);

    // 4. Unified BedReports 22/180 & 5/24 across Overview and Beds
    const saveBedsRes = await request(app)
      .post('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({
        general: { total: 180, available: 22 },
        icu: { total: 24, available: 5 }
      });
    expect(saveBedsRes.status).toBe(200);
    expect(saveBedsRes.body.data.general.occupied).toBe(158);
    expect(saveBedsRes.body.data.icu.occupied).toBe(19);
    expect(saveBedsRes.body.data.isStale).toBe(false);

    const [overviewRes, bedsRes] = await Promise.all([
      request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).get('/api/v1/admin/beds').set('Authorization', `Bearer ${h1AdminToken}`)
    ]);
    expect(overviewRes.body.data.beds.general.available).toBe(22);
    expect(overviewRes.body.data.beds.general.total).toBe(180);
    expect(overviewRes.body.data.beds.icu.available).toBe(5);
    expect(overviewRes.body.data.beds.icu.total).toBe(24);
    expect(bedsRes.body.data.general.available).toBe(22);
    expect(bedsRes.body.data.icu.available).toBe(5);

    const bedAuditCount = await AuditLog.countDocuments({
      hospitalId: h1._id,
      eventType: 'BED_REPORT_RECORDED'
    });
    expect(bedAuditCount).toBeGreaterThanOrEqual(1);

    // 5. In-app warning thresholds (T-08)
    await request(app)
      .patch('/api/v1/admin/workspace/settings')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ data: { icuWarningThreshold: 5, generalWarningBelowPct: 15 } });

    const warnedRes = await request(app)
      .get('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(warnedRes.body.data.warnings.icuLow).toBe(true);
    expect(warnedRes.body.data.warnings.generalLow).toBe(true);

    // 6. demo:age-beds triggers stale banner
    process.env.DEMO_MODE = 'true';
    await ageDemoBeds({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_test', hospitalId: h1._id, hoursAgo: 3 });
    const staleRes = await request(app)
      .get('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(staleRes.body.data.isStale).toBe(true);
    expect(staleRes.body.data.staleBannerText).toMatch(/^Stale: last reported 3 hours ago/);
  });
});
