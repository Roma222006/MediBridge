process.env.DEMO_MODE = 'true';

const mongoose = require('../backend/node_modules/mongoose');
const config = require('../backend/src/config');
const seedDemoData = require('../backend/src/seeds/seedDemoData');
const seedSuperAdminData = require('../backend/src/seeds/seedSuperAdminData');
const { verifySeedIntegrity } = require('../backend/src/seeds/verifySeedIntegrity');
const Hospital = require('../backend/src/models/Hospital');
const Doctor = require('../backend/src/models/Doctor');
const Service = require('../backend/src/models/Service');
const Slot = require('../backend/src/models/Slot');
const Appointment = require('../backend/src/models/Appointment');
const PatientProfile = require('../backend/src/models/PatientProfile');
const SharedResource = require('../backend/src/models/SharedResource');

async function main() {
  console.log('[AtlasRestore] Connecting to configured MongoDB URI...');
  await mongoose.connect(config.mongoUri);

  // Drop stale legacy indexes on Atlas collections that block compound indexes or inserts
  await mongoose.connection.db.collection('hospitals').dropIndex('name_text').catch(() => {});
  await mongoose.connection.db.collection('hospitals').dropIndex('name_text_area_text_city_text').catch(() => {});
  await mongoose.connection.db.collection('appointments').dropIndex('idempotencyKey_1').catch(() => {});

  // Clean up test residue (1 doc from earlier Jest run, 0 real users)
  await Promise.all([
    Hospital.deleteMany({ isDemo: { $ne: true } }),
    Doctor.deleteMany({ isDemo: { $ne: true } }),
    Service.deleteMany({ isDemo: { $ne: true } }),
    Slot.deleteMany({ isDemo: { $ne: true } }),
    Appointment.deleteMany({ isDemo: { $ne: true } }),
    PatientProfile.deleteMany({ isDemo: { $ne: true } }),
    SharedResource.deleteMany({ isDemo: { $ne: true } })
  ]);

  await mongoose.disconnect();

  console.log('[AtlasRestore] Seeding full multi-state synthetic demo directory...');
  await seedDemoData({ reset: false, requireLocalOrExplicitDemoAtlas: false });
  await seedSuperAdminData();

  await mongoose.connect(config.mongoUri);
  await Promise.all([
    Hospital.createIndexes(),
    Doctor.createIndexes(),
    Service.createIndexes(),
    Slot.createIndexes()
  ]);
  const report = await verifySeedIntegrity();
  console.log('[AtlasRestore] Integrity:', JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[AtlasRestore] FAILED:', err);
  process.exit(1);
});
