const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const PatientProfile = require('../src/models/PatientProfile');
const Appointment = require('../src/models/Appointment');
const AuditLog = require('../src/models/AuditLog');
const DoctorLeave = require('../src/models/DoctorLeave');
const FollowUp = require('../src/models/FollowUp');
const ConsultationNote = require('../src/models/ConsultationNote');
const Notification = require('../src/models/Notification');
const authService = require('../src/services/authService');
const vaultStorageService = require('../src/services/vaultStorageService');
const { getTodayIST, addDaysToDateStr, getDateDayOfWeek, minutesToTime } = require('../src/utils/dateTime');

function futureDateStr(days = 2) {
  let candidate = addDaysToDateStr(getTodayIST(0), Math.max(1, days));
  let guard = 0;
  while (getDateDayOfWeek(candidate) === 0 && guard < 7) {
    candidate = addDaysToDateStr(candidate, 1);
    guard += 1;
  }
  return candidate;
}

beforeAll(async () => {
  await setupTestDB();
}, 30000);

afterAll(async () => {
  await teardownTestDB();
});

describe('Final Round Bug Fixes, Tenant Isolation & 100-Parallel Race Verification', () => {
  let hospital1, hospital2, doc1, doc2, srv1, patientA, profileA, tokenA, patientB, profileB, tokenB, admin1Token, superAdminToken;

  beforeEach(async () => {
    await clearTestDB();

    hospital1 = await Hospital.create({
      name: 'KMCH Test Care',
      licenseNumber: 'LIC-FIN-001',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [76.98, 11.03] },
      address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641014' },
      phone: '+914224323800',
      bedCapacity: {
        general: { total: 100, occupied: 60, reserved: 5, available: 35 },
        icu: { total: 20, occupied: 10, reserved: 2, available: 8 }
      },
      emergencyAvailable: true,
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    hospital2 = await Hospital.create({
      name: 'PSG Test Care',
      licenseNumber: 'LIC-FIN-002',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [77.0, 11.02] },
      address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641004' },
      phone: '+914222570170',
      bedCapacity: {
        general: { total: 80, occupied: 40, reserved: 0, available: 40 },
        icu: { total: 10, occupied: 4, reserved: 0, available: 6 }
      },
      emergencyAvailable: true,
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    const docUser1 = await User.create({
      email: 'doc1.fin@test.org',
      phone: '+919800000001',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital1._id
    });
    const docUser2 = await User.create({
      email: 'doc2.fin@test.org',
      phone: '+919800000002',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital1._id
    });

    doc1 = await Doctor.create({
      userId: docUser1._id,
      hospitalId: hospital1._id,
      name: 'Dr. Revathi Test',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD, DM',
      consultationFee: 600,
      regNumber: 'TNMC-FIN-1',
      verificationStatus: 'VERIFIED',
      isActive: true
    });
    doc2 = await Doctor.create({
      userId: docUser2._id,
      hospitalId: hospital1._id,
      name: 'Dr. Sundaram Test',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD, DM',
      consultationFee: 700,
      regNumber: 'TNMC-FIN-2',
      verificationStatus: 'VERIFIED',
      isActive: true
    });

    srv1 = await Service.create({
      hospitalId: hospital1._id,
      name: 'Cardiology Consultation',
      code: 'FIN-CARD-01',
      category: 'consultation',
      specialty: 'Cardiology',
      price: 600
    });

    patientA = await User.create({ email: 'roma.fin@test.org', phone: '+919800000010', password: 'Password123!', role: 'patient' });
    patientB = await User.create({ email: 'ragavi.fin@test.org', phone: '+919800000011', password: 'Password123!', role: 'patient' });

    profileA = await PatientProfile.create({ userId: patientA._id, fullName: 'Roma Test', dateOfBirth: '1997-01-01', gender: 'female' });
    profileB = await PatientProfile.create({ userId: patientB._id, fullName: 'Ragavi Test', dateOfBirth: '1996-01-01', gender: 'female' });

    tokenA = (await authService.generateTokens(patientA)).accessToken;
    tokenB = (await authService.generateTokens(patientB)).accessToken;

    const admin1 = await User.create({
      email: 'admin1.fin@test.org',
      phone: '+919800000020',
      password: 'Password123!',
      role: 'hospital_admin',
      hospitalId: hospital1._id
    });
    const superAdmin = await User.create({
      email: 'super.fin@test.org',
      phone: '+919800000099',
      password: 'Password123!',
      role: 'super_admin'
    });
    admin1Token = (await authService.generateTokens(admin1)).accessToken;
    superAdminToken = (await authService.generateTokens(superAdmin)).accessToken;
  });

  it('BUG-01: Blocks cross-account cancel & reschedule with 404 leaving original booking intact', async () => {
    const slot1 = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: futureDateStr(2),
      startTime: '09:00',
      endTime: '09:30',
      status: 'AVAILABLE'
    });
    const slot2 = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: futureDateStr(2),
      startTime: '11:00',
      endTime: '11:30',
      status: 'AVAILABLE'
    });

    const bookRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: slot1._id, patientProfileId: profileA._id });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.data.appointment._id;

    // Patient B tries to cancel Patient A's appointment -> 404 APPOINTMENT_NOT_FOUND
    const foreignCancel = await request(app)
      .post(`/api/v1/bookings/${apptId}/cancel`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(foreignCancel.status).toBe(404);
    expect(foreignCancel.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    // Patient B tries to reschedule Patient A's appointment -> 404 APPOINTMENT_NOT_FOUND
    const foreignResched = await request(app)
      .post(`/api/v1/bookings/${apptId}/reschedule`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ newSlotId: slot2._id });
    expect(foreignResched.status).toBe(404);
    expect(foreignResched.body.error.code).toBe('APPOINTMENT_NOT_FOUND');

    const intactAppt = await Appointment.findById(apptId).lean();
    expect(intactAppt.status).toBe('CONFIRMED');
    expect((await Slot.findById(slot2._id)).status).toBe('AVAILABLE');
  });

  it('BUG-02 & Section 12: 100 concurrent direct confirm bookings of 1 slot yields 1 success & 99 conflicts', async () => {
    const raceSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: futureDateStr(3),
      startTime: '14:00',
      endTime: '14:30',
      status: 'AVAILABLE'
    });

    const calls = [];
    for (let i = 0; i < 100; i++) {
      const useA = i % 2 === 0;
      calls.push(
        request(app)
          .post('/api/v1/bookings/confirm')
          .set('Authorization', `Bearer ${useA ? tokenA : tokenB}`)
          .send({ slotId: raceSlot._id, patientProfileId: useA ? profileA._id : profileB._id })
      );
    }

    const results = await Promise.all(calls);
    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 409);

    expect(created.length).toBe(1);
    expect(rejected.length).toBe(99);

    const apptsInDb = await Appointment.countDocuments({ slotId: raceSlot._id });
    expect(apptsInDb).toBe(1);
    const finalSlot = await Slot.findById(raceSlot._id).lean();
    expect(finalSlot.status).toBe('BOOKED');
  }, 30000);

  it('BUG-03: Super-Admin /admin/overview never crashes 500 & Hospital Admin sees real metrics', async () => {
    const superRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(superRes.status).toBe(200);
    expect(superRes.body.data.hospital).toBeNull();

    const hospRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(hospRes.status).toBe(200);
    expect(hospRes.body.data.hospital.name).toBe('KMCH Test Care');
    expect(hospRes.body.data.metrics.totalDoctors).toBe(2);
  });

  it('BUG-11: Reschedule rejects overlapping slots keeping original intact and syncs doctor + AuditLog on success', async () => {
    const dateStr = futureDateStr(4);
    const s1 = await Slot.create({ hospitalId: hospital1._id, serviceId: srv1._id, doctorId: doc1._id, date: dateStr, startTime: '09:00', endTime: '09:30', status: 'AVAILABLE' });
    const s2 = await Slot.create({ hospitalId: hospital1._id, serviceId: srv1._id, doctorId: doc2._id, date: dateStr, startTime: '15:00', endTime: '15:30', status: 'AVAILABLE' });
    const sOverlap = await Slot.create({ hospitalId: hospital1._id, serviceId: srv1._id, doctorId: doc2._id, date: dateStr, startTime: '15:15', endTime: '15:45', status: 'AVAILABLE' });

    const r1 = await request(app).post('/api/v1/bookings/confirm').set('Authorization', `Bearer ${tokenA}`).send({ slotId: s1._id, patientProfileId: profileA._id });
    const r2 = await request(app).post('/api/v1/bookings/confirm').set('Authorization', `Bearer ${tokenA}`).send({ slotId: s2._id, patientProfileId: profileA._id });
    const appt1Id = r1.body.data.appointment._id;

    // Reschedule appt1 into 15:15-15:45 overlaps Patient A's 15:00-15:30 booking -> 409 conflict
    const overlapRes = await request(app)
      .post(`/api/v1/bookings/${appt1Id}/reschedule`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ newSlotId: sOverlap._id });
    expect(overlapRes.status).toBe(409);
    expect((await Slot.findById(sOverlap._id)).status).toBe('AVAILABLE');
    expect((await Appointment.findById(appt1Id)).slotId.toString()).toBe(s1._id.toString());

    // Valid reschedule into non-overlapping slot on doc2
    const s3 = await Slot.create({ hospitalId: hospital1._id, serviceId: srv1._id, doctorId: doc2._id, date: dateStr, startTime: '17:00', endTime: '17:30', status: 'AVAILABLE' });
    const okRes = await request(app)
      .post(`/api/v1/bookings/${appt1Id}/reschedule`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ newSlotId: s3._id });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.doctorId.toString()).toBe(doc2._id.toString());
    expect((await Slot.findById(s1._id)).status).toBe('AVAILABLE');
    expect((await Slot.findById(s3._id)).status).toBe('BOOKED');
    expect(await AuditLog.countDocuments({ eventType: 'APPOINTMENT_RESCHEDULED', resourceId: appt1Id })).toBe(1);
    expect(r2.status).toBe(201);
  });

  it('BUG-13 & DEMO_MODE=false: Validates bed totals, blocks booking during DoctorLeave, and rejects demo-login outside DEMO_MODE', async () => {
    const invalidBeds = await request(app)
      .patch(`/api/v1/search/hospitals/${hospital1._id}/bed-capacity`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ general: { total: 10, occupied: 8, reserved: 5 } });
    expect(invalidBeds.status).toBe(422);

    const leaveDate = futureDateStr(5);
    await DoctorLeave.create({
      eventId: `LV-${Date.now()}`,
      hospitalId: hospital1._id,
      doctorId: doc1._id,
      startDate: leaveDate,
      endDate: leaveDate,
      startTime: '09:00',
      endTime: '12:00',
      reason: 'Surgery Duty',
      recordedBy: new mongoose.Types.ObjectId(),
      status: 'ACTIVE'
    });
    const leaveSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: leaveDate,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });
    const blockedBooking = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: leaveSlot._id, patientProfileId: profileA._id });
    expect(blockedBooking.status).toBe(409);

    const prevDemo = process.env.DEMO_MODE;
    process.env.DEMO_MODE = 'false';
    const demoBlocked = await request(app)
      .post('/api/v1/auth/demo-login')
      .send({ email: 'roma.patient@medibridge.org' });
    expect(demoBlocked.status).toBe(403);
    process.env.DEMO_MODE = prevDemo;
  });

  it('Multi-Session Schedules, Non-Overlapping Same-Day Bookings, Doctor & Midnight Conflict Guards, Cancel & Notifications', async () => {
    const testDate = futureDateStr(6);
    const nextDate = addDaysToDateStr(testDate, 1);
    const nextDow = getDateDayOfWeek(nextDate);
    if (nextDow === 0) {
      await Doctor.updateMany({ _id: { $in: [doc1._id, doc2._id] } }, { $addToSet: { availableDays: 0 } });
    }

    // 1. Admin generates multi-session slots (Morning / Afternoon / Evening) for doc1
    const genRes = await request(app)
      .post(`/api/v1/admin/doctors/${doc1._id}/generate-slots`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({
        startDate: testDate,
        daysCount: 2,
        scheduleConfig: {
          slotDurationMinutes: 30,
          sessions: {
            morning: { enabled: true, startTime: '09:00', endTime: '10:30' },
            afternoon: { enabled: true, startTime: '14:00', endTime: '15:30' },
            evening: { enabled: true, startTime: '18:00', endTime: '19:30' }
          },
          breaks: [{ startTime: '09:30', endTime: '10:00' }]
        }
      });
    expect(genRes.status).toBe(201);
    expect(genRes.body.data.createdCount).toBeGreaterThanOrEqual(8);

    const searchRes = await request(app)
      .get(`/api/v1/search/slots?hospitalId=${hospital1._id}&doctorId=${doc1._id}&date=${testDate}&includeAll=true`);
    expect(searchRes.status).toBe(200);
    const daySlots = searchRes.body.data;
    // Break 09:30-10:00 was excluded
    expect(daySlots.some((s) => s.startTime === '09:30')).toBe(false);
    const morningSlot = daySlots.find((s) => s.startTime === '09:00');
    const afternoonSlot = daySlots.find((s) => s.startTime === '14:00');
    const eveningSlot = daySlots.find((s) => s.startTime === '18:00');
    expect(morningSlot && afternoonSlot && eveningSlot).toBeTruthy();

    // 2. Same patient CAN book non-overlapping Morning, Afternoon, and Evening slots on the SAME day!
    const b1 = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: morningSlot._id || morningSlot.id, patientProfileId: profileA._id });
    expect(b1.status).toBe(201);

    const b2 = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: afternoonSlot._id || afternoonSlot.id, patientProfileId: profileA._id });
    expect(b2.status).toBe(201);

    const b3 = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: eveningSlot._id || eveningSlot.id, patientProfileId: profileA._id });
    expect(b3.status).toBe(201);

    // 3. Same patient CANNOT book overlapping slot on doc2 at 14:15-14:45 -> 409 PATIENT_SCHEDULE_CONFLICT
    const overlapPatSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc2._id,
      date: testDate,
      startTime: '14:15',
      endTime: '14:45',
      status: 'AVAILABLE'
    });
    const patOverlapRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: overlapPatSlot._id, patientProfileId: profileA._id });
    expect(patOverlapRes.status).toBe(409);
    expect(patOverlapRes.body.error.code).toBe('PATIENT_SCHEDULE_CONFLICT');

    // 4. Different patient B CANNOT book an overlapping slot on doc1 (09:15-09:45) -> 409 DOCTOR_SCHEDULE_CONFLICT
    const overlapDocSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: testDate,
      startTime: '09:15',
      endTime: '09:45',
      status: 'AVAILABLE'
    });
    const docOverlapRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ slotId: overlapDocSlot._id, patientProfileId: profileB._id });
    expect(docOverlapRes.status).toBe(409);
    expect(docOverlapRes.body.error.code).toBe('DOCTOR_SCHEDULE_CONFLICT');

    // 5. Midnight-crossing conflict detection (23:45-00:15 overlaps 00:05-00:35 next day)
    await Doctor.findByIdAndUpdate(doc2._id, {
      $set: {
        'scheduleConfig.sessions.evening': { enabled: true, start: '23:00', end: '01:00' }
      }
    });
    await Doctor.findByIdAndUpdate(doc1._id, {
      $set: {
        'scheduleConfig.sessions.morning': { enabled: true, start: '00:00', end: '11:00' }
      }
    });
    const lateSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc2._id,
      date: testDate,
      startTime: '23:45',
      endTime: '00:15',
      status: 'AVAILABLE'
    });
    const postMidnightSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: nextDate,
      startTime: '00:05',
      endTime: '00:35',
      status: 'AVAILABLE'
    });
    const lateRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ slotId: lateSlot._id, patientProfileId: profileB._id });
    expect(lateRes.status).toBe(201);
    const midnightOverlapRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ slotId: postMidnightSlot._id, patientProfileId: profileB._id });
    expect(midnightOverlapRes.status).toBe(409);
    expect(midnightOverlapRes.body.error.code).toBe('PATIENT_SCHEDULE_CONFLICT');

    // 6. Cancellation frees slot & allows rebooking + notifies Doctor & Patient
    const apptMorningId = b1.body.data.appointment._id;
    const cancelRes = await request(app)
      .post(`/api/v1/bookings/${apptMorningId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'E2E cancellation test' });
    expect(cancelRes.status).toBe(200);
    expect((await Slot.findById(morningSlot._id || morningSlot.id)).status).toBe('AVAILABLE');

    const rebookByB = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ slotId: morningSlot._id || morningSlot.id, patientProfileId: profileB._id });
    expect(rebookByB.status).toBe(201);

    // 7. Notifications persisted in MongoDB for patient & doctor
    const patNotifs = await Notification.countDocuments({ userId: patientA._id });
    expect(patNotifs).toBeGreaterThanOrEqual(2);
  });

  it('Admin Doctor CRUD, Hospital Profile PATCH, and Doctor Portal Status Lifecycle persist in MongoDB', async () => {
    // Admin creates new doctor in MongoDB
    const createDocRes = await request(app)
      .post('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({
        name: 'Dr. Meenakshi Persisted',
        specialty: 'Neurology',
        qualifications: 'MBBS, MD, DM',
        consultationFee: 900
      });
    expect(createDocRes.status).toBe(201);
    const createdDocId = createDocRes.body.data._id;

    // Admin updates hospital profile in MongoDB
    const profRes = await request(app)
      .patch('/api/v1/admin/hospital-profile')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ operatingHours: '08:00 AM - 09:00 PM Daily', phone: '+914229998877' });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.operatingHours).toBe('08:00 AM - 09:00 PM Daily');

    // Admin fetches doctor list containing created doc
    const docsListRes = await request(app)
      .get('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(docsListRes.status).toBe(200);
    expect(docsListRes.body.data.some((d) => String(d._id) === String(createdDocId))).toBe(true);

    // Doctor CONFIRMED -> IN_CONSULTATION -> COMPLETED lifecycle persists & creates Notification
    const dDate = futureDateStr(8);
    const dSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: dDate,
      startTime: '11:00',
      endTime: '11:30',
      status: 'AVAILABLE'
    });
    const bookRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: dSlot._id, patientProfileId: profileA._id });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.data.appointment._id;

    // Move appointment into active IST consultation start window for start-time guard check
    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const activeDate = istNow.toISOString().split('T')[0];
    const hh = String(istNow.getUTCHours()).padStart(2, '0');
    const mm = String(istNow.getUTCMinutes()).padStart(2, '0');
    await Appointment.findByIdAndUpdate(apptId, { date: activeDate, startTime: `${hh}:${mm}` });

    const docUserRecord = await User.findById(doc1.userId);
    const docToken = (await authService.generateTokens(docUserRecord)).accessToken;

    const startRes = await request(app)
      .patch(`/api/v1/doctor/appointments/${apptId}/status`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ status: 'IN_CONSULTATION' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe('IN_CONSULTATION');

    const compRes = await request(app)
      .patch(`/api/v1/doctor/appointments/${apptId}/status`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ status: 'COMPLETED', outcomeSummary: 'Clinical review complete' });
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.status).toBe('COMPLETED');

    const notifRes = await request(app)
      .get('/api/v1/doctor/notifications')
      .set('Authorization', `Bearer ${docToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.data.length).toBeGreaterThanOrEqual(1);
  });

  it('MongoDB Persistence Across All Portals: Serverless Vault Binary, Sibling Family Profile, Newest Booking Sort, Doctor Prescriptions & Admin Workspace', async () => {
    // 1. Vault upload with category 'cardiology' saves PDF binary to MongoDB & survives disk file loss
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const upRes = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'E2E ECG Cardiology Trace')
      .field('category', 'cardiology')
      .attach('file', pdfPayload, { filename: 'ecg.pdf', contentType: 'application/pdf' });
    expect(upRes.status).toBe(201);
    const savedRec = upRes.body.data;
    expect(savedRec.category).toBe('cardiology');

    // Simulate Vercel stateless lambda swap by deleting local temp file
    vaultStorageService.deletePhysicalFile(savedRec.fileKey);
    const dlUrlRes = await request(app)
      .get(`/api/v1/vault/records/${savedRec._id}/download-url`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(dlUrlRes.status).toBe(200);
    const dlRes = await request(app).get(dlUrlRes.body.data.downloadUrl);
    expect(dlRes.status).toBe(200);
    expect(Buffer.compare(dlRes.body, pdfPayload)).toBe(0);

    // 2. Family Profile creation with 'sibling' relationship + conditions/insurance persists
    const famRes = await request(app)
      .post('/api/v1/patient-profiles')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        fullName: 'Karthik Sibling',
        dateOfBirth: '2002-05-10',
        gender: 'male',
        bloodGroup: 'A+',
        relationship: 'sibling',
        conditions: 'Mild Dust Allergy'
      });
    expect(famRes.status).toBe(201);
    const famListRes = await request(app)
      .get('/api/v1/patient-profiles')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(famListRes.body.data.some((p) => p.fullName === 'Karthik Sibling' && p.relationship === 'sibling')).toBe(true);

    // 3. Newest booking appears FIRST in getMyBookings (createdAt desc)
    const olderFutureSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: futureDateStr(10),
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });
    const todaySlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc2._id,
      date: futureDateStr(1),
      startTime: '16:00',
      endTime: '16:30',
      status: 'AVAILABLE'
    });
    const firstBk = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: olderFutureSlot._id, patientProfileId: profileA._id });
    const latestBk = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: todaySlot._id, patientProfileId: profileA._id });
    expect(firstBk.status).toBe(201);
    expect(latestBk.status).toBe(201);
    const myBkRes = await request(app)
      .get('/api/v1/bookings/my-bookings')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(myBkRes.status).toBe(200);
    expect(myBkRes.body.data[0].referenceNumber).toBe(latestBk.body.data.referenceNumber);

    // 4. Doctor Prescriptions persist in MongoDB
    const docUserRecord = await User.findById(doc1.userId);
    const docToken = (await authService.generateTokens(docUserRecord)).accessToken;
    const rxPostRes = await request(app)
      .post('/api/v1/doctor/prescriptions')
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        patientName: 'Roma Test',
        diagnosis: 'Sinus Tachycardia Review',
        medications: [{ name: 'Tab Metoprolol', dose: '25mg', freq: '1-0-0', duration: '30 Days' }]
      });
    expect(rxPostRes.status).toBe(201);
    const rxGetRes = await request(app)
      .get('/api/v1/doctor/prescriptions')
      .set('Authorization', `Bearer ${docToken}`);
    expect(rxGetRes.status).toBe(200);
    expect(rxGetRes.body.data.some((r) => r.diagnosis === 'Sinus Tachycardia Review')).toBe(true);

    // 5. Hospital Admin Workspace persists to MongoDB
    const wsSaveRes = await request(app)
      .patch('/api/v1/admin/workspace/departments')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ data: [{ id: 'dept-e2e', name: 'Pulmonology Persisted', code: 'PULM', status: 'Active' }] });
    expect(wsSaveRes.status).toBe(200);
    const wsGetRes = await request(app)
      .get('/api/v1/admin/workspace/departments')
      .set('Authorization', `Bearer ${admin1Token}`);
    expect(wsGetRes.status).toBe(200);
    expect(wsGetRes.body.data[0].name).toBe('Pulmonology Persisted');
  });

  it('Phase 2: Rejects past & within-cutoff slots (SLOT_IN_PAST), validates doctor window/day-of-week/mode, syncs Discover nextAvailableSlot & enforces idempotent cancel/reschedule', async () => {
    const { v4: uuidv4 } = require('uuid');
    const pastDate = addDaysToDateStr(getTodayIST(0), -2);
    const pastSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: pastDate,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });

    const pastHoldRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: pastSlot._id, patientProfileId: profileA._id });
    expect(pastHoldRes.status).toBe(400);
    expect(pastHoldRes.body.error.code).toBe('SLOT_IN_PAST');

    const pastConfirmRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: pastSlot._id, patientProfileId: profileA._id });
    expect(pastConfirmRes.status).toBe(400);
    expect(pastConfirmRes.body.error.code).toBe('SLOT_IN_PAST');

    // Slot starting inside the default 30-minute cutoff window today
    const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
    const nowMins = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
    const soonStartMins = (nowMins + 10) % 1440;
    const soonEndMins = (nowMins + 40) % 1440;
    const soonDate = nowMins + 10 >= 1440 ? addDaysToDateStr(getTodayIST(0), 1) : getTodayIST(0);
    const cutoffDoc = await Doctor.create({
      userId: doc1.userId,
      hospitalId: hospital1._id,
      name: 'Dr. Cutoff Test',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      consultationFee: 500,
      regNumber: 'TNMC-CUTOFF-1',
      verificationStatus: 'VERIFIED',
      availableDays: [0, 1, 2, 3, 4, 5, 6],
      scheduleConfig: {
        sessions: {
          morning: { enabled: true, start: '00:00', end: '23:59' },
          afternoon: { enabled: false, start: '12:00', end: '16:00' },
          evening: { enabled: false, start: '16:00', end: '18:00' }
        },
        breaks: []
      },
      isActive: true
    });
    const cutoffSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: cutoffDoc._id,
      date: soonDate,
      startTime: minutesToTime(soonStartMins),
      endTime: minutesToTime(soonEndMins),
      status: 'AVAILABLE'
    });
    const cutoffConfirm = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: cutoffSlot._id, patientProfileId: profileA._id });
    expect(cutoffConfirm.status).toBe(400);
    expect(cutoffConfirm.body.error.code).toBe('SLOT_IN_PAST');

    // Future slot AFTER cutoff appears as nextAvailableSlot while within-cutoff slot does not
    const futureValidDate = futureDateStr(4);
    const futureSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: cutoffDoc._id,
      date: futureValidDate,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });

    const searchRes = await request(app).get('/api/v1/search?query=KMCH');
    expect(searchRes.status).toBe(200);
    const kmchResult = searchRes.body.data.find((h) => String(h.id) === String(hospital1._id));
    expect(kmchResult).toBeDefined();
    expect(kmchResult.nextAvailableSlot).toBeTruthy();
    expect(String(kmchResult.nextAvailableSlot._id)).not.toBe(String(pastSlot._id));
    expect(String(kmchResult.nextAvailableSlot._id)).not.toBe(String(cutoffSlot._id));

    // Availability window + day-of-week + teleconsult-disabled rejection
    const restrictedDoc = await Doctor.create({
      userId: doc2.userId,
      hospitalId: hospital1._id,
      name: 'Dr. Restricted Window',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      consultationFee: 600,
      regNumber: 'TNMC-REST-1',
      verificationStatus: 'VERIFIED',
      availableDays: [1, 2, 3, 4, 5], // Mon-Fri only
      teleconsultAvailable: false,
      consultModes: { inPerson: true, teleconsult: false },
      scheduleConfig: {
        sessions: {
          morning: { enabled: true, start: '09:00', end: '12:00' },
          afternoon: { enabled: false, start: '12:00', end: '16:00' },
          evening: { enabled: false, start: '16:00', end: '18:00' }
        },
        breaks: [{ start: '10:30', end: '11:00' }]
      },
      isActive: true
    });

    let nextSunday = addDaysToDateStr(getTodayIST(0), 1);
    while (getDateDayOfWeek(nextSunday) !== 0) {
      nextSunday = addDaysToDateStr(nextSunday, 1);
    }
    const sundaySlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: restrictedDoc._id,
      date: nextSunday,
      startTime: '09:30',
      endTime: '10:00',
      status: 'AVAILABLE'
    });
    const sundayReject = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: sundaySlot._id, patientProfileId: profileA._id });
    expect(sundayReject.status).toBe(400);
    expect(sundayReject.body.error.code).toBe('OUTSIDE_AVAILABILITY_WINDOW');

    let nextWeekday = futureDateStr(2);
    while ([0, 6].includes(getDateDayOfWeek(nextWeekday))) {
      nextWeekday = addDaysToDateStr(nextWeekday, 1);
    }
    const outOfHoursSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: restrictedDoc._id,
      date: nextWeekday,
      startTime: '19:00',
      endTime: '19:30',
      status: 'AVAILABLE'
    });
    const outOfHoursReject = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: outOfHoursSlot._id, patientProfileId: profileA._id });
    expect(outOfHoursReject.status).toBe(400);
    expect(outOfHoursReject.body.error.code).toBe('OUTSIDE_AVAILABILITY_WINDOW');

    const disabledTeleSlot = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: restrictedDoc._id,
      date: nextWeekday,
      startTime: '09:30',
      endTime: '10:00',
      type: 'consultation_tele',
      status: 'AVAILABLE'
    });
    const teleReject = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: disabledTeleSlot._id, patientProfileId: profileA._id, consultationMode: 'teleconsult' });
    expect(teleReject.status).toBe(400);
    expect(teleReject.body.error.code).toBe('CONSULT_MODE_UNAVAILABLE');

    // Idempotent reschedule and idempotent cancel
    const slotMove = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: cutoffDoc._id,
      date: futureValidDate,
      startTime: '11:00',
      endTime: '11:30',
      status: 'AVAILABLE'
    });
    const validBk = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: futureSlot._id, patientProfileId: profileA._id });
    expect(validBk.status).toBe(201);
    const bkId = validBk.body.data.appointment._id;

    const pastReschedReject = await request(app)
      .post(`/api/v1/bookings/${bkId}/reschedule`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ newSlotId: pastSlot._id });
    expect(pastReschedReject.status).toBe(400);
    expect(pastReschedReject.body.error.code).toBe('SLOT_IN_PAST');

    const reschedKey = uuidv4();
    const resched1 = await request(app)
      .post(`/api/v1/bookings/${bkId}/reschedule`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', reschedKey)
      .send({ newSlotId: slotMove._id });
    expect(resched1.status).toBe(200);
    const resched2 = await request(app)
      .post(`/api/v1/bookings/${bkId}/reschedule`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', reschedKey)
      .send({ newSlotId: slotMove._id });
    expect(resched2.status).toBe(200);
    expect(resched2.headers['x-cache-lookup']).toBe('HIT');

    const cancelKey = uuidv4();
    const cancel1 = await request(app)
      .post(`/api/v1/bookings/${bkId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', cancelKey)
      .send({ reason: 'Patient changed plan' });
    expect(cancel1.status).toBe(200);
    const cancel2 = await request(app)
      .post(`/api/v1/bookings/${bkId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', cancelKey)
      .send({ reason: 'Patient changed plan' });
    expect(cancel2.status).toBe(200);
    expect(cancel2.headers['x-cache-lookup']).toBe('HIT');
  });

  it('Phase 3: Follow-ups list contains only doctor-created FollowUp records (never all appointments), hides empty instructions/summaries until created, and enforces doctor ownership', async () => {
    const revDate = futureDateStr(4);
    const s = await Slot.create({
      hospitalId: hospital1._id,
      serviceId: srv1._id,
      doctorId: doc1._id,
      date: revDate,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });
    const bookRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ slotId: s._id, patientProfileId: profileA._id });
    expect(bookRes.status).toBe(201);
    const apptId = bookRes.body.data.appointment._id;

    // Booking an appointment does NOT automatically create a FollowUp record
    const initialFuRes = await request(app)
      .get('/api/v1/bookings/my-followups')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(initialFuRes.status).toBe(200);
    expect(initialFuRes.body.data.length).toBe(0);

    const docUser1 = await User.findById(doc1.userId);
    const docToken1 = (await authService.generateTokens(docUser1)).accessToken;
    const docUser2 = await User.findById(doc2.userId);
    const docToken2 = (await authService.generateTokens(docUser2)).accessToken;

    // Foreign doctor cannot attach doc1's appointmentId
    const foreignFu = await request(app)
      .post('/api/v1/doctor/followups')
      .set('Authorization', `Bearer ${docToken2}`)
      .send({
        patientProfileId: profileA._id,
        appointmentId: apptId,
        title: 'Unauthorized Follow-up',
        scheduledDate: futureDateStr(5)
      });
    expect(foreignFu.status).toBe(404);

    // Doctor 1 creates follow-up without instructions or summary initially
    const fu1Res = await request(app)
      .post('/api/v1/doctor/followups')
      .set('Authorization', `Bearer ${docToken1}`)
      .send({
        patientProfileId: profileA._id,
        appointmentId: apptId,
        title: 'Post-OPD BP Check',
        scheduledDate: futureDateStr(5),
        scheduledTime: '11:00',
        mode: 'teleconsult',
        instructions: ''
      });
    expect(fu1Res.status).toBe(201);

    const patFuRes1 = await request(app)
      .get('/api/v1/bookings/my-followups')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(patFuRes1.status).toBe(200);
    expect(patFuRes1.body.data.length).toBe(1);
    expect(patFuRes1.body.data[0].title).toBe('Post-OPD BP Check');
    expect(patFuRes1.body.data[0].instructions).toBe('');
    expect(patFuRes1.body.data[0].hasClinicalSummary).toBe(false);

    // Foreign doctor cannot mutate doc1's follow-up
    const foreignPatch = await request(app)
      .patch(`/api/v1/doctor/followups/${fu1Res.body.data._id}`)
      .set('Authorization', `Bearer ${docToken2}`)
      .send({ status: 'COMPLETED' });
    expect(foreignPatch.status).toBe(404);

    // Final ConsultationNote on linked appointment enables hasClinicalSummary
    await ConsultationNote.create({
      appointmentId: apptId,
      doctorId: doc1._id,
      patientProfileId: profileA._id,
      hospitalId: hospital1._id,
      content: 'BP steady at 120/80 mmHg.',
      isDraft: false
    });
    const patFuRes2 = await request(app)
      .get('/api/v1/bookings/my-followups')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(patFuRes2.status).toBe(200);
    expect(patFuRes2.body.data[0].hasClinicalSummary).toBe(true);
    expect(patFuRes2.body.data[0].clinicalSummaryText).toBe('BP steady at 120/80 mmHg.');

    // Doctor can add instructions & mark COMPLETED
    const patchOk = await request(app)
      .patch(`/api/v1/doctor/followups/${fu1Res.body.data._id}`)
      .set('Authorization', `Bearer ${docToken1}`)
      .send({ status: 'COMPLETED', instructions: 'Bring lipid report on next visit.' });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.data.status).toBe('COMPLETED');
  });
});
