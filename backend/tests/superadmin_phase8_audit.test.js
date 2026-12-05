const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const AuditLog = require('../src/models/AuditLog');
const PatientProfile = require('../src/models/PatientProfile');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function login(email, password, mfaCode) {
  const payload = { email, password };
  if (mfaCode !== undefined) payload.mfaCode = mfaCode;
  const res = await request(app).post('/api/v1/auth/login').send(payload);
  return res;
}

describe('Super-Admin Phase 8 Gate: Append-Only AuditLog, Outcome Normalization, Actor/Tenant Backfill & MFA/DEMO_MODE', () => {
  const origEnv = { ...process.env };

  beforeEach(async () => {
    await clearTestDB();
    process.env.DEMO_MODE = origEnv.DEMO_MODE || 'false';
    process.env.REQUIRE_SUPERADMIN_MFA = origEnv.REQUIRE_SUPERADMIN_MFA || 'false';
    delete process.env.SUPERADMIN_MFA_CODE;
  });

  afterAll(() => {
    process.env = origEnv;
  });

  test('1. AuditLog rejects update/delete mutations with 403 APPEND_ONLY_AUDIT_LOG and normalizes EXECUTED -> ALLOWED', async () => {
    const entry = await AuditLog.create({
      eventType: 'SYSTEM_CHECK',
      action: 'VERIFY_HOOKS',
      status: 'EXECUTED',
      resourceType: 'System',
      resourceId: 'health-1'
    });

    expect(entry.status).toBe('ALLOWED');
    expect(entry.actorRole).toBe('system');

    await expect(AuditLog.updateOne({ _id: entry._id }, { $set: { action: 'TAMPER' } })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.updateMany({}, { $set: { action: 'TAMPER' } })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.findOneAndUpdate({ _id: entry._id }, { $set: { action: 'TAMPER' } })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.replaceOne({ _id: entry._id }, { eventType: 'X' })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.deleteMany({})).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
    await expect(AuditLog.findOneAndDelete({ _id: entry._id })).rejects.toMatchObject({
      statusCode: 403,
      code: 'APPEND_ONLY_AUDIT_LOG'
    });
  });

  test('2. Audit queries & CSV export mask PII, normalize outcomes, record AUDIT_LOG_EXPORTED, and capture actorRole across events', async () => {
    const hospital = await Hospital.create({
      name: 'Audit Test General Hospital',
      type: 'private',
      licenseNumber: 'AUD-LIC-001',
      phone: '+919000008001',
      email: 'hospital.aud@medibridge.example',
      address: { city: 'Salem', district: 'Salem', state: 'Tamil Nadu', pincode: '636001' },
      location: { type: 'Point', coordinates: [78.146, 11.6643] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    await User.create({
      email: 'super.audit@medibridge.example',
      phone: '+919000008002',
      password: 'Password123!',
      role: 'super_admin'
    });

    const patient = await User.create({
      email: 'alice.patient@medibridge.example',
      phone: '+919000008003',
      password: 'Password123!',
      role: 'patient'
    });
    await PatientProfile.create({
      userId: patient._id,
      fullName: 'Alice Test',
      dateOfBirth: new Date('1992-05-01'),
      gender: 'female',
      phone: '+919876543210',
      relationship: 'self',
      isDefault: true
    });

    // Legacy raw EXECUTED row in DB to verify read-side normalization
    await AuditLog.collection.insertOne({
      eventType: 'LEGACY_ACTION',
      actorId: patient._id,
      actorRole: 'patient',
      hospitalId: hospital._id,
      resourceType: 'PatientProfile',
      resourceId: patient._id.toString(),
      action: 'LEGACY_READ',
      status: 'EXECUTED',
      reason: 'Legacy row check',
      metadata: { phone: '+919876543210', email: 'alice.patient@medibridge.example' },
      timestamp: new Date()
    });

    // Trigger unknown-email login failure -> actorRole: 'guest', DENIED
    const failRes = await login('nobody.unknown@medibridge.example', 'WrongPass1!');
    expect(failRes.status).toBe(401);

    // Patient login & profile update -> actorRole: 'patient', ALLOWED
    const patLogin = await login('alice.patient@medibridge.example', 'Password123!');
    expect(patLogin.status).toBe(200);
    const patToken = patLogin.body.data.tokens.accessToken;
    await request(app)
      .post('/api/v1/patient/profiles')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        fullName: 'Child Test',
        dateOfBirth: '2018-04-10',
        gender: 'female',
        phone: '+919876543210',
        relationship: 'child'
      });

    const saLogin = await login('super.audit@medibridge.example', 'Password123!');
    expect(saLogin.status).toBe(200);
    const saToken = saLogin.body.data.tokens.accessToken;

    const listRes = await request(app)
      .get('/api/v1/super-admin/audit-logs?status=ALLOWED&limit=50')
      .set('Authorization', `Bearer ${saToken}`);
    expect(listRes.status).toBe(200);
    const allowedLogs = listRes.body.data.logs;
    expect(allowedLogs.length).toBeGreaterThanOrEqual(2);
    expect(allowedLogs.every((l) => l.status === 'ALLOWED')).toBe(true);
    const legacyRow = allowedLogs.find((l) => l.eventType === 'LEGACY_ACTION');
    expect(legacyRow).toBeTruthy();
    expect(legacyRow.actorId.email).not.toBe('alice.patient@medibridge.example');
    expect(legacyRow.actorId.email).toContain('***');
    expect(JSON.stringify(legacyRow.metadata)).not.toContain('+919876543210');

    const deniedRes = await request(app)
      .get('/api/v1/super-admin/audit-logs?status=DENIED&limit=50')
      .set('Authorization', `Bearer ${saToken}`);
    expect(deniedRes.status).toBe(200);
    expect(deniedRes.body.data.logs.some((l) => l.eventType === 'LOGIN_FAILED' && l.actorRole === 'guest')).toBe(true);

    // CSV export must mask emails/phones and log AUDIT_LOG_EXPORTED
    const csvRes = await request(app)
      .get('/api/v1/super-admin/audit-logs/export')
      .set('Authorization', `Bearer ${saToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/);
    expect(csvRes.text).toContain('ALLOWED');
    expect(csvRes.text).not.toContain('EXECUTED');
    expect(csvRes.text).not.toContain('alice.patient@medibridge.example');
    expect(csvRes.text).not.toContain('+919876543210');

    const exportAudit = await AuditLog.findOne({ eventType: 'AUDIT_LOG_EXPORTED' }).lean();
    expect(exportAudit).toBeTruthy();
    expect(exportAudit.actorRole).toBe('super_admin');
    expect(exportAudit.status).toBe('ALLOWED');
  });

  test('3. Strict MFA enforcement when REQUIRE_SUPERADMIN_MFA=true & DEMO_MODE!=true, and DEMO_MODE=true bypass', async () => {
    await User.create({
      email: 'sa.mfa@medibridge.example',
      phone: '+919000008009',
      password: 'Password123!',
      role: 'super_admin'
    });

    process.env.DEMO_MODE = 'false';
    process.env.REQUIRE_SUPERADMIN_MFA = 'true';
    process.env.SUPERADMIN_MFA_CODE = '654321';

    // Missing MFA code -> 401 MFA_REQUIRED + SUPERADMIN_MFA_DENIED
    const noMfa = await login('sa.mfa@medibridge.example', 'Password123!');
    expect(noMfa.status).toBe(401);
    expect(noMfa.body.error.code).toBe('MFA_REQUIRED');

    // Wrong MFA code -> 401 MFA_REQUIRED
    const badMfa = await login('sa.mfa@medibridge.example', 'Password123!', '000000');
    expect(badMfa.status).toBe(401);
    expect(badMfa.body.error.code).toBe('MFA_REQUIRED');

    const deniedLogs = await AuditLog.find({ eventType: 'SUPERADMIN_MFA_DENIED' }).lean();
    expect(deniedLogs.length).toBe(2);

    // Valid MFA code -> 200 + MFA_LOGIN_SUCCESS
    const goodMfa = await login('sa.mfa@medibridge.example', 'Password123!', '654321');
    expect(goodMfa.status).toBe(200);
    const mfaSuccess = await AuditLog.findOne({ eventType: 'MFA_LOGIN_SUCCESS' }).lean();
    expect(mfaSuccess).toBeTruthy();
    expect(mfaSuccess.actorRole).toBe('super_admin');

    // Even when DEMO_MODE=true, a REAL non-demo super_admin STILL requires MFA!
    process.env.DEMO_MODE = 'true';
    const realBlocked = await login('sa.mfa@medibridge.example', 'Password123!');
    expect(realBlocked.status).toBe(401);
    expect(realBlocked.body.error.code).toBe('MFA_REQUIRED');

    // Only a synthetic isDemo super_admin on a designated demo DB skips MFA and logs audit bypass flag
    await User.create({
      email: 'sa.demo@medibridge.example',
      phone: '+919000008010',
      password: 'Password123!',
      role: 'super_admin',
      isDemo: true
    });
    const demoBypass = await login('sa.demo@medibridge.example', 'Password123!');
    expect(demoBypass.status).toBe(200);
    const demoSuccess = await AuditLog.findOne({ eventType: 'DEMO_LOGIN_SUCCESS' }).lean();
    expect(demoSuccess).toBeTruthy();
    expect(demoSuccess.actorRole).toBe('super_admin');
    expect(demoSuccess.metadata?.demoBypass).toBe(true);
  });
});
