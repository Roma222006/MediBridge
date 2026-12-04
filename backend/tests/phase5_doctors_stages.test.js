const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');

async function createLogin(userData) {
  await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Phase 5 Gate: Doctor Stages, Idempotent Employment Confirmation & Single-Hospital Rule', () => {
  beforeAll(async () => {
    await setupTestDB();
  }, 40000);

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('enforces stage 1/2 parity with super-admin, omits regNumber for admin, confirms employment idempotently, blocks cross-tenant 404 & duplicate hospital 409', async () => {
    const h1 = await Hospital.create({
      name: 'Riverside Care Hospital',
      licenseNumber: 'DEMO-LIC-0001',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [77.0, 11.0] },
      address: { street: '12 Demo St', city: 'Demo City', district: 'Demo District', pincode: '600001' },
      phone: '+91 00000 00001',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true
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
      isActive: true
    });

    const superToken = await createLogin({
      email: 'super@demo.medibridge.test',
      phone: '+910000000001',
      password: 'DemoSuperPass123!',
      role: 'super_admin',
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const h1AdminToken = await createLogin({
      email: 'admin.h1@demo.medibridge.test',
      phone: '+910000000002',
      password: 'DemoAdminPass123!',
      role: 'hospital_admin',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const u1 = await User.create({
      email: 'dr.meera@demo.medibridge.test',
      phone: '+910000000011',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });
    const u2 = await User.create({
      email: 'dr.ishita@demo.medibridge.test',
      phone: '+910000000012',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });
    const u3 = await User.create({
      email: 'dr.arun@demo.medibridge.test',
      phone: '+910000000013',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h2._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const now = new Date();
    const docChecked = await Doctor.create({
      userId: u1._id,
      hospitalId: h1._id,
      name: 'Dr. Meera Raman',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-0001',
      consultationFee: 600,
      verificationStatus: 'VERIFIED',
      reviewStage: 'COMPLETED',
      employmentConfirmedAt: now,
      registrationCheckedAt: now,
      verifiedAt: now,
      isActive: true
    });

    const docAwaiting = await Doctor.create({
      userId: u2._id,
      hospitalId: h1._id,
      name: 'Dr. Ishita Nair',
      specialty: 'Paediatrics',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-0005',
      consultationFee: 500,
      verificationStatus: 'DEMO_NOT_VERIFIED',
      reviewStage: 'HOSPITAL_STAGE',
      isActive: true
    });

    const docH2 = await Doctor.create({
      userId: u3._id,
      hospitalId: h2._id,
      name: 'Dr. Arun Pillai',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-0006',
      consultationFee: 600,
      verificationStatus: 'DEMO_NOT_VERIFIED',
      reviewStage: 'HOSPITAL_STAGE',
      isActive: true
    });

    // 1. Admin list never exposes regNumber/qualifications, shows Demo not verified for DEMO_NOT_VERIFIED
    const adminDocsRes = await request(app)
      .get('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(adminDocsRes.status).toBe(200);
    expect(adminDocsRes.body.data.length).toBe(2);
    for (const d of adminDocsRes.body.data) {
      expect(d.regNumber).toBeUndefined();
      expect(d.qualifications).toBeUndefined();
    }
    const ishitaRow = adminDocsRes.body.data.find((d) => String(d._id) === String(docAwaiting._id));
    expect(ishitaRow.stage).toBe('AWAITING_EMPLOYMENT');
    expect(ishitaRow.verificationBadgeText).toBe('Demo, not verified');

    const meeraRow = adminDocsRes.body.data.find((d) => String(d._id) === String(docChecked._id));
    expect(meeraRow.stage).toBe('REGISTRATION_CHECKED');
    expect(meeraRow.verificationBadgeText).toMatch(/^Registration checked on /);

    // 2. Dashboard stage counts partition total cleanly & match Super-Admin platform metrics
    const overviewRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(overviewRes.body.data.metrics.doctorStages).toEqual({
      registrationChecked: 1,
      employmentConfirmed: 0,
      awaitingEmployment: 1
    });

    // 3. H1 admin gets 404 confirming H2 doctor
    const h2ConfirmRes = await request(app)
      .post(`/api/v1/admin/doctors/${docH2._id}/verify-hospital`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ idempotencyKey: 'cross-emp-1' });
    expect(h2ConfirmRes.status).toBe(404);

    // 4. Confirming employment twice is idempotent
    const confirm1 = await request(app)
      .post(`/api/v1/admin/doctors/${docAwaiting._id}/verify-hospital`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ idempotencyKey: 'emp-ishita-1' });
    expect(confirm1.status).toBe(200);
    expect(confirm1.body.data.stage).toBe('EMPLOYMENT_CONFIRMED');
    expect(confirm1.body.data.regNumber).toBeUndefined();

    const confirm2 = await request(app)
      .post(`/api/v1/admin/doctors/${docAwaiting._id}/verify-hospital`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ idempotencyKey: 'emp-ishita-2' });
    expect(confirm2.status).toBe(200);
    expect(confirm2.body.idempotent).toBe(true);

    const empAudits = await AuditLog.countDocuments({
      resourceId: docAwaiting._id.toString(),
      eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED'
    });
    expect(empAudits).toBe(1);

    const saNotifs = await Notification.countDocuments({ title: /Registration Check Queued/i });
    expect(saNotifs).toBe(1);

    // 5. Parity with Super-Admin reports
    const saReportRes = await request(app)
      .get('/api/v1/super-admin/reports?period=all')
      .set('Authorization', `Bearer ${superToken}`);
    expect(saReportRes.status).toBe(200);
    expect(saReportRes.body.data.practitioners.allTime.registrationChecked).toBe(1);
    expect(saReportRes.body.data.practitioners.allTime.awaitingRegistrationCheck).toBe(1);
    expect(saReportRes.body.data.practitioners.allTime.awaitingEmploymentConfirmation).toBe(1);

    // 6. One hospital per doctor (409 when creating doctor with email attached to H2)
    const dupAttachRes = await request(app)
      .post('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ name: 'Dr. Arun Pillai', email: 'dr.arun@demo.medibridge.test', specialty: 'Cardiology' });
    expect(dupAttachRes.status).toBe(409);
    expect(dupAttachRes.body.error.code).toBe('DOCTOR_ALREADY_ATTACHED');
  });
});
