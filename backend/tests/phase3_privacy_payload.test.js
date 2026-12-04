const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const PatientProfile = require('../src/models/PatientProfile');
const Appointment = require('../src/models/Appointment');
const Referral = require('../src/models/Referral');
const DoctorLeaveRequest = require('../src/models/DoctorLeaveRequest');
const AuditLog = require('../src/models/AuditLog');
const { getTodayIST } = require('../src/utils/dateTime');

const BANNED_KEY_REGEX = /(phone|mobile|email|dob|gender|complaint|vitals|bp|spo2|diagnosis|clinicalSummary|notes)/i;

function collectDisallowedKeys(value, pathPrefix = '', allowHospitalContactPaths = false) {
  const violations = [];
  if (Array.isArray(value)) {
    value.forEach((item, idx) => {
      violations.push(...collectDisallowedKeys(item, `${pathPrefix}[${idx}]`, allowHospitalContactPaths));
    });
    return violations;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, val] of Object.entries(value)) {
      const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      const isAllowedHospitalContact =
        allowHospitalContactPaths &&
        (fullPath === 'data.hospital.phone' ||
          fullPath === 'data.hospital.email' ||
          fullPath === 'data.phone' ||
          fullPath === 'data.email');
      if (!isAllowedHospitalContact && BANNED_KEY_REGEX.test(key)) {
        violations.push(fullPath);
      }
      violations.push(...collectDisallowedKeys(val, fullPath, allowHospitalContactPaths));
    }
  }
  return violations;
}

