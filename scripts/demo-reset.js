const path = require('path');

const BACKEND_DIR = path.resolve(__dirname, '../backend');

if (require.main === module && !process.env.MONGODB_URI && !process.env.DEMO_MODE) {
  const dotenvPath = require.resolve('dotenv', { paths: [BACKEND_DIR, __dirname] });
  require(dotenvPath).config({ path: path.resolve(__dirname, '../.env.demo') });
}

const mongoose = require(require.resolve('mongoose', { paths: [BACKEND_DIR, __dirname] }));

const config = require(path.join(BACKEND_DIR, 'src/config'));
const { connectDB, disconnectDB } = require(path.join(BACKEND_DIR, 'src/config/database'));
const { assertDemoDatabaseSafe } = require(path.join(BACKEND_DIR, 'src/utils/demoGuard'));
const { SEED_BATCH, seedDemo } = require('./seed-demo');

const BATCH_MODELS = [
  'Appointment',
  'AuditLog',
  'BedReport',
  'ConsentArtifact',
  'ConsultationNote',
  'CredentialDocument',
  'Doctor',
  'DoctorLeave',
  'DoctorLeaveRequest',
  'FollowUp',
  'HealthRecord',
  'Hospital',
  'IdempotencyRecord',
  'Notification',
  'OutboxEvent',
  'PatientAccessLog',
  'PatientProfile',
  'PlatformIncident',
  'Prescription',
  'Referral',
  'Service',
  'SharedResource',
  'Slot',
  'User'
];

async function resetDemo(options = {}) {
  const mongoUri = options.mongoUri || process.env.MONGODB_URI || config.mongoUri;
  const dbName = assertDemoDatabaseSafe(mongoUri, { allowTestDb: options.allowTestDb !== false });

  const shouldManageConn = mongoose.connection.readyState !== 1;
  if (shouldManageConn) {
    await connectDB(mongoUri);
  }

  console.log(`[DemoReset] Purging seedBatch="${SEED_BATCH}" from "${dbName}"...`);

  const Hospital = require(path.join(BACKEND_DIR, 'src/models/Hospital'));
  const Doctor = require(path.join(BACKEND_DIR, 'src/models/Doctor'));
  const PatientProfile = require(path.join(BACKEND_DIR, 'src/models/PatientProfile'));
  const User = require(path.join(BACKEND_DIR, 'src/models/User'));

  const [demoHospitalIds, demoDoctorIds, demoPatientIds, demoUserIds] = await Promise.all([
    Hospital.find({ seedBatch: SEED_BATCH }).distinct('_id'),
    Doctor.find({ seedBatch: SEED_BATCH }).distinct('_id'),
    PatientProfile.find({ seedBatch: SEED_BATCH }).distinct('_id'),
    User.find({ seedBatch: SEED_BATCH }).distinct('_id')
  ]);

  let deletedTotal = 0;

  // Clean any live transactions created by demo actors during an interactive walkthrough
  if (demoHospitalIds.length || demoDoctorIds.length || demoPatientIds.length || demoUserIds.length) {
    const ownerOrFilters = [];
    if (demoHospitalIds.length) {
      ownerOrFilters.push({ hospitalId: { $in: demoHospitalIds } });
      ownerOrFilters.push({ receivingHospitalId: { $in: demoHospitalIds } });
      ownerOrFilters.push({ referringHospitalId: { $in: demoHospitalIds } });
    }
    if (demoDoctorIds.length) {
      ownerOrFilters.push({ doctorId: { $in: demoDoctorIds } });
      ownerOrFilters.push({ grantedToDoctorId: { $in: demoDoctorIds } });
      ownerOrFilters.push({ referringDoctorId: { $in: demoDoctorIds } });
    }
    if (demoPatientIds.length) {
      ownerOrFilters.push({ patientProfileId: { $in: demoPatientIds } });
      ownerOrFilters.push({ patientId: { $in: demoPatientIds } });
    }
    if (demoUserIds.length) {
      ownerOrFilters.push({ userId: { $in: demoUserIds } });
      ownerOrFilters.push({ ownerUserId: { $in: demoUserIds } });
      ownerOrFilters.push({ actorId: { $in: demoUserIds } });
      ownerOrFilters.push({ uploadedBy: { $in: demoUserIds } });
    }

    const transactionalModels = [
      'Appointment',
      'AuditLog',
      'BedReport',
      'ConsentArtifact',
      'ConsultationNote',
      'CredentialDocument',
      'DoctorLeave',
      'DoctorLeaveRequest',
      'FollowUp',
      'HealthRecord',
      'Notification',
      'PatientAccessLog',
      'Prescription',
      'Referral',
      'Slot'
    ];
    for (const modelName of transactionalModels) {
      const Model = require(path.join(BACKEND_DIR, `src/models/${modelName}`));
      const filter = { $or: [{ seedBatch: SEED_BATCH }, ...ownerOrFilters] };
      const res =
        modelName === 'PatientAccessLog' || modelName === 'AuditLog'
          ? await Model.collection.deleteMany(filter)
          : await Model.deleteMany(filter);
      deletedTotal += res.deletedCount || 0;
    }
  }

  for (const modelName of BATCH_MODELS) {
    const Model = require(path.join(BACKEND_DIR, `src/models/${modelName}`));
    const res =
      modelName === 'PatientAccessLog' || modelName === 'AuditLog'
        ? await Model.collection.deleteMany({ seedBatch: SEED_BATCH })
        : await Model.deleteMany({ seedBatch: SEED_BATCH });
    deletedTotal += res.deletedCount || 0;
  }
  console.log(`[DemoReset] Deleted ${deletedTotal} "${SEED_BATCH}" and linked live-demo documents.`);

  const seedSummary = await seedDemo({ ...options, mongoUri, forceReset: true });

  if (shouldManageConn) {
    await disconnectDB();
  }

  return {
    resetDeleted: deletedTotal,
    ...seedSummary
  };
}

if (require.main === module) {
  resetDemo({ allowTestDb: false })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[DemoReset] Error:', err.message || err);
      process.exit(1);
    });
}

module.exports = {
  resetDemo
};
