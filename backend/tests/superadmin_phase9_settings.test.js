const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const SystemSetting = require('../src/models/SystemSetting');
const AuditLog = require('../src/models/AuditLog');
const { invalidateOperationalSettingsCache } = require('../src/utils/operationalSettings');
const { invalidatePublicSearchCache } = require('../src/utils/publicCache');

beforeAll(async () => {
  await setupTestDB();
}, 40000);

afterAll(async () => {
  await teardownTestDB();
});

async function login(email, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data.tokens.accessToken;
}

describe('Super-Admin Phase 9 Gate: Trimmed System Settings, Validation, Idempotency & Dynamic Stale Threshold Wiring', () => {
  beforeEach(async () => {
    await clearTestDB();
    invalidateOperationalSettingsCache();
    invalidatePublicSearchCache();
  });

  test('1. GET /settings purges fake/deprecated keys and returns only real settings + read-only securityPolicies', async () => {
    await User.create({
      email: 'sa.p9a@medibridge.example',
      phone: '+919000009001',
      password: 'Password123!',
      role: 'super_admin'
    });
    await SystemSetting.create([
      { category: 'maintenance', key: 'maintenance_mode', value: true, description: 'Old fake key' },
      { category: 'notification', key: 'enable_email_alerts', value: true, description: 'Old fake key' },
      { category: 'general', key: 'DEMO_BANNER_ENABLED', value: true, description: 'Old fake key' }
    ]);

    const saToken = await login('sa.p9a@medibridge.example', 'Password123!');
    const res = await request(app)
      .get('/api/v1/super-admin/settings')
      .set('Authorization', `Bearer ${saToken}`);

    expect(res.status).toBe(200);
    const keys = res.body.data.settings.map((s) => s.key);
    expect(keys.sort()).toEqual([
      'bed_stale_threshold_minutes',
      'booking_cutoff_minutes',
      'support_email',
      'support_phone'
    ]);
    expect(Array.isArray(res.body.data.securityPolicies)).toBe(true);
    expect(res.body.data.securityPolicies.every((p) => p.readOnly === true)).toBe(true);
    expect(res.body.data.backupInfo.status).toBe('CONNECTED');
  });

  test('2. PUT /settings/:key enforces mandatory reason, whitelist, integer bounds, idempotency & audit', async () => {
    await User.create({
      email: 'sa.p9b@medibridge.example',
      phone: '+919000009002',
      password: 'Password123!',
      role: 'super_admin'
    });
    const saToken = await login('sa.p9b@medibridge.example', 'Password123!');

    // Missing reason -> 400 REASON_REQUIRED
    const noReason = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-no-reason')
      .send({ value: 45, reason: '   ' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');

    // Read-only or unsupported key -> 400
    const badKey = await request(app)
      .put('/api/v1/super-admin/settings/password_min_length')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-bad-key')
      .send({ value: 12, reason: 'Try mutating read-only security policy' });
    expect(badKey.status).toBe(400);
    expect(badKey.body.error.code).toBe('READ_ONLY_OR_UNKNOWN_SETTING');

    // Out-of-range value -> 400 INVALID_SETTING_VALUE
    const lowVal = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-low-val')
      .send({ value: 5, reason: 'Too low threshold' });
    expect(lowVal.status).toBe(400);
    expect(lowVal.body.error.code).toBe('INVALID_SETTING_VALUE');

    const highVal = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-high-val')
      .send({ value: 2000, reason: 'Too high threshold' });
    expect(highVal.status).toBe(400);
    expect(highVal.body.error.code).toBe('INVALID_SETTING_VALUE');

    // Valid update + idempotent replay
    const ok1 = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-valid-30')
      .send({ value: 30, reason: 'Tighten stale warning during seasonal surge' });
    expect(ok1.status).toBe(200);
    expect(ok1.body.data.value).toBe(30);

    const ok2 = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-valid-30')
      .send({ value: 30, reason: 'Tighten stale warning during seasonal surge' });
    expect(ok2.status).toBe(200);

    const audits = await AuditLog.find({ eventType: 'SYSTEM_SETTINGS_UPDATED', resourceId: 'bed_stale_threshold_minutes' }).lean();
    expect(audits.length).toBe(1);
    expect(audits[0].status).toBe('ALLOWED');
    expect(audits[0].reason).toBe('Tighten stale warning during seasonal surge');
  });

  test('3. Changing bed_stale_threshold_minutes dynamically updates Emergency, Search & Monitoring staleness', async () => {
    await User.create({
      email: 'sa.p9c@medibridge.example',
      phone: '+919000009003',
      password: 'Password123!',
      role: 'super_admin'
    });
    const saToken = await login('sa.p9c@medibridge.example', 'Password123!');

    const fortyFiveMinAgo = new Date(Date.now() - 45 * 60 * 1000);
    const hospital = await Hospital.create({
      name: 'Threshold Surge Clinic',
      type: 'private',
      licenseNumber: 'P9-LIC-001',
      phone: '+919000009090',
      email: 'surge.clinic@medibridge.example',
      address: { city: 'Erode', district: 'Erode', state: 'Tamil Nadu', pincode: '638001' },
      location: { type: 'Point', coordinates: [77.7172, 11.341] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true,
      emergencyAvailable: true,
      bedCapacity: {
        general: { total: 50, available: 12, lastUpdated: fortyFiveMinAgo },
        icu: { total: 10, available: 4, lastUpdated: fortyFiveMinAgo }
      }
    });

    // Under default 120m: NOT stale
    const emgBefore = await request(app).get('/api/v1/emergency/nearest?district=Erode');
    expect(emgBefore.status).toBe(200);
    expect(emgBefore.body.data[0].bedCapacity.isStale).toBe(false);

    const searchBefore = await request(app).get('/api/v1/search?district=Erode');
    expect(searchBefore.status).toBe(200);
    const foundBefore = searchBefore.body.data.find((h) => String(h.id) === String(hospital._id));
    expect(foundBefore.bedCapacity.isStale).toBe(false);

    const detailBefore = await request(app).get(`/api/v1/search/hospitals/${hospital._id}`);
    expect(detailBefore.status).toBe(200);
    expect(detailBefore.body.data.hospital.bedCapacity.isStale).toBe(false);

    const monBefore = await request(app)
      .get('/api/v1/super-admin/monitoring')
      .set('Authorization', `Bearer ${saToken}`);
    expect(monBefore.status).toBe(200);
    expect(monBefore.body.data.metrics.staleHospitalsCount).toBe(0);

    // Reduce bed_stale_threshold_minutes -> 30
    const saveRes = await request(app)
      .put('/api/v1/super-admin/settings/bed_stale_threshold_minutes')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', 'p9-dynamic-30')
      .send({ value: 30, reason: 'Monitor 45m stale beds' });
    expect(saveRes.status).toBe(200);

    // Immediately stale across Emergency, Search, Details & Monitoring!
    const emgAfter = await request(app).get('/api/v1/emergency/nearest?district=Erode');
    expect(emgAfter.status).toBe(200);
    expect(emgAfter.body.data[0].bedCapacity.isStale).toBe(true);

    const searchAfter = await request(app).get('/api/v1/search?district=Erode');
    expect(searchAfter.status).toBe(200);
    const foundAfter = searchAfter.body.data.find((h) => String(h.id) === String(hospital._id));
    expect(foundAfter.bedCapacity.isStale).toBe(true);

    const detailAfter = await request(app).get(`/api/v1/search/hospitals/${hospital._id}`);
    expect(detailAfter.status).toBe(200);
    expect(detailAfter.body.data.hospital.bedCapacity.isStale).toBe(true);

    const monAfter = await request(app)
      .get('/api/v1/super-admin/monitoring')
      .set('Authorization', `Bearer ${saToken}`);
    expect(monAfter.status).toBe(200);
    expect(monAfter.body.data.metrics.staleThresholdMinutes).toBe(30);
    expect(monAfter.body.data.metrics.staleHospitalsCount).toBe(1);
  });
});
