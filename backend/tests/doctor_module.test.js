const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const Service = require('../src/models/Service');
const Slot = require('../src/models/Slot');
const Appointment = require('../src/models/Appointment');
const PatientProfile = require('../src/models/PatientProfile');
const User = require('../src/models/User');
const Referral = require('../src/models/Referral');
const ConsultationNote = require('../src/models/ConsultationNote');
const DoctorLeaveRequest = require('../src/models/DoctorLeaveRequest');
const authService = require('../src/services/authService');

let hospitalA, hospitalB;
let doctorAUser, doctorBUser, patientUser, adminUser, adminBUser, superAdminUser;
let doctorAToken, doctorBToken, patientToken, adminToken, adminBToken, superAdminToken;
let doctorA, doctorB, patientProfile, serviceA, slotA, appointmentA;

beforeAll(async () => {
  await setupTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

beforeEach(async () => {
  await clearTestDB();

  // Hospital A (KMCH)
  hospitalA = await Hospital.create({
    name: 'Kovai Medical Center & Hospital',
    licenseNumber: 'LIC-KMCH-01',
    type: 'tertiary',
    location: { type: 'Point', coordinates: [77.03, 11.02] },
    address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641014' },
    phone: '+914224440001',
    isVerified: true
  });

  // Hospital B (Pollachi GH)
  hospitalB = await Hospital.create({
    name: 'Pollachi Government Hospital',
    licenseNumber: 'LIC-POL-02',
    type: 'district_hq',
    location: { type: 'Point', coordinates: [77.01, 10.66] },
    address: { city: 'Pollachi', district: 'Coimbatore', pincode: '642001' },
    phone: '+914259444002',
    isVerified: true
  });

  // Doctor A (Hospital A)
  doctorAUser = await User.create({
    email: 'docA@kmch.org',
    phone: '+919999000001',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: hospitalA._id
  });
  const tokensA = await authService.generateTokens(doctorAUser);
  doctorAToken = tokensA.accessToken;

  doctorA = await Doctor.create({
    userId: doctorAUser._id,
    hospitalId: hospitalA._id,
    name: 'Dr. Aravind Sundaram',
    specialty: 'Cardiology',
    qualifications: 'MBBS, MD, DM',
    regNumber: 'TNMC/2026/01111 (Demo, not verified)',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    consultationFee: 600,
    availableDays: [1, 2, 3, 4, 5]
  });

  // Doctor B (Hospital B)
  doctorBUser = await User.create({
    email: 'docB@pollachi.gov.in',
    phone: '+919999000002',
    password: 'Password123!',
    role: 'doctor',
    hospitalId: hospitalB._id
  });
  const tokensB = await authService.generateTokens(doctorBUser);
  doctorBToken = tokensB.accessToken;

  doctorB = await Doctor.create({
    userId: doctorBUser._id,
    hospitalId: hospitalB._id,
    name: 'Dr. Bala Arumugam',
    specialty: 'General Medicine',
    qualifications: 'MBBS, MD',
    regNumber: 'TNMC/2026/02222 (Demo, not verified)',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    consultationFee: 300,
    availableDays: [1, 2, 3, 4, 5]
  });

  // Patient
  patientUser = await User.create({
    email: 'patient.doc@test.com',
    phone: '+919999000003',
    password: 'Password123!',
    role: 'patient'
  });
  const pTokens = await authService.generateTokens(patientUser);
  patientToken = pTokens.accessToken;

  patientProfile = await PatientProfile.create({
    userId: patientUser._id,
    fullName: 'Ramasamy V',
    dateOfBirth: '1975-06-15',
    gender: 'male',
    relationship: 'self',
    phone: '+919999000003'
  });

  // Hospital Admin (Hospital A)
  adminUser = await User.create({
    email: 'admin.kmch@test.com',
    phone: '+919999000004',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: hospitalA._id
  });
  const aTokens = await authService.generateTokens(adminUser);
  adminToken = aTokens.accessToken;

  // Hospital Admin B (Hospital B)
  adminBUser = await User.create({
    email: 'admin.pol@test.com',
    phone: '+919999000008',
    password: 'Password123!',
    role: 'hospital_admin',
    hospitalId: hospitalB._id
  });
  const bTokens = await authService.generateTokens(adminBUser);
  adminBToken = bTokens.accessToken;

  // Super-Admin
  superAdminUser = await User.create({
    email: 'superadmin.doc@test.com',
    phone: '+919999000099',
    password: 'Password123!',
    role: 'super_admin'
  });
  const saTokens = await authService.generateTokens(superAdminUser);
  superAdminToken = saTokens.accessToken;

  // Service & Slot for Doctor A
  serviceA = await Service.create({
    hospitalId: hospitalA._id,
    name: 'Cardiology OPD',
    code: 'SRV-CARD-01',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 600
  });

  const nowIstDate = new Date(Date.now() + 5.5 * 3600 * 1000);
  const today = nowIstDate.toISOString().split('T')[0];
  const curMin = nowIstDate.getUTCHours() * 60 + nowIstDate.getUTCMinutes();
  const safeStartMin = Math.max(0, Math.min(23 * 60 + 25, curMin));
  const pad2 = (n) => String(n).padStart(2, '0');
  const activeStart = `${pad2(Math.floor(safeStartMin / 60))}:${pad2(safeStartMin % 60)}`;
  const safeEndMin = safeStartMin + 30;
  const activeEnd = `${pad2(Math.floor(safeEndMin / 60))}:${pad2(safeEndMin % 60)}`;

  slotA = await Slot.create({
    hospitalId: hospitalA._id,
    serviceId: serviceA._id,
    doctorId: doctorA._id,
    date: today,
    startTime: activeStart,
    endTime: activeEnd,
    type: 'consultation_in_person',
    status: 'BOOKED'
  });

  appointmentA = await Appointment.create({
    referenceNumber: 'APT-TEST-001',
    hospitalId: hospitalA._id,
    patientProfileId: patientProfile._id,
    doctorId: doctorA._id,
    serviceId: serviceA._id,
    slotId: slotA._id,
    date: today,
    startTime: activeStart,
    endTime: activeEnd,
    type: 'consultation_in_person',
    consultationFee: 600,
    status: 'CHECKED_IN',
    version: 0
  });
});

describe('MediBridge Doctor Module Verification Suite', () => {
  describe('1. Identity, Profile & Isolation Safeguards', () => {
    it('should return doctor profile with qualifications, regNumber and consult modes', async () => {
      const res = await request(app)
        .get('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Dr. Aravind Sundaram');
      expect(res.body.data.specialty).toBe('Cardiology');
      expect(res.body.data.regNumber).toContain('TNMC/2026/01111');
      expect(res.body.data.hospital.name).toBe('Kovai Medical Center & Hospital');
    });

    it('should deny patient and hospital admin access to doctor profile route', async () => {
      const resPatient = await request(app)
        .get('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${patientToken}`);
      expect(resPatient.status).toBe(403);

      const resAdmin = await request(app)
        .get('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resAdmin.status).toBe(403);
    });

    it('should strictly isolate Doctor A schedule from Doctor B', async () => {
      // Doctor A queries schedule
      const resA = await request(app)
        .get('/api/v1/doctor/schedule')
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(resA.status).toBe(200);
      expect(resA.body.data.count).toBe(1);
      expect(resA.body.data.appointments[0].referenceNumber).toBe('APT-TEST-001');

      // Doctor B queries schedule: 0 appointments for Doctor B
      const resB = await request(app)
        .get('/api/v1/doctor/schedule')
        .set('Authorization', `Bearer ${doctorBToken}`);
      expect(resB.status).toBe(200);
      expect(resB.body.data.count).toBe(0);
    });
  });

  describe('2. Validated Appointment State Transitions & Concurrency', () => {
    it('should allow Doctor A to advance Checked-in to In consultation', async () => {
      const res = await request(app)
        .patch(`/api/v1/doctor/appointments/${appointmentA._id}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'IN_CONSULTATION', version: 0 });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('IN_CONSULTATION');
      expect(res.body.data.version).toBe(1);

      const updated = await Appointment.findById(appointmentA._id);
      expect(updated.status).toBe('IN_CONSULTATION');
    });

    it('should reject invalid transition (Completed to Rescheduled) with 422', async () => {
      // Set to Completed
      appointmentA.status = 'COMPLETED';
      appointmentA.version = 2;
      await appointmentA.save();

      const res = await request(app)
        .patch(`/api/v1/doctor/appointments/${appointmentA._id}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'RESCHEDULED', version: 2 });

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    });

    it('should reject concurrent status update with outdated version (409 Conflict)', async () => {
      appointmentA.version = 5;
      await appointmentA.save();

      const res = await request(app)
        .patch(`/api/v1/doctor/appointments/${appointmentA._id}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'IN_CONSULTATION', version: 4 });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ALREADY_HANDLED');
    });

    it('should return 404 when Doctor B attempts to update Doctor A appointment', async () => {
      const res = await request(app)
        .patch(`/api/v1/doctor/appointments/${appointmentA._id}/status`)
        .set('Authorization', `Bearer ${doctorBToken}`)
        .send({ status: 'IN_CONSULTATION', version: 0 });

      expect(res.status).toBe(404);
    });
  });

  describe('3. Doctor Leave Request Submission & Admin Recording', () => {
    it('should submit leave request with idempotency key', async () => {
      const idempotencyKey = 'req_leave_001_idemp';
      const res1 = await request(app)
        .post('/api/v1/doctor/leave-request')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          startDate: '2026-12-10',
          endDate: '2026-12-12',
          reason: 'Cardiology Annual Symposium',
          idempotencyKey
        });

      expect(res1.status).toBe(201);
      expect(res1.body.data.status).toBe('SUBMITTED');

      // Duplicate submission returns existing request
      const res2 = await request(app)
        .post('/api/v1/doctor/leave-request')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          startDate: '2026-12-10',
          endDate: '2026-12-12',
          reason: 'Cardiology Annual Symposium',
          idempotencyKey
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data._id).toBe(res1.body.data._id);
    });

    it('should allow hospital admin to record leave from submitted request', async () => {
      const leaveReq = await DoctorLeaveRequest.create({
        doctorId: doctorA._id,
        hospitalId: hospitalA._id,
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        reason: 'Personal leave',
        status: 'SUBMITTED'
      });

      const res = await request(app)
        .patch(`/api/v1/admin/leave-requests/${leaveReq._id}/record`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.leaveRequest.status).toBe('RECORDED_BY_ADMIN');
      expect(res.body.data.leaveDetails.leave.eventId).toBeDefined();
    });
  });

  describe('4. Consultation Notes & Teleconsult Safeguards', () => {
    it('should save consultation notes draft and commit finalized notes', async () => {
      // 1. Save draft
      const draftRes = await request(app)
        .post(`/api/v1/teleconsult/session/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          content: 'Initial patient history: chest discomfort on heavy exertion.',
          isDraft: true
        });

      expect(draftRes.status).toBe(200);
      expect(draftRes.body.data.isDraft).toBe(true);

      // 2. Commit finalized notes
      const commitRes = await request(app)
        .post(`/api/v1/teleconsult/session/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          content: 'Final diagnosis: Stable angina pectoris. Prescribed rest and sublingual nitrates.',
          isDraft: false,
          recommendInPerson: true
        });

      expect(commitRes.status).toBe(200);
      expect(commitRes.body.data.isDraft).toBe(false);
      expect(commitRes.body.data.recommendInPerson).toBe(true);
    });

    it('should reject ending consultation before notes are saved (Clinical Safety Safeguard)', async () => {
      // Delete any existing notes
      await ConsultationNote.deleteMany({ appointmentId: appointmentA._id });

      const res = await request(app)
        .post(`/api/v1/teleconsult/session/${appointmentA._id}/end`)
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.message).toContain('Consultation notes must be saved and committed');
    });

    it('should successfully conclude consultation after notes are committed', async () => {
      // Commit note
      await ConsultationNote.create({
        appointmentId: appointmentA._id,
        doctorId: doctorA._id,
        patientProfileId: patientProfile._id,
        hospitalId: hospitalA._id,
        content: 'Clinical notes successfully committed.',
        isDraft: false
      });

      const res = await request(app)
        .post(`/api/v1/teleconsult/session/${appointmentA._id}/end`)
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('COMPLETED');

      const updated = await Appointment.findById(appointmentA._id);
      expect(updated.status).toBe('COMPLETED');
    });
  });

  describe('5. Referral Role Separation & Withdrawal', () => {
    it('should deny hospital admin from creating clinical referrals', async () => {
      const res = await request(app)
        .post('/api/v1/referrals')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          patientProfileId: patientProfile._id,
          receivingHospitalId: hospitalB._id,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'Admin attempt'
        });

      expect(res.status).toBe(403);
    });

    it('should allow Doctor A to create and subsequently withdraw a referral', async () => {
      const resCreate = await request(app)
        .post('/api/v1/referrals')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          patientProfileId: patientProfile._id,
          receivingHospitalId: hospitalB._id,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'Severe coronary disease needing physical catheterization',
          priority: 'URGENT'
        });

      expect(resCreate.status).toBe(201);
      const referralId = resCreate.body.data._id;
      expect(resCreate.body.data.status).toBe('SENT');

      // Withdraw referral
      const resWithdraw = await request(app)
        .patch(`/api/v1/referrals/${referralId}/withdraw`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ reason: 'Patient elected local treatment' });

      expect(resWithdraw.status).toBe(200);
      expect(resWithdraw.body.data.status).toBe('WITHDRAWN');
    });
  });

  describe('6. Doctor Credentialing, Multi-Stage Review & Document Storage', () => {
    it('should return enriched profile with council details and verification badge', async () => {
      const res = await request(app)
        .get('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.councilName).toBe('Tamil Nadu Medical Council');
      expect(res.body.data.councilState).toBe('Tamil Nadu');
      expect(res.body.data.verificationBadgeText).toBe('Demo, not verified');
      expect(res.body.data.reviewStage).toBe('NONE');
    });

    it('should update non-core profile details without resetting verification status', async () => {
      const res = await request(app)
        .patch('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          experienceYears: 12,
          designation: 'Senior Consultant',
          languagesSpoken: ['English', 'Tamil', 'Hindi']
        });

      expect(res.status).toBe(200);
      const updatedDoc = await Doctor.findById(doctorA._id);
      expect(updatedDoc.experienceYears).toBe(12);
      expect(updatedDoc.designation).toBe('Senior Consultant');
      expect(updatedDoc.verificationStatus).toBe('DEMO_NOT_VERIFIED');
    });

    it('should reset status to SUBMITTED and stage to HOSPITAL_STAGE when core credentials change', async () => {
      const res = await request(app)
        .patch('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          qualifications: 'MBBS, MD, DM, FACC'
        });

      expect(res.status).toBe(200);
      const updatedDoc = await Doctor.findById(doctorA._id);
      expect(updatedDoc.qualifications).toBe('MBBS, MD, DM, FACC');
      expect(updatedDoc.verificationStatus).toBe('SUBMITTED');
      expect(updatedDoc.reviewStage).toBe('HOSPITAL_STAGE');
      expect(updatedDoc.verificationHistory.length).toBeGreaterThan(0);
      expect(updatedDoc.verificationHistory[0].status).toBe('SUBMITTED');
    });

    it('should block unverified doctor from creating referrals', async () => {
      // Set doctorA to UNVERIFIED
      await Doctor.findByIdAndUpdate(doctorA._id, { verificationStatus: 'UNVERIFIED' });

      const res = await request(app)
        .post('/api/v1/referrals')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          patientProfileId: patientProfile._id,
          receivingHospitalId: hospitalB._id,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'Attempt by unverified physician'
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('DOCTOR_NOT_VERIFIED');
    });

    it('should block unverified doctor from accepting new bookings', async () => {
      // Set doctorA to UNVERIFIED
      await Doctor.findByIdAndUpdate(doctorA._id, { verificationStatus: 'UNVERIFIED' });

      const tomorrowDate = new Date(Date.now() + 86400000).toISOString().split('T')[0];
      const availableSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: tomorrowDate,
        startTime: '16:00',
        endTime: '16:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });

      const res = await request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${patientToken}`)
        .send({
          patientProfileId: patientProfile._id,
          slotId: availableSlot._id,
          idempotencyKey: 'BK-TEST-UNVERIFIED-DOC-01'
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('DOCTOR_NOT_VERIFIED');
    });

    it('should upload credential document with magic-byte check and sha256 checksum', async () => {
      const pdfBuffer = Buffer.from('%PDF-1.4 Mock Registration Certificate Content');

      const res = await request(app)
        .post('/api/v1/doctor/documents')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .field('type', 'registration_certificate')
        .attach('file', pdfBuffer, 'tnmc_registration.pdf');

      expect(res.status).toBe(201);
      expect(res.body.data.type).toBe('registration_certificate');
      expect(res.body.data.fileName).toBe('tnmc_registration.pdf');
      expect(res.body.data.sha256).toBeDefined();
      expect(res.body.data.version).toBe(1);

      // Upload version 2 of same certificate
      const pdfBufferV2 = Buffer.from('%PDF-1.4 Updated Registration Certificate Content V2');
      const resV2 = await request(app)
        .post('/api/v1/doctor/documents')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .field('type', 'registration_certificate')
        .attach('file', pdfBufferV2, 'tnmc_registration_v2.pdf');

      expect(resV2.status).toBe(201);
      expect(resV2.body.data.version).toBe(2);

      // Verify list endpoint returns only current version
      const listRes = await request(app)
        .get('/api/v1/doctor/documents')
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.data.length).toBe(1);
      expect(listRes.body.data[0].version).toBe(2);
    });

    it('should enforce document access permissions and log reads in AuditLog', async () => {
      const pdfBuffer = Buffer.from('%PDF-1.4 Attending Degree Certificate');
      const uploadRes = await request(app)
        .post('/api/v1/doctor/documents')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .field('type', 'degree_certificate')
        .attach('file', pdfBuffer, 'degree.pdf');

      const docId = uploadRes.body.data.id;

      // Doctor A (owner) allowed
      const resOwner = await request(app)
        .get(`/api/v1/doctor/documents/${docId}/download-url`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(resOwner.status).toBe(200);
      expect(resOwner.body.data.downloadUrl).toContain('/documents/download?token=');

      // Doctor B denied with 404
      const resDocB = await request(app)
        .get(`/api/v1/doctor/documents/${docId}/download-url`)
        .set('Authorization', `Bearer ${doctorBToken}`);
      expect(resDocB.status).toBe(404);

      // Admin A (same hospital) allowed
      const resAdminA = await request(app)
        .get(`/api/v1/admin/doctors/${doctorA._id}/documents/${docId}/download-url`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resAdminA.status).toBe(200);

      // Admin B (foreign hospital) denied with 404
      const resAdminB = await request(app)
        .get(`/api/v1/admin/doctors/${doctorA._id}/documents/${docId}/download-url`)
        .set('Authorization', `Bearer ${adminBToken}`);
      expect(resAdminB.status).toBe(404);

      // Super-Admin allowed
      const resSuperAdmin = await request(app)
        .get(`/api/v1/admin/doctors/${doctorA._id}/documents/${docId}/download-url`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(resSuperAdmin.status).toBe(200);
    });

    it('should allow multi-stage verification (Hospital Admin -> Super-Admin)', async () => {
      // Doctor modifies credentials -> sets to SUBMITTED
      await request(app)
        .patch('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ qualifications: 'MBBS, MD (Cardiology)' });

      // Stage 1: Hospital Admin confirms hospital affiliation & department
      const resHospStage = await request(app)
        .post(`/api/v1/admin/doctors/${doctorA._id}/verify-hospital`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ comments: 'Affiliation and cardiology department confirmed' });

      expect(resHospStage.status).toBe(200);
      expect(resHospStage.body.data.reviewStage).toBe('PLATFORM_STAGE');
      expect(resHospStage.body.data.verificationStatus).toBe('UNDER_REVIEW');

      // Hospital Admin cannot perform platform stage verification (Super-Admin only)
      const resForbiddenPlatform = await request(app)
        .post(`/api/v1/admin/doctors/${doctorA._id}/verify-platform`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ comments: 'Attempted by hospital admin' });
      expect(resForbiddenPlatform.status).toBe(403);

      // Stage 2: Super-Admin verifies Medical Council registration
      const resPlatformStage = await request(app)
        .post(`/api/v1/admin/doctors/${doctorA._id}/verify-platform`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          comments: 'Checked against TNMC official public registry',
          lookupSource: 'Tamil Nadu Medical Council Public Search Portal',
          lookupOutcome: 'Active medical license confirmed'
        });

      expect(resPlatformStage.status).toBe(200);
      expect(resPlatformStage.body.data.verificationStatus).toBe('VERIFIED');
      expect(resPlatformStage.body.data.reviewStage).toBe('COMPLETED');
      expect(resPlatformStage.body.data.verifiedAt).toBeDefined();

      // Check profile reflection
      const profileRes = await request(app)
        .get('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`);

      expect(profileRes.body.data.verificationStatus).toBe('VERIFIED');
      expect(profileRes.body.data.verificationBadgeText).toContain('Registration checked on');
    });

    it('Phase 2 Gate: enforces instant atomic booking with no accept/reject booking routes (404) or RESERVED confirm (422)', async () => {
      // Ensure doctorA has VERIFIED status & future available slot
      await Doctor.findByIdAndUpdate(doctorA._id, {
        verificationStatus: 'VERIFIED',
        isActive: true,
        availableDays: [0, 1, 2, 3, 4, 5, 6]
      });

      const futureDate = new Date(Date.now() + 3 * 86400 * 1000).toISOString().split('T')[0];
      const atomicSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: futureDate,
        startTime: '11:00',
        endTime: '11:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });

      // No accept/reject booking endpoints exist on doctor routes
      const acceptAttempt = await request(app)
        .patch(`/api/v1/doctor/appointments/${appointmentA._id}/accept`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(acceptAttempt.status).toBe(404);

      const rejectAttempt = await request(app)
        .post(`/api/v1/doctor/appointments/${appointmentA._id}/reject`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(rejectAttempt.status).toBe(404);

      // RESERVED appointments cannot be manually confirmed via doctor status endpoint
      const reservedAppt = await Appointment.create({
        referenceNumber: `APT-RES-${Date.now()}`,
        hospitalId: hospitalA._id,
        patientProfileId: patientProfile._id,
        doctorId: doctorA._id,
        serviceId: serviceA._id,
        slotId: atomicSlot._id,
        date: futureDate,
        startTime: '11:00',
        endTime: '11:30',
        type: 'consultation_in_person',
        consultationFee: 600,
        status: 'RESERVED',
        version: 0
      });
      const resReservedConfirm = await request(app)
        .patch(`/api/v1/doctor/appointments/${reservedAppt._id}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'CONFIRMED', version: 0 });
      expect(resReservedConfirm.status).toBe(422);

      // Atomic booking hold + confirm yields immediate CONFIRMED status without doctor approval
      const holdRes = await request(app)
        .post('/api/v1/bookings/hold')
        .set('Authorization', `Bearer ${patientToken}`)
        .send({ slotId: atomicSlot._id, patientProfileId: patientProfile._id });
      expect(holdRes.status).toBe(200);

      const confirmRes = await request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${patientToken}`)
        .set('Idempotency-Key', `phase2-atomic-${Date.now()}`)
        .send({
          slotId: atomicSlot._id,
          patientProfileId: patientProfile._id,
          schemeApplied: 'none'
        });
      expect(confirmRes.status).toBe(201);
      expect(confirmRes.body.data.appointment.status).toBe('CONFIRMED');
      const bookedSlot = await Slot.findById(atomicSlot._id).lean();
      expect(bookedSlot.status).toBe('BOOKED');
    });

    it('Phase 3 Gate: tracks two-stage timestamps, resets Stage 2 on specialty/regNumber edit with AuditLog, blocks self-approval, and preserves bookings', async () => {
      const AuditLog = require('../src/models/AuditLog');

      // Stage 1: Hospital Admin confirms employment
      const stage1Res = await request(app)
        .post(`/api/v1/admin/doctors/${doctorA._id}/verify-hospital`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ comments: 'Hospital employment verified' });
      expect(stage1Res.status).toBe(200);
      expect(stage1Res.body.data.reviewStage).toBe('PLATFORM_STAGE');
      expect(stage1Res.body.data.verificationStatus).toBe('UNDER_REVIEW');
      expect(stage1Res.body.data.employmentConfirmedAt).toBeTruthy();
      expect(stage1Res.body.data.verificationBadgeText).toContain('Employment confirmed on');

      // Stage 2: Super-Admin checks registration
      const stage2Res = await request(app)
        .post(`/api/v1/admin/doctors/${doctorA._id}/verify-platform`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ lookupSource: 'TNMC Register', lookupOutcome: 'Registration active' });
      expect(stage2Res.status).toBe(200);
      expect(stage2Res.body.data.verificationStatus).toBe('VERIFIED');
      expect(stage2Res.body.data.reviewStage).toBe('COMPLETED');
      expect(stage2Res.body.data.employmentConfirmedAt).toBeTruthy();
      expect(stage2Res.body.data.registrationCheckedAt).toBeTruthy();
      expect(stage2Res.body.data.verificationBadgeText).toContain('Registration checked on');

      // Attempting to switch hospital tenant via body is rejected by tenantGuard (404)
      const crossHospitalEditRes = await request(app)
        .patch('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ hospitalId: hospitalB._id });
      expect(crossHospitalEditRes.status).toBe(404);

      // Doctor modifies specialty + opdRoom and attempts self-approval
      const editRes = await request(app)
        .patch('/api/v1/doctor/profile')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          specialty: 'Interventional Cardiology',
          opdRoom: 'OPD-305',
          verificationStatus: 'VERIFIED'
        });
      expect(editRes.status).toBe(200);
      expect(editRes.body.data.verificationStatus).toBe('SUBMITTED');
      expect(editRes.body.data.reviewStage).toBe('HOSPITAL_STAGE');
      expect(editRes.body.data.verifiedAt).toBeNull();
      expect(editRes.body.data.registrationCheckedAt).toBeNull();
      expect(editRes.body.data.employmentConfirmedAt).toBeNull();
      expect(editRes.body.data.opdRoom).toBe('OPD-305');

      const docAfterEdit = await Doctor.findById(doctorA._id).lean();
      expect(docAfterEdit.hospitalId.toString()).toBe(hospitalA._id.toString());
      expect(docAfterEdit.verificationStatus).toBe('SUBMITTED');

      const auditEntry = await AuditLog.findOne({
        eventType: 'DOCTOR_CREDENTIALS_MODIFIED',
        resourceId: doctorA._id.toString()
      }).lean();
      expect(auditEntry).toBeTruthy();

      // Existing appointment preserved untouched
      const existingAppt = await Appointment.findById(appointmentA._id).lean();
      expect(existingAppt.status).toBe('CHECKED_IN');

      // Super-Admin gets doctors across all hospitals with two-stage labels
      const saDocsRes = await request(app)
        .get('/api/v1/admin/doctors')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(saDocsRes.status).toBe(200);
      expect(saDocsRes.body.data.length).toBeGreaterThanOrEqual(2);
      const docAFromQueue = saDocsRes.body.data.find((d) => d._id.toString() === doctorA._id.toString());
      expect(docAFromQueue.employmentStatusLabel).toBe('Pending hospital confirmation');
      expect(docAFromQueue.registrationStatusLabel).toBe('Pending registration check');
    });

    it('Phase 4 Gate: enforces start-time guard, requires idempotent cancel reason with slot release, guards booked schedule windows, marks past slots, and syncs Duty Toggle to Discover', async () => {
      const OutboxEvent = require('../src/models/OutboxEvent');
      const AuditLog = require('../src/models/AuditLog');
      const Notification = require('../src/models/Notification');

      // Ensure doctorA can accept bookings
      await Doctor.findByIdAndUpdate(doctorA._id, {
        verificationStatus: 'VERIFIED',
        isActive: true,
        isOnDuty: true,
        availableDays: [0, 1, 2, 3, 4, 5, 6]
      });

      // 1. Future appointment (> 15m ahead) cannot start consultation early or jump to COMPLETED
      const futDate = new Date(Date.now() + 2 * 86400 * 1000).toISOString().split('T')[0];
      const futSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: futDate,
        startTime: '10:00',
        endTime: '10:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });

      const bookFut = await request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${patientToken}`)
        .set('Idempotency-Key', `phase4-fut-${Date.now()}`)
        .send({ slotId: futSlot._id, patientProfileId: patientProfile._id });
      expect(bookFut.status).toBe(201);
      const futApptId = bookFut.body.data.appointment._id;

      const earlyStartRes = await request(app)
        .patch(`/api/v1/doctor/appointments/${futApptId}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'IN_CONSULTATION', version: 1 });
      expect(earlyStartRes.status).toBe(422);
      expect(earlyStartRes.body.error.code).toBe('TOO_EARLY_FOR_CONSULTATION');

      const directCompleteRes = await request(app)
        .patch(`/api/v1/doctor/appointments/${futApptId}/status`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ status: 'COMPLETED', version: 1 });
      expect(directCompleteRes.status).toBe(422);

      // 2. Schedule conflict guard: disabling morning session while futSlot (10:00) is BOOKED fails with 409 + count
      const conflictRes = await request(app)
        .patch('/api/v1/doctor/schedule-config')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          scheduleConfig: {
            slotDurationMinutes: 30,
            sessions: {
              morning: { enabled: false, start: '09:00', end: '12:00' },
              afternoon: { enabled: true, start: '12:00', end: '16:00' },
              evening: { enabled: true, start: '16:00', end: '18:00' }
            }
          }
        });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.error.code).toBe('SCHEDULE_CONFLICT_WITH_BOOKINGS');
      expect(conflictRes.body.error.details.conflictingCount).toBeGreaterThanOrEqual(1);

      // 3. Past slot status + Duty toggle hiding future AVAILABLE slots while keeping booked appointment intact
      const pastDate = new Date(Date.now() - 86400 * 1000).toISOString().split('T')[0];
      await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: pastDate,
        startTime: '09:00',
        endTime: '09:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });
      const openFutSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: futDate,
        startTime: '14:30',
        endTime: '15:00',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });

      const pastSlotsRes = await request(app)
        .get(`/api/v1/doctor/slots?date=${pastDate}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(pastSlotsRes.status).toBe(200);
      expect(pastSlotsRes.body.data[0].isPast).toBe(true);
      expect(pastSlotsRes.body.data[0].isBookable).toBe(false);
      expect(pastSlotsRes.body.data[0].effectiveStatus).toBe('PAST');

      // Duty toggle OFF hides openFutSlot from Discover slots & blocks booking with DOCTOR_OFF_DUTY
      const offDutyRes = await request(app)
        .patch('/api/v1/doctor/duty-status')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ isOnDuty: false });
      expect(offDutyRes.status).toBe(200);
      expect(offDutyRes.body.data.isOnDuty).toBe(false);

      const pubHiddenSlots = await request(app).get(
        `/api/v1/search/slots?hospitalId=${hospitalA._id}&date=${futDate}`
      );
      expect(pubHiddenSlots.status).toBe(200);
      expect(pubHiddenSlots.body.data.length).toBe(0);

      const offDutyBookRes = await request(app)
        .post('/api/v1/bookings/confirm')
        .set('Authorization', `Bearer ${patientToken}`)
        .set('Idempotency-Key', `phase4-offduty-${Date.now()}`)
        .send({ slotId: openFutSlot._id, patientProfileId: patientProfile._id });
      expect(offDutyBookRes.status).toBe(400);
      expect(offDutyBookRes.body.error.code).toBe('DOCTOR_OFF_DUTY');

      // Booked appointment stays intact while off duty
      const futApptStillConfirmed = await Appointment.findById(futApptId).lean();
      expect(futApptStillConfirmed.status).toBe('CONFIRMED');

      // Toggle back ON restores slot visibility
      const onDutyRes = await request(app)
        .patch('/api/v1/doctor/duty-status')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ isOnDuty: true });
      expect(onDutyRes.status).toBe(200);
      const pubRestoredSlots = await request(app).get(
        `/api/v1/search/slots?hospitalId=${hospitalA._id}&date=${futDate}`
      );
      expect(pubRestoredSlots.body.data.some((s) => s._id.toString() === openFutSlot._id.toString())).toBe(true);

      // 4. Doctor Cancel requires reason and honors idempotencyKey + releases slot
      const noReasonCancel = await request(app)
        .post(`/api/v1/doctor/appointments/${futApptId}/cancel`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ reason: '' });
      expect(noReasonCancel.status).toBe(422);

      const cancelIdemKey = `cancel-idem-${Date.now()}`;
      const cancelRes1 = await request(app)
        .post(`/api/v1/doctor/appointments/${futApptId}/cancel`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ reason: 'Unscheduled cardiac cath lab emergency', idempotencyKey: cancelIdemKey, version: 1 });
      expect(cancelRes1.status).toBe(200);
      expect(cancelRes1.body.data.status).toBe('CANCELLED');

      const releasedSlot = await Slot.findById(futSlot._id).lean();
      expect(releasedSlot.status).toBe('AVAILABLE');
      expect(releasedSlot.bookedAppointmentId).toBeNull();

      const outbox = await OutboxEvent.findOne({ aggregateId: futApptId.toString(), eventType: 'BOOKING_CANCELLED' }).lean();
      expect(outbox).toBeTruthy();
      const cancelAudit = await AuditLog.findOne({ resourceId: futApptId.toString(), eventType: 'DOCTOR_CANCELLED_APPOINTMENT' }).lean();
      expect(cancelAudit).toBeTruthy();
      const patNotif = await Notification.findOne({ userId: patientUser._id, type: 'APPOINTMENT_CANCELLED' }).lean();
      expect(patNotif).toBeTruthy();

      // Replay with same idempotency key succeeds without error or double mutation
      const cancelRes2 = await request(app)
        .post(`/api/v1/doctor/appointments/${futApptId}/cancel`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ reason: 'Unscheduled cardiac cath lab emergency', idempotencyKey: cancelIdemKey });
      expect(cancelRes2.status).toBe(200);
      expect(cancelRes2.body.idempotent).toBe(true);
    });
  });

  describe('Doctor Phase 5 Gate (Desk Notes, Admin Clinical Isolation, Teleconsult Window, Rx Vault & Consent)', () => {
    it('should enforce structured Desk clinical notes save, deny hospital/super admins (403) and foreign doctors (404), enforce join window, link Rx to Patient Vault, and gate Vault by active consent', async () => {
      const HealthRecord = require('../src/models/HealthRecord');
      const PatientAccessLog = require('../src/models/PatientAccessLog');
      const AuditLog = require('../src/models/AuditLog');

      // 1. Clinical notes start empty on Desk and Teleconsult endpoints
      const emptyDeskNotes = await request(app)
        .get(`/api/v1/doctor/appointments/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(emptyDeskNotes.status).toBe(200);
      expect(emptyDeskNotes.body.data).toBeNull();

      // Admin & Super-Admin are NEVER allowed to view clinical notes/status (403)
      const adminGetNotes = await request(app)
        .get(`/api/v1/doctor/appointments/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminGetNotes.status).toBe(403);

      const superGetNotes = await request(app)
        .get(`/api/v1/teleconsult/session/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(superGetNotes.status).toBe(403);

      const adminTeleStatus = await request(app)
        .get(`/api/v1/teleconsult/session/${appointmentA._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminTeleStatus.status).toBe(403);

      // Foreign Doctor B gets 404 on Doctor A's appointment notes
      const docBGetNotes = await request(app)
        .get(`/api/v1/doctor/appointments/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorBToken}`);
      expect(docBGetNotes.status).toBe(404);

      // 2. Save structured clinical notes & vitals via Desk endpoint
      const saveDeskNotes = await request(app)
        .post(`/api/v1/doctor/appointments/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          chiefComplaint: 'Mild exertional dyspnea',
          diagnosis: 'I10 Essential Hypertension',
          examinationFindings: 'S1 S2 normal, chest clear',
          vitals: { bp: '124/82 mmHg', pulse: '74 bpm', spO2: '98%' },
          isDraft: false
        });
      expect(saveDeskNotes.status).toBe(200);
      expect(saveDeskNotes.body.data.diagnosis).toBe('I10 Essential Hypertension');
      expect(saveDeskNotes.body.data.vitals.bp).toBe('124/82 mmHg');

      const reloadedNotes = await request(app)
        .get(`/api/v1/doctor/appointments/${appointmentA._id}/notes`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(reloadedNotes.status).toBe(200);
      expect(reloadedNotes.body.data.chiefComplaint).toBe('Mild exertional dyspnea');

      // 3. Teleconsult 10-minute pre-start join-window guard vs DEMO_MODE=true override
      const futureIst = new Date(Date.now() + (5.5 + 3) * 3600 * 1000);
      const futDate = futureIst.toISOString().split('T')[0];
      const futStart = `${String(futureIst.getUTCHours()).padStart(2, '0')}:${String(futureIst.getUTCMinutes()).padStart(2, '0')}`;
      const futEndDate = new Date(futureIst.getTime() + 30 * 60000);
      const futEnd = `${String(futEndDate.getUTCHours()).padStart(2, '0')}:${String(futEndDate.getUTCMinutes()).padStart(2, '0')}`;

      const teleSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: futDate,
        startTime: futStart,
        endTime: futEnd,
        type: 'consultation_tele',
        status: 'BOOKED'
      });
      const teleAppt = await Appointment.create({
        referenceNumber: `MB-P5-TELE-${Date.now()}`,
        hospitalId: hospitalA._id,
        doctorId: doctorA._id,
        serviceId: serviceA._id,
        slotId: teleSlot._id,
        patientProfileId: patientProfile._id,
        date: futDate,
        startTime: futStart,
        endTime: futEnd,
        type: 'consultation_tele',
        consultationFee: 600,
        status: 'CONFIRMED'
      });

      const origDemo = process.env.DEMO_MODE;
      process.env.DEMO_MODE = 'false';
      const earlyJoin = await request(app)
        .post(`/api/v1/teleconsult/session/${teleAppt._id}/join`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(earlyJoin.status).toBe(422);
      expect(earlyJoin.body.error.code).toBe('OUTSIDE_JOIN_WINDOW');

      process.env.DEMO_MODE = 'true';
      const demoJoin = await request(app)
        .post(`/api/v1/teleconsult/session/${teleAppt._id}/join`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(demoJoin.status).toBe(200);
      expect(demoJoin.body.data.demoMode).toBe(true);
      process.env.DEMO_MODE = origDemo;

      // 4. Issuing Rx with patientProfileId links a PDF HealthRecord in Patient Vault + AuditLog; foreign patient denied (404)
      const foreignPatRx = await request(app)
        .post('/api/v1/doctor/prescriptions')
        .set('Authorization', `Bearer ${doctorBToken}`)
        .send({
          patientProfileId: patientProfile._id,
          patientName: 'Foreign Patient',
          diagnosis: 'Unauthorized check',
          medications: [{ name: 'Tab Aspirin', dose: '75mg' }]
        });
      expect(foreignPatRx.status).toBe(404);

      const rxRes = await request(app)
        .post('/api/v1/doctor/prescriptions')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          patientProfileId: patientProfile._id,
          appointmentId: appointmentA._id,
          patientName: patientProfile.fullName,
          diagnosis: 'I10 Essential Hypertension',
          medications: [{ name: 'Tab Amlodipine', dose: '5mg', freq: '1-0-0', duration: '30 Days' }]
        });
      expect(rxRes.status).toBe(201);
      expect(rxRes.body.data.status).toBe('Saved to patient vault');

      const rxVaultRecord = await HealthRecord.findOne({
        patientProfileId: patientProfile._id,
        category: 'prescription',
        'metadata.source': 'DOCTOR_PRESCRIPTION'
      }).lean();
      expect(rxVaultRecord).toBeTruthy();
      expect(rxVaultRecord.fileName).toContain('.pdf');

      const rxAudit = await AuditLog.findOne({
        eventType: 'PRESCRIPTION_SAVED_TO_VAULT',
        resourceId: rxRes.body.data._id.toString()
      }).lean();
      expect(rxAudit).toBeTruthy();

      // 5. Patient Vault access for Doctor A obeys ConsentGrant: denied (403) -> granted (200 + access log) -> revoked (403)
      const vaultDenied = await request(app)
        .get(`/api/v1/vault/records?patientProfileId=${patientProfile._id}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(vaultDenied.status).toBe(403);
      expect(vaultDenied.body.error.code).toBe('CONSENT_REQUIRED_OR_REVOKED');

      const grantRes = await request(app)
        .post('/api/v1/vault/consent')
        .set('Authorization', `Bearer ${patientToken}`)
        .set('Idempotency-Key', `p5-doc-consent-${Date.now()}`)
        .send({
          patientProfileId: patientProfile._id.toString(),
          doctorId: doctorA._id.toString(),
          purpose: 'Cardiology consultation follow-up',
          durationHours: 24
        });
      expect(grantRes.status).toBe(201);
      const consentId = grantRes.body.data._id;

      const vaultAllowed = await request(app)
        .get(`/api/v1/vault/records?patientProfileId=${patientProfile._id}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(vaultAllowed.status).toBe(200);
      expect(vaultAllowed.body.data.length).toBeGreaterThanOrEqual(1);

      const grantAccessLog = await PatientAccessLog.findOne({
        patientProfileId: patientProfile._id,
        actorId: doctorAUser._id,
        consentArtifactId: consentId,
        action: 'VIEW_METADATA',
        accessGranted: true
      }).lean();
      expect(grantAccessLog).toBeTruthy();

      const revokeRes = await request(app)
        .patch(`/api/v1/vault/consent/${consentId}/revoke`)
        .set('Authorization', `Bearer ${patientToken}`)
        .send({ reason: 'Consultation completed' });
      expect(revokeRes.status).toBe(200);

      const vaultRevoked = await request(app)
        .get(`/api/v1/vault/records?patientProfileId=${patientProfile._id}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(vaultRevoked.status).toBe(403);
      expect(vaultRevoked.body.error.code).toBe('CONSENT_REQUIRED_OR_REVOKED');

      const deniedAccessLog = await PatientAccessLog.findOne({
        patientProfileId: patientProfile._id,
        actorId: doctorAUser._id,
        action: 'VIEW_METADATA',
        accessGranted: false
      }).lean();
      expect(deniedAccessLog).toBeTruthy();
    });
  });

  describe('Doctor Phase 6 Gate (Referral Transitions, Ownership/Specialty Guards, Idempotency & AuditLog)', () => {
    it('should enforce strict referral transitions (Sent->Accepted->Arrived->Completed), block illegal jumps (422), isolate foreign hospital/specialty/owner (404), and record AuditLog', async () => {
      const AuditLog = require('../src/models/AuditLog');

      // Rural Hospital B Doctor creates verified profile & dispatches Cardiology referral to Hospital A (KMCH)
      await Doctor.findByIdAndUpdate(doctorB._id, {
        specialty: 'General Medicine',
        verificationStatus: 'VERIFIED',
        isActive: true
      });
      await Doctor.findByIdAndUpdate(doctorA._id, {
        specialty: 'Cardiology',
        verificationStatus: 'VERIFIED',
        isActive: true
      });

      // Second doctor at Hospital A with Neurology specialty (specialty isolation check)
      const neuroUser = await User.create({
        email: 'neuroA@kmch.org',
        phone: '+919999000099',
        password: 'Password123!',
        role: 'doctor',
        hospitalId: hospitalA._id
      });
      const neuroToken = (await authService.generateTokens(neuroUser)).accessToken;
      await Doctor.create({
        userId: neuroUser._id,
        hospitalId: hospitalA._id,
        name: 'Dr. Neuro Specialist',
        specialty: 'Neurology',
        qualifications: 'MBBS, DM',
        regNumber: 'TNMC-NEURO-P6',
        consultationFee: 900,
        verificationStatus: 'VERIFIED',
        isActive: true
      });

      const createRef = await request(app)
        .post('/api/v1/referrals')
        .set('Authorization', `Bearer ${doctorBToken}`)
        .send({
          patientProfileId: patientProfile._id,
          receivingHospitalId: hospitalA._id,
          targetSpecialty: 'Cardiology',
          clinicalSummary: 'Acute NSTEMI requiring urgent cardiology intervention',
          priority: 'URGENT',
          dedupeKey: `p6-ref-${Date.now()}`
        });
      expect(createRef.status).toBe(201);
      const refId = createRef.body.data._id;
      expect(createRef.body.data.status).toBe('SENT');
      expect(createRef.body.data.referringDoctorId.toString()).toBe(doctorB._id.toString());

      // Illegal state jump SENT -> COMPLETED blocked (422 INVALID_TRANSITION)
      const illegalJump = await request(app)
        .patch(`/api/v1/referrals/${refId}/complete`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ outcomeSummary: 'Skipping steps' });
      expect(illegalJump.status).toBe(422);
      expect(illegalJump.body.error.code).toBe('INVALID_TRANSITION');

      // Referring hospital doctor (wrong hospital) and wrong-specialty Neurologist get 404 on receive/accept
      const foreignAccept = await request(app)
        .patch(`/api/v1/referrals/${refId}/accept`)
        .set('Authorization', `Bearer ${doctorBToken}`)
        .send({});
      expect(foreignAccept.status).toBe(404);

      const neuroAccept = await request(app)
        .patch(`/api/v1/referrals/${refId}/accept`)
        .set('Authorization', `Bearer ${neuroToken}`)
        .send({});
      expect(neuroAccept.status).toBe(404);

      // Non-sender Doctor A gets 404 attempting withdraw on Doctor B's outgoing referral
      const foreignWithdraw = await request(app)
        .patch(`/api/v1/referrals/${refId}/withdraw`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ reason: 'Unauthorized attempt' });
      expect(foreignWithdraw.status).toBe(404);

      // Receiving Cardiologist Doctor A runs valid transitions: SENT -> ACCEPTED -> ARRIVED -> COMPLETED
      const acceptIdem = `p6-accept-${Date.now()}`;
      const acceptRes1 = await request(app)
        .patch(`/api/v1/referrals/${refId}/accept`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ idempotencyKey: acceptIdem });
      expect(acceptRes1.status).toBe(200);
      expect(acceptRes1.body.data.status).toBe('ACCEPTED');

      // Replay with same idempotencyKey succeeds cleanly without duplicate audit logs
      const acceptRes2 = await request(app)
        .patch(`/api/v1/referrals/${refId}/accept`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ idempotencyKey: acceptIdem });
      expect(acceptRes2.status).toBe(200);
      expect(acceptRes2.body.data.status).toBe('ACCEPTED');

      const arriveRes = await request(app)
        .patch(`/api/v1/referrals/${refId}/arrive`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ idempotencyKey: `p6-arrive-${Date.now()}` });
      expect(arriveRes.status).toBe(200);
      expect(arriveRes.body.data.status).toBe('ARRIVED');

      const completeRes = await request(app)
        .patch(`/api/v1/referrals/${refId}/complete`)
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({ outcomeSummary: 'Stabilized in CCU', idempotencyKey: `p6-complete-${Date.now()}` });
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.status).toBe('COMPLETED');

      // Withdraw after COMPLETED is blocked (422 INVALID_TRANSITION)
      const lateWithdraw = await request(app)
        .patch(`/api/v1/referrals/${refId}/withdraw`)
        .set('Authorization', `Bearer ${doctorBToken}`)
        .send({ reason: 'Too late' });
      expect(lateWithdraw.status).toBe(422);

      // AuditLog recorded accept, arrive, and complete
      const audits = await AuditLog.find({ resourceId: refId.toString() }).lean();
      expect(audits.some((a) => a.eventType === 'REFERRAL_ACCEPTED')).toBe(true);
      expect(audits.some((a) => a.eventType === 'REFERRAL_ARRIVED')).toBe(true);
      expect(audits.some((a) => a.eventType === 'REFERRAL_COMPLETED')).toBe(true);
    });
  });

  describe('Doctor Phase 7 Gate (Leave Preview, Covering Validation, Transactional Slot Reassignment & Cover Queue)', () => {
    it('should preview affected confirmed appointments, move covered appointments preserving CONFIRMED status, release/book slots atomically, and display Covering for Dr. X', async () => {
      const OutboxEvent = require('../src/models/OutboxEvent');
      const { addDaysToDateStr, getTodayIST } = require('../src/utils/dateTime');
      const leaveDate = addDaysToDateStr(getTodayIST(0), 2);

      // Move doctorB into same hospitalA & same Cardiology specialty with 2 free slots on leaveDate
      await Doctor.findByIdAndUpdate(doctorA._id, { specialty: 'Cardiology', isActive: true, verificationStatus: 'VERIFIED' });
      await Doctor.findByIdAndUpdate(doctorB._id, { hospitalId: hospitalA._id, specialty: 'Cardiology', isActive: true, verificationStatus: 'VERIFIED' });

      // Doctor A has 2 confirmed appointments on leaveDate; Doctor B has only 1 free slot (tests partial move + fallback REASSIGNMENT_PENDING)
      const docASlot1 = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: leaveDate,
        startTime: '09:00',
        endTime: '09:30',
        type: 'consultation_in_person',
        status: 'BOOKED'
      });
      const docASlot2 = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: leaveDate,
        startTime: '09:30',
        endTime: '10:00',
        type: 'consultation_in_person',
        status: 'BOOKED'
      });
      const docAOpenSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorA._id,
        date: leaveDate,
        startTime: '10:00',
        endTime: '10:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });
      const docBFreeSlot = await Slot.create({
        hospitalId: hospitalA._id,
        serviceId: serviceA._id,
        doctorId: doctorB._id,
        date: leaveDate,
        startTime: '11:00',
        endTime: '11:30',
        type: 'consultation_in_person',
        status: 'AVAILABLE'
      });

      const appt1 = await Appointment.create({
        referenceNumber: `MB-P7-${Date.now()}-1`,
        hospitalId: hospitalA._id,
        doctorId: doctorA._id,
        serviceId: serviceA._id,
        slotId: docASlot1._id,
        patientProfileId: patientProfile._id,
        date: leaveDate,
        startTime: '09:00',
        endTime: '09:30',
        consultationFee: 750,
        status: 'CONFIRMED'
      });
      await Slot.updateOne({ _id: docASlot1._id }, { $set: { bookedAppointmentId: appt1._id } });

      const appt2 = await Appointment.create({
        referenceNumber: `MB-P7-${Date.now()}-2`,
        hospitalId: hospitalA._id,
        doctorId: doctorA._id,
        serviceId: serviceA._id,
        slotId: docASlot2._id,
        patientProfileId: patientProfile._id,
        date: leaveDate,
        startTime: '09:30',
        endTime: '10:00',
        consultationFee: 750,
        status: 'CONFIRMED'
      });
      await Slot.updateOne({ _id: docASlot2._id }, { $set: { bookedAppointmentId: appt2._id } });

      // 1. Preview returns affectedCount=2 and coveringCandidate doctorB (freeSlotsCount=1, hasEnoughSlots=false)
      const previewRes = await request(app)
        .get(`/api/v1/doctor/leave-requests/preview?startDate=${leaveDate}&endDate=${leaveDate}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(previewRes.status).toBe(200);
      expect(previewRes.body.data.affectedCount).toBe(2);
      const bCand = previewRes.body.data.coveringCandidates.find((c) => c.id.toString() === doctorB._id.toString());
      expect(bCand).toBeTruthy();
      expect(bCand.freeSlotsCount).toBe(1);
      expect(bCand.hasEnoughSlots).toBe(false);

      // 2. Submit leave request with idempotencyKey + coveringDoctorId
      const lvIdem = `p7-lv-${Date.now()}`;
      const subRes = await request(app)
        .post('/api/v1/doctor/leave-request')
        .set('Authorization', `Bearer ${doctorAToken}`)
        .send({
          startDate: leaveDate,
          endDate: leaveDate,
          leaveType: 'CME Conference Leave',
          coveringDoctorId: doctorB._id,
          reason: 'Cardiology Symposium',
          idempotencyKey: lvIdem
        });
      expect(subRes.status).toBe(201);
      const reqId = subRes.body.data._id;

      // 3. Hospital Admin approves with idempotencyKey -> moves appt1 atomically to doctorB (CONFIRMED), preserves appt2 as REASSIGNMENT_PENDING, blocks leaving doctor open slots
      const admIdem = `p7-adm-lv-${Date.now()}`;
      const approveRes1 = await request(app)
        .patch(`/api/v1/admin/leave-requests/${reqId}/record`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ idempotencyKey: admIdem });
      expect(approveRes1.status).toBe(200);
      expect(approveRes1.body.data.leaveDetails.movedToCoverCount).toBe(1);

      // Idempotent replay succeeds cleanly without error
      const approveRes2 = await request(app)
        .patch(`/api/v1/admin/leave-requests/${reqId}/record`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ idempotencyKey: admIdem });
      expect(approveRes2.status).toBe(200);
      expect(approveRes2.body.idempotent).toBe(true);

      const movedAppt1 = await Appointment.findById(appt1._id).lean();
      expect(movedAppt1.status).toBe('CONFIRMED');
      expect(movedAppt1.doctorId.toString()).toBe(doctorB._id.toString());
      expect(movedAppt1.coveringForDoctorId.toString()).toBe(doctorA._id.toString());
      expect(movedAppt1.slotId.toString()).toBe(docBFreeSlot._id.toString());

      const fallbackAppt2 = await Appointment.findById(appt2._id).lean();
      expect(fallbackAppt2.status).toBe('REASSIGNMENT_PENDING');

      const oldSlot1After = await Slot.findById(docASlot1._id).lean();
      expect(oldSlot1After.status).toBe('BLOCKED_LEAVE');
      expect(oldSlot1After.bookedAppointmentId).toBeNull();

      const openSlotAfter = await Slot.findById(docAOpenSlot._id).lean();
      expect(openSlotAfter.status).toBe('BLOCKED_LEAVE');

      const coverSlotAfter = await Slot.findById(docBFreeSlot._id).lean();
      expect(coverSlotAfter.status).toBe('BOOKED');
      expect(coverSlotAfter.bookedAppointmentId.toString()).toBe(appt1._id.toString());

      const coverOutbox = await OutboxEvent.findOne({ aggregateId: appt1._id.toString(), eventType: 'PATIENT_APPOINTMENT_COVERED' }).lean();
      expect(coverOutbox).toBeTruthy();

      // Doctor B schedule populates coveringForDoctorId.name ("Covering for Dr. X")
      const docBSched = await request(app)
        .get(`/api/v1/doctor/schedule?date=${leaveDate}`)
        .set('Authorization', `Bearer ${doctorBToken}`);
      expect(docBSched.status).toBe(200);
      const bAppt = docBSched.body.data.appointments.find((a) => a._id.toString() === appt1._id.toString());
      expect(bAppt).toBeTruthy();
      expect(bAppt.coveringForDoctorId.name).toBe(doctorA.name);
    });
  });

  describe('Doctor Phase 8 Gate (Shared With Me Consents Endpoint, Access Log Sanitization & Cross-Role Isolation)', () => {
    it('should list doctor-granted active/revoked/expired consents & access logs without medical content, and deny patient/admin roles (403)', async () => {
      // Admin & Patient blocked from GET /doctor/consents (403)
      const adminDenied = await request(app)
        .get('/api/v1/doctor/consents')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminDenied.status).toBe(403);

      const patDenied = await request(app)
        .get('/api/v1/doctor/consents')
        .set('Authorization', `Bearer ${patientToken}`);
      expect(patDenied.status).toBe(403);

      // Patient grants consent to Doctor A
      const grantRes = await request(app)
        .post('/api/v1/vault/consent')
        .set('Authorization', `Bearer ${patientToken}`)
        .set('Idempotency-Key', `p8-shared-${Date.now()}`)
        .send({
          patientProfileId: patientProfile._id.toString(),
          doctorId: doctorA._id.toString(),
          purpose: 'Cardiology specialist consultation',
          durationHours: 24
        });
      expect(grantRes.status).toBe(201);
      const grantId = grantRes.body.data._id;

      // Doctor A reads Vault records (allowed -> logged)
      const vaultRes = await request(app)
        .get(`/api/v1/vault/records?patientProfileId=${patientProfile._id}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(vaultRes.status).toBe(200);

      // Patient revokes -> Doctor A tries again -> denied & logged
      await request(app)
        .patch(`/api/v1/vault/consent/${grantId}/revoke`)
        .set('Authorization', `Bearer ${patientToken}`)
        .send({ reason: 'Review complete' });

      const vaultRevoked = await request(app)
        .get(`/api/v1/vault/records?patientProfileId=${patientProfile._id}`)
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(vaultRevoked.status).toBe(403);

      // Doctor A checks GET /doctor/consents -> sees revoked grant & both allowed/denied access logs; Doctor B sees zero for Doctor A's patient
      const docAConsents = await request(app)
        .get('/api/v1/doctor/consents')
        .set('Authorization', `Bearer ${doctorAToken}`);
      expect(docAConsents.status).toBe(200);
      expect(docAConsents.body.data.consents.length).toBeGreaterThanOrEqual(1);
      expect(docAConsents.body.data.consents[0].effectiveStatus).toBe('REVOKED');
      expect(docAConsents.body.data.consents[0].fileDataBase64).toBeUndefined();
      expect(docAConsents.body.data.accessLogs.some((l) => l.accessGranted === true)).toBe(true);
      expect(docAConsents.body.data.accessLogs.some((l) => l.accessGranted === false)).toBe(true);

      const docBConsents = await request(app)
        .get('/api/v1/doctor/consents')
        .set('Authorization', `Bearer ${doctorBToken}`);
      expect(docBConsents.status).toBe(200);
      expect(docBConsents.body.data.consents.length).toBe(0);
    });
  });
});

