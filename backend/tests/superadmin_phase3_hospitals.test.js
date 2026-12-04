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
const AuditLog = require('../src/models/AuditLog');
const OutboxEvent = require('../src/models/OutboxEvent');
const { getTodayIST } = require('../src/utils/dateTime');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function createAndLoginUser(userData) {
  const user = await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return { user, token: res.body.data.tokens.accessToken };
}

describe('Super-Admin Phase 3 Gate: Hospital Lifecycle Controls, Suspend Effect, Admin Provisioning & Edit Lock', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. State-based lifecycle: reject suspend on unapproved, provision hospital_admin on APPROVE with idempotency, lock approved name/licence edits', async () => {
    const { token: saToken } = await createAndLoginUser({
      email: 'sa.p3@medibridge.example',
      phone: '+91-9000008001',
      password: 'Password123!',
      role: 'super_admin'
    });

    const pendingHospital = await Hospital.create({
      name: 'Greenfield Application Clinic',
      type: 'private',
      licenseNumber: 'DEMO-LIC-P3-001',
      phone: '+91-9000008010',
      emergencyPhone: '+91-9000008011',
      email: 'greenfield.clinic@medibridge.example',
      address: { city: 'Salem', district: 'Salem', state: 'Tamil Nadu', pincode: '636001' },
      location: { type: 'Point', coordinates: [78.146, 11.664] },
      approvalStatus: 'UNDER_REVIEW',
      accountStatus: 'INACTIVE',
      isVerified: false,
      bedCapacity: { general: { total: 40, available: 20 }, icu: { total: 6, available: 2 } }
    });

    // Cannot suspend unapproved hospital
    const invalidSuspend = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${pendingHospital._id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p3-invalid-susp-1')
      .send({ status: 'SUSPENDED', reason: 'Attempt before approval' });
    expect(invalidSuspend.status).toBe(409);
    expect(invalidSuspend.body.error.code).toBe('HOSPITAL_NOT_APPROVED');

    // Approve hospital with zero existing admins -> auto-provisions hospital_admin & OutboxEvent inside transaction
    const approveKey = 'p3-approve-hosp-1';
    const approveRes = await request(app)
      .post(`/api/v1/super-admin/approvals/${pendingHospital._id}/decision`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', approveKey)
      .send({ decision: 'APPROVE', comments: 'Demo onboarding check' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.approvalStatus).toBe('APPROVED');
    expect(approveRes.body.data.accountStatus).toBe('ACTIVE');
    expect(approveRes.body.adminProvisioned).toBe(true);

    const adminsAfter = await User.find({ hospitalId: pendingHospital._id, role: 'hospital_admin' }).lean();
    expect(adminsAfter.length).toBe(1);
    const outboxInviteCount = await OutboxEvent.countDocuments({
      eventType: 'HOSPITAL_ADMIN_INVITED',
      aggregateId: pendingHospital._id.toString()
    });
    expect(outboxInviteCount).toBe(1);

    // Idempotent replay does NOT duplicate admin or outbox event
    const replayApprove = await request(app)
      .post(`/api/v1/super-admin/approvals/${pendingHospital._id}/decision`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', approveKey)
      .send({ decision: 'APPROVE', comments: 'Demo onboarding check' });
    expect(replayApprove.status).toBe(200);
    expect(await User.countDocuments({ hospitalId: pendingHospital._id, role: 'hospital_admin' })).toBe(1);
    expect(
      await OutboxEvent.countDocuments({
        eventType: 'HOSPITAL_ADMIN_INVITED',
        aggregateId: pendingHospital._id.toString()
      })
    ).toBe(1);

    // Edit approved hospital blocks name/license change and requires reason
    const nameBlock = await request(app)
      .put(`/api/v1/super-admin/hospitals/${pendingHospital._id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ name: 'Tampered Name', reason: 'Trying name change' });
    expect(nameBlock.status).toBe(403);
    expect(nameBlock.body.error.code).toBe('APPROVED_HOSPITAL_IDENTITY_LOCKED');

    const licenseBlock = await request(app)
      .put(`/api/v1/super-admin/hospitals/${pendingHospital._id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ licenseNumber: 'FAKE-999', reason: 'Trying license change' });
    expect(licenseBlock.status).toBe(403);

    const noReasonBlock = await request(app)
      .put(`/api/v1/super-admin/hospitals/${pendingHospital._id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ phone: '+91-9000008099' });
    expect(noReasonBlock.status).toBe(400);
    expect(noReasonBlock.body.error.code).toBe('REASON_REQUIRED');

    const validEdit = await request(app)
      .put(`/api/v1/super-admin/hospitals/${pendingHospital._id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p3-edit-1')
      .send({ phone: '+91-9000008099', reason: 'Updated hospital reception number' });
    expect(validEdit.status).toBe(200);
    expect(validEdit.body.data.phone).toBe('+91-9000008099');
    expect(validEdit.body.data.name).toBe('Greenfield Application Clinic');
  });

  test('2. Suspending an approved hospital hides it from Search/Details/Emergency, blocks bookings, flags active appointments & excludes beds; Reactivate reverses all', async () => {
    const { token: saToken } = await createAndLoginUser({
      email: 'sa2.p3@medibridge.example',
      phone: '+91-9000008101',
      password: 'Password123!',
      role: 'super_admin'
    });

    const hospital = await Hospital.create({
      name: 'Riverside Metro Hospital',
      type: 'tertiary',
      licenseNumber: 'DEMO-LIC-P3-002',
      phone: '+91-9000008110',
      emergencyPhone: '+91-9000008111',
      email: 'riverside@medibridge.example',
      address: { city: 'Madurai', district: 'Madurai', state: 'Tamil Nadu', pincode: '625001' },
      location: { type: 'Point', coordinates: [78.1198, 9.9252] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true,
      emergencyAvailable: true,
      bedCapacity: {
        general: { total: 80, available: 45, lastUpdated: new Date() },
        icu: { total: 15, available: 6, lastUpdated: new Date() }
      }
    });

    const { user: hospAdmin, token: haToken } = await createAndLoginUser({
      email: 'ha.riverside@medibridge.example',
      phone: '+91-9000008112',
      password: 'Password123!',
      role: 'hospital_admin',
      hospitalId: hospital._id
    });

    const { user: patUser, token: patToken } = await createAndLoginUser({
      email: 'pat.p3@medibridge.example',
      phone: '+91-9000008113',
      password: 'Password123!',
      role: 'patient'
    });
    const patProfile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Phase3 Patient',
      relationship: 'self',
      dateOfBirth: new Date('1992-05-10'),
      gender: 'female',
      phone: '+91-9000008113'
    });

    const docUser = await User.create({
      email: 'doc.p3@medibridge.example',
      phone: '+91-9000008114',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital._id
    });
    const doctor = await Doctor.create({
      hospitalId: hospital._id,
      userId: docUser._id,
      name: 'Dr. Phase Three',
      specialty: 'Cardiology',
      qualifications: 'MD',
      regNumber: 'DEMO-REG-P301',
      verificationStatus: 'VERIFIED',
      consultationFee: 500,
      isOnDuty: true,
      availableDays: [0, 1, 2, 3, 4, 5, 6],
      inPersonAvailable: true,
      scheduleConfig: {
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        startHour: '00:00',
        endHour: '23:30',
        consultModes: ['in_person']
      }
    });

    const service = await Service.create({
      hospitalId: hospital._id,
      name: 'Cardiology Consultation',
      code: 'OPD-CARD-01',
      specialty: 'Cardiology',
      category: 'consultation',
      price: 500,
      isActive: true
    });

    const futureDate = getTodayIST(2);
    const existingSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: futureDate,
      startTime: '10:00',
      endTime: '10:30',
      status: 'BOOKED'
    });
    const openSlot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: futureDate,
      startTime: '11:00',
      endTime: '11:30',
      status: 'AVAILABLE'
    });

    const activeAppt = await Appointment.create({
      referenceNumber: 'APT-P3-001',
      hospitalId: hospital._id,
      patientProfileId: patProfile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: existingSlot._id,
      date: futureDate,
      startTime: '10:00',
      endTime: '10:30',
      type: 'consultation_in_person',
      consultationFee: 500,
      status: 'CONFIRMED'
    });

    // Hospital Admin cannot access super-admin routes
    const haDenied = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospital._id}/status`)
      .set('Authorization', `Bearer ${haToken}`)
      .send({ status: 'SUSPENDED', reason: 'Unauthorized' });
    expect(haDenied.status).toBe(403);

    // Before Suspend: visible in search, details, emergency
    const searchBefore = await request(app).get('/api/v1/search?query=Riverside');
    expect(searchBefore.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(true);
    const detailBefore = await request(app).get(`/api/v1/search/hospitals/${hospital._id}`);
    expect(detailBefore.status).toBe(200);
    const emergBefore = await request(app).get('/api/v1/emergency/nearest?district=Madurai');
    expect(emergBefore.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(true);

    // Suspend hospital with idempotency key & reason
    const suspKey = 'p3-suspend-hosp-2';
    const suspRes = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospital._id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', suspKey)
      .send({ status: 'SUSPENDED', reason: 'Safety inspection pause' });
    expect(suspRes.status).toBe(200);
    expect(suspRes.body.data.accountStatus).toBe('SUSPENDED');
    expect(suspRes.body.flaggedAppointmentsCount).toBe(1);

    // Replay with same Idempotency-Key does not create duplicate audit or outbox
    await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospital._id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', suspKey)
      .send({ status: 'SUSPENDED', reason: 'Safety inspection pause' });
    expect(
      await AuditLog.countDocuments({ eventType: 'HOSPITAL_SUSPENDED', resourceId: hospital._id.toString() })
    ).toBe(1);

    // 1. Disappears from Search, Details, Emergency Nearest, and Offline Bundle
    const searchAfter = await request(app).get('/api/v1/search?query=Riverside');
    expect(searchAfter.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(false);
    const detailAfter = await request(app).get(`/api/v1/search/hospitals/${hospital._id}`);
    expect(detailAfter.status).toBe(404);
    const emergAfter = await request(app).get('/api/v1/emergency/nearest?district=Madurai');
    expect(emergAfter.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(false);
    const bundleAfter = await request(app).get('/api/v1/emergency/offline-bundle');
    expect(bundleAfter.body.centers.some((h) => h.id.toString() === hospital._id.toString())).toBe(false);

    // 2. Rejects new booking hold & confirm
    const holdRes = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ slotId: openSlot._id, patientProfileId: patProfile._id });
    expect(holdRes.status).toBe(403);
    expect(holdRes.body.error.code).toBe('HOSPITAL_SUSPENDED_OR_INACTIVE');

    const confirmRes = await request(app)
      .post('/api/v1/bookings/confirm')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ slotId: openSlot._id, patientProfileId: patProfile._id });
    expect(confirmRes.status).toBe(403);
    expect(confirmRes.body.error.code).toBe('HOSPITAL_SUSPENDED_OR_INACTIVE');

    // 3. Excluded from Dashboard live bed totals & counted in suspendedHospitals
    const dashAfterSusp = await request(app)
      .get('/api/v1/super-admin/overview')
      .set('Authorization', `Bearer ${saToken}`);
    expect(dashAfterSusp.body.data.metrics.suspendedHospitals).toBe(1);
    expect(dashAfterSusp.body.data.metrics.availGenBeds).toBe(0);
    expect(dashAfterSusp.body.data.metrics.availIcuBeds).toBe(0);

    // 4. Active existing appointment flagged for Hospital Admin handling
    const reloadedAppt = await Appointment.findById(activeAppt._id).lean();
    expect(reloadedAppt.requiresAdminCoordination).toBe(true);
    expect(reloadedAppt.coordinationReason).toBe('HOSPITAL_SUSPENDED');
    const haOverview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${haToken}`);
    expect(haOverview.status).toBe(200);
    expect(haOverview.body.data.metrics.suspendedHospitalAlertsCount).toBe(1);

    // Reactivate reverses all effects
    const reactRes = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospital._id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p3-reactivate-2')
      .send({ status: 'ACTIVE', reason: 'Inspection cleared' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.data.accountStatus).toBe('ACTIVE');

    const clearedAppt = await Appointment.findById(activeAppt._id).lean();
    expect(clearedAppt.requiresAdminCoordination).toBe(false);
    expect(clearedAppt.coordinationReason).toBeNull();

    const searchReactivated = await request(app).get('/api/v1/search?query=Riverside');
    expect(searchReactivated.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(true);
    const emergReactivated = await request(app).get('/api/v1/emergency/nearest?district=Madurai');
    expect(emergReactivated.body.data.some((h) => h.id.toString() === hospital._id.toString())).toBe(true);

    const holdReactivated = await request(app)
      .post('/api/v1/bookings/hold')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ slotId: openSlot._id, patientProfileId: patProfile._id });
    expect(holdReactivated.status).toBe(200);
  });
});
