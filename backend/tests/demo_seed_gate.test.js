const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const { seedDemo, SEED_BATCH } = require('../../scripts/seed-demo');
const { resetDemo } = require('../../scripts/demo-reset');
const verifySeedIntegrity = require('../src/seeds/verifySeedIntegrity');

const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const PatientProfile = require('../src/models/PatientProfile');
const Referral = require('../src/models/Referral');
const HealthRecord = require('../src/models/HealthRecord');
const ConsentArtifact = require('../src/models/ConsentArtifact');
const ConsultationNote = require('../src/models/ConsultationNote');
const Prescription = require('../src/models/Prescription');
const PatientAccessLog = require('../src/models/PatientAccessLog');

const { getTodayIST } = require('../src/utils/dateTime');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

describe('Demo Seed & Reset Gate (Part 1 Panel Demo Scenarios)', () => {
  const prevDemoMode = process.env.DEMO_MODE;

  beforeEach(async () => {
    await clearTestDB();
    process.env.DEMO_MODE = 'true';
  });

  afterEach(() => {
    process.env.DEMO_MODE = prevDemoMode;
  });

  test('1. Refuses seedDemo/resetDemo outside DEMO_MODE=true or non-demo DB, and reset preserves non-demo data', async () => {
    process.env.DEMO_MODE = 'false';
    await expect(seedDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_demo' })).rejects.toThrow(
      /DEMO_MODE=true/
    );
    await expect(resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_demo' })).rejects.toThrow(
      /DEMO_MODE=true/
    );

    process.env.DEMO_MODE = 'true';
    await expect(seedDemo({ mongoUri: 'mongodb://127.0.0.1:27017/production_cluster' })).rejects.toThrow(
      /allowed demo database pattern/
    );

    // Non-demo record must survive demo-reset
    const nonDemoHosp = await Hospital.create({
      name: 'Permanent Non-Demo Hospital',
      licenseNumber: 'NONDEMO-001',
      type: 'private',
      location: { type: 'Point', coordinates: [77.0, 11.0] },
      address: { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641001' },
      phone: '+91-422-1111111',
      isDemo: false,
      seedBatch: null
    });

    await resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_test' });

    const stillExists = await Hospital.findById(nonDemoHosp._id).lean();
    expect(stillExists).toBeTruthy();
    expect(stillExists.name).toBe('Permanent Non-Demo Hospital');
  });

  test('2. Verifies fictional demo-v1 cast, empty clinical fields, synthetic vault text & seed integrity', async () => {
    const summary = await resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_test' });
    expect(summary.seedBatch).toBe(SEED_BATCH);

    const integrity = await verifySeedIntegrity();
    expect(integrity.passed).toBe(true);
    expect(integrity.errorCount).toBe(0);

    const [hospitals, doctors, notes, prescriptions, consents] = await Promise.all([
      Hospital.find({ seedBatch: SEED_BATCH }).lean(),
      Doctor.find({ seedBatch: SEED_BATCH }).lean(),
      ConsultationNote.find({}).lean(),
      Prescription.find({}).lean(),
      ConsentArtifact.find({}).lean()
    ]);

    expect(hospitals.map((h) => h.name).sort()).toEqual([
      'Greenfield District Hospital',
      'Lakeview Care Hospital',
      'Riverside Care Hospital'
    ]);
    expect(hospitals.every((h) => h.isDemo === true && h.seedBatch === 'demo-v1')).toBe(true);
    expect(doctors.every((d) => /^DEMO-REG-\d{4}$/.test(d.regNumber) && d.isDemo && d.seedBatch === 'demo-v1')).toBe(
      true
    );

    // Clinical fields start empty & zero consents granted initially
    expect(notes).toHaveLength(0);
    expect(prescriptions).toHaveLength(0);
    expect(consents).toHaveLength(0);

    // Patient C synthetic files contain the exact non-clinical disclaimer string
    const patCUser = await User.findOne({ email: 'patient.c@medibridge.example' }).lean();
    const patCRecords = await HealthRecord.find({ ownerUserId: patCUser._id })
      .select('+fileDataBase64')
      .lean();
    expect(patCRecords).toHaveLength(2);
    for (const rec of patCRecords) {
      expect(rec.isDemo).toBe(true);
      expect(rec.seedBatch).toBe('demo-v1');
      const decoded = Buffer.from(rec.fileDataBase64, 'base64').toString('utf8');
      expect(decoded).toContain('Synthetic sample, no medical content');
    }
  });

  test('3. Live scenarios pass: Last-Slot race, Day+2 Cover, Consent lifecycle, H3 Referral transitions, Stage-2 Verification & H2 Isolation', async () => {
    const seeded = await resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_test' });

    const loginAs = async (email, password) => {
      const res = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(res.status).toBe(200);
      return res.body.data.tokens.accessToken;
    };

    const [tokenSuper, tokenAdminH1, tokenMeera, tokenPatA, tokenPatB, tokenPatC, tokenLavanya] = await Promise.all([
      loginAs('superadmin.demo@medibridge.example', 'DemoSuperPass123!'),
      loginAs('admin.h1@medibridge.example', 'DemoAdminPass123!'),
      loginAs('dr.meera@medibridge.example', 'DemoDocPass123!'),
      loginAs('patient.a@medibridge.example', 'DemoPatPass123!'),
      loginAs('patient.b@medibridge.example', 'DemoPatPass123!'),
      loginAs('patient.c@medibridge.example', 'DemoPatPass123!'),
      loginAs('dr.lavanya@medibridge.example', 'DemoDocPass123!')
    ]);

    const [patAUser, patBUser, patCUser, drMeera, drKarthik, drLavanya, drArun] = await Promise.all([
      User.findOne({ email: 'patient.a@medibridge.example' }),
      User.findOne({ email: 'patient.b@medibridge.example' }),
      User.findOne({ email: 'patient.c@medibridge.example' }),
      Doctor.findOne({ regNumber: 'DEMO-REG-0001' }),
      Doctor.findOne({ regNumber: 'DEMO-REG-0002' }),
      Doctor.findOne({ regNumber: 'DEMO-REG-0003' }),
      Doctor.findOne({ regNumber: 'DEMO-REG-0004' })
    ]);

    const [patAProfile, patBProfile, patCProfile] = await Promise.all([
      PatientProfile.findOne({ userId: patAUser._id, isDefault: true }),
      PatientProfile.findOne({ userId: patBUser._id, isDefault: true }),
      PatientProfile.findOne({ userId: patCUser._id, isDefault: true })
    ]);

    // A) Last-slot race on Tomorrow 10:00
    const tomorrow = getTodayIST(1);
    const tomorrowOpenSlots = await Slot.find({
      doctorId: drMeera._id,
      date: tomorrow,
      status: 'AVAILABLE'
    }).lean();
    expect(tomorrowOpenSlots).toHaveLength(1);
    expect(tomorrowOpenSlots[0].startTime).toBe('10:00');

    const [raceResA, raceResB] = await Promise.all([
      request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${tokenPatA}`)
        .send({ slotId: tomorrowOpenSlots[0]._id.toString(), patientProfileId: patAProfile._id.toString() }),
      request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${tokenPatB}`)
        .send({ slotId: tomorrowOpenSlots[0]._id.toString(), patientProfileId: patBProfile._id.toString() })
    ]);
    const raceStatuses = [raceResA.status, raceResB.status].sort();
    expect(raceStatuses).toEqual([201, 409]);

    // B) Day+2 Cover request -> approve -> 3 patients move cleanly preserving CONFIRMED
    const dayPlus2 = getTodayIST(2);
    const previewRes = await request(app)
      .get(`/api/v1/doctor/leave-requests/preview?startDate=${dayPlus2}&endDate=${dayPlus2}`)
      .set('Authorization', `Bearer ${tokenMeera}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.affectedCount).toBe(3);
    expect(previewRes.body.data.coveringCandidates.some((c) => c.id.toString() === drKarthik._id.toString())).toBe(
      true
    );

    const reqLeaveRes = await request(app)
      .post('/api/v1/doctor/leave-request')
      .set('Authorization', `Bearer ${tokenMeera}`)
      .send({
        startDate: dayPlus2,
        endDate: dayPlus2,
        reason: 'Conference duty',
        coveringDoctorId: drKarthik._id.toString()
      });
    expect(reqLeaveRes.status).toBe(201);

    const approveLeaveRes = await request(app)
      .patch(`/api/v1/admin/leave-requests/${reqLeaveRes.body.data._id}/record`)
      .set('Authorization', `Bearer ${tokenAdminH1}`)
      .send({
        coveringDoctorId: drKarthik._id.toString(),
        idempotencyKey: 'demo-test-approve-cover-1'
      });
    expect(approveLeaveRes.status).toBe(200);

    const movedAppts = await Appointment.find({
      doctorId: drKarthik._id,
      date: dayPlus2,
      status: 'CONFIRMED'
    }).lean();
    expect(movedAppts).toHaveLength(3);
    expect(movedAppts.every((a) => a.coveringForDoctorId.toString() === drMeera._id.toString())).toBe(true);

    // C) Patient C Consent: denied -> grant 24h -> allowed -> revoke -> denied
    const deniedBefore = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${patCProfile._id}`)
      .set('Authorization', `Bearer ${tokenMeera}`);
    expect(deniedBefore.status).toBe(403);

    const grantRes = await request(app)
      .post('/api/v1/vault/consent')
      .set('Authorization', `Bearer ${tokenPatC}`)
      .send({
        patientProfileId: patCProfile._id.toString(),
        doctorId: drMeera._id.toString(),
        purpose: 'Cardiology review',
        durationHours: 24
      });
    expect(grantRes.status).toBe(201);

    const allowedDuring = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${patCProfile._id}`)
      .set('Authorization', `Bearer ${tokenMeera}`);
    expect(allowedDuring.status).toBe(200);
    expect(allowedDuring.body.data).toHaveLength(2);

    const revokeRes = await request(app)
      .patch(`/api/v1/vault/consent/${grantRes.body.data._id}/revoke`)
      .set('Authorization', `Bearer ${tokenPatC}`)
      .send({ reason: 'Consultation completed' });
    expect(revokeRes.status).toBe(200);

    const deniedAfter = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${patCProfile._id}`)
      .set('Authorization', `Bearer ${tokenMeera}`);
    expect(deniedAfter.status).toBe(403);

    const accessLogs = await PatientAccessLog.find({ patientProfileId: patCProfile._id }).lean();
    expect(accessLogs.some((l) => l.accessGranted === true)).toBe(true);
    expect(accessLogs.some((l) => l.accessGranted === false)).toBe(true);

    // D) Incoming Referral transitions: SENT -> ACCEPTED -> ARRIVED -> COMPLETED
    const refId = seeded.h1ReferralId.toString();
    const initialRef = await Referral.findById(refId).lean();
    expect(initialRef.status).toBe('SENT');

    const accRes = await request(app)
      .patch(`/api/v1/referrals/${refId}/accept`)
      .set('Authorization', `Bearer ${tokenMeera}`)
      .send({ idempotencyKey: 'demo-ref-acc-1' });
    expect(accRes.status).toBe(200);
    expect(accRes.body.data.status).toBe('ACCEPTED');

    const arrRes = await request(app)
      .patch(`/api/v1/referrals/${refId}/arrive`)
      .set('Authorization', `Bearer ${tokenMeera}`)
      .send({ idempotencyKey: 'demo-ref-arr-1' });
    expect(arrRes.status).toBe(200);
    expect(arrRes.body.data.status).toBe('ARRIVED');

    const compRes = await request(app)
      .patch(`/api/v1/referrals/${refId}/complete`)
      .set('Authorization', `Bearer ${tokenMeera}`)
      .send({ idempotencyKey: 'demo-ref-comp-1' });
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.status).toBe('COMPLETED');

    // E) Two-stage verification on Dr. Lavanya (Stage 2 pending -> Registration checked)
    expect(drLavanya.verificationStatus).toBe('UNDER_REVIEW');
    expect(drLavanya.reviewStage).toBe('PLATFORM_STAGE');
    const stage2Res = await request(app)
      .post(`/api/v1/admin/doctors/${drLavanya._id}/verify-platform`)
      .set('Authorization', `Bearer ${tokenSuper}`)
      .send({ comments: 'Registry number checked live in demo.' });
    expect(stage2Res.status).toBe(200);

    const lavanyaProfileRes = await request(app)
      .get('/api/v1/doctor/profile')
      .set('Authorization', `Bearer ${tokenLavanya}`);
    expect(lavanyaProfileRes.status).toBe(200);
    expect(lavanyaProfileRes.body.data.verificationBadgeText).toMatch(/^Registration checked on /);

    // F) Cross-hospital Isolation: H1 Admin & Dr. Meera receive 404 on H2 objects
    const h1AdminOnH2Doc = await request(app)
      .patch(`/api/v1/admin/doctors/${drArun._id}`)
      .set('Authorization', `Bearer ${tokenAdminH1}`)
      .send({ consultationFee: 999 });
    expect(h1AdminOnH2Doc.status).toBe(404);

    const h1DocOnH2Appt = await request(app)
      .get(`/api/v1/doctor/appointments/${seeded.h2AppointmentId}/notes`)
      .set('Authorization', `Bearer ${tokenMeera}`);
    expect(h1DocOnH2Appt.status).toBe(404);

    const h1DocOnH2Ref = await request(app)
      .patch(`/api/v1/referrals/${seeded.h2ReferralId}/accept`)
      .set('Authorization', `Bearer ${tokenMeera}`)
      .send({ idempotencyKey: 'cross-tenant-ref' });
    expect(h1DocOnH2Ref.status).toBe(404);
  });
});
