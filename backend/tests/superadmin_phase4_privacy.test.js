const request = require('supertest');
const crypto = require('crypto');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const PatientProfile = require('../src/models/PatientProfile');
const HealthRecord = require('../src/models/HealthRecord');
const ConsultationNote = require('../src/models/ConsultationNote');
const Prescription = require('../src/models/Prescription');
const RefreshToken = require('../src/models/RefreshToken');
const { getTodayIST } = require('../src/utils/dateTime');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function createAndLoginUser(data) {
  await User.create(data);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: data.email, password: data.password });
  expect(res.status).toBe(200);
  return { user: res.body.data.user, token: res.body.data.tokens.accessToken };
}

describe('Super-Admin Phase 4 Gate: PII Masking, Clinical/Vault Access Denial & Super-Admin Safeguards', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. Super-Admin token receives 403 on all vault, patient-profile, clinical-note & prescription routes; zero clinical fields leaked in super-admin responses', async () => {
    const { token: saToken } = await createAndLoginUser({
      email: 'sa1.p4@medibridge.example',
      phone: '+919000004001',
      password: 'Password123!',
      role: 'super_admin'
    });

    const hospital = await Hospital.create({
      name: 'Privacy Shield Hospital',
      type: 'tertiary',
      licenseNumber: 'DEMO-LIC-P4-001',
      phone: '+919000004010',
      email: 'privacy@medibridge.example',
      address: { city: 'Salem', district: 'Salem', state: 'Tamil Nadu', pincode: '636001' },
      location: { type: 'Point', coordinates: [78.146, 11.664] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    const patRawEmail = 'hari.patient@medibridge.example';
    const patRawPhone = '+919876540043';
    const patUser = await User.create({
      email: patRawEmail,
      phone: patRawPhone,
      password: 'Password123!',
      role: 'patient'
    });
    const patProfile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Hari Confidential',
      relationship: 'self',
      dateOfBirth: new Date('1991-04-15'),
      gender: 'male',
      phone: patRawPhone
    });

    const docUser = await User.create({
      email: 'doc.p4@medibridge.example',
      phone: '+919876540044',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital._id
    });
    const doctor = await Doctor.create({
      hospitalId: hospital._id,
      userId: docUser._id,
      name: 'Dr. Anitha Raman',
      specialty: 'General Medicine',
      qualifications: 'MBBS, MD',
      regNumber: 'DEMO-REG-P401',
      verificationStatus: 'VERIFIED',
      consultationFee: 300
    });

    const service = await Service.create({
      hospitalId: hospital._id,
      name: 'General OPD',
      code: 'OPD-GEN-P4',
      specialty: 'General Medicine',
      category: 'consultation',
      price: 300
    });
    const slot = await Slot.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      serviceId: service._id,
      date: getTodayIST(1),
      startTime: '09:00',
      endTime: '09:30',
      status: 'BOOKED'
    });
    const appt = await Appointment.create({
      referenceNumber: 'APT-P4-001',
      hospitalId: hospital._id,
      patientProfileId: patProfile._id,
      doctorId: doctor._id,
      serviceId: service._id,
      slotId: slot._id,
      date: slot.date,
      startTime: '09:00',
      endTime: '09:30',
      type: 'consultation_in_person',
      consultationFee: 300,
      status: 'CONFIRMED'
    });

    const record = await HealthRecord.create({
      patientProfileId: patProfile._id,
      ownerUserId: patUser._id,
      title: 'Confidential Lab Report',
      category: 'lab_report',
      mimeType: 'application/pdf',
      fileSizeBytes: 128,
      fileName: 'lab.pdf',
      fileKey: 'vault/test/lab.pdf',
      sha256Hash: crypto.createHash('sha256').update('sample-pdf').digest('hex'),
      recordedAt: new Date()
    });

    await ConsultationNote.create({
      appointmentId: appt._id,
      doctorId: doctor._id,
      hospitalId: hospital._id,
      patientProfileId: patProfile._id,
      chiefComplaint: 'SECRET_COMPLAINT_SHOULD_NOT_LEAK',
      diagnosis: 'SECRET_DIAGNOSIS_SHOULD_NOT_LEAK',
      status: 'COMMITTED'
    });

    await Prescription.create({
      hospitalId: hospital._id,
      doctorId: doctor._id,
      patientProfileId: patProfile._id,
      appointmentId: appt._id,
      rxNumber: 'RX-P4-001',
      patientName: 'Hari Confidential',
      diagnosis: 'SECRET_RX_DIAGNOSIS',
      medications: [{ name: 'SecretMed', dose: '5mg', frequency: 'OD', duration: '5d' }],
      date: slot.date
    });

    // 1. All clinical / vault / patient-profile routes deny super_admin with 403
    const deniedRoutes = [
      ['get', '/api/v1/patient-profiles'],
      ['post', '/api/v1/patient-profiles'],
      ['get', '/api/v1/vault/records'],
      ['get', `/api/v1/vault/records/${record._id}/download-url`],
      ['get', `/api/v1/teleconsult/session/${appt._id}/notes`],
      ['get', `/api/v1/doctor/appointments/${appt._id}/notes`],
      ['get', '/api/v1/doctor/prescriptions'],
      ['get', '/api/v1/doctor/consents']
    ];
    for (const [method, url] of deniedRoutes) {
      const r = await request(app)[method](url).set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(403);
    }

    // 2. Super-admin user list, inspect, audit logs & CSV mask PII and contain zero clinical data
    const usersRes = await request(app)
      .get('/api/v1/super-admin/users')
      .set('Authorization', `Bearer ${saToken}`);
    expect(usersRes.status).toBe(200);
    const usersBody = JSON.stringify(usersRes.body);
    expect(usersBody).not.toContain(patRawEmail);
    expect(usersBody).not.toContain('9876540043');
    expect(usersBody).not.toContain('Hari Confidential');
    expect(usersBody).not.toContain('SECRET_');

    const patRow = usersRes.body.data.users.find((u) => u._id === patUser._id.toString());
    expect(patRow.email).toBe('h***@medibridge.example');
    expect(patRow.phone).toBe('******0043');
    expect(patRow.tenantAffiliation).toBe('None');

    const inspectRes = await request(app)
      .get(`/api/v1/super-admin/users/${patUser._id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(inspectRes.status).toBe(200);
    expect(inspectRes.body.data.user.email).toBe('h***@medibridge.example');
    expect(inspectRes.body.data.user.phone).toBe('******0043');
    expect(inspectRes.body.data.user.tenantAffiliation).toBe('None');
    expect(JSON.stringify(inspectRes.body)).not.toContain('SECRET_');

    // Search by phone or full email does not return the patient; searching by User ID or Doctor name does
    const phoneSearch = await request(app)
      .get('/api/v1/super-admin/users?search=9876540043')
      .set('Authorization', `Bearer ${saToken}`);
    expect(phoneSearch.body.data.users.length).toBe(0);

    const idSearch = await request(app)
      .get(`/api/v1/super-admin/users?search=${patUser._id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(idSearch.body.data.users.length).toBe(1);

    const docSearch = await request(app)
      .get('/api/v1/super-admin/users?search=Anitha')
      .set('Authorization', `Bearer ${saToken}`);
    expect(docSearch.body.data.users.length).toBe(1);
    expect(docSearch.body.data.users[0].displayName).toBe('Dr. Anitha Raman');

    // Suspend patient idempotently, then verify masked CSV audit export contains no raw email
    const suspUserRes = await request(app)
      .patch(`/api/v1/super-admin/users/${patUser._id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p4-susp-pat-1')
      .send({ status: 'SUSPENDED', reason: 'Privacy verification test' });
    expect(suspUserRes.status).toBe(200);
    expect(suspUserRes.body.data.email).toBe('h***@medibridge.example');

    const csvRes = await request(app)
      .get('/api/v1/super-admin/audit-logs/export')
      .set('Authorization', `Bearer ${saToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).not.toContain(patRawEmail);
    expect(csvRes.text).not.toContain('sa1.p4@medibridge.example');
    expect(csvRes.text).toContain('s***@medibridge.example');
  });

  test('2. Self-suspend blocked and suspending the last active super_admin is rejected (409 LAST_SUPER_ADMIN_PROTECTED)', async () => {
    const { user: sa1, token: sa1Token } = await createAndLoginUser({
      email: 'sa.only1@medibridge.example',
      phone: '+919000004101',
      password: 'Password123!',
      role: 'super_admin'
    });

    // Self-suspend blocked
    const selfSusp = await request(app)
      .patch(`/api/v1/super-admin/users/${sa1.id}/status`)
      .set('Authorization', `Bearer ${sa1Token}`)
      .send({ status: 'SUSPENDED', reason: 'Testing self-suspend' });
    expect(selfSusp.status).toBe(400);
    expect(selfSusp.body.error.code).toBe('SELF_SUSPEND_FORBIDDEN');

    // Create sa2, use sa2 to suspend sa1 (allowed when 2 exist), then try to deactivate sa2 (fails if only 1 left)
    const { user: sa2, token: sa2Token } = await createAndLoginUser({
      email: 'sa.only2@medibridge.example',
      phone: '+919000004102',
      password: 'Password123!',
      role: 'super_admin'
    });

    const suspSa1 = await request(app)
      .patch(`/api/v1/super-admin/users/${sa1.id}/status`)
      .set('Authorization', `Bearer ${sa2Token}`)
      .send({ status: 'SUSPENDED', reason: 'Secondary admin suspended' });
    expect(suspSa1.status).toBe(200);

    // Now sa2 is the last active super_admin -> trying INACTIVE on sa2 (even from another token) returns LAST_SUPER_ADMIN_PROTECTED
    const sa3 = await User.create({
      email: 'sa.inactive@medibridge.example',
      phone: '+919000004103',
      password: 'Password123!',
      role: 'super_admin',
      accountStatus: 'INACTIVE',
      isActive: false
    });
    expect(sa3).toBeTruthy();

    const deactLast = await request(app)
      .patch(`/api/v1/super-admin/users/${sa2.id}/status`)
      .set('Authorization', `Bearer ${sa2Token}`)
      .send({ status: 'INACTIVE', reason: 'Trying to deactivate last active super admin' });
    expect(deactLast.status).toBe(409);
    expect(deactLast.body.error.code).toBe('LAST_SUPER_ADMIN_PROTECTED');
  });
});
