const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const Doctor = require('../src/models/Doctor');
const PatientProfile = require('../src/models/PatientProfile');
const { getRoleMatrix, hasRolePermission } = require('../src/config/permissionsMatrix');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function createToken(userData) {
  await User.create(userData);
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: userData.email, password: userData.password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Super-Admin Phase 5 Gate: Read-Only Code Permission Matrix & Role Write Route Removal', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. Role matrix is read-only from canonical code map, PATCH /roles/:roleName returns 404, and all routes enforce role boundaries', async () => {
    const hospital = await Hospital.create({
      name: 'RBAC Matrix Hospital',
      type: 'tertiary',
      licenseNumber: 'DEMO-LIC-P5-001',
      phone: '+919000005010',
      email: 'rbac@medibridge.example',
      address: { city: 'Chennai', district: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
      location: { type: 'Point', coordinates: [80.2707, 13.0827] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true
    });

    const patUser = await User.create({
      email: 'pat.p5@medibridge.example',
      phone: '+919000005001',
      password: 'Password123!',
      role: 'patient'
    });
    const patProfile = await PatientProfile.create({
      userId: patUser._id,
      fullName: 'Phase5 Patient',
      relationship: 'self',
      dateOfBirth: new Date('1990-01-01'),
      gender: 'female',
      phone: '+919000005001'
    });
    const patLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'pat.p5@medibridge.example', password: 'Password123!' });
    const patToken = patLogin.body.data.tokens.accessToken;

    const docUser = await User.create({
      email: 'doc.p5@medibridge.example',
      phone: '+919000005002',
      password: 'Password123!',
      role: 'doctor',
      hospitalId: hospital._id
    });
    await Doctor.create({
      hospitalId: hospital._id,
      userId: docUser._id,
      name: 'Dr. Phase Five',
      specialty: 'Cardiology',
      qualifications: 'MD',
      regNumber: 'DEMO-REG-P501',
      verificationStatus: 'VERIFIED',
      consultationFee: 400
    });
    const docLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'doc.p5@medibridge.example', password: 'Password123!' });
    const docToken = docLogin.body.data.tokens.accessToken;
    const haToken = await createToken({
      email: 'ha.p5@medibridge.example',
      phone: '+919000005003',
      password: 'Password123!',
      role: 'hospital_admin',
      hospitalId: hospital._id
    });
    const saToken = await createToken({
      email: 'sa.p5@medibridge.example',
      phone: '+919000005004',
      password: 'Password123!',
      role: 'super_admin'
    });

    // 1. Canonical code matrix matches GET /api/v1/super-admin/roles
    const rolesRes = await request(app)
      .get('/api/v1/super-admin/roles')
      .set('Authorization', `Bearer ${saToken}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.readOnly).toBe(true);

    const codeMatrix = getRoleMatrix();
    expect(rolesRes.body.data.length).toBe(4);
    for (const def of codeMatrix) {
      const apiRole = rolesRes.body.data.find((r) => r.role === def.role);
      expect(apiRole).toBeTruthy();
      expect(apiRole.permissions).toEqual(def.permissions);
      expect(apiRole.grantedCount).toBe(def.permissions.length);
      expect(apiRole.readOnly).toBe(true);
      expect(apiRole.userCount).toBe(1);
    }

    // Check canonical denials for vault/clinical notes on admins
    expect(hasRolePermission('super_admin', 'vault_clinical.denied')).toBe(false);
    expect(hasRolePermission('hospital_admin', 'vault_clinical.denied')).toBe(false);
    expect(hasRolePermission('hospital_admin', 'doctors.confirm_employment')).toBe(true);
    expect(hasRolePermission('super_admin', 'doctors.check_registration')).toBe(true);

    // 2. Write route is completely removed (404)
    const patchRole = await request(app)
      .patch('/api/v1/super-admin/roles/doctor')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ permissions: ['platform.dashboard.view'] });
    expect(patchRole.status).toBe(404);

    // 3. Cross-role matrix enforcement across portal endpoints
    const checks = [
      // Super-admin routes: only super_admin allowed
      { method: 'get', path: '/api/v1/super-admin/overview', allow: saToken, deny: [patToken, docToken, haToken] },
      { method: 'get', path: '/api/v1/super-admin/roles', allow: saToken, deny: [patToken, docToken, haToken] },
      // Hospital admin routes: patient/doctor denied (403)
      { method: 'get', path: '/api/v1/admin/overview', allow: haToken, deny: [patToken, docToken] },
      // Doctor routes: only doctor allowed
      { method: 'get', path: '/api/v1/doctor/prescriptions', allow: docToken, deny: [patToken, haToken, saToken] },
      // Patient profile routes: strictly patient only
      { method: 'get', path: '/api/v1/patient-profiles', allow: patToken, deny: [docToken, haToken, saToken] },
      // Vault routes: hospital_admin & super_admin always denied (403)
      { method: 'get', path: `/api/v1/vault/records?patientProfileId=${patProfile._id}`, allow: patToken, deny: [haToken, saToken] }
    ];

    for (const c of checks) {
      const okRes = await request(app)[c.method](c.path).set('Authorization', `Bearer ${c.allow}`);
      expect(okRes.status).toBeLessThan(400);
      for (const badToken of c.deny) {
        const badRes = await request(app)[c.method](c.path).set('Authorization', `Bearer ${badToken}`);
        expect(badRes.status).toBe(403);
      }
    }
  });
});