describe('Phase 3 Privacy Gate: Allow-listed Admin DTOs & Zero PII Leaks', () => {
  beforeAll(async () => {
    await setupTestDB();
  }, 40000);

  afterAll(async () => {
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
  });

  test('all hospital_admin responses omit PII/clinical keys, family labels, and regNumbers', async () => {
    const h1 = await Hospital.create({
      name: 'Riverside Care Hospital',
      licenseNumber: 'DEMO-LIC-0001',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [77.0, 11.0] },
      address: { street: '12 Demo Street', city: 'Demo City', district: 'Demo District', state: 'Tamil Nadu', pincode: '600001' },
      phone: '+91 00000 00001',
      email: 'contact@demo.medibridge.test',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true
    });

    const h2 = await Hospital.create({
      name: 'Greenfield District Hospital',
      licenseNumber: 'DEMO-LIC-0003',
      type: 'district_hq',
      location: { type: 'Point', coordinates: [77.1, 10.7] },
      address: { street: '45 Demo Ave', city: 'Demo Town', district: 'Demo District', state: 'Tamil Nadu', pincode: '600002' },
      phone: '+91 00000 00003',
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isActive: true
    });

    const adminUser = await User.create({
      email: 'admin.h1@demo.medibridge.test',
      phone: '+910000000011',
      password: 'DemoAdminPass123!',
      role: 'hospital_admin',
      hospitalId: h1._id,
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const docUser = await User.create({
      email: 'dr.meera@demo.medibridge.test',
      phone: '+910000000021',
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

    const today = getTodayIST(0);
    const slot = await Slot.create({
      hospitalId: h1._id,
      serviceId: service._id,
      doctorId: doctor._id,
      date: today,
      startTime: '10:00',
      endTime: '10:30',
      status: 'BOOKED'
    });

    const patUser = await User.create({
      email: 'patient.a@demo.medibridge.test',
      phone: '+910000000041',
      password: 'DemoPatPass123!',
      role: 'patient',
      isActive: true,
      accountStatus: 'ACTIVE'
    });

    const profile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Rengadurai K (Father)',
      dateOfBirth: new Date('1968-05-12'),
      gender: 'male',
      bloodGroup: 'O+',
      phone: '+919999988888'
    });

    const appt = await Appointment.create({
      referenceNumber: 'MB-20261205-TEST1',
      hospitalId: h1._id,
      patientProfileId: profile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: slot._id,
      date: today,
      startTime: '10:00',
      endTime: '10:30',
      type: 'consultation_in_person',
      consultationFee: 600,
      status: 'CONFIRMED',
      followUpNotes: 'Private clinical follow-up note'
    });

    await DoctorLeaveRequest.create({
      hospitalId: h1._id,
      doctorId: doctor._id,
      startDate: today,
      endDate: today,
      reason: 'Conference',
      status: 'SUBMITTED',
      adminNotes: 'Internal leave note'
    });

    await Referral.create({
      referralNumber: 'REF-TEST-001',
      referringHospitalId: h2._id,
      receivingHospitalId: h1._id,
      referringDoctorId: new mongoose.Types.ObjectId(),
      patientProfileId: profile._id,
      targetSpecialty: 'Cardiology',
      priority: 'URGENT',
      clinicalSummary: 'Acute chest pain diagnostic workup confidential summary',
      status: 'SENT',
      dedupeKey: 'test-ref-privacy-001',
      responseDeadlineAt: new Date(Date.now() + 2 * 3600 * 1000)
    });

    await AuditLog.create({
      eventType: 'APPOINTMENT_BOOKED',
      actorId: patUser._id,
      actorRole: 'patient',
      hospitalId: h1._id,
      resourceType: 'Appointment',
      resourceId: appt._id.toString(),
      action: 'CREATE',
      status: 'ALLOWED',
      metadata: { phone: '+919999988888', notes: 'secret' }
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin.h1@demo.medibridge.test', password: 'DemoAdminPass123!' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.data.tokens.accessToken;

    const overviewRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(overviewRes.status).toBe(200);
    expect(collectDisallowedKeys(overviewRes.body, '', true)).toEqual([]);

    const apptsRes = await request(app)
      .get('/api/v1/admin/appointments')
      .set('Authorization', `Bearer ${token}`);
    expect(apptsRes.status).toBe(200);
    expect(apptsRes.body.data.length).toBe(1);
    expect(collectDisallowedKeys(apptsRes.body)).toEqual([]);
    expect(apptsRes.body.data[0].patientInitials).toBe('R. K.');
    expect(JSON.stringify(apptsRes.body.data[0])).not.toMatch(/Father|9999988888|Rengadurai/);

    const statusRes = await request(app)
      .patch(`/api/v1/admin/appointments/${appt._id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'CHECKED_IN' });
    expect(statusRes.status).toBe(200);
    expect(collectDisallowedKeys(statusRes.body)).toEqual([]);

    const docsRes = await request(app)
      .get('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${token}`);
    expect(docsRes.status).toBe(200);
    expect(collectDisallowedKeys(docsRes.body)).toEqual([]);
    expect(docsRes.body.data[0].regNumber).toBeUndefined();

    const leavesRes = await request(app)
      .get('/api/v1/admin/leave-requests')
      .set('Authorization', `Bearer ${token}`);
    expect(leavesRes.status).toBe(200);
    expect(collectDisallowedKeys(leavesRes.body)).toEqual([]);
    expect(leavesRes.body.data[0].doctorId?.regNumber).toBeUndefined();

    const auditRes = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${token}`);
    expect(auditRes.status).toBe(200);
    expect(collectDisallowedKeys(auditRes.body)).toEqual([]);
    const patAudit = auditRes.body.data.find((l) => l.actorRole === 'patient');
    expect(patAudit.actorLabel).toMatch(/^Patient ••\w{2}$/);
    expect(patAudit.actorId).toBeUndefined();

    const refsRes = await request(app)
      .get('/api/v1/referrals?type=incoming')
      .set('Authorization', `Bearer ${token}`);
    expect(refsRes.status).toBe(200);
    expect(collectDisallowedKeys(refsRes.body)).toEqual([]);
    expect(refsRes.body.data[0].patientInitials).toBe('R. K.');
    expect(JSON.stringify(refsRes.body.data[0])).not.toMatch(/confidential summary|Rengadurai/);

    const forbiddenNameRes = await request(app)
      .patch('/api/v1/admin/hospital-profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Hijacked Name' });
    expect(forbiddenNameRes.status).toBe(403);

    const validProfileRes = await request(app)
      .patch('/api/v1/admin/hospital-profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ phone: '+91 00000 00009' });
    expect(validProfileRes.status).toBe(200);
    expect(collectDisallowedKeys(validProfileRes.body, '', true)).toEqual([]);
  });
});
