const path = require('path');

const BACKEND_DIR = path.resolve(__dirname, '../backend');

if (require.main === module && !process.env.MONGODB_URI && !process.env.DEMO_MODE) {
  const dotenvPath = require.resolve('dotenv', { paths: [BACKEND_DIR, __dirname] });
  require(dotenvPath).config({ path: path.resolve(__dirname, '../.env.demo') });
}

const config = require(path.join(BACKEND_DIR, 'src/config'));
const { connectDB, disconnectDB } = require(path.join(BACKEND_DIR, 'src/config/database'));
const { assertDemoDatabaseSafe } = require(path.join(BACKEND_DIR, 'src/utils/demoGuard'));
const Hospital = require(path.join(BACKEND_DIR, 'src/models/Hospital'));

async function ageDemoBeds(options = {}) {
  const targetUri = options.mongoUri || process.env.MONGODB_URI || config.mongoUri;
  const dbName = assertDemoDatabaseSafe(targetUri, { allowTestDb: options.allowTestDb !== false });
  const manageConnection = !options.mongoUri;

  if (manageConnection) {
    await connectDB(targetUri);
  }

  try {
    const staleDate = new Date(Date.now() - (options.hoursAgo || 3) * 60 * 60 * 1000);
    const hospitalFilter = options.hospitalId
      ? { _id: options.hospitalId }
      : { isDemo: true, name: /Riverside Care Hospital/i };

    const targetHospitals = await Hospital.find(hospitalFilter).select('_id name').lean();
    if (!targetHospitals.length) {
      throw new Error('[demo:age-beds] Target demo hospital (H1) not found.');
    }

    const hospitalIds = targetHospitals.map((h) => h._id);
    await Hospital.updateMany(
      { _id: { $in: hospitalIds } },
      { $set: { 'beds.lastUpdated': staleDate } }
    );

    // Also update latest BedReport rows per ward once BedReport collection exists (Phase 4)
    const mongoose = require(require.resolve('mongoose', { paths: [BACKEND_DIR, __dirname] }));
    let updatedReports = 0;
    const collections = await mongoose.connection.db
      .listCollections({ name: 'bedreports' })
      .toArray();
    if (collections.length > 0) {
      const BedReport = mongoose.connection.db.collection('bedreports');
      for (const hid of hospitalIds) {
        for (const ward of ['GENERAL', 'ICU']) {
          const latest = await BedReport.find({ hospitalId: hid, ward })
            .sort({ reportedAt: -1, createdAt: -1 })
            .limit(1)
            .toArray();
          if (latest.length > 0) {
            await BedReport.updateOne(
              { _id: latest[0]._id },
              { $set: { reportedAt: staleDate } }
            );
            updatedReports += 1;
          }
        }
      }
    }

    return {
      dbName,
      hospitalIds: hospitalIds.map(String),
      staleDate: staleDate.toISOString(),
      updatedReports
    };
  } finally {
    if (manageConnection) {
      await disconnectDB();
    }
  }
}

if (require.main === module) {
  ageDemoBeds({ allowTestDb: false })
    .then((res) => {
      console.log('[demo:age-beds] Aged H1 bed timestamps:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[demo:age-beds] FAILED:', err.message);
      process.exit(1);
    });
}

module.exports = { ageDemoBeds };
