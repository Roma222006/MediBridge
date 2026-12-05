const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const { seedDemo, SEED_BATCH } = require('../../scripts/seed-demo');
const { resetDemo } = require('../../scripts/demo-reset');
const { ageDemoBeds } = require('../../scripts/demo-age-beds');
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
    await expect(
      seedDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge', allowTestDb: false })
    ).rejects.toThrow(/must end with "_demo"/);
    await expect(
      resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge', allowTestDb: false })
    ).rejects.toThrow(/must end with "_demo"/);
    await expect(
      ageDemoBeds({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge', allowTestDb: false })
    ).rejects.toThrow(/must end with "_demo"/);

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
      'Breeze Coastal Clinic',
      'Deccan Heritage Trust Hospital',
      'Greenfield District Hospital',
      'Harborview Care Hospital',
      'Hilltop Multispecialty Clinic',
      'Lakeview Care Hospital',
      'Riverside Care Hospital',
      'Valley Medical Center'
    ]);
    expect(doctors).toHaveLength(12);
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
    expect(drLavanya.verificationStatus).toBe('DEMO_NOT_VERIFIED');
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

  test('4. Unified demo-v1 Super-Admin & H1 parity: 8 hospitals, 26 users, 12 doctors, 56/27 past appointments, 12/8 referrals, 30d/90d/all divergence, H1 beds/bell/audit & H3 stale incident', async () => {
    await resetDemo({ mongoUri: 'mongodb://127.0.0.1:27017/medibridge_test' });

    const loginAs = async (email, password) => {
      const res = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(res.status).toBe(200);
      return res.body.data.tokens.accessToken;
    };
    const [tokenSuper, tokenAdminH1] = await Promise.all([
      loginAs('superadmin.demo@medibridge.example', 'DemoSuperPass123!'),
      loginAs('admin.h1@medibridge.example', 'DemoAdminPass123!')
    ]);

    const [
      rep30,
      rep90,
      repAll,
      stage2Queue,
      monitorRes,
      searchRes,
      h1Rep30,
      h1Rep90,
      h1RepAll,
      h1NotifRes,
      h1AuditVerifyRes
    ] = await Promise.all([
      request(app).get('/api/v1/super-admin/reports?period=30d').set('Authorization', `Bearer ${tokenSuper}`),
      request(app).get('/api/v1/super-admin/reports?period=90d').set('Authorization', `Bearer ${tokenSuper}`),
      request(app).get('/api/v1/super-admin/reports?period=all').set('Authorization', `Bearer ${tokenSuper}`),
      request(app).get('/api/v1/super-admin/doctors/registration-checks').set('Authorization', `Bearer ${tokenSuper}`),
      request(app).get('/api/v1/super-admin/monitoring').set('Authorization', `Bearer ${tokenSuper}`),
      request(app).get('/api/v1/search?district=Erode'),
      request(app).get('/api/v1/admin/reports?period=30d').set('Authorization', `Bearer ${tokenAdminH1}`),
      request(app).get('/api/v1/admin/reports?period=90d').set('Authorization', `Bearer ${tokenAdminH1}`),
      request(app).get('/api/v1/admin/reports?period=all').set('Authorization', `Bearer ${tokenAdminH1}`),
      request(app).get('/api/v1/admin/notifications').set('Authorization', `Bearer ${tokenAdminH1}`),
      request(app).get('/api/v1/admin/audit-logs/verify').set('Authorization', `Bearer ${tokenAdminH1}`)
    ]);

    expect(rep30.status).toBe(200);
    expect(rep90.status).toBe(200);
    expect(repAll.status).toBe(200);

    const all = repAll.body.data;
    expect(all.hospitals.allTime.total).toBe(8);
    expect(all.users.allTime.total).toBe(26);
    expect(all.practitioners.allTime.total).toBe(12);
    expect(all.appointments.allTime.pastTotal).toBe(56);
    expect(all.referrals.allTime.dispatched).toBe(12);

    // Distinct 30d vs 90d vs all divergence (Platform)
    expect(rep30.body.data.appointments.inPeriod.pastTotal).toBe(20);
    expect(rep90.body.data.appointments.inPeriod.pastTotal).toBe(48);
    expect(all.appointments.inPeriod.pastTotal).toBe(56);
    expect(rep30.body.data.appointments.inPeriod.completed).toBe(16);
    expect(rep90.body.data.appointments.inPeriod.completed).toBe(39);
    expect(all.appointments.inPeriod.completed).toBe(46);
    expect(rep30.body.data.appointments.inPeriod.cancelled).toBe(4);
    expect(rep90.body.data.appointments.inPeriod.cancelled).toBe(9);
    expect(all.appointments.inPeriod.cancelled).toBe(10);
    expect(rep30.body.data.hospitals.inPeriod.submitted).toBe(2);
    expect(rep90.body.data.hospitals.inPeriod.submitted).toBe(5);
    expect(all.hospitals.inPeriod.submitted).toBe(8);
    expect(rep30.body.data.hospitals.inPeriod.approved).toBe(0);
    expect(rep90.body.data.hospitals.inPeriod.approved).toBe(2);
    expect(all.hospitals.inPeriod.approved).toBe(5);
    expect(rep30.body.data.users.inPeriod.total).toBe(7);
    expect(rep90.body.data.users.inPeriod.total).toBe(17);
    expect(all.users.inPeriod.total).toBe(26);
    expect(rep30.body.data.referrals.inPeriod.dispatched).toBe(5);
    expect(rep90.body.data.referrals.inPeriod.dispatched).toBe(11);
    expect(all.referrals.inPeriod.dispatched).toBe(12);

    // H1 Expected Reports (30d / 90d / all)
    expect(h1Rep30.status).toBe(200);
    expect(h1Rep90.status).toBe(200);
    expect(h1RepAll.status).toBe(200);
    expect(h1Rep30.body.data.appointments.pastTotal).toBe(10);
    expect(h1Rep90.body.data.appointments.pastTotal).toBe(23);
    expect(h1RepAll.body.data.appointments.pastTotal).toBe(27);
    expect(h1Rep30.body.data.appointments.completed).toBe(8);
    expect(h1Rep90.body.data.appointments.completed).toBe(19);
    expect(h1RepAll.body.data.appointments.completed).toBe(22);
    expect(h1Rep30.body.data.appointments.cancelled).toBe(2);
    expect(h1Rep90.body.data.appointments.cancelled).toBe(4);
    expect(h1RepAll.body.data.appointments.cancelled).toBe(5);
    expect(h1Rep30.body.data.appointments.teleconsult).toBe(2);
    expect(h1Rep90.body.data.appointments.teleconsult).toBe(5);
    expect(h1RepAll.body.data.appointments.teleconsult).toBe(6);
    expect(h1Rep30.body.data.doctors.leavesHandled).toBe(0);
    expect(h1Rep90.body.data.doctors.leavesHandled).toBe(1);
    expect(h1RepAll.body.data.doctors.leavesHandled).toBe(1);
    expect(h1Rep30.body.data.appointments.movedToCoverCount).toBe(0);
    expect(h1Rep90.body.data.appointments.movedToCoverCount).toBe(2);
    expect(h1RepAll.body.data.appointments.movedToCoverCount).toBe(2);
    expect(h1Rep30.body.data.referrals.dispatched).toBe(3);
    expect(h1Rep90.body.data.referrals.dispatched).toBe(7);
    expect(h1RepAll.body.data.referrals.dispatched).toBe(8);
    expect(h1RepAll.body.data.doctors.registrationChecked).toBe(1);
    expect(h1RepAll.body.data.doctors.employmentConfirmedOnly).toBe(3);
    expect(h1RepAll.body.data.doctors.awaitingEmploymentConfirmation).toBe(1);
    expect(h1RepAll.body.data.beds.general).toEqual(expect.objectContaining({ available: 22, total: 180 }));
    expect(h1RepAll.body.data.beds.icu).toEqual(expect.objectContaining({ available: 5, total: 24 }));

    // H1 Notifications Bell = 2 unread out of 4 total
    expect(h1NotifRes.status).toBe(200);
    expect(h1NotifRes.body.unreadCount).toBe(2);
    expect(h1NotifRes.body.data).toHaveLength(4);

    // H1 Audit chain >= 10 events & intact SHA-256 chain
    expect(h1AuditVerifyRes.status).toBe(200);
    expect(h1AuditVerifyRes.body.data.valid).toBe(true);
    expect(h1AuditVerifyRes.body.data.checkedCount).toBeGreaterThanOrEqual(10);

    // Stage-2 Doctor Registration Checks queue
    expect(stage2Queue.status).toBe(200);
    expect(stage2Queue.body.data.doctors.length).toBeGreaterThanOrEqual(3);
    expect(stage2Queue.body.data.doctors.some((d) => d.regNumber === 'DEMO-REG-0003')).toBe(true);

    // H3 3h-stale bed detection triggers DEGRADED monitoring status
    expect(monitorRes.status).toBe(200);
    expect(monitorRes.body.data.metrics.staleHospitalsCount).toBeGreaterThanOrEqual(1);

    // H5 SUSPENDED clinic excluded from public Erode search
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.some((h) => h.name === 'Hilltop Multispecialty Clinic')).toBe(false);
  });
});
