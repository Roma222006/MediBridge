const fs = require('fs');
const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const PatientProfile = require('../src/models/PatientProfile');
const HealthRecord = require('../src/models/HealthRecord');
const authService = require('../src/services/authService');
const vaultStorageService = require('../src/services/vaultStorageService');

beforeAll(async () => {
  await setupTestDB();
}, 30000);

afterAll(async () => {
  await teardownTestDB();
});

describe('Phase 4 Gate: Health Vault SHA-256 Integrity, Ownership (404) & Super-Admin Prohibition (403)', () => {
  let hospital;
  let patientA, profileA, tokenA;
  let patientB, profileB, tokenB;
  let superAdmin, superAdminToken;
  const createdFileKeys = [];

  beforeEach(async () => {
    await clearTestDB();
    createdFileKeys.length = 0;

    hospital = await Hospital.create({
      name: 'KMCH Test Care',
      licenseNumber: 'LIC-P4-001',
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
      email: 'p4.patientA@medibridge.org',
      password: 'Password123!',
      role: 'patient',
      fullName: 'Patient A',
      phone: '+919800000001'
    });
    profileA = await PatientProfile.create({
      userId: patientA._id,
      fullName: 'Patient A',
      dateOfBirth: new Date('1995-04-10'),
      gender: 'female',
      relationship: 'self',
      isDefault: true
    });
    tokenA = (await authService.generateTokens(patientA)).accessToken;

    patientB = await User.create({
      email: 'p4.patientB@medibridge.org',
      password: 'Password123!',
      role: 'patient',
      fullName: 'Patient B',
      phone: '+919800000002'
    });
    profileB = await PatientProfile.create({
      userId: patientB._id,
      fullName: 'Patient B',
      dateOfBirth: new Date('1994-09-12'),
      gender: 'male',
      relationship: 'self',
      isDefault: true
    });
    tokenB = (await authService.generateTokens(patientB)).accessToken;

    superAdmin = await User.create({
      email: 'p4.superadmin@medibridge.org',
      password: 'Password123!',
      role: 'super_admin',
      fullName: 'Platform Super Admin',
      phone: '+919800000099'
    });
    superAdminToken = (await authService.generateTokens(superAdmin)).accessToken;
  });

  afterEach(() => {
    for (const key of createdFileKeys) {
      vaultStorageService.deletePhysicalFile(key);
    }
  });

  test('computes real distinct SHA-256 digests on upload, verifies checksum on download, and rejects tampered files with 409', async () => {
    const pdfA = Buffer.from('%PDF-1.4\n% Alpha ECG Document Content\n1 0 obj\n<< /Title (ECG Alpha) >>\nendobj\n%%EOF');
    const pdfB = Buffer.from('%PDF-1.4\n% Beta Lipid Panel Document Content (Different Bytes)\n1 0 obj\n<< /Title (Lipid Beta) >>\nendobj\n%%EOF');
    const expectedShaA = crypto.createHash('sha256').update(pdfA).digest('hex');
    const expectedShaB = crypto.createHash('sha256').update(pdfB).digest('hex');

    const upA = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', '12-Lead ECG Cardiology Summary')
      .field('category', 'cardiology')
      .attach('file', pdfA, { filename: 'ecg-alpha.pdf', contentType: 'application/pdf' });

    expect(upA.status).toBe(201);
    expect(upA.body.data.sha256Hash).toBe(expectedShaA);
    expect(upA.body.data.category).toBe('cardiology');
    expect(upA.body.data.fileSizeBytes).toBe(pdfA.length);
    createdFileKeys.push(upA.body.data.fileKey);

    const upB = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Lipid Panel Report')
      .field('category', 'lab_report')
      .attach('file', pdfB, { filename: 'lipid-beta.pdf', contentType: 'application/pdf' });

    expect(upB.status).toBe(201);
    expect(upB.body.data.sha256Hash).toBe(expectedShaB);
    expect(upB.body.data.sha256Hash).not.toBe(upA.body.data.sha256Hash);
    createdFileKeys.push(upB.body.data.fileKey);

    // Download verification succeeds and returns matching X-Content-Sha256 + bytes
    const dlUrlRes = await request(app)
      .get(`/api/v1/vault/records/${upA.body.data._id}/download-url`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(dlUrlRes.status).toBe(200);
    const dlPath = dlUrlRes.body.data.downloadUrl;

    const dlRes = await request(app).get(dlPath);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-sha256']).toBe(expectedShaA);
    expect(dlRes.headers['content-type']).toContain('application/pdf');

    // Tamper physical file on disk -> server MUST detect SHA-256 mismatch honestly
    const filePathA = vaultStorageService.getFilePath(upA.body.data.fileKey);
    fs.writeFileSync(filePathA, Buffer.from('%PDF-1.4\n% CORRUPTED BYTES\n%%EOF'));

    const tamperedDlRes = await request(app).get(dlPath);
    expect(tamperedDlRes.status).toBe(409);
    expect(tamperedDlRes.body.success).toBe(false);
    expect(tamperedDlRes.body.error.code).toBe('FILE_INTEGRITY_MISMATCH');
  });

  test('enforces ownership checks returning 404 for foreign patient profiles and files', async () => {
    const pdfA = Buffer.from('%PDF-1.4\n% Private Owner File\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const upA = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Private Owner MRI')
      .field('category', 'radiology_scan')
      .attach('file', pdfA, { filename: 'private-mri.pdf', contentType: 'application/pdf' });
    expect(upA.status).toBe(201);
    const recordId = upA.body.data._id;
    createdFileKeys.push(upA.body.data.fileKey);

    // Patient B attempts to access Patient A profile records, download URL, consents, logs, upload, delete -> all 404
    const listRes = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listRes.status).toBe(404);

    const dlRes = await request(app)
      .get(`/api/v1/vault/records/${recordId}/download-url`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(dlRes.status).toBe(404);

    const consentRes = await request(app)
      .get(`/api/v1/vault/consents?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(consentRes.status).toBe(404);

    const logRes = await request(app)
      .get(`/api/v1/vault/access-logs?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(logRes.status).toBe(404);

    const foreignUploadRes = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenB}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Injected Record')
      .field('category', 'other')
      .attach('file', pdfA, { filename: 'inject.pdf', contentType: 'application/pdf' });
    expect(foreignUploadRes.status).toBe(404);

    const delRes = await request(app)
      .delete(`/api/v1/vault/records/${recordId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(delRes.status).toBe(404);

    const stillActive = await HealthRecord.findById(recordId).lean();
    expect(stillActive.isDeleted).toBe(false);
  });

  test('prohibits super_admin from listing or reading any patient Vault files (403 VAULT_ACCESS_PROHIBITED)', async () => {
    const pdfA = Buffer.from('%PDF-1.4\n% Strictly Confidential Record\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const upA = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Confidential Record')
      .field('category', 'lab_report')
      .attach('file', pdfA, { filename: 'confidential.pdf', contentType: 'application/pdf' });
    expect(upA.status).toBe(201);
    createdFileKeys.push(upA.body.data.fileKey);

    const listAdmin = await request(app)
      .get(`/api/v1/vault/records?patientProfileId=${profileA._id}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listAdmin.status).toBe(403);
    expect(listAdmin.body.error.code).toBe('VAULT_ACCESS_PROHIBITED');

    const dlAdmin = await request(app)
      .get(`/api/v1/vault/records/${upA.body.data._id}/download-url`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(dlAdmin.status).toBe(403);
    expect(dlAdmin.body.error.code).toBe('VAULT_ACCESS_PROHIBITED');
  });

  test('rejects invalid magic bytes and oversized >10MB uploads cleanly', async () => {
    const badRes = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Fake PDF')
      .field('category', 'lab_report')
      .attach('file', Buffer.from('MZ\x90\x00FAKE_BINARY'), { filename: 'bad.pdf', contentType: 'application/pdf' });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('INVALID_FILE_SIGNATURE');

    const oversized = Buffer.alloc(10 * 1024 * 1024 + 512, 0x41);
    const bigRes = await request(app)
      .post('/api/v1/vault/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('patientProfileId', profileA._id.toString())
      .field('title', 'Oversized Scan')
      .field('category', 'radiology_scan')
      .attach('file', oversized, { filename: 'huge.pdf', contentType: 'application/pdf' });
    expect(bigRes.status).toBe(400);
    expect(bigRes.body.error.code).toBe('FILE_TOO_LARGE');
  });
});
