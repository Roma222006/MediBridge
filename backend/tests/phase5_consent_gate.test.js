const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const PatientProfile = require('../src/models/PatientProfile');
const ConsentArtifact = require('../src/models/ConsentArtifact');
const PatientAccessLog = require('../src/models/PatientAccessLog');
const authService = require('../src/services/authService');
const vaultStorageService = require('../src/services/vaultStorageService');

beforeAll(async () => {
  await setupTestDB();
}, 30000);

afterAll(async () => {
  await teardownTestDB();
});

describe('Phase 5 Gate: Consent Lifecycle, Idempotency, Append-Only Logs & Immediate Revocation', () => {
  let hospital;
  let patientA, profileA, tokenA;
  let patientB, tokenB;
  let doctorUser, doctor, doctorToken;
  let superAdmin, superAdminToken;
  const createdFileKeys = [];

  beforeEach(async () => {
    await clearTestDB();
    createdFileKeys.length = 0;

    hospital = await Hospital.create({
      name: 'KMCH Consent Care',
      licenseNumber: 'LIC-P5-001',
      type: 'tertiary',
      location: { type: 'Point', coordinates: [76.98, 11.03] },
      address: { city: 'Coimbatore', district: 'Coimbatore', pincode: '641014' },
      phone: '+914224323800',
      emergencyAvailable: true,
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    patientA = await User.create({
      email: 'p5.patientA@medibridge.org',
      password: 'Password123!',
      role: 'patient',
      fullName: 'Roma P5',
      phone: '+919800000101'
    });
    profileA = await PatientProfile.create({
      userId: patientA._id,
      fullName: 'Roma P5',
      dateOfBirth: new Date('1995-04-10'),
      gender: 'female',
      relationship: 'self',
      isDefault: true
    });
    tokenA = (await authService.generateTokens(patientA)).accessToken;

    patientB = await User.create({
      email: 'p5.patientB@medibridge.org',
      password: 'Password123!',
      role: 'patient',
      fullName: 'Ragavi P5',
      phone: '+919800000102'
    });
    tokenB = (await authService.generateTokens(patientB)).accessToken;

    doctorUser = await User.create({
      email: 'p5.doctor@medibridge.org',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital._id,
      fullName: 'Dr. M. Revathi P5',
      phone: '+919800000103'
    });
    doctor = await Doctor.create({
      userId: doctorUser._id,
      hospitalId: hospital._id,
      name: 'Dr. M. Revathi P5',
      specialty: 'Cardiology',
      qualifications: 'MBBS, MD, DM',
      consultationFee: 700,
      regNumber: 'TNMC-P5-001',
      verificationStatus: 'VERIFIED',
      isActive: true
    });
    doctorToken = (await authService.generateTokens(doctorUser)).accessToken;

    superAdmin = await User.create({
      email: 'p5.superadmin@medibridge.org',
      password: 'Password123!',
      role: 'super_admin',
      fullName: 'SuperAdmin P5',
      phone: '+919800000199'
    });
    superAdminToken = (await authService.generateTokens(superAdmin)).accessToken;
  });

  afterEach(() => {
    for (const key of createdFileKeys) {
      vaultStorageService.deletePhysicalFile(key);
    }
  });

  test('supports Idempotency-Key on grant, scopes allowed records, revokes immediately, and logs allowed + denied access', async () => {
    const pdfA = Buffer.from('%PDF-1.4\n% Record A Consented\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const pdfB = Buffer.from('%PDF-1.4\n% Record B Unconsented\n1 0 obj\n<<>>\nendobj\n%%EOF');

    const upA = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'ECG Report Allowed')
      .field('category', 'cardiology')
      .attach('file', pdfA, { filename: 'ecg-a.pdf', contentType: 'application/pdf' });
    const upB = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'MRI Private Restricted')
      .field('category', 'radiology_scan')
      .attach('file', pdfB, { filename: 'mri-b.pdf', contentType: 'application/pdf' });

    createdFileKeys.push(upA.body.data.fileKey, upB.body.data.fileKey);
    const recAId = upA.body.data._id;
    const recBId = upB.body.data._id;

    // 1. Grant consent idempotently (scoped ONLY to recAId)
    const idemKey = 'p5-consent-idem-001';
    const g1 = await request(app)
      .post('/api/v1/vault/consent')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', idemKey)
      .send({
        patientProfileId: profileA._id.toString(),
        doctorId: doctor._id.toString(),
        allowedRecordIds: [recAId],
        purpose: 'Cardiology Review',
        durationHours: 24
      });
    expect(g1.status).toBe(201);

    const g2 = await request(app)
      .post('/api/v1/vault/consent')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('Idempotency-Key', idemKey)
      .send({
        patientProfileId: profileA._id.toString(),
        doctorId: doctor._id.toString(),
        allowedRecordIds: [recAId],
        purpose: 'Cardiology Review',
        durationHours: 24
      });
    expect(g2.status).toBe(201);
    expect(g2.body.data._id).toBe(g1.body.data._id);
    expect(await ConsentArtifact.countDocuments({ ownerUserId: patientA._id })).toBe(1);

    // 2. Doctor can view allowed Record A (scoped), blocked on out-of-scope Record B (403 CONSENT_SCOPE_EXCEEDED)
    const docRecords = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(docRecords.status).toBe(200);
    expect(docRecords.body.data.map((r) => r._id)).toEqual([recAId]);

    const outOfScopeDl = await request(app)
      .get(`/api/v1/vault/records/${recBId}/download-url`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(outOfScopeDl.status).toBe(403);
    expect(outOfScopeDl.body.error.code).toBe('CONSENT_SCOPE_EXCEEDED');

    // 3. Patient revokes consent -> replay is idempotent -> Doctor is blocked immediately on next request
    const rev1 = await request(app)
      .patch(`/api/v1/vault/consent/${g1.body.data._id}/revoke`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Consultation finished' });
    expect(rev1.status).toBe(200);
    expect(rev1.body.data.status).toBe('REVOKED');

    const rev2 = await request(app)
      .patch(`/api/v1/vault/consent/${g1.body.data._id}/revoke`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Consultation finished' });
    expect(rev2.status).toBe(200);

    const docAfterRevoke = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(docAfterRevoke.status).toBe(403);
    expect(docAfterRevoke.body.error.code).toBe('CONSENT_REQUIRED_OR_REVOKED');

    const docDlAfterRevoke = await request(app)
      .get(`/api/v1/vault/records/${recAId}/download-url`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(docDlAfterRevoke.status).toBe(403);
    expect(docDlAfterRevoke.body.error.code).toBe('CONSENT_REQUIRED_OR_REVOKED');

    // 4. Patient sees populated consents & full append-only allowed+denied audit trail
    const consentsRes = await request(app)
      .get(`/api/v1/vault/consents?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(consentsRes.status).toBe(200);
    expect(consentsRes.body.data[0].allowedRecordIds[0].title).toBe('ECG Report Allowed');
    expect(consentsRes.body.data[0].effectiveStatus).toBe('REVOKED');

    const logsRes = await request(app)
      .get(`/api/v1/vault/access-logs?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(logsRes.status).toBe(200);
    const logs = logsRes.body.data;
    expect(logs.some((l) => l.action === 'GRANT_CONSENT' && l.accessGranted === true)).toBe(true);
    expect(logs.some((l) => l.action === 'REVOKE_CONSENT' && l.accessGranted === true)).toBe(true);
    expect(logs.some((l) => l.action === 'VIEW_METADATA' && l.accessGranted === true)).toBe(true);
    expect(logs.some((l) => l.action === 'VIEW_METADATA' && l.accessGranted === false && l.actorName === 'Dr. M. Revathi P5')).toBe(true);
    expect(logs.some((l) => l.action === 'DOWNLOAD_FILE' && l.accessGranted === false)).toBe(true);
  });

  test('enforces append-only protection on PatientAccessLog, effectiveStatus=EXPIRED, and 404/403 isolation', async () => {
    const expired = await ConsentArtifact.create({
      patientProfileId: profileA._id,
      ownerUserId: patientA._id,
      grantedToDoctorId: doctor._id,
      grantedToHospitalId: hospital._id,
      purpose: 'Old expired review',
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() - 3600 * 1000)
    });

    const consentsRes = await request(app)
      .get(`/api/v1/vault/consents?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(consentsRes.status).toBe(200);
    expect(consentsRes.body.data[0].effectiveStatus).toBe('EXPIRED');

    // Doctor blocked on expired consent
    const docDenied = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(docDenied.status).toBe(403);

    // Append-only guard rejects updates and deletes on PatientAccessLog
    const logEntry = await PatientAccessLog.findOne({ patientProfileId: profileA._id });
    expect(logEntry).toBeTruthy();

    await expect(
      PatientAccessLog.updateOne({ _id: logEntry._id }, { $set: { accessGranted: true } })
    ).rejects.toThrow(/append-only/i);

    await expect(
      PatientAccessLog.findOneAndDelete({ _id: logEntry._id })
    ).rejects.toThrow(/append-only/i);

    // Foreign patient receives 404; super_admin receives 403 VAULT_ACCESS_PROHIBITED
    const foreignConsents = await request(app)
      .get(`/api/v1/vault/consents?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(foreignConsents.status).toBe(404);

    const foreignRevoke = await request(app)
      .patch(`/api/v1/vault/consent/${expired._id}/revoke`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(foreignRevoke.status).toBe(404);

    const adminDoctors = await request(app)
      .get('/api/v1/vault/doctors')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(adminDoctors.status).toBe(403);
    expect(adminDoctors.body.error.code).toBe('VAULT_ACCESS_PROHIBITED');
  });
});
