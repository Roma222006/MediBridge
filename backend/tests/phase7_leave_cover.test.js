const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const DoctorLeave = require('../src/models/DoctorLeave');
const DoctorLeaveRequest = require('../src/models/DoctorLeaveRequest');
const OutboxEvent = require('../src/models/OutboxEvent');
const Notification = require('../src/models/Notification');
const PatientProfile = require('../src/models/PatientProfile');
const User = require('../src/models/User');
const authService = require('../src/services/authService');
const { addDaysToDateStr, getTodayIST } = require('../src/utils/dateTime');

const LEAVE_DATE = addDaysToDateStr(getTodayIST(0), 2);
const COMPACT_DATE = LEAVE_DATE.replace(/-/g, '');

let hospital, cardioService, adminToken;
let docLeaving, docCoverSameSpec, docNeuro, docOverlapLeave, docLowSlots;
let patProfile1, patProfile2, slotA1, slotA2, appt1, appt2, leaveRequest;

beforeAll(async () => {
  await setupTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

beforeEach(async () => {
  await clearTestDB();

  hospital = await Hospital.create({
    name: 'Metro Care Demo Hospital',
    licenseNumber: 'DEMO-LIC-0701',
    type: 'tertiary',
    location: { type: 'Point', coordinates: [76.98, 11.01] },
    address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641001' },
    phone: '+91 00000 00701'
  });

  const adminUser = await User.create({
    email: 'admin.p7@demo.medibridge.test',
    phone: '+910000000701',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: hospital._id
  });
  adminToken = (await authService.generateTokens(adminUser)).accessToken;

  const patUser = await User.create({
    email: 'pat.p7@demo.medibridge.test',
    phone: '+910000000702',
    password: 'Password123!',
    role: 'patient'
  });
  patProfile1 = await PatientProfile.create({
    userId: patUser._id,
    fullName: 'Aarav N',
    dateOfBirth: '1990-02-10',
    gender: 'male',
    relationship: 'self',
    isDefault: true
  });
  patProfile2 = await PatientProfile.create({
    userId: patUser._id,
    fullName: 'Divya S',
    dateOfBirth: '1992-07-15',
    gender: 'female',
    relationship: 'spouse',
    isDefault: false
  });

  const docUser1 = await User.create({
    email: 'doc1.p7@demo.medibridge.test',
    phone: '+910000000711',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: hospital._id
  });
  const docUser2 = await User.create({
    email: 'doc2.p7@demo.medibridge.test',
    phone: '+910000000712',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: hospital._id
  });

  docLeaving = await Doctor.create({
    userId: docUser1._id,
    hospitalId: hospital._id,
    name: 'Dr. Meera N',
    specialty: 'Cardiology',
    qualifications: 'MD, DM',
    regNumber: 'DEMO-REG-7001',
    consultationFee: 700,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  docCoverSameSpec = await Doctor.create({
    userId: docUser2._id,
    hospitalId: hospital._id,
    name: 'Dr. Karthik K',
    specialty: 'Cardiology',
    qualifications: 'MD, DM',
    regNumber: 'DEMO-REG-7002',
    consultationFee: 700,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  docNeuro = await Doctor.create({
    userId: adminUser._id,
    hospitalId: hospital._id,
    name: 'Dr. Lavanya R',
    specialty: 'Neurology',
    qualifications: 'MD, DM',
    regNumber: 'DEMO-REG-7003',
    consultationFee: 750,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  docOverlapLeave = await Doctor.create({
    userId: adminUser._id,
    hospitalId: hospital._id,
    name: 'Dr. Arun P',
    specialty: 'Cardiology',
    qualifications: 'MD',
    regNumber: 'DEMO-REG-7004',
    consultationFee: 650,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  docLowSlots = await Doctor.create({
    userId: adminUser._id,
    hospitalId: hospital._id,
    name: 'Dr. Sangeetha V',
    specialty: 'Cardiology',
    qualifications: 'MD',
    regNumber: 'DEMO-REG-7005',
    consultationFee: 650,
    availableDays: [0, 1, 2, 3, 4, 5, 6]
  });

  cardioService = await Service.create({
    hospitalId: hospital._id,
    name: 'Cardiology OPD',
    code: 'DEMO-SRV-701',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 700
  });

  await DoctorLeave.create({
    eventId: 'LV-OVERLAP-71',
    hospitalId: hospital._id,
    doctorId: docOverlapLeave._id,
    startDate: LEAVE_DATE,
    endDate: LEAVE_DATE,
    reason: 'Prior scheduled leave',
    status: 'ACTIVE',
    recordedBy: adminUser._id
  });

  slotA1 = await Slot.create({
    hospitalId: hospital._id,
    doctorId: docLeaving._id,
    serviceId: cardioService._id,
    date: LEAVE_DATE,
    startTime: '09:00',
    endTime: '09:30',
    status: 'BOOKED'
  });
  slotA2 = await Slot.create({
    hospitalId: hospital._id,
    doctorId: docLeaving._id,
    serviceId: cardioService._id,
    date: LEAVE_DATE,
    startTime: '09:30',
    endTime: '10:00',
    status: 'BOOKED'
  });

  appt1 = await Appointment.create({
    referenceNumber: `MB-${COMPACT_DATE}-P701`,
    hospitalId: hospital._id,
    doctorId: docLeaving._id,
    serviceId: cardioService._id,
    slotId: slotA1._id,
    patientProfileId: patProfile1._id,
    date: LEAVE_DATE,
    startTime: '09:00',
    endTime: '09:30',
    consultationFee: 700,
    status: 'CONFIRMED'
  });
  appt2 = await Appointment.create({
    referenceNumber: `MB-${COMPACT_DATE}-P702`,
    hospitalId: hospital._id,
    doctorId: docLeaving._id,
    serviceId: cardioService._id,
    slotId: slotA2._id,
    patientProfileId: patProfile2._id,
    date: LEAVE_DATE,
    startTime: '09:30',
    endTime: '10:00',
    consultationFee: 700,
    status: 'CONFIRMED'
  });
  await Slot.updateOne({ _id: slotA1._id }, { $set: { bookedAppointmentId: appt1._id } });
  await Slot.updateOne({ _id: slotA2._id }, { $set: { bookedAppointmentId: appt2._id } });

  // Cover doctor with 2 matching AVAILABLE slots
  await Slot.create([
    {
      hospitalId: hospital._id,
      doctorId: docCoverSameSpec._id,
      serviceId: cardioService._id,
      date: LEAVE_DATE,
      startTime: '09:00',
      endTime: '09:30',
      status: 'AVAILABLE'
    },
    {
      hospitalId: hospital._id,
      doctorId: docCoverSameSpec._id,
      serviceId: cardioService._id,
      date: LEAVE_DATE,
      startTime: '09:30',
      endTime: '10:00',
      status: 'AVAILABLE'
    },
    // Low-slot doctor has only 1 slot for 2 affected appointments
    {
      hospitalId: hospital._id,
      doctorId: docLowSlots._id,
      serviceId: cardioService._id,
      date: LEAVE_DATE,
      startTime: '10:00',
      endTime: '10:30',
      status: 'AVAILABLE'
    },
    // Neurologist has slots, must still be excluded cross-specialty
    {
      hospitalId: hospital._id,
      doctorId: docNeuro._id,
      serviceId: cardioService._id,
      date: LEAVE_DATE,
      startTime: '09:00',
      endTime: '09:30',
      status: 'AVAILABLE'
    },
    // Overlap doctor has slots, must be excluded for leave overlap
    {
      hospitalId: hospital._id,
      doctorId: docOverlapLeave._id,
      serviceId: cardioService._id,
      date: LEAVE_DATE,
      startTime: '09:00',
      endTime: '09:30',
      status: 'AVAILABLE'
    }
  ]);

  leaveRequest = await DoctorLeaveRequest.create({
    doctorId: docLeaving._id,
    hospitalId: hospital._id,
    startDate: LEAVE_DATE,
    endDate: LEAVE_DATE,
    reason: 'Academic conference',
    status: 'SUBMITTED'
  });
});

describe('Phase 7 (L-01..L-08): Unified Leave & Cover Transactions', () => {
  it('filters candidates to same specialty, no leave overlap, and sufficient free slots', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/leave-requests/${leaveRequest._id}/candidates`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const { candidates, excludedCandidates, affectedAppointmentsCount } = res.body.data;

    expect(affectedAppointmentsCount).toBe(2);
    expect(candidates.map((c) => c._id.toString())).toEqual([docCoverSameSpec._id.toString()]);
    expect(candidates[0].freeSlotsCount).toBe(2);

    // Cross-specialty neurologist is excluded completely from candidates and same-spec list
    expect(candidates.some((c) => c._id.toString() === docNeuro._id.toString())).toBe(false);
    expect(excludedCandidates.some((c) => c._id.toString() === docNeuro._id.toString())).toBe(false);

    // Overlapping leave doctor and insufficient-slot same-specialty doctor are explicitly explained
    const overlapEx = excludedCandidates.find((c) => c._id.toString() === docOverlapLeave._id.toString());
    const lowSlotEx = excludedCandidates.find((c) => c._id.toString() === docLowSlots._id.toString());
    expect(overlapEx?.reason).toBe('LEAVE_OVERLAP');
    expect(lowSlotEx?.reason).toBe('INSUFFICIENT_SLOTS');
    expect(lowSlotEx?.freeSlotsCount).toBe(1);
    expect(lowSlotEx?.neededSlotsCount).toBe(2);
  });

  it('rejects cross-specialty cover, overlapping leave candidate, and insufficient cover slots (L-02, L-08)', async () => {
    const crossRes = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ coveringDoctorId: docNeuro._id.toString(), idempotencyKey: 'cross-spec-1' });
    expect(crossRes.status).toBe(422);
    expect(crossRes.body.error.code).toBe('CROSS_SPECIALTY_REJECTED');

    const overlapRes = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ coveringDoctorId: docOverlapLeave._id.toString(), idempotencyKey: 'overlap-1' });
    expect(overlapRes.status).toBe(422);
    expect(overlapRes.body.error.code).toBe('COVER_DOCTOR_ON_LEAVE');

    const lowRes = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ coveringDoctorId: docLowSlots._id.toString(), idempotencyKey: 'low-slots-1' });
    expect(lowRes.status).toBe(422);
    expect(lowRes.body.error.code).toBe('INSUFFICIENT_COVER_SLOTS');
    expect(lowRes.body.error.details.unmatchedAppointments).toHaveLength(1);
    expect(lowRes.body.error.details.unmatchedAppointments[0].referenceNumber).toBe(appt2.referenceNumber);

    // Ensure leave request remained SUBMITTED and bookings stayed untouched
    const unchangedReq = await DoctorLeaveRequest.findById(leaveRequest._id).lean();
    expect(unchangedReq.status).toBe('SUBMITTED');
  });

  it('rolls back completely when failure is injected mid-transaction after first move (L-04 Gate 7)', async () => {
    const crashRes = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        coveringDoctorId: docCoverSameSpec._id.toString(),
        idempotencyKey: 'fail-mid-txn-1',
        injectFailureAfterFirstMove: true
      });

    expect(crashRes.status).toBe(500);

    // Zero lost or partially moved bookings: both still belong to docLeaving & original slots
    const [a1After, a2After] = await Promise.all([
      Appointment.findById(appt1._id).lean(),
      Appointment.findById(appt2._id).lean()
    ]);
    expect(a1After.doctorId.toString()).toBe(docLeaving._id.toString());
    expect(a1After.slotId.toString()).toBe(slotA1._id.toString());
    expect(a1After.status).toBe('CONFIRMED');
    expect(a2After.doctorId.toString()).toBe(docLeaving._id.toString());
    expect(a2After.slotId.toString()).toBe(slotA2._id.toString());
    expect(a2After.status).toBe('CONFIRMED');

    // Original slots restored to BOOKED, cover doctor slots restored to AVAILABLE
    const s1After = await Slot.findById(slotA1._id).lean();
    expect(s1After.status).toBe('BOOKED');
    expect(s1After.bookedAppointmentId.toString()).toBe(appt1._id.toString());

    const coverSlotsAfter = await Slot.find({ hospitalId: hospital._id, doctorId: docCoverSameSpec._id }).lean();
    expect(coverSlotsAfter.every((s) => s.status === 'AVAILABLE' && s.bookedAppointmentId === null)).toBe(true);

    // Zero orphan OutboxEvent, Notification, or DoctorLeave records created by rolled-back txn
    expect(await OutboxEvent.countDocuments({ eventType: 'PATIENT_APPOINTMENT_COVERED' })).toBe(0);
    expect(await Notification.countDocuments({ type: 'REASSIGNMENT_OUTCOME' })).toBe(0);
    expect(await DoctorLeave.countDocuments({ doctorId: docLeaving._id })).toBe(0);

    // Lock released cleanly so admin can retry immediately
    const reqAfter = await DoctorLeaveRequest.findById(leaveRequest._id).lean();
    expect(reqAfter.status).toBe('SUBMITTED');
    expect(reqAfter.processingCoverLock).toBe(false);
  });

  it('commits atomically, replays idempotently on duplicate key, blocks concurrent 2nd admin with 409, and derives single coverageState (L-04, L-05)', async () => {
    const key1 = 'cover-idem-key-1';
    const res1 = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', key1)
      .send({ coveringDoctorId: docCoverSameSpec._id.toString() });

    expect(res1.status).toBe(200);
    expect(res1.body.data.coverDetails.movedToCoverCount).toBe(2);

    // Duplicate retry with same Idempotency-Key returns first result idempotently
    const resReplay = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', key1)
      .send({ coveringDoctorId: docCoverSameSpec._id.toString() });
    expect(resReplay.status).toBe(200);
    expect(resReplay.body.idempotent).toBe(true);

    // Second admin trying concurrent/subsequent assign with different key receives 409
    const resConflict = await request(app)
      .post(`/api/v1/admin/leave-requests/${leaveRequest._id}/assign-cover`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'cover-other-admin-key-2')
      .send({ coveringDoctorId: docCoverSameSpec._id.toString() });
    expect(resConflict.status).toBe(409);
    expect(resConflict.body.error.code).toBe('COVER_ASSIGNMENT_CONFLICT');

    // Outbox events written inside txn exactly once per booking
    expect(await OutboxEvent.countDocuments({ eventType: 'PATIENT_APPOINTMENT_COVERED' })).toBe(2);

    // GET /admin/leave-requests returns single unified coverageState ACTIVE_COVERAGE (never dual Action Required + Active Coverage)
    const listRes = await request(app)
      .get('/api/v1/admin/leave-requests')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data[0].coverageState).toBe('ACTIVE_COVERAGE');
    expect(listRes.body.data[0].reassignedCount).toBe(2);
    expect(listRes.body.data[0].unmatchedCount).toBe(0);
  });
});
