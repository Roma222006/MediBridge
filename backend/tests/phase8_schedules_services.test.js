const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const PatientProfile = require('../src/models/PatientProfile');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const { addDaysToDateStr, getTodayIST } = require('../src/utils/dateTime');

const TODAY = getTodayIST(0);
const PAST_DATE = addDaysToDateStr(TODAY, -2);
const FUTURE_DATE = addDaysToDateStr(TODAY, 3);

let hospital, doctor, service, adminToken, patientToken, patientProfile;

beforeAll(async () => {
  await setupTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

beforeEach(async () => {
  await clearTestDB();

  hospital = await Hospital.create({
    name: 'Lakeside Demo Hospital',
    licenseNumber: 'DEMO-LIC-0801',
    type: 'tertiary',
    location: { type: 'Point', coordinates: [76.99, 11.02] },
    address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641002' },
    phone: '+91 00000 00801'
  });

  const adminUser = await User.create({
    email: 'admin.p8@demo.medibridge.test',
    phone: '+910000000801',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: hospital._id
  });
  adminToken = (await authService.generateTokens(adminUser)).accessToken;

  const patUser = await User.create({
    email: 'pat.p8@demo.medibridge.test',
    phone: '+910000000802',
    password: 'Password123!',
    role: 'patient'
  });
  patientToken = (await authService.generateTokens(patUser)).accessToken;
  patientProfile = await PatientProfile.create({
    userId: patUser._id,
    fullName: 'Kiran M',
    dateOfBirth: '1991-06-15',
    gender: 'male',
    relationship: 'self',
    isDefault: true
  });

  const docUser = await User.create({
    email: 'doc.p8@demo.medibridge.test',
    phone: '+910000000803',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: hospital._id
  });

  doctor = await Doctor.create({
    userId: docUser._id,
    hospitalId: hospital._id,
    name: 'Dr. Rohan S',
    specialty: 'General Medicine',
    qualifications: 'MD',
    regNumber: 'DEMO-REG-8001',
    consultationFee: 500,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  service = await Service.create({
    hospitalId: hospital._id,
    name: 'General Medicine OPD',
    code: 'DEMO-SRV-801',
    category: 'consultation',
    specialty: 'General Medicine',
    price: 500
  });
});

describe('Phase 8 (S-01..S-08): Schedules, Structured OPD Hours & Telemedicine Toggle', () => {
  it('blocks pausing past-date slots (422) and booked slots (409), allows toggling free future slots (S-01, S-02)', async () => {
    const pastSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: PAST_DATE,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    });
    const bookedSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: FUTURE_DATE,
      startTime: '10:00',
      endTime: '10:30',
      status: 'BOOKED'
    });
    const freeSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: FUTURE_DATE,
      startTime: '10:30',
      endTime: '11:00',
      status: 'AVAILABLE'
    });

    const pastRes = await request(app)
      .patch(`/api/v1/admin/slots/${pastSlot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'BLOCKED_LEAVE' });
    expect(pastRes.status).toBe(422);
    expect(pastRes.body.error.code).toBe('PAST_SLOT_READONLY');

    const bookedRes = await request(app)
      .patch(`/api/v1/admin/slots/${bookedSlot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'AVAILABLE' });
    expect(bookedRes.status).toBe(409);
    expect(bookedRes.body.error.code).toBe('SLOT_BOOKED');

    const pauseRes = await request(app)
      .patch(`/api/v1/admin/slots/${freeSlot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'BLOCKED_LEAVE' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.status).toBe('BLOCKED_LEAVE');
  });

  it('validates structured weekday OPD hours and respects them during slot generation (S-04)', async () => {
    const futureDow = new Date(`${FUTURE_DATE}T10:00:00Z`).getUTCDay();
    const nextDow = (futureDow + 1) % 7;

    // Reject start >= end
    const badSettingsRes = await request(app)
      .patch('/api/v1/admin/workspace/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        opdSchedule: {
          [futureDow]: { enabled: true, start: '18:00', end: '09:00' }
        }
      });
    expect(badSettingsRes.status).toBe(422);
    expect(badSettingsRes.body.error.code).toBe('INVALID_OPD_HOURS');

    // Configure structured hours: FUTURE_DATE open 10:00-11:00 only, day+1 closed
    const okSettingsRes = await request(app)
      .patch('/api/v1/admin/workspace/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        opdSchedule: {
          [futureDow]: { enabled: true, start: '10:00', end: '11:00' },
          [nextDow]: { enabled: false, start: '09:00', end: '17:00' }
        }
      });
    expect(okSettingsRes.status).toBe(200);

    const genRes = await request(app)
      .post(`/api/v1/admin/doctors/${doctor._id}/generate-slots`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceId: service._id.toString(),
        startDate: FUTURE_DATE,
        daysCount: 2,
        scheduleConfig: {
          slotDurationMinutes: 30,
          sessions: {
            morning: { enabled: true, startTime: '08:00', endTime: '12:00' },
            afternoon: { enabled: false },
            evening: { enabled: false }
          }
        }
      });
    expect(genRes.status).toBe(201);
    const createdSlots = genRes.body.data.slots;
    // Only 10:00-10:30 and 10:30-11:00 on FUTURE_DATE, 0 on disabled nextDow!
    expect(createdSlots).toHaveLength(2);
    expect(createdSlots.every((s) => s.date === FUTURE_DATE && s.startTime >= '10:00' && s.endTime <= '11:00')).toBe(true);
  });

  it('hides teleconsultation slots from patient search and blocks new teleconsult booking/creation when disabled (S-07)', async () => {
    await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: FUTURE_DATE,
      startTime: '09:00',
      endTime: '09:30',
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });
    const teleSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: FUTURE_DATE,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consultation_tele',
      status: 'AVAILABLE'
    });

    // When enabled (default), patient sees both slots
    const beforeOff = await request(app).get(`/api/v1/search/slots?hospitalId=${hospital._id}&date=${FUTURE_DATE}`);
    expect(beforeOff.status).toBe(200);
    expect(beforeOff.body.data).toHaveLength(2);

    // Disable telemedicine in hospital settings
    const toggleRes = await request(app)
      .patch('/api/v1/admin/workspace/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enableTelemedicine: false });
    expect(toggleRes.status).toBe(200);

    // Patient search immediately hides teleconsultation slots
    const afterOff = await request(app).get(`/api/v1/search/slots?hospitalId=${hospital._id}&date=${FUTURE_DATE}`);
    expect(afterOff.status).toBe(200);
    expect(afterOff.body.data).toHaveLength(1);
    expect(afterOff.body.data[0].type).toBe('consultation_in_person');

    // Admin cannot publish new teleconsult slot while off
    const createTeleRes = await request(app)
      .post('/api/v1/admin/slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceId: service._id.toString(),
        doctorId: doctor._id.toString(),
        date: FUTURE_DATE,
        startTime: '15:00',
        endTime: '15:30',
        type: 'consultation_tele'
      });
    expect(createTeleRes.status).toBe(422);
    expect(createTeleRes.body.error.code).toBe('TELEMEDICINE_DISABLED');

    // Patient direct booking attempt against teleSlot is rejected
    const bookTeleRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${patientToken}`)
      .set('Idempotency-Key', 'tele-block-test-1')
      .send({
        slotId: teleSlot._id.toString(),
        patientProfileId: patientProfile._id.toString(),
        consultationMode: 'teleconsult'
      });
    expect(bookTeleRes.status).toBe(422);
    expect(bookTeleRes.body.error.code).toBe('TELEMEDICINE_DISABLED');
  });

  it('persists service enable/disable toggle via PATCH /admin/services/:serviceId', async () => {
    const patchRes = await request(app)
      .patch(`/api/v1/admin/services/${service._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.isActive).toBe(false);

    const listRes = await request(app)
      .get('/api/v1/admin/services')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data[0].isActive).toBe(false);
  });
});
