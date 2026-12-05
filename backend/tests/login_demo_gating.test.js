const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const AuditLog = require('../src/models/AuditLog');
const { assertProductionDemoSafe, isDesignatedDemoDatabase } = require('../src/utils/demoGuard');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');

describe('Login Screen & Demo Mode Safety Gating', () => {
  const origEnv = { ...process.env };
  let hospital;

  beforeAll(async () => {
    await setupTestDB();
  });

  afterAll(async () => {
    process.env.DEMO_MODE = origEnv.DEMO_MODE;
    process.env.NODE_ENV = origEnv.NODE_ENV;
    process.env.REQUIRE_SUPERADMIN_MFA = origEnv.REQUIRE_SUPERADMIN_MFA;
    process.env.SUPERADMIN_MFA_CODE = origEnv.SUPERADMIN_MFA_CODE;
    await teardownTestDB();
  });

  beforeEach(async () => {
    await clearTestDB();
    process.env.DEMO_MODE = 'true';
    process.env.NODE_ENV = 'test';
    process.env.REQUIRE_SUPERADMIN_MFA = 'true';
    process.env.SUPERADMIN_MFA_CODE = '654321';

    hospital = await Hospital.create({
      name: 'Demo Safe Hospital',
      type: 'tertiary',
      phone: '+914224001001',
      licenseNumber: `LIC-DEMO-${Date.now()}`,
      address: { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641014' },
      location: { type: 'Point', coordinates: [76.9558, 11.0168] },
      isApproved: true,
      approvalStatus: 'APPROVED',
      isActive: true,
      status: 'ACTIVE',
      isDemo: true
    });

    await User.create([
      { email: 'roma.patient@medibridge.org', phone: '+919000001101', password: 'PatientPass123!', role: 'patient', isDemo: true },
      { email: 'dr.revathi@medibridge.org', phone: '+919000001102', password: 'DoctorPass123!', role: 'doctor', hospitalId: hospital._id, isDemo: true },
      { email: 'admin.kmch@medibridge.org', phone: '+919000001103', password: 'AdminPass123!', role: 'hospital_admin', hospitalId: hospital._id, isDemo: true },
      { email: 'superadmin@medibridge.org', phone: '+919000001104', password: 'SuperAdmin123!', role: 'super_admin', isDemo: true },
      { email: 'real.superadmin@example.com', phone: '+919000001105', password: 'RealSuper123!', role: 'super_admin', isDemo: false },
      { email: 'real.patient@example.com', phone: '+919000001106', password: 'RealPat123!', role: 'patient', isDemo: false }
    ]);
  });

  test('1. DEMO_MODE=true: demo-config hides all emails/credentials & demo-login supports all 4 roles via role-only payload with rate limit headers', async () => {
    const cfgRes = await request(app).get('/api/v1/auth/demo-config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.demoMode).toBe(true);
    expect(cfgRes.body.data.roles).toEqual(['patient', 'doctor', 'hospital_admin', 'super_admin']);
    expect(JSON.stringify(cfgRes.body)).not.toMatch(/medibridge\.org|Password|Pass123/i);

    for (const role of ['patient', 'doctor', 'hospital_admin', 'super_admin']) {
      const loginRes = await request(app).post('/api/v1/auth/demo-login').send({ role });
      expect(loginRes.status).toBe(200);
      expect(loginRes.headers['ratelimit-limit']).toBeDefined();
      expect(loginRes.body.data.user.role).toBe(role);
      expect(loginRes.body.data.tokens.accessToken).toBeTruthy();
    }

    const saLog = await AuditLog.findOne({ eventType: 'DEMO_LOGIN_SUCCESS', actorRole: 'super_admin' }).lean();
    expect(saLog).toBeTruthy();
    expect(saLog.metadata?.demoBypass).toBe(true);
  });

  test('2. DEMO_MODE=false: demo-config returns false & demo-login returns 404', async () => {
    process.env.DEMO_MODE = 'false';

    const cfgRes = await request(app).get('/api/v1/auth/demo-config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.demoMode).toBe(false);
    expect(cfgRes.body.data.roles).toEqual([]);

    const loginRes = await request(app).post('/api/v1/auth/demo-login').send({ role: 'patient' });
    expect(loginRes.status).toBe(404);
  });

  test('3. Non-demo DB name refuses demo-login (403) and blocks MFA skip even while DEMO_MODE=true', async () => {
    expect(isDesignatedDemoDatabase('medibridge')).toBe(false);
    expect(isDesignatedDemoDatabase('medibridge_prod')).toBe(false);
    expect(isDesignatedDemoDatabase('medibridge_demo')).toBe(true);

    const origConnName = mongoose.connection.name;
    Object.defineProperty(mongoose.connection, 'name', { value: 'medibridge_prod', configurable: true });
    try {
      const cfgRes = await request(app).get('/api/v1/auth/demo-config');
      expect(cfgRes.body.data.demoMode).toBe(false);

      const demoLoginRes = await request(app).post('/api/v1/auth/demo-login').send({ role: 'super_admin' });
      expect(demoLoginRes.status).toBe(403);
      expect(demoLoginRes.body.error.code).toBe('DEMO_DB_REQUIRED');

      const loginMfaRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'superadmin@medibridge.org', password: 'SuperAdmin123!' });
      expect(loginMfaRes.status).toBe(401);
      expect(loginMfaRes.body.error.code).toBe('MFA_REQUIRED');

      const anySuccess = await AuditLog.findOne({ eventType: 'DEMO_LOGIN_SUCCESS' }).lean();
      expect(anySuccess).toBeNull();
    } finally {
      Object.defineProperty(mongoose.connection, 'name', { value: origConnName, configurable: true });
    }
  });

  test('4. Non-isDemo real accounts cannot use demo-login (403) and real super_admin requires MFA even with DEMO_MODE=true', async () => {
    const nonDemoAttempt = await request(app)
      .post('/api/v1/auth/demo-login')
      .send({ email: 'real.patient@example.com' });
    expect(nonDemoAttempt.status).toBe(403);

    const realSuperNoMfa = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'real.superadmin@example.com', password: 'RealSuper123!' });
    expect(realSuperNoMfa.status).toBe(401);
    expect(realSuperNoMfa.body.error.code).toBe('MFA_REQUIRED');

    const realSuperWithMfa = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'real.superadmin@example.com', password: 'RealSuper123!', mfaCode: '654321' });
    expect(realSuperWithMfa.status).toBe(200);
    const mfaLog = await AuditLog.findOne({ eventType: 'MFA_LOGIN_SUCCESS' }).lean();
    expect(mfaLog).toBeTruthy();
  });

  test('5. Startup guard refuses NODE_ENV=production with DEMO_MODE=true', () => {
    process.env.NODE_ENV = 'production';
    process.env.DEMO_MODE = 'true';
    expect(() => assertProductionDemoSafe()).toThrow(/REFUSED/i);

    process.env.DEMO_MODE = 'false';
    expect(() => assertProductionDemoSafe()).not.toThrow();
  });
});
