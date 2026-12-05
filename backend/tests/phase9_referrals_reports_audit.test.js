const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const Referral = require('../src/models/Referral');
const Notification = require('../src/models/Notification');
const AuditLog = require('../src/models/AuditLog');
const OutboxEvent = require('../src/models/OutboxEvent');
const PatientProfile = require('../src/models/PatientProfile');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const { addDaysToDateStr, getTodayIST } = require('../src/utils/dateTime');

const TODAY = getTodayIST(0);
const DAYS_10_AGO = addDaysToDateStr(TODAY, -10);
const DAYS_60_AGO = addDaysToDateStr(TODAY, -60);
const FUTURE_2 = addDaysToDateStr(TODAY, 2);

let h1, h2, h1Admin, h2Admin, superAdmin, patUser, patProfile, docH1, docH2, srvH1, srvH2;
let h1AdminToken, h2AdminToken, superToken, patToken, docH2Token;

beforeAll(async () => {
  await setupTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

beforeEach(async () => {
  await clearTestDB();

  h1 = await Hospital.create({
    name: 'Riverside Care Hospital',
    licenseNumber: 'DEMO-LIC-0001',
    type: 'tertiary',
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    location: { type: 'Point', coordinates: [76.96, 11.01] },
    address: { city: 'Demo City', district: 'Coimbatore', pincode: '641001' },
    phone: '+91 00000 00001'
  });

  h2 = await Hospital.create({
    name: 'Lakeview General Hospital',
    licenseNumber: 'DEMO-LIC-0002',
    type: 'tertiary',
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    location: { type: 'Point', coordinates: [76.99, 11.03] },
    address: { city: 'Demo City', district: 'Coimbatore', pincode: '641002' },
    phone: '+91 00000 00002'
  });

  superAdmin = await User.create({
    email: 'super.p9@demo.medibridge.test',
    phone: '+910000000900',
    password: 'Password123!',
    role: 'super_admin'
  });
  h1Admin = await User.create({
    email: 'admin.h1.p9@demo.medibridge.test',
    phone: '+910000000901',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: h1._id
  });
  h2Admin = await User.create({
    email: 'admin.h2.p9@demo.medibridge.test',
    phone: '+910000000902',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: h2._id
  });

  patUser = await User.create({
    email: 'pat.p9@demo.medibridge.test',
    phone: '+910000000903',
    password: 'Password123!',
    role: 'patient'
  });
  patProfile = await PatientProfile.create({
    userId: patUser._id,
    fullName: 'Meenakshi R',
    dateOfBirth: '1987-04-20',
    gender: 'female',
    relationship: 'self',
    isDefault: true
  });

  const doc1User = await User.create({
    email: 'doc1.p9@demo.medibridge.test',
    phone: '+910000000911',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: h1._id
  });
  const doc2User = await User.create({
    email: 'doc2.p9@demo.medibridge.test',
    phone: '+910000000912',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: h2._id
  });

  docH1 = await Doctor.create({
    userId: doc1User._id,
    hospitalId: h1._id,
    name: 'Dr. Meera Raman',
    specialty: 'Cardiology',
    qualifications: 'MD, DM',
    regNumber: 'DEMO-REG-9001',
    consultationFee: 700,
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED'
  });
  docH2 = await Doctor.create({
    userId: doc2User._id,
    hospitalId: h2._id,
    name: 'Dr. Arun P',
    specialty: 'General Medicine',
    qualifications: 'MD',
    regNumber: 'DEMO-REG-9002',
    consultationFee: 500,
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED'
  });
  await Doctor.create({
    userId: h2Admin._id,
    hospitalId: h2._id,
    name: 'Dr. Priya M',
    specialty: 'General Medicine',
    qualifications: 'MD',
    regNumber: 'DEMO-REG-9003',
    consultationFee: 500,
    verificationStatus: 'UNDER_REVIEW',
    reviewStage: 'PLATFORM_STAGE'
  });

  srvH1 = await Service.create({
    hospitalId: h1._id,
    name: 'Cardiology OPD',
    code: 'DEMO-SRV-901',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 700
  });
  srvH2 = await Service.create({
    hospitalId: h2._id,
    name: 'General Medicine OPD',
    code: 'DEMO-SRV-902',
    category: 'consultation',
    specialty: 'General Medicine',
    price: 500
  });

  h1AdminToken = (await authService.generateTokens(h1Admin)).accessToken;
  h2AdminToken = (await authService.generateTokens(h2Admin)).accessToken;
  superToken = (await authService.generateTokens(superAdmin)).accessToken;
  patToken = (await authService.generateTokens(patUser)).accessToken;
  docH2Token = (await authService.generateTokens(doc2User)).accessToken;
});

describe('Phase 9 (R-01..R-06, M-01..M-08, U-01..U-07, Notifications)', () => {
  it('enforces 409 on non-SENT referral accept/decline by admin and audits/notifies sender idempotently on SENT (R-01, R-06)', async () => {
    const refExpired = await Referral.create({
      referralNumber: 'REF-20261201-EX01',
      patientProfileId: patProfile._id,
      referringHospitalId: h2._id,
      referringDoctorId: docH2.userId,
      receivingHospitalId: h1._id,
      targetSpecialty: 'Cardiology',
      clinicalSummary: 'Synthetic clinical note',
      status: 'EXPIRED',
      priority: 'URGENT',
      responseDeadlineAt: new Date(Date.now() + 2 * 3600 * 1000),
      dedupeKey: 'p9-dedupe-exp-1'
    });
    const refSent = await Referral.create({
      referralNumber: 'REF-20261205-SN01',
      patientProfileId: patProfile._id,
      referringHospitalId: h2._id,
      referringDoctorId: docH2.userId,
      receivingHospitalId: h1._id,
      targetSpecialty: 'Cardiology',
      clinicalSummary: 'Synthetic referral case',
      status: 'SENT',
      priority: 'CRITICAL',
      responseDeadlineAt: new Date(Date.now() + 2 * 3600 * 1000),
      dedupeKey: 'p9-dedupe-sent-1'
    });

    // Accept on EXPIRED returns 409
    const expiredRes = await request(app)
      .patch(`/api/v1/referrals/${refExpired._id}/accept`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({});
    expect(expiredRes.status).toBe(409);

    // Decline on EXPIRED returns 409
    const declineExpired = await request(app)
      .patch(`/api/v1/referrals/${refExpired._id}/reject`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ reason: 'Test' });
    expect(declineExpired.status).toBe(409);

    // Accept on SENT succeeds and notifies sender once (idempotent with key)
    const acceptKey = 'ref-acc-idem-9';
    const acc1 = await request(app)
      .patch(`/api/v1/referrals/${refSent._id}/accept`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .set('Idempotency-Key', acceptKey)
      .send({});
    expect(acc1.status).toBe(200);
    expect(acc1.body.data.status).toBe('ACCEPTED');

    const accReplay = await request(app)
      .patch(`/api/v1/referrals/${refSent._id}/accept`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .set('Idempotency-Key', acceptKey)
      .send({});
    expect(accReplay.status).toBe(200);
    expect(accReplay.body.data.status).toBe('ACCEPTED');

    // Sender notified once
    const senderNotifs = await Notification.find({ userId: docH2.userId, type: 'REFERRAL_STATUS' }).lean();
    expect(senderNotifs).toHaveLength(1);

    // AuditLog recorded once
    const refAudits = await AuditLog.find({ eventType: 'REFERRAL_ACCEPTED', resourceId: refSent._id.toString() }).lean();
    expect(refAudits).toHaveLength(1);
    expect(refAudits[0].beforeState).toEqual({ status: 'SENT' });
    expect(refAudits[0].afterState).toEqual({ status: 'ACCEPTED' });
  });

  it('changes report values by period and ensures sum of hospitals matches super-admin report (M-01..M-08, Gate 9)', async () => {
    const s1 = await Slot.create({ hospitalId: h1._id, doctorId: docH1._id, serviceId: srvH1._id, date: DAYS_10_AGO, startTime: '09:00', endTime: '09:30', status: 'BOOKED' });
    const s2 = await Slot.create({ hospitalId: h1._id, doctorId: docH1._id, serviceId: srvH1._id, date: DAYS_60_AGO, startTime: '09:00', endTime: '09:30', status: 'BOOKED' });
    const s3 = await Slot.create({ hospitalId: h2._id, doctorId: docH2._id, serviceId: srvH2._id, date: DAYS_10_AGO, startTime: '10:00', endTime: '10:30', status: 'BOOKED' });

    await Appointment.create([
      { referenceNumber: 'MB-20261125-H101', hospitalId: h1._id, doctorId: docH1._id, serviceId: srvH1._id, slotId: s1._id, patientProfileId: patProfile._id, date: DAYS_10_AGO, startTime: '09:00', endTime: '09:30', consultationFee: 700, status: 'COMPLETED', type: 'consultation_in_person' },
      { referenceNumber: 'MB-20261006-H102', hospitalId: h1._id, doctorId: docH1._id, serviceId: srvH1._id, slotId: s2._id, patientProfileId: patProfile._id, date: DAYS_60_AGO, startTime: '09:00', endTime: '09:30', consultationFee: 700, status: 'CANCELLED', type: 'consultation_tele' },
      { referenceNumber: 'MB-20261125-H201', hospitalId: h2._id, doctorId: docH2._id, serviceId: srvH2._id, slotId: s3._id, patientProfileId: patProfile._id, date: DAYS_10_AGO, startTime: '10:00', endTime: '10:30', consultationFee: 500, status: 'COMPLETED', type: 'consultation_in_person' }
    ]);

    await Referral.create({
      referralNumber: 'REF-20261201-M901',
      patientProfileId: patProfile._id,
      referringHospitalId: h2._id,
      referringDoctorId: docH2.userId,
      receivingHospitalId: h1._id,
      targetSpecialty: 'Cardiology',
      clinicalSummary: 'Synthetic',
      status: 'SENT',
      responseDeadlineAt: new Date(Date.now() + 2 * 3600 * 1000),
      dedupeKey: 'p9-dedupe-rep-1'
    });

    const [repH1_30d, repH1_90d, repH2_30d, superRep_30d] = await Promise.all([
      request(app).get('/api/v1/admin/reports?period=30d').set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).get('/api/v1/admin/reports?period=90d').set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).get('/api/v1/admin/reports?period=30d').set('Authorization', `Bearer ${h2AdminToken}`),
      request(app).get('/api/v1/super-admin/reports?period=30d').set('Authorization', `Bearer ${superToken}`)
    ]);

    expect(repH1_30d.status).toBe(200);
    expect(repH1_90d.status).toBe(200);
    expect(repH2_30d.status).toBe(200);
    expect(superRep_30d.status).toBe(200);

    // Period sensitivity: 30d includes only DAYS_10_AGO (1 completed), 90d includes DAYS_60_AGO cancelled as well (total 2 past)
    expect(repH1_30d.body.data.appointments.pastTotal).toBe(1);
    expect(repH1_90d.body.data.appointments.pastTotal).toBe(2);
    expect(repH1_90d.body.data.appointments.cancelled).toBe(1);

    // Sum of hospital reports equals Super-Admin report!
    const sumCompleted30 = repH1_30d.body.data.appointments.completed + repH2_30d.body.data.appointments.completed;
    const sumReferralsDispatched30 = repH1_30d.body.data.referrals.dispatched + repH2_30d.body.data.referrals.dispatched;
    const sumDoctorsTotal = repH1_30d.body.data.doctors.total + repH2_30d.body.data.doctors.total;
    const sumCheckedDoctors = repH1_30d.body.data.doctors.registrationChecked + repH2_30d.body.data.doctors.registrationChecked;

    expect(sumCompleted30).toBe(superRep_30d.body.data.appointments.inPeriod.completed);
    expect(sumReferralsDispatched30).toBe(superRep_30d.body.data.referrals.inPeriod.dispatched);
    expect(sumDoctorsTotal).toBe(superRep_30d.body.data.practitioners.allTime.total);
    expect(sumCheckedDoctors).toBe(superRep_30d.body.data.practitioners.allTime.registrationChecked);

    // Report CSV export is audited
    const expRes = await request(app)
      .post('/api/v1/admin/reports/export')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ period: '30d', department: 'All', format: 'csv' });
    expect(expRes.status).toBe(200);
    expect(await AuditLog.countDocuments({ hospitalId: h1._id, eventType: 'REPORTS_EXPORTED' })).toBe(1);
  });

  it('syncs hospital notifications unread count and rejects foreign hospital notifications (404)', async () => {
    // Dispatch a referral from H2 doctor -> H1 triggers admin Notification in H1
    const dispatchRes = await request(app)
      .post('/api/v1/referrals')
      .set('Authorization', `Bearer ${docH2Token}`)
      .send({
        patientProfileId: patProfile._id.toString(),
        receivingHospitalId: h1._id.toString(),
        targetSpecialty: 'Cardiology',
        clinicalSummary: 'Synthetic dispatch event',
        priority: 'URGENT'
      });
    expect(dispatchRes.status).toBe(201);

    const h1List = await request(app).get('/api/v1/admin/notifications').set('Authorization', `Bearer ${h1AdminToken}`);
    expect(h1List.status).toBe(200);
    expect(h1List.body.unreadCount).toBe(1);
    expect(h1List.body.data).toHaveLength(1);
    const nId = h1List.body.data[0]._id;

    // Foreign admin cannot read/mark H1 notification -> 404
    const foreignMark = await request(app)
      .patch(`/api/v1/admin/notifications/${nId}/read`)
      .set('Authorization', `Bearer ${h2AdminToken}`)
      .send({ isRead: true });
    expect(foreignMark.status).toBe(404);

    // H1 admin marks read -> unreadCount becomes 0
    const markRead = await request(app)
      .patch(`/api/v1/admin/notifications/${nId}/read`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ isRead: true });
    expect(markRead.status).toBe(200);
    expect(markRead.body.unreadCount).toBe(0);
  });

  it('chains audit SHA-256 hashes, merges SLOT_HELD+APPOINTMENT_CONFIRMED into APPOINTMENT_BOOKED, and detects DB tampering (U-01..U-07, Gate 9)', async () => {
    const futSlot = await Slot.create({
      hospitalId: h1._id,
      doctorId: docH1._id,
      serviceId: srvH1._id,
      date: FUTURE_2,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });

    // Hold + Confirm -> produces single APPOINTMENT_BOOKED event, zero SLOT_HELD
    await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ slotId: futSlot._id.toString(), patientProfileId: patProfile._id.toString() })
      .expect(200);

    await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${patToken}`)
      .set('Idempotency-Key', 'p9-book-1')
      .send({ slotId: futSlot._id.toString(), patientProfileId: patProfile._id.toString() })
      .expect(201);

    expect(await AuditLog.countDocuments({ hospitalId: h1._id, eventType: 'SLOT_HELD' })).toBe(0);
    expect(await AuditLog.countDocuments({ hospitalId: h1._id, eventType: 'APPOINTMENT_BOOKED' })).toBe(1);

    // Write another admin audit event so chain length >= 2
    await request(app)
      .post('/api/v1/admin/beds')
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ general: { total: 180, available: 22 }, icu: { total: 24, available: 5 } })
      .expect(200);

    const logsRes = await request(app).get('/api/v1/admin/audit-logs').set('Authorization', `Bearer ${h1AdminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.length).toBeGreaterThanOrEqual(2);
    expect(logsRes.body.data[0].hash).toMatch(/^[a-f0-9]{64}$/);
    expect(logsRes.body.summary.bedReports).toBe(1);

    // Verify clean chain passes
    const cleanVerify = await request(app).get('/api/v1/admin/audit-logs/verify').set('Authorization', `Bearer ${h1AdminToken}`);
    expect(cleanVerify.status).toBe(200);
    expect(cleanVerify.body.data.valid).toBe(true);
    expect(cleanVerify.body.data.checkedCount).toBeGreaterThanOrEqual(2);

    // Flip 1 byte directly in DB collection -> chain verification MUST fail!
    const targetAudit = await AuditLog.findOne({ hospitalId: h1._id, eventType: 'APPOINTMENT_BOOKED' }).lean();
    await AuditLog.collection.updateOne({ _id: targetAudit._id }, { $set: { action: 'BOOK_APPOINTMENX' } });

    const brokenVerify = await request(app).get('/api/v1/admin/audit-logs/verify').set('Authorization', `Bearer ${h1AdminToken}`);
    expect(brokenVerify.status).toBe(200);
    expect(brokenVerify.body.data.valid).toBe(false);
    expect(brokenVerify.body.data.brokenAtId).toBe(targetAudit._id.toString());
    expect(brokenVerify.body.data.reason).toBe('HASH_TAMPER_DETECTED');
  });
});
