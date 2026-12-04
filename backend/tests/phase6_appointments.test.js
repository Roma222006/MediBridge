const request = require('supertest');
const { v4: uuidv4 } = require('uuid');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const PatientProfile = require('../src/models/PatientProfile');
const Appointment = require('../src/models/Appointment');
const { getTodayIST } = require('../src/utils/dateTime');

async function createLogin(userData) {
  await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

function getIstFutureSlot(offsetMinutes) {
  const istNowMs = Date.now() + 5.5 * 3600 * 1000;
  const start = new Date(istNowMs + offsetMinutes * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: start.toISOString().split('T')[0],
    startTime: `${pad(start.getUTCHours())}:${pad(start.getUTCMinutes())}`,
    endTime: `${pad(end.getUTCHours())}:${pad(end.getUTCMinutes())}`
  };
}

describe('Phase 6 Gate: No Pending State, Today Parity, In-Person Check-In & Cancellation Window', () => {
  beforeAll(async () => {
    await setupTestDB();
  }, 40000);

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('enforces enum/route hygiene, teleconsult check-in block, today count parity & cancellation window', async () => {
    // 1. PENDING not in enum
    expect(Appointment.schema.path('status').enumValues).not.toContain('PENDING');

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
      workspaceData: { settings: { cancellationWindow: 2 } }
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

    // Pending backend route returns 404
    const pendingRouteRes = await request(app)
      .get('/api/v1/admin/pending-appointments')
      .set('Authorization', `Bearer ${h1AdminToken}`);
    expect(pendingRouteRes.status).toBe(404);

    const docUser = await User.create({
      email: 'dr.meera@demo.medibridge.test',
      phone: '+910000000102',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const doctor = await Doctor.create({
      userId: docUser._id,
      hospitalId: h1._id,
      name: 'Dr. Meera Raman',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-0001',
      consultationFee: 600,
      availableDays: [0, 1, 2, 3, 4, 5, 6],
      verificationStatus: 'VERIFIED',
      reviewStage: 'COMPLETED',
      isActive: true
    });

    const service = await Service.create({
      hospitalId: h1._id,
      name: 'Cardiology OPD',
      code: 'DEMO-SRV-001',
      category: 'consultation',
      specialty: 'Cardiology',
      price: 600,
      isActive: true
    });

    const patUser = await User.create({
      email: 'pat.a@demo.medibridge.test',
      phone: '+910000000103',
      password: 'DemoPatPass123!',
      role: 'patient',
      isActive: true,
      accountStatus: 'ACTIVE'
    });
    const profile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Patient A',
      dateOfBirth: new Date('1990-01-01'),
      gender: 'female',
      phone: '+910000000103'
    });

    const today = getTodayIST(0);
    const tomorrow = getTodayIST(1);

    const teleSlotToday = await Slot.create({
      hospitalId: h1._id,
      serviceId: service._id,
      doctorId: doctor._id,
      date: today,
      startTime: '22:00',
      endTime: '22:30',
      type: 'consultation_tele',
      status: 'BOOKED'
    });
    const teleApptToday = await Appointment.create({
      referenceNumber: 'MB-20261205-TELE',
      hospitalId: h1._id,
      patientProfileId: profile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: teleSlotToday._id,
      date: today,
      startTime: '22:00',
      endTime: '22:30',
      type: 'consultation_tele',
      consultationFee: 600,
      status: 'CONFIRMED'
    });

    const inPersonSlotTomorrow = await Slot.create({
      hospitalId: h1._id,
      serviceId: service._id,
      doctorId: doctor._id,
      date: tomorrow,
      startTime: '10:00',
      endTime: '10:30',
      type: 'consultation_in_person',
      status: 'BOOKED'
    });
    const inPersonApptTomorrow = await Appointment.create({
      referenceNumber: 'MB-20261206-INP1',
      hospitalId: h1._id,
      patientProfileId: profile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: inPersonSlotTomorrow._id,
      date: tomorrow,
      startTime: '10:00',
      endTime: '10:30',
      type: 'consultation_in_person',
      consultationFee: 600,
      status: 'CONFIRMED'
    });

    // Near-term slot (30 min from now) -> inside 2h cancellation window
    const nearWindow = getIstFutureSlot(30);
    const nearSlot = await Slot.create({
      hospitalId: h1._id,
      serviceId: service._id,
      doctorId: doctor._id,
      date: nearWindow.date,
      startTime: nearWindow.startTime,
      endTime: nearWindow.endTime,
      type: 'consultation_in_person',
      status: 'BOOKED'
    });
    const nearAppt = await Appointment.create({
      referenceNumber: 'MB-20261205-NEAR',
      hospitalId: h1._id,
      patientProfileId: profile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: nearSlot._id,
      date: nearWindow.date,
      startTime: nearWindow.startTime,
      endTime: nearWindow.endTime,
      type: 'consultation_in_person',
      consultationFee: 600,
      status: 'CONFIRMED'
    });

    // 2. Register Today count matches Dashboard Overview todayAppointments
    const [ovRes, regTodayRes] = await Promise.all([
      request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${h1AdminToken}`),
      request(app).get('/api/v1/admin/appointments?today=true').set('Authorization', `Bearer ${h1AdminToken}`)
    ]);
    expect(ovRes.status).toBe(200);
    expect(regTodayRes.status).toBe(200);
    expect(regTodayRes.body.count).toBe(ovRes.body.data.metrics.todayAppointments);
    expect(regTodayRes.body.meta.todayCount).toBe(ovRes.body.data.metrics.todayAppointments);

    // 3. Admin CANNOT mark teleconsult as arrived -> 422
    const teleArriveRes = await request(app)
      .patch(`/api/v1/admin/appointments/${teleApptToday._id}/status`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ status: 'CHECKED_IN' });
    expect(teleArriveRes.status).toBe(422);
    expect(teleArriveRes.body.error.code).toBe('TELECONSULT_CHECKIN_INVALID');

    // Admin CANNOT transition to IN_CONSULTATION or COMPLETED -> 403
    const docOnlyRes = await request(app)
      .patch(`/api/v1/admin/appointments/${inPersonApptTomorrow._id}/status`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ status: 'IN_CONSULTATION' });
    expect(docOnlyRes.status).toBe(403);

    // Admin CAN mark in-person as arrived
    const arriveRes = await request(app)
      .patch(`/api/v1/admin/appointments/${inPersonApptTomorrow._id}/status`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ status: 'CHECKED_IN' });
    expect(arriveRes.status).toBe(200);
    expect(arriveRes.body.data.status).toBe('CHECKED_IN');

    // 4. Direct admin status CANCELLED blocked -> must use booking cancel service
    const directCancelBypass = await request(app)
      .patch(`/api/v1/admin/appointments/${inPersonApptTomorrow._id}/status`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ status: 'CANCELLED' });
    expect(directCancelBypass.status).toBe(400);

    // 5. Cancellation window (< 2 hours) enforced on cancel service
    const lateCancelRes = await request(app)
      .post(`/api/v1/bookings/${nearAppt._id}/cancel`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .send({ reason: 'Too late' });
    expect(lateCancelRes.status).toBe(422);
    expect(lateCancelRes.body.error.code).toBe('CANCELLATION_WINDOW_EXPIRED');

    // 6. Valid cancel (> 2 hours) releases slot once & idempotent retry returns HIT
    const cancelKey = uuidv4();
    const okCancel1 = await request(app)
      .post(`/api/v1/bookings/${inPersonApptTomorrow._id}/cancel`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .set('Idempotency-Key', cancelKey)
      .send({ reason: 'Schedule adjusted' });
    expect(okCancel1.status).toBe(200);
    expect(okCancel1.body.data.status).toBe('CANCELLED');

    const slotAfterCancel = await Slot.findById(inPersonSlotTomorrow._id).lean();
    expect(slotAfterCancel.status).toBe('AVAILABLE');

    const okCancel2 = await request(app)
      .post(`/api/v1/bookings/${inPersonApptTomorrow._id}/cancel`)
      .set('Authorization', `Bearer ${h1AdminToken}`)
      .set('Idempotency-Key', cancelKey)
      .send({ reason: 'Schedule adjusted' });
    expect(okCancel2.status).toBe(200);
    expect(okCancel2.headers['x-cache-lookup']).toBe('HIT');
  });
});
