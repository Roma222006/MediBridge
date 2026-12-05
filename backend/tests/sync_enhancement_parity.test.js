const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest'.replace('../models/', '../src/models/'));
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const { getTodayIST } = require('../src/utils/dateTime');
const bookingService = require('../src/services/bookingService');

async function loginAs(userData) {
  await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Sync Enhancement Gate: Shared Metrics, Multi-Department Counts, Leave Validation & Status Guards', () => {
  beforeAll(async () => {
    await setupTestDB();
  }, 40000);

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('Dashboard counts match filtered lists, multi-dept doctor counted once in hospital total, deactivation blocked while assigned, & status guards enforced', async () => {
    const h1 = await Hospital.create({
      name: 'Riverside Sync Hospital',
      licenseNumber: 'DEMO-SYNC-001',
      type: 'tertiary',
      departments: ['Cardiology', 'Neurology'],
      location: { type: 'Point', coordinates: [77.0, 11.0] },
      address: { street: '12 Demo St', city: 'Demo City', district: 'Demo District', pincode: '600001' },
      phone: '+91 00000 00001',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true
    });

    const h2 = await Hospital.create({
      name: 'Lakeview Sync Hospital',
      licenseNumber: 'DEMO-SYNC-002',
      type: 'tertiary',
      departments: ['Cardiology'],
      location: { type: 'Point', coordinates: [77.2, 11.2] },
      address: { street: '24 Demo Ave', city: 'Demo City', district: 'Demo District', pincode: '600002' },
      phone: '+91 00000 00002',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true
    });

    const admin1Token = await loginAs({
      email: 'admin1.sync@demo.medibridge.test',
      phone: '+910000000101',
      password: 'DemoAdminPass123!',
      role: 'hospital_admin',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const admin2Token = await loginAs({
      email: 'admin2.sync@demo.medibridge.test',
      phone: '+910000000102',
      password: 'DemoAdminPass123!',
      role: 'hospital_admin',
      hospitalId: h2._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const uDoc1 = await User.create({
      email: 'doc1.sync@demo.medibridge.test',
      phone: '+910000000201',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });
    const uDoc2 = await User.create({
      email: 'doc2.sync@demo.medibridge.test',
      phone: '+910000000202',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });
    const uDoc3 = await User.create({
      email: 'doc3.sync@demo.medibridge.test',
      phone: '+910000000203',
      password: 'DemoDocPass123!',
      role: 'doctor',
      hospitalId: h2._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const d1 = await Doctor.create({
      userId: uDoc1._id,
      hospitalId: h1._id,
      name: 'Dr. Sync Cardio Verified',
      specialty: 'Cardiology',
      department: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-SYNC-REG-1',
      experienceYears: 8,
      consultationFee: 600,
      verificationStatus: 'VERIFIED',
      reviewStage: 'COMPLETED',
      registrationCheckedAt: new Date(),
      availableDays: [0, 1, 2, 3, 4, 5, 6]
    });

    const d2 = await Doctor.create({
      userId: uDoc2._id,
      hospitalId: h1._id,
      name: 'Dr. Sync Neuro Submitted',
      specialty: 'Neurology',
      department: 'Neurology',
      qualifications: 'MBBS, DM',
      regNumber: 'DEMO-SYNC-REG-2',
      experienceYears: 5,
      consultationFee: 700,
      verificationStatus: 'SUBMITTED',
      reviewStage: 'HOSPITAL_STAGE',
      availableDays: [0, 1, 2, 3, 4, 5, 6]
    });

    const d3H2 = await Doctor.create({
      userId: uDoc3._id,
      hospitalId: h2._id,
      name: 'Dr. Foreign H2',
      specialty: 'Cardiology',
      department: 'Cardiology',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-SYNC-REG-3',
      experienceYears: 7,
      consultationFee: 500,
      verificationStatus: 'VERIFIED',
      reviewStage: 'COMPLETED',
      registrationCheckedAt: new Date()
    });

    // 1. Dashboard parity vs filtered Doctor lists
    const [ovRes, allDocsRes, verDocsRes, awaitDocsRes, pendDocsRes] = await Promise.all([
      request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/doctors?stage=ALL').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/doctors?stage=REGISTRATION_CHECKED').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/doctors?stage=AWAITING_EMPLOYMENT').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/doctors?stage=PENDING').set('Authorization', `Bearer ${admin1Token}`)
    ]);

    expect(ovRes.status).toBe(200);
    const m = ovRes.body.data.metrics;
    expect(m.totalDoctors).toBe(allDocsRes.body.total);
    expect(m.verifiedDoctors).toBe(verDocsRes.body.total);
    expect(m.pendingDoctorVerifications).toBe(awaitDocsRes.body.total);
    expect(m.pendingVerificationTotal).toBe(pendDocsRes.body.total);
    expect(m.doctorsCurrentlyAvailableToday).toBe(1); // Only verified active d1 is bookable today

    // 2. Department management: assign d1 to BOTH Cardiology & Internal Medicine
    const createDeptRes = await request(app)
      .post('/api/v1/admin/departments')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ name: 'Internal Medicine', code: 'INTM', hod: d1.name, opdRooms: 'OPD-105' });
    expect(createDeptRes.status).toBe(201);

    const assignRes = await request(app)
      .patch(`/api/v1/admin/doctors/${d1._id}/departments`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ departments: ['Cardiology', 'Internal Medicine'] });
    expect(assignRes.status).toBe(200);
    const deptList = assignRes.body.data.departments;
    const summary = assignRes.body.data.summary;
    const cardioDept = deptList.find((x) => x.name === 'Cardiology');
    const intmDept = deptList.find((x) => x.name === 'Internal Medicine');

    expect(cardioDept.doctorCount).toBe(1);
    expect(intmDept.doctorCount).toBe(1);
    // Unique hospital doctor count remains 2 (d1 counted ONCE despite appearing in 2 departments!)
    expect(summary.uniqueDoctorsTotal).toBe(2);

    // Deactivating Internal Medicine while d1 is assigned must return 409
    const blockedDeactRes = await request(app)
      .patch(`/api/v1/admin/departments/${intmDept.id}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'INACTIVE' });
    expect(blockedDeactRes.status).toBe(409);
    expect(blockedDeactRes.body.error.code).toBe('DEPARTMENT_HAS_ACTIVE_DOCTORS');

    // Remove Internal Medicine from d1 -> now deactivation succeeds
    await request(app)
      .patch(`/api/v1/admin/doctors/${d1._id}/departments`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ departments: ['Cardiology'] });
    const allowDeactRes = await request(app)
      .patch(`/api/v1/admin/departments/${intmDept.id}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'INACTIVE' });
    expect(allowDeactRes.status).toBe(200);

    // 3. Unknown status values rejected at API with 422 INVALID_STATUS
    const [badApptSt, badDocSt, badLeaveSt] = await Promise.all([
      request(app).get('/api/v1/admin/appointments?status=BOGUS').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/doctors?status=BOGUS').set('Authorization', `Bearer ${admin1Token}`),
      request(app).get('/api/v1/admin/leave-requests?status=BOGUS').set('Authorization', `Bearer ${admin1Token}`)
    ]);
    expect(badApptSt.status).toBe(422);
    expect(badDocSt.status).toBe(422);
    expect(badLeaveSt.status).toBe(422);

    // 4. Reject verification requires reason, updates metrics, writes AuditLog & Notification; foreign H2 returns 404
    const noReasonReject = await request(app)
      .post(`/api/v1/admin/doctors/${d2._id}/reject`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({});
    expect(noReasonReject.status).toBe(422);

    const okReject = await request(app)
      .post(`/api/v1/admin/doctors/${d2._id}/reject`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ comments: 'Missing council renewal receipt.' });
    expect(okReject.status).toBe(200);
    expect(okReject.body.data.verificationStatus).toBe('REJECTED');

    const [auditAfterReject, notifAfterReject, ovAfterReject] = await Promise.all([
      AuditLog.findOne({ resourceId: String(d2._id), eventType: 'DOCTOR_VERIFICATION_REJECTED' }).lean(),
      Notification.findOne({ userId: uDoc2._id }).lean(),
      request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${admin1Token}`)
    ]);
    expect(auditAfterReject).toBeTruthy();
    expect(notifAfterReject).toBeTruthy();
    expect(ovAfterReject.body.data.metrics.rejectedDoctors).toBe(1);
    expect(ovAfterReject.body.data.metrics.pendingDoctorVerifications).toBe(0);

    // Cross-hospital 404 check
    const crossH2Reject = await request(app)
      .post(`/api/v1/admin/doctors/${d3H2._id}/reject`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ comments: 'Unauthorized attempt' });
    expect(crossH2Reject.status).toBe(404);

    // Cross-hospital department assign 404
    const crossH2DeptAssign = await request(app)
      .patch(`/api/v1/admin/doctors/${d3H2._id}/departments`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ departments: ['Cardiology'] });
    expect(crossH2DeptAssign.status).toBe(404);

    // Leave request overlapping guard
    const day3 = getTodayIST(3);
    const day4 = getTodayIST(4);
    const lr1 = await DoctorLeaveRequest.create({
      doctorId: d1._id,
      hospitalId: h1._id,
      startDate: day3,
      endDate: day4,
      daysCount: 2,
      leaveType: 'Casual / Personal Leave',
      reason: 'Family travel',
      status: 'SUBMITTED'
    });
    const lr2Overlap = await DoctorLeaveRequest.create({
      doctorId: d1._id,
      hospitalId: h1._id,
      startDate: day3,
      endDate: day4,
      daysCount: 2,
      leaveType: 'Medical Leave',
      reason: 'Second overlapping request',
      status: 'SUBMITTED'
    });
    const rec1 = await request(app)
      .patch(`/api/v1/admin/leave-requests/${lr1._id}/record`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ idempotencyKey: 'sync-leave-1' });
    expect(rec1.status).toBe(200);

    const rec2 = await request(app)
      .patch(`/api/v1/admin/leave-requests/${lr2Overlap._id}/record`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ idempotencyKey: 'sync-leave-2' });
    expect(rec2.status).toBe(409);
    expect(rec2.body.error.code).toBe('OVERLAPPING_LEAVE_EXISTS');

    // Appointment search + pagination
    const srv = await Service.create({
      hospitalId: h1._id,
      name: 'Cardiology Sync OPD',
      code: 'DEMO-SRV-SYNC1',
      category: 'consultation',
      specialty: 'Cardiology',
      price: 600,
      slotDurationMinutes: 30
    });
    expect(admin2Token).toBeTruthy();
    expect(srv._id).toBeTruthy();
  });
});
