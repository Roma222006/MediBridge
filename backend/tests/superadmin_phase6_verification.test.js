const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const CredentialDocument = require('../src/models/CredentialDocument');
const AuditLog = require('../src/models/AuditLog');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function login(email, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Super-Admin Phase 6 Gate: Stage-2 Doctor Registration-Check Queue, Idempotency & Credential Reset Sync', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. Stage-1 prerequisite enforced, Stage-2 queue/check/return + idempotency + audit + Stage-2 reset on regNumber edit', async () => {
    await User.create({
      email: 'sa.p6@medibridge.example',
      phone: '+919000006001',
      password: 'Password123!',
      role: 'super_admin'
    });
    const saToken = await login('sa.p6@medibridge.example', 'Password123!');

    const hospital = await Hospital.create({
      name: 'Stage2 Verification Hospital',
      type: 'tertiary',
      licenseNumber: 'DEMO-LIC-P6-001',
      phone: '+919000006010',
      email: 's2hosp@medibridge.example',
      address: { city: 'Salem', district: 'Salem', state: 'Tamil Nadu', pincode: '636001' },
      location: { type: 'Point', coordinates: [78.146, 11.664] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    await User.create({
      email: 'ha.p6@medibridge.example',
      phone: '+919000006002',
      password: 'Password123!',
      role: 'hospital_admin',
      hospitalId: hospital._id
    });
    const haToken = await login('ha.p6@medibridge.example', 'Password123!');

    const docUser = await User.create({
      email: 'doc.p6@medibridge.example',
      phone: '+919000006003',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital._id
    });
    const docToken = await login('doc.p6@medibridge.example', 'Password123!');

    const doctor = await Doctor.create({
      hospitalId: hospital._id,
      userId: docUser._id,
      name: 'Dr. Lavanya Queue',
      specialty: 'Pediatrics',
      qualifications: 'MBBS, DCH',
      regNumber: 'DEMO-REG-P601',
      councilName: 'Demo Medical Council',
      verificationStatus: 'SUBMITTED',
      reviewStage: 'HOSPITAL_STAGE',
      consultationFee: 450
    });

    await CredentialDocument.create({
      doctorId: doctor._id,
      type: 'registration_certificate',
      fileName: 'lavanya-reg.pdf',
      fileSize: 2048,
      mimeType: 'application/pdf',
      storageKey: 'credentials/demo/lavanya-reg.pdf',
      sha256: 'abc123def456',
      uploadedBy: docUser._id,
      isCurrent: true
    });

    // Hospital admin cannot access super-admin registration queue (403)
    const haDenied = await request(app)
      .get('/api/v1/super-admin/doctors/registration-checks')
      .set('Authorization', `Bearer ${haToken}`);
    expect(haDenied.status).toBe(403);

    // Stage 2 check blocked while Stage 1 not completed
    const earlyCheck = await request(app)
      .post(`/api/v1/super-admin/doctors/${doctor._id}/registration-check`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(earlyCheck.status).toBe(409);
    expect(earlyCheck.body.error.code).toBe('STAGE1_EMPLOYMENT_REQUIRED');

    // Stage 1: Hospital admin confirms employment
    const s1 = await request(app)
      .post(`/api/v1/admin/doctors/${doctor._id}/verify-hospital`)
      .set('Authorization', `Bearer ${haToken}`)
      .send({ comments: 'Employment confirmed by HR' });
    expect(s1.status).toBe(200);

    // Queue now shows Dr. Lavanya with metadata & counts summing cleanly
    const queueRes = await request(app)
      .get('/api/v1/super-admin/doctors/registration-checks?status=QUEUE')
      .set('Authorization', `Bearer ${saToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.doctors.length).toBe(1);
    const queuedDoc = queueRes.body.data.doctors[0];
    expect(queuedDoc.regNumber).toBe('DEMO-REG-P601');
    expect(queuedDoc.documents.length).toBe(1);
    expect(queuedDoc.documents[0].fileName).toBe('lavanya-reg.pdf');
    expect(queueRes.body.data.counts.awaitingRegistrationCheck).toBe(1);
    expect(queueRes.body.data.counts.totalDoctors).toBe(1);

    // Stage 2: Super-Admin marks registration checked with idempotency
    const checkKey = 'p6-reg-check-1';
    const checkRes = await request(app)
      .post(`/api/v1/super-admin/doctors/${doctor._id}/registration-check`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', checkKey)
      .send({ lookupSource: 'Demo Council Portal', comments: 'Matches register' });
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.data.verificationStatus).toBe('VERIFIED');
    expect(checkRes.body.data.reviewStage).toBe('COMPLETED');
    expect(checkRes.body.data.verificationBadgeText).toContain('Registration checked on');

    // Idempotent replay does NOT duplicate AuditLog
    await request(app)
      .post(`/api/v1/super-admin/doctors/${doctor._id}/registration-check`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', checkKey)
      .send({ lookupSource: 'Demo Council Portal', comments: 'Matches register' });
    expect(
      await AuditLog.countDocuments({ eventType: 'DOCTOR_REGISTRATION_CHECKED', resourceId: doctor._id.toString() })
    ).toBe(1);

    // Doctor edits regNumber -> Stage 2 resets cleanly & metrics reflect it
    const editRes = await request(app)
      .patch('/api/v1/doctor/profile')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ regNumber: 'DEMO-REG-P602' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.verificationStatus).toBe('SUBMITTED');
    expect(editRes.body.data.registrationCheckedAt).toBeNull();

    const afterResetQueue = await request(app)
      .get('/api/v1/super-admin/doctors/registration-checks?status=All')
      .set('Authorization', `Bearer ${saToken}`);
    expect(afterResetQueue.body.data.counts.registrationChecked).toBe(0);
    expect(afterResetQueue.body.data.counts.awaitingEmploymentConfirmation).toBe(1);

    // Confirm Stage 1 again, then return with mandatory reason
    await request(app)
      .post(`/api/v1/admin/doctors/${doctor._id}/verify-hospital`)
      .set('Authorization', `Bearer ${haToken}`)
      .send({ comments: 'Re-confirmed' });

    const missingReason = await request(app)
      .post(`/api/v1/super-admin/doctors/${doctor._id}/registration-return`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(missingReason.status).toBe(400);

    const retRes = await request(app)
      .post(`/api/v1/super-admin/doctors/${doctor._id}/registration-return`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p6-reg-return-1')
      .send({ reason: 'Certificate image blurry' });
    expect(retRes.status).toBe(200);
    expect(retRes.body.data.verificationStatus).toBe('ADDITIONAL_INFO_REQUIRED');
    expect(retRes.body.data.reviewStage).toBe('HOSPITAL_STAGE');
  });
});
