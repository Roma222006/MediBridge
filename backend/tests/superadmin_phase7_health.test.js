const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, teardownTestDB, clearTestDB } = require('./setup');
const User = require('../src/models/User');
const Hospital = require('../src/models/Hospital');
const OutboxEvent = require('../src/models/OutboxEvent');
const PlatformIncident = require('../src/models/PlatformIncident');
const bookingService = require('../src/services/bookingService');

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

describe('Super-Admin Phase 7 Gate: Measured Platform Health, Outbox Backlog/Clear & Auto-Incident Lifecycle', () => {
  beforeEach(async () => {
    await clearTestDB();
  });

  test('1. Monitoring measures real DB ping, storage probe, outbox backlog + oldest age, reconciler clearing & stale-bed auto-incident', async () => {
    await User.create({
      email: 'sa.p7@medibridge.example',
      phone: '+919000007001',
      password: 'Password123!',
      role: 'super_admin'
    });
    const saToken = await login('sa.p7@medibridge.example', 'Password123!');

    // Create 1 stale approved hospital (3h old beds) + 1 pending 30m old outbox event
    const staleDate = new Date(Date.now() - 180 * 60 * 1000);
    const hospital = await Hospital.create({
      name: 'Stale Telemetry Clinic',
      type: 'private',
      licenseNumber: 'DEMO-LIC-P7-001',
      phone: '+919000007010',
      email: 'stale@medibridge.example',
      address: { city: 'Erode', district: 'Erode', state: 'Tamil Nadu', pincode: '638001' },
      location: { type: 'Point', coordinates: [77.7172, 11.341] },
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE',
      isVerified: true,
      bedCapacity: {
        general: { total: 40, available: 10, lastUpdated: staleDate },
        icu: { total: 8, available: 2, lastUpdated: staleDate }
      }
    });

    const pendingOutbox = await OutboxEvent.create({
      eventType: 'DEMO_NOTIFICATION',
      aggregateId: hospital._id.toString(),
      payload: { test: true },
      status: 'PENDING',
      nextRunAt: new Date(Date.now() - 60000)
    });
    await OutboxEvent.collection.updateOne(
      { _id: pendingOutbox._id },
      { $set: { createdAt: new Date(Date.now() - 30 * 60 * 1000) } }
    );

    const health1 = await request(app)
      .get('/api/v1/super-admin/monitoring')
      .set('Authorization', `Bearer ${saToken}`);
    expect(health1.status).toBe(200);
    const m1 = health1.body.data.metrics;
    expect(m1.overallStatus).toBe('DEGRADED');
    expect(m1.pendingOutboxCount).toBe(1);
    expect(m1.oldestPendingAgeMinutes).toBeGreaterThanOrEqual(29);
    expect(m1.staleHospitalsCount).toBe(1);
    expect(m1.requestVolumeTotal).toBeGreaterThan(0);
    expect(health1.body.data.services.some((s) => s.name === 'File Vault Storage' && s.status === 'OPERATIONAL')).toBe(true);

    // Auto-incidents created for BOTH stale beds and outbox backlog
    const autoIncidents1 = await PlatformIncident.find({ status: 'OPEN' }).lean();
    expect(autoIncidents1.some((i) => i.service === 'Hospital Bed Capacity Sync')).toBe(true);
    expect(autoIncidents1.some((i) => i.service === 'Outbox Queue & Worker')).toBe(true);

    // Run reconciler & refresh bed timestamps -> backlog drops to 0, worker timestamp populated, auto-incidents resolve!
    await bookingService.runReconciler();
    await Hospital.updateOne(
      { _id: hospital._id },
      {
        $set: {
          'bedCapacity.general.lastUpdated': new Date(),
          'bedCapacity.icu.lastUpdated': new Date()
        }
      }
    );

    const health2 = await request(app)
      .get('/api/v1/super-admin/monitoring')
      .set('Authorization', `Bearer ${saToken}`);
    expect(health2.status).toBe(200);
    const m2 = health2.body.data.metrics;
    expect(m2.overallStatus).toBe('OPERATIONAL');
    expect(m2.pendingOutboxCount).toBe(0);
    expect(m2.oldestPendingAgeMinutes).toBe(0);
    expect(m2.staleHospitalsCount).toBe(0);
    expect(m2.lastWorkerRunAt).toBeTruthy();

    const openAfterFix = await PlatformIncident.countDocuments({ status: 'OPEN' });
    expect(openAfterFix).toBe(0);
  });

  test('2. Manual incident creation and status transition lifecycle works with idempotency', async () => {
    await User.create({
      email: 'sa2.p7@medibridge.example',
      phone: '+919000007002',
      password: 'Password123!',
      role: 'super_admin'
    });
    const saToken = await login('sa2.p7@medibridge.example', 'Password123!');

    const createKey = 'p7-inc-1';
    const created = await request(app)
      .post('/api/v1/super-admin/incidents')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', createKey)
      .send({
        service: 'API Server (Rolling Window)',
        severity: 'MEDIUM',
        title: 'API latency spike test',
        description: 'Measured latency exceeded threshold in staging test'
      });
    expect(created.status).toBe(201);
    const incId = created.body.data._id;

    // Replay returns same without duplicate
    await request(app)
      .post('/api/v1/super-admin/incidents')
      .set('Authorization', `Bearer ${saToken}`)
      .set('Idempotency-Key', createKey)
      .send({
        service: 'API Server (Rolling Window)',
        severity: 'MEDIUM',
        title: 'API latency spike test',
        description: 'Measured latency exceeded threshold in staging test'
      });
    expect(await PlatformIncident.countDocuments({ title: 'API latency spike test' })).toBe(1);

    // Invalid status rejected
    const badUpd = await request(app)
      .patch(`/api/v1/super-admin/incidents/${incId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ status: 'BOGUS_STATE' });
    expect(badUpd.status).toBe(400);

    const resolved = await request(app)
      .patch(`/api/v1/super-admin/incidents/${incId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ status: 'RESOLVED', resolutionDetails: 'Cleared cleanly' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe('RESOLVED');
  });
});
