import http from 'http';
import { createRequire } from 'module';
import { chromium } from '../frontend/node_modules/playwright/index.mjs';

const require = createRequire(import.meta.url);
const mongoose = require('../backend/node_modules/mongoose');
const seedDemoData = require('../backend/src/seeds/seedDemoData.js');
const seedBulkSearch = require('../backend/src/seeds/seedBulkSearch.js');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

async function benchEndpoint(baseUrl, pathStr, iterations = 35) {
  const times = [];
  let bytes = 0;
  let lastBody = null;
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}${pathStr}`);
    const txt = await res.text();
    const dt = performance.now() - t0;
    if (i >= 5) {
      // skip 5 warmup calls? Wait: let's measure all 30 after 3 warmup calls so p50/p95 cover 30 calls
      times.push(dt);
      bytes = Buffer.byteLength(txt, 'utf8');
      if (!lastBody) lastBody = JSON.parse(txt);
    }
  }
  const sorted = [...times].sort((a, b) => a - b);
  return {
    calls: sorted.length,
    p50Ms: Number(percentile(sorted, 50).toFixed(2)),
    p95Ms: Number(percentile(sorted, 95).toFixed(2)),
    minMs: Number(sorted[0].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    payloadBytes: bytes,
    count: lastBody?.count ?? (Array.isArray(lastBody?.data) ? lastBody.data.length : 1)
  };
}

async function runExplain(dbUri, sampleHospitalIds, sampleHospId) {
  const conn = await mongoose.createConnection(dbUri).asPromise();
  const db = conn.db;
  const todayStr = new Date().toISOString().split('T')[0];

  const expGeo = await db.command({
    explain: {
      aggregate: 'hospitals',
      pipeline: [
        {
          $geoNear: {
            near: { type: 'Point', coordinates: [76.9558, 11.0168] },
            distanceField: 'distanceMeters',
            maxDistance: 60000,
            spherical: true,
            query: { isVerified: true }
          }
        },
        { $limit: 25 }
      ],
      cursor: {}
    },
    verbosity: 'executionStats'
  });

  const expRegex = await db.collection('hospitals').find({
    isVerified: true,
    $or: [
      { name: { $regex: 'Coimbatore', $options: 'i' } },
      { 'address.city': { $regex: 'Coimbatore', $options: 'i' } },
      { 'address.district': { $regex: 'Coimbatore', $options: 'i' } }
    ]
  }).limit(25).explain('executionStats');

  const expSlotsBatch = await db.collection('slots').find({
    hospitalId: { $in: sampleHospitalIds.map((id) => new mongoose.Types.ObjectId(id)) },
    date: { $gte: todayStr },
    status: 'AVAILABLE'
  }).sort({ date: 1, startTime: 1 }).explain('executionStats');

  const expDocsBatch = await db.collection('doctors').find({
    hospitalId: { $in: sampleHospitalIds.map((id) => new mongoose.Types.ObjectId(id)) },
    isActive: true,
    verificationStatus: { $in: ['VERIFIED', 'DEMO_NOT_VERIFIED'] }
  }).explain('executionStats');

  const expServicesDetail = await db.collection('services').find({
    hospitalId: new mongoose.Types.ObjectId(sampleHospId),
    isActive: true
  }).explain('executionStats');

  const summarize = (e) => {
    if (e.stages) {
      const s0 = e.stages[0]?.$geoNear || e.stages[0]?.$cursor || {};
      const exec = s0.executionStats || e.executionStats || {};
      return {
        stage: e.stages.map((s) => Object.keys(s)[0]).join(' -> '),
        nReturned: exec.nReturned,
        totalDocsExamined: exec.totalDocsExamined,
        totalKeysExamined: exec.totalKeysExamined,
        executionTimeMillis: exec.executionTimeMillis,
        indexName: s0.queryPlanner?.winningPlan?.inputStage?.indexName || '2dsphere'
      };
    }
    const exec = e.executionStats || {};
    const wp = e.queryPlanner?.winningPlan || {};
    const findStage = (p) => (p?.indexName ? p.indexName : p?.inputStage ? findStage(p.inputStage) : p?.inputStages ? findStage(p.inputStages[0]) : 'COLLSCAN');
    return {
      stage: wp.stage + (wp.inputStage ? ' -> ' + wp.inputStage.stage : ''),
      nReturned: exec.nReturned,
      totalDocsExamined: exec.totalDocsExamined,
      totalKeysExamined: exec.totalKeysExamined,
      executionTimeMillis: exec.executionTimeMillis,
      indexName: findStage(wp)
    };
  };

  const out = {
    geoSearch: summarize(expGeo),
    regexNameSearch: summarize(expRegex),
    batchSlotsLookup: summarize(expSlotsBatch),
    batchDoctorsLookup: summarize(expDocsBatch),
    detailServicesLookup: summarize(expServicesDetail)
  };
  await conn.close();
  return out;
}

async function runBrowserWaterfall(baseUrl, sampleHospId) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  // Slow 4G mobile throttling via CDP
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    latency: 150
  });

  const requests = [];
  const consoleErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('requestfinished', async (req) => {
    const res = await req.response();
    const timing = req.timing();
    let size = 0;
    try {
      const headers = res ? await res.allHeaders() : {};
      size = parseInt(headers['content-length'] || '0', 10);
      if (!size && res) {
        const buf = await res.body().catch(() => null);
        if (buf) size = buf.length;
      }
    } catch {}
    requests.push({
      url: req.url().replace(baseUrl, ''),
      type: req.resourceType(),
      status: res?.status() || 0,
      bytes: size,
      durationMs: Math.round(timing.responseEnd > 0 ? timing.responseEnd : 0)
    });
  });
  page.on('requestfailed', (req) => {
    failedRequests.push({ url: req.url(), failure: req.failure()?.errorText });
  });

  const t0 = Date.now();
  await page.goto(`${baseUrl}/discover`, { waitUntil: 'networkidle' });
  await page.waitForSelector('a[href^="/hospital/"]', { timeout: 20000 }).catch(() => {});
  const discoverReadyMs = Date.now() - t0;

  const paintMetrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const imgs = [...document.querySelectorAll('img')].map((i) => ({ src: i.src.slice(0, 60), w: i.naturalWidth, h: i.naturalHeight }));
    return {
      domContentLoadedMs: Math.round(nav?.domContentLoadedEventEnd || 0),
      loadEventMs: Math.round(nav?.loadEventEnd || 0),
      fcpMs: Math.round(fcp?.startTime || 0),
      imgCount: imgs.length,
      hospitalCards: document.querySelectorAll('a[href^="/hospital/"]').length
    };
  });

  const discoverReqs = [...requests];
  requests.length = 0;

  const t1 = Date.now();
  await page.goto(`${baseUrl}/hospital/${sampleHospId}`, { waitUntil: 'networkidle' });
  const detailReadyMs = Date.now() - t1;
  const detailReqs = [...requests];

  await browser.close();
  return {
    mobileSlow4G: {
      discoverReadyMs,
      detailReadyMs,
      paintMetrics,
      discoverRequestCount: discoverReqs.length,
      discoverApiRequests: discoverReqs.filter((r) => r.url.startsWith('/api/')),
      discoverImagesAndAssets: discoverReqs.filter((r) => ['image', 'stylesheet', 'script', 'font'].includes(r.type)).map((r) => ({ url: r.url, type: r.type, bytes: r.bytes })),
      detailRequestCount: detailReqs.length,
      detailApiRequests: detailReqs.filter((r) => r.url.startsWith('/api/')),
      consoleErrors,
      failedRequests
    }
  };
}

async function main() {
  const demoUri = 'mongodb://127.0.0.1:27017/medibridge_audit_demo';
  const bulkUri = 'mongodb://127.0.0.1:27017/medibridge_audit_1000';

  // 1. Seed Demo DB + start temporary server
  process.env.MONGODB_URI = demoUri;
  // Clear cached config if already loaded; we run fresh in this process
  const config = require('../backend/src/config');
  config.mongoUri = demoUri;

  console.log('Seeding audit demo DB...');
  await seedDemoData();

  await mongoose.connect(demoUri);
  const app = require('../backend/src/app');
  const Hospital = require('../backend/src/models/Hospital');
  const demoHospitals = await Hospital.find({ isVerified: true }).lean();
  const sampleHospId = demoHospitals[0]._id.toString();
  const todayStr = new Date().toISOString().split('T')[0];

  const serverDemo = http.createServer(app);
  await new Promise((r) => serverDemo.listen(5066, '127.0.0.1', r));
  const baseDemo = 'http://127.0.0.1:5066';

  const demoBench = {
    searchDefault: await benchEndpoint(baseDemo, `/api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60`),
    searchFiltered: await benchEndpoint(baseDemo, `/api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60&query=Coimbatore&specialty=Cardiology`),
    hospitalDetails: await benchEndpoint(baseDemo, `/api/v1/search/hospitals/${sampleHospId}`),
    slotsLookup: await benchEndpoint(baseDemo, `/api/v1/search/slots?hospitalId=${sampleHospId}&date=${todayStr}`),
    explain: await runExplain(demoUri, demoHospitals.map((h) => h._id.toString()), sampleHospId),
    browser: await runBrowserWaterfall(baseDemo, sampleHospId)
  };
  await new Promise((r) => serverDemo.close(r));
  await mongoose.disconnect();

  // 2. Seed 1,000-Hospital DB + measure
  config.mongoUri = bulkUri;
  console.log('Seeding audit 1,000-hospital DB...');
  await seedDemoData();
  await seedBulkSearch(1000);

  await mongoose.connect(bulkUri);
  const bulkHospitals = await Hospital.find({ isVerified: true }).limit(25).lean();
  const sampleBulkIds = bulkHospitals.map((h) => h._id.toString());
  const sampleBulkId = sampleBulkIds[0];

  const serverBulk = http.createServer(app);
  await new Promise((r) => serverBulk.listen(5067, '127.0.0.1', r));
  const baseBulk = 'http://127.0.0.1:5067';

  const bulkBench = {
    searchDefault: await benchEndpoint(baseBulk, `/api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60`),
    searchFiltered: await benchEndpoint(baseBulk, `/api/v1/search?lat=11.0168&lng=76.9558&radiusKm=60&query=Coimbatore&specialty=Cardiology`),
    hospitalDetails: await benchEndpoint(baseBulk, `/api/v1/search/hospitals/${sampleBulkId}`),
    slotsLookup: await benchEndpoint(baseBulk, `/api/v1/search/slots?hospitalId=${sampleBulkId}&date=${todayStr}`),
    explain: await runExplain(bulkUri, sampleBulkIds, sampleBulkId),
    browser: await runBrowserWaterfall(baseBulk, sampleBulkId)
  };

  await new Promise((r) => serverBulk.close(r));

  // Cleanup temp benchmark DBs
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const cleanDemo = await mongoose.createConnection(demoUri).asPromise();
  await cleanDemo.dropDatabase();
  await cleanDemo.close();

  console.log('\n=== BASELINE SECTION 5.1 REPORT ===');
  console.log(JSON.stringify({ demoDataset: demoBench, bulk1000Dataset: bulkBench }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
