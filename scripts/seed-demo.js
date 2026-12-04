const path = require('path');
const crypto = require('crypto');

const BACKEND_DIR = path.resolve(__dirname, '../backend');

if (require.main === module && !process.env.MONGODB_URI && !process.env.DEMO_MODE) {
  const dotenvPath = require.resolve('dotenv', { paths: [BACKEND_DIR, __dirname] });
  require(dotenvPath).config({ path: path.resolve(__dirname, '../.env.demo') });
}

const mongoose = require(require.resolve('mongoose', { paths: [BACKEND_DIR, __dirname] }));

const config = require(path.join(BACKEND_DIR, 'src/config'));
const { connectDB, disconnectDB } = require(path.join(BACKEND_DIR, 'src/config/database'));
const { assertDemoDatabaseSafe } = require(path.join(BACKEND_DIR, 'src/utils/demoGuard'));
const { getTodayIST, addDaysToDateStr, timeToMinutes, minutesToTime, intervalsOverlap } = require(path.join(BACKEND_DIR, 'src/utils/dateTime'));
const { generateHospitalLogoSvgDataUri, generateDoctorAvatarSvgDataUri } = require(path.join(BACKEND_DIR, 'src/utils/svgGenerator'));

const User = require(path.join(BACKEND_DIR, 'src/models/User'));
const Hospital = require(path.join(BACKEND_DIR, 'src/models/Hospital'));
const Doctor = require(path.join(BACKEND_DIR, 'src/models/Doctor'));
const Service = require(path.join(BACKEND_DIR, 'src/models/Service'));
const Slot = require(path.join(BACKEND_DIR, 'src/models/Slot'));
const Appointment = require(path.join(BACKEND_DIR, 'src/models/Appointment'));
const PatientProfile = require(path.join(BACKEND_DIR, 'src/models/PatientProfile'));
const Referral = require(path.join(BACKEND_DIR, 'src/models/Referral'));
const HealthRecord = require(path.join(BACKEND_DIR, 'src/models/HealthRecord'));
const PatientAccessLog = require(path.join(BACKEND_DIR, 'src/models/PatientAccessLog'));
const Notification = require(path.join(BACKEND_DIR, 'src/models/Notification'));
const AuditLog = require(path.join(BACKEND_DIR, 'src/models/AuditLog'));
const OutboxEvent = require(path.join(BACKEND_DIR, 'src/models/OutboxEvent'));
const CredentialDocument = require(path.join(BACKEND_DIR, 'src/models/CredentialDocument'));
const RolePermission = require(path.join(BACKEND_DIR, 'src/models/RolePermission'));
const SystemSetting = require(path.join(BACKEND_DIR, 'src/models/SystemSetting'));

const bookingService = require(path.join(BACKEND_DIR, 'src/services/bookingService'));
const referralService = require(path.join(BACKEND_DIR, 'src/services/referralService'));
const vaultService = require(path.join(BACKEND_DIR, 'src/services/vaultService'));

const SEED_BATCH = 'demo-v1';
const SYNTHETIC_FILE_TEXT = 'Synthetic sample, no medical content';

function buildSyntheticPdfBuffer(label) {
  const safeLabel = String(label || SYNTHETIC_FILE_TEXT).replace(/[()\\]/g, '');
  const contentStream = `BT /F1 12 Tf 40 720 Td (${SYNTHETIC_FILE_TEXT} - ${safeLabel}) Tj ET`;
  const body =
    '%PDF-1.4\n' +
    `% ${SYNTHETIC_FILE_TEXT}\n` +
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n' +
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n' +
    `4 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj\n` +
    'trailer << /Root 1 0 R >>\n%%EOF\n';
  return Buffer.from(body, 'utf8');
}

function computeRelativeISTWindow(offsetHours, durationMinutes = 30) {
  const istMs = Date.now() + offsetHours * 3600 * 1000 + 5.5 * 3600 * 1000;
  const istDate = new Date(istMs);
  const totalMinutes = istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
  // Round up cleanly to 5-minute grid while staying inside the same IST day when possible
  let startMin = Math.ceil(totalMinutes / 5) * 5;
  let dayShift = 0;
  if (startMin + durationMinutes > 1439) {
    dayShift = 1;
    startMin = Math.max(0, startMin - 1440);
  }
  const shiftedDate = new Date(istMs + dayShift * 86400 * 1000);
  const dateStr = shiftedDate.toISOString().split('T')[0];
  return {
    date: dateStr,
    startTime: minutesToTime(startMin),
    endTime: minutesToTime(startMin + durationMinutes)
  };
}

async function tagBatchOnBooking(slotId, appointmentId) {
  await Promise.all([
    Slot.updateOne({ _id: slotId }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    Appointment.updateOne({ _id: appointmentId }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    AuditLog.collection.updateMany(
      { resourceId: { $in: [slotId.toString(), appointmentId.toString()] } },
      { $set: { isDemo: true, seedBatch: SEED_BATCH } }
    ),
    OutboxEvent.updateMany(
      { aggregateId: { $in: [slotId.toString(), appointmentId.toString()] } },
      { $set: { isDemo: true, seedBatch: SEED_BATCH } }
    ),
    Notification.updateMany(
      { relatedEntityId: { $in: [slotId, appointmentId] } },
      { $set: { isDemo: true, seedBatch: SEED_BATCH } }
    )
  ]);
}

async function bookSlotViaService({ slot, patientProfile, userId, consultationMode = null }) {
  await bookingService.holdSlot({
    slotId: slot._id,
    patientProfileId: patientProfile._id,
    userId
  });
  const result = await bookingService.confirmBooking({
    slotId: slot._id,
    patientProfileId: patientProfile._id,
    consultationMode,
    userId
  });
  await tagBatchOnBooking(slot._id, result.appointment._id);
  return result.appointment;
}

async function seedDemo(options = {}) {
  const mongoUri = options.mongoUri || process.env.MONGODB_URI || config.mongoUri;
  const dbName = assertDemoDatabaseSafe(mongoUri, { allowTestDb: options.allowTestDb !== false });

  const shouldManageConn = mongoose.connection.readyState !== 1;
  if (shouldManageConn) {
    await connectDB(mongoUri);
  }

  const existingBatchHospital = await Hospital.findOne({ seedBatch: SEED_BATCH }).lean();
  if (existingBatchHospital && !options.forceReset) {
    console.log(`[DemoSeed] Batch "${SEED_BATCH}" already exists in "${dbName}". Run demo:reset to reset cleanly.`);
    if (shouldManageConn) await disconnectDB();
    return { alreadySeeded: true, seedBatch: SEED_BATCH };
  }

  console.log(`[DemoSeed] Seeding fictional batch "${SEED_BATCH}" into "${dbName}"...`);

  const passwords = {
    superAdmin: process.env.DEMO_SUPERADMIN_PASSWORD || 'DemoSuperPass123!',
    admin: process.env.DEMO_ADMIN_PASSWORD || 'DemoAdminPass123!',
    doctor: process.env.DEMO_DOCTOR_PASSWORD || 'DemoDocPass123!',
    patient: process.env.DEMO_PATIENT_PASSWORD || 'DemoPatPass123!'
  };

  // Upsert baseline role permissions for standalone fresh demo databases
  const defaultRoles = [
    { role: 'patient', name: 'Patient', description: 'Discovers hospitals, books slots, manages own Health Vault consents', permissions: ['discovery:read', 'booking:create', 'booking:manage_own', 'vault:manage_own'] },
    { role: 'doctor', name: 'Doctor', description: 'Manages clinic desk, schedule, referrals, leave and consented vault views', permissions: ['schedule:read_own', 'appointment:transition_own', 'referral:create', 'vault:read_consented'] },
    { role: 'hospital_admin', name: 'Hospital Administrator', description: 'Manages own hospital slots, bed capacity, cover approvals and Stage 1 employment checks', permissions: ['hospital:manage_own', 'slots:manage_own', 'beds:update_own', 'doctor:verify_hospital_stage'] },
    { role: 'super_admin', name: 'Super Administrator', description: 'Platform governance, hospital approvals, Stage 2 registration checks and audits', permissions: ['platform:admin', 'hospital:approve', 'hospital:suspend', 'doctor:verify_platform_stage', 'audit:export'] }
  ];
  for (const r of defaultRoles) {
    await RolePermission.findOneAndUpdate(
      { role: r.role },
      { $setOnInsert: { ...r } },
      { upsert: true, new: true }
    );
  }

  // 1. Hospitals H1..H8 (all strictly fictional, spanning APPROVED/ACTIVE, APPROVED/SUSPENDED, PENDING, UNDER_REVIEW, REJECTED + H3 3h-stale beds)
  const daysAgoDate = (days) => new Date(Date.now() - days * 86400 * 1000);
  const threeHoursAgo = new Date(Date.now() - 180 * 60 * 1000);
  const freshBedTime = new Date(Date.now() - 5 * 60 * 1000);

  const h1 = await Hospital.create({
    seedKey: 'demo_v1_h1_riverside',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Riverside Care Hospital',
    licenseNumber: 'DEMO-LIC-H1-0001',
    type: 'private',
    location: { type: 'Point', coordinates: [76.9558, 11.0168] },
    address: {
      street: '100 West Brook Road',
      area: 'RS Puram',
      city: 'Coimbatore',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641002'
    },
    phone: '+91-422-0001001',
    emergencyPhone: '+91-422-0001099',
    email: 'contact.h1@medibridge.example',
    schemesSupported: ['none', 'plan_b', 'plan_a'],
    departments: ['Cardiology', 'Neurology', 'General Medicine'],
    facilities: ['Emergency Desk', 'Cardiology OPD', 'Neurology OPD'],
    bedCapacity: {
      general: { total: 40, occupied: 18, reserved: 2, available: 20, lastUpdated: freshBedTime },
      icu: { total: 10, occupied: 4, reserved: 0, available: 6, lastUpdated: freshBedTime }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Riverside Care Hospital', 'Coimbatore', '#0f766e'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    approvedAt: daysAgoDate(104)
  });

  const h2 = await Hospital.create({
    seedKey: 'demo_v1_h2_lakeview',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Lakeview Care Hospital',
    licenseNumber: 'DEMO-LIC-H2-0002',
    type: 'private',
    location: { type: 'Point', coordinates: [77.0124, 11.0283] },
    address: {
      street: '220 Lakefront Avenue',
      area: 'Peelamedu',
      city: 'Coimbatore',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641004'
    },
    phone: '+91-422-0002002',
    emergencyPhone: '+91-422-0002099',
    email: 'contact.h2@medibridge.example',
    schemesSupported: ['none', 'private_star'],
    departments: ['Cardiology', 'Neurology', 'General Medicine'],
    facilities: ['Cardiology OPD', 'Telemetry Ward'],
    bedCapacity: {
      general: { total: 30, occupied: 10, reserved: 0, available: 20, lastUpdated: freshBedTime },
      icu: { total: 8, occupied: 2, reserved: 0, available: 6, lastUpdated: freshBedTime }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Lakeview Care Hospital', 'Coimbatore', '#1d4ed8'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    approvedAt: daysAgoDate(97)
  });

  const h3 = await Hospital.create({
    seedKey: 'demo_v1_h3_greenfield',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Greenfield District Hospital',
    licenseNumber: 'DEMO-LIC-H3-0003',
    type: 'district_hq',
    location: { type: 'Point', coordinates: [77.0085, 10.6589] },
    address: {
      street: '14 Market Circle',
      area: 'Pollachi',
      city: 'Pollachi',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '642001'
    },
    phone: '+91-425-0003003',
    emergencyPhone: '+91-425-0003099',
    email: 'contact.h3@medibridge.example',
    schemesSupported: ['none', 'plan_b', 'plan_a'],
    departments: ['General Medicine', 'Cardiology', 'Emergency'],
    facilities: ['Rural Triage Desk', 'Teleconsult Hub'],
    bedCapacity: {
      general: { total: 60, occupied: 32, reserved: 0, available: 28, lastUpdated: threeHoursAgo },
      icu: { total: 6, occupied: 2, reserved: 0, available: 4, lastUpdated: threeHoursAgo }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Greenfield District Hospital', 'Pollachi', '#15803d'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    approvedAt: daysAgoDate(70)
  });

  const h4 = await Hospital.create({
    seedKey: 'demo_v1_h4_valley',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Valley Medical Center',
    licenseNumber: 'DEMO-LIC-H4-0004',
    type: 'private',
    location: { type: 'Point', coordinates: [76.9688, 11.0045] },
    address: {
      street: '45 Race Course Extension',
      area: 'Race Course',
      city: 'Coimbatore',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641018'
    },
    phone: '+91-422-0004004',
    emergencyPhone: '+91-422-0004099',
    email: 'contact.h4@medibridge.example',
    schemesSupported: ['none', 'plan_b', 'private_star'],
    departments: ['Cardiology', 'Orthopedics', 'General Medicine'],
    facilities: ['Diagnostic Lab', 'Surgical Ward'],
    bedCapacity: {
      general: { total: 36, occupied: 16, reserved: 0, available: 20, lastUpdated: freshBedTime },
      icu: { total: 8, occupied: 3, reserved: 0, available: 5, lastUpdated: freshBedTime }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Valley Medical Center', 'Coimbatore', '#7c3aed'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    approvedAt: daysAgoDate(44)
  });

  const h5 = await Hospital.create({
    seedKey: 'demo_v1_h5_hilltop_suspended',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Hilltop Multispecialty Clinic',
    licenseNumber: 'DEMO-LIC-H5-0005',
    type: 'private',
    location: { type: 'Point', coordinates: [77.7172, 11.341] },
    address: {
      street: '88 Perundurai Highway',
      area: 'Thindal',
      city: 'Erode',
      district: 'Erode',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '638012'
    },
    phone: '+91-424-0005005',
    emergencyPhone: '+91-424-0005099',
    email: 'contact.h5@medibridge.example',
    schemesSupported: ['none'],
    departments: ['General Medicine'],
    facilities: ['OPD Consultation'],
    bedCapacity: {
      general: { total: 20, occupied: 5, reserved: 0, available: 15, lastUpdated: freshBedTime },
      icu: { total: 4, occupied: 1, reserved: 0, available: 3, lastUpdated: freshBedTime }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Hilltop Multispecialty Clinic', 'Erode', '#dc2626'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'SUSPENDED',
    suspensionReason: 'Temporary synthetic administrative audit hold',
    approvedAt: daysAgoDate(16)
  });

  const h6 = await Hospital.create({
    seedKey: 'demo_v1_h6_harborview_pending',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Harborview Care Hospital',
    licenseNumber: 'DEMO-LIC-H6-0006',
    type: 'tertiary',
    location: { type: 'Point', coordinates: [76.2673, 9.9312] },
    address: {
      street: '12 Marine Drive Lane',
      area: 'Ernakulam',
      city: 'Kochi',
      district: 'Ernakulam',
      state: 'Kerala',
      country: 'India',
      pincode: '682031'
    },
    phone: '+91-484-0006006',
    emergencyPhone: '+91-484-0006099',
    email: 'contact.h6@medibridge.example',
    schemesSupported: ['none', 'plan_a'],
    departments: ['General Medicine', 'Pediatrics'],
    facilities: ['Charity OPD'],
    bedCapacity: {
      general: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null },
      icu: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Harborview Care Hospital', 'Kochi', '#d97706'),
    emergencyAvailable: false,
    isVerified: false,
    approvalStatus: 'PENDING',
    accountStatus: 'ACTIVE'
  });

  const h7 = await Hospital.create({
    seedKey: 'demo_v1_h7_breeze_review',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Breeze Coastal Clinic',
    licenseNumber: 'DEMO-LIC-H7-0007',
    type: 'private',
    location: { type: 'Point', coordinates: [77.3411, 11.1085] },
    address: {
      street: '77 Textile Park Road',
      area: 'Avinashi Road',
      city: 'Tiruppur',
      district: 'Tiruppur',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641602'
    },
    phone: '+91-421-0007007',
    emergencyPhone: '+91-421-0007099',
    email: 'contact.h7@medibridge.example',
    schemesSupported: ['none'],
    departments: ['General Medicine'],
    facilities: ['Primary Care Desk'],
    bedCapacity: {
      general: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null },
      icu: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Breeze Coastal Clinic', 'Tiruppur', '#0284c7'),
    emergencyAvailable: false,
    isVerified: false,
    approvalStatus: 'UNDER_REVIEW',
    accountStatus: 'ACTIVE'
  });

  const h8 = await Hospital.create({
    seedKey: 'demo_v1_h8_deccan_rejected',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Deccan Heritage Trust Hospital',
    licenseNumber: 'DEMO-LIC-H8-0008',
    type: 'phc',
    location: { type: 'Point', coordinates: [78.146, 11.6643] },
    address: {
      street: '5 Steel Plant Road',
      area: 'Fairlands',
      city: 'Salem',
      district: 'Salem',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '636016'
    },
    phone: '+91-427-0008008',
    emergencyPhone: '+91-427-0008099',
    email: 'contact.h8@medibridge.example',
    schemesSupported: ['none'],
    departments: ['General Medicine'],
    facilities: ['OPD Consultation'],
    bedCapacity: {
      general: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null },
      icu: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: null }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Deccan Heritage Trust Hospital', 'Salem', '#64748b'),
    emergencyAvailable: false,
    isVerified: false,
    approvalStatus: 'REJECTED',
    rejectionReason: 'Incomplete medical facility license submission (Synthetic Demo)',
    accountStatus: 'ACTIVE'
  });

  await Promise.all([
    Hospital.collection.updateOne({ _id: h1._id }, { $set: { createdAt: daysAgoDate(105), approvedAt: daysAgoDate(104) } }),
    Hospital.collection.updateOne({ _id: h2._id }, { $set: { createdAt: daysAgoDate(98), approvedAt: daysAgoDate(97) } }),
    Hospital.collection.updateOne({ _id: h3._id }, { $set: { createdAt: daysAgoDate(72), approvedAt: daysAgoDate(70) } }),
    Hospital.collection.updateOne({ _id: h4._id }, { $set: { createdAt: daysAgoDate(45), approvedAt: daysAgoDate(44) } }),
    Hospital.collection.updateOne({ _id: h5._id }, { $set: { createdAt: daysAgoDate(18), approvedAt: daysAgoDate(16) } }),
    Hospital.collection.updateOne({ _id: h6._id }, { $set: { createdAt: daysAgoDate(6) } }),
    Hospital.collection.updateOne({ _id: h7._id }, { $set: { createdAt: daysAgoDate(3) } }),
    Hospital.collection.updateOne({ _id: h8._id }, { $set: { createdAt: daysAgoDate(60) } })
  ]);

  // 2. Super Admin + Hospital Admins
  const superAdmin = await User.create({
    seedKey: 'demo_v1_user_superadmin',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'superadmin.demo@medibridge.example',
    phone: '+91-9000000001',
    password: passwords.superAdmin,
    role: 'super_admin',
    hospitalId: null,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  const adminH1 = await User.create({
    seedKey: 'demo_v1_user_admin_h1',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'admin.h1@medibridge.example',
    phone: '+91-9000000101',
    password: passwords.admin,
    role: 'hospital_admin',
    hospitalId: h1._id,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  const adminH2 = await User.create({
    seedKey: 'demo_v1_user_admin_h2',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'admin.h2@medibridge.example',
    phone: '+91-9000000201',
    password: passwords.admin,
    role: 'hospital_admin',
    hospitalId: h2._id,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  const adminH3 = await User.create({
    seedKey: 'demo_v1_user_admin_h3',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'admin.h3@medibridge.example',
    phone: '+91-9000000301',
    password: passwords.admin,
    role: 'hospital_admin',
    hospitalId: h3._id,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  const adminH4 = await User.create({
    seedKey: 'demo_v1_user_admin_h4',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'admin.h4@medibridge.example',
    phone: '+91-9000000401',
    password: passwords.admin,
    role: 'hospital_admin',
    hospitalId: h4._id,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  await Promise.all([
    User.collection.updateOne({ _id: superAdmin._id }, { $set: { createdAt: daysAgoDate(115) } }),
    User.collection.updateOne({ _id: adminH1._id }, { $set: { createdAt: daysAgoDate(105) } }),
    User.collection.updateOne({ _id: adminH2._id }, { $set: { createdAt: daysAgoDate(98) } }),
    User.collection.updateOne({ _id: adminH3._id }, { $set: { createdAt: daysAgoDate(72) } }),
    User.collection.updateOne({ _id: adminH4._id }, { $set: { createdAt: daysAgoDate(45) } })
  ]);

  // 3. Consultation Services
  const svcH1Cardio = await Service.create({
    seedKey: 'demo_v1_svc_h1_cardio',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Cardiology OPD Consultation',
    code: 'DEMO-CARDIO-H1',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 600,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  await Service.create({
    seedKey: 'demo_v1_svc_h1_neuro',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Neurology OPD Consultation',
    code: 'DEMO-NEURO-H1',
    category: 'consultation',
    specialty: 'Neurology',
    price: 650,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH2Cardio = await Service.create({
    seedKey: 'demo_v1_svc_h2_cardio',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h2._id,
    name: 'Cardiology OPD Consultation',
    code: 'DEMO-CARDIO-H2',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 700,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH3GenMed = await Service.create({
    seedKey: 'demo_v1_svc_h3_genmed',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h3._id,
    name: 'Rural Triage Consultation',
    code: 'DEMO-GENMED-H3',
    category: 'consultation',
    specialty: 'General Medicine',
    price: 150,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH4Cardio = await Service.create({
    seedKey: 'demo_v1_svc_h4_cardio',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h4._id,
    name: 'Cardiology Consultation',
    code: 'DEMO-CARDIO-H4',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 550,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  // 4. Doctors (12 fictional clinicians with DEMO-REG-0001..0012 across verification stages & cohorts)
  const fullDayWindowConfig = {
    slotDurationMinutes: 30,
    maxDailyCapacity: 24,
    sessions: {
      morning: { enabled: true, start: '00:00', end: '12:00' },
      afternoon: { enabled: true, start: '12:00', end: '18:00' },
      evening: { enabled: true, start: '18:00', end: '23:59' }
    },
    breaks: [],
    unavailableDates: []
  };

  async function createDoctorAccount({
    seedKey,
    email,
    phone,
    hospitalId,
    name,
    specialty,
    department,
    qualifications,
    regNumber,
    opdRoom,
    verificationStatus,
    reviewStage,
    employmentConfirmedBy,
    registrationCheckedAt = null,
    registrationCheckedBy = null,
    consultationFee,
    createdDaysAgo = 5
  }) {
    const user = await User.create({
      seedKey: `${seedKey}_user`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      email,
      phone,
      password: passwords.doctor,
      role: 'doctor',
      hospitalId,
      accountStatus: 'ACTIVE',
      isActive: true,
      isEmailVerified: true
    });

    const doctor = await Doctor.create({
      seedKey,
      seedBatch: SEED_BATCH,
      isDemo: true,
      userId: user._id,
      hospitalId,
      name,
      specialty,
      department,
      qualifications,
      regNumber,
      opdRoom,
      councilName: 'Demo State Medical Registry (Synthetic)',
      councilState: 'Tamil Nadu',
      designation: 'Consultant',
      languagesSpoken: ['English', 'Tamil'],
      consultModes: { inPerson: true, teleconsult: true },
      verificationStatus,
      reviewStage,
      employmentConfirmedAt: employmentConfirmedBy ? daysAgoDate(createdDaysAgo) : null,
      employmentConfirmedBy: employmentConfirmedBy || null,
      registrationCheckedAt: registrationCheckedAt || null,
      registrationCheckedBy: registrationCheckedBy || null,
      experienceYears: 8,
      consultationFee,
      availableDays: [0, 1, 2, 3, 4, 5, 6],
      scheduleConfig: fullDayWindowConfig,
      teleconsultAvailable: true,
      inPersonAvailable: true,
      avatarSvg: generateDoctorAvatarSvgDataUri(name, specialty),
      isActive: true,
      isOnDuty: true
    });

    const createdAt = daysAgoDate(createdDaysAgo);
    await Promise.all([
      User.collection.updateOne({ _id: user._id }, { $set: { createdAt } }),
      Doctor.collection.updateOne(
        { _id: doctor._id },
        { $set: { createdAt, ...(registrationCheckedAt ? { registrationCheckedAt } : {}) } }
      )
    ]);

    return { user, doctor };
  }

  const drMeera = await createDoctorAccount({
    seedKey: 'demo_v1_doc_meera',
    email: 'dr.meera@medibridge.example',
    phone: '+91-9000001001',
    hospitalId: h1._id,
    name: 'Dr. Meera Raman',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD, DM (Cardiology)',
    regNumber: 'DEMO-REG-0001',
    opdRoom: 'OPD-101',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'NONE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 600
  });

  const drKarthik = await createDoctorAccount({
    seedKey: 'demo_v1_doc_karthik',
    email: 'dr.karthik@medibridge.example',
    phone: '+91-9000001002',
    hospitalId: h1._id,
    name: 'Dr. Karthik Subramanian',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0002',
    opdRoom: 'OPD-102',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'NONE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 600
  });

  const drLavanya = await createDoctorAccount({
    seedKey: 'demo_v1_doc_lavanya',
    email: 'dr.lavanya@medibridge.example',
    phone: '+91-9000001003',
    hospitalId: h1._id,
    name: 'Dr. Lavanya Iyer',
    specialty: 'Neurology',
    department: 'Neurology',
    qualifications: 'MBBS, MD, DM (Neurology)',
    regNumber: 'DEMO-REG-0003',
    opdRoom: 'OPD-201',
    verificationStatus: 'UNDER_REVIEW',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 650
  });

  // Seed one synthetic registration certificate for Dr. Lavanya's Stage 2 Super-Admin queue inspection
  const lavanyaCertBuf = buildSyntheticPdfBuffer('Dr. Lavanya Iyer Registration Sample');
  await CredentialDocument.create({
    seedKey: 'demo_v1_cred_lavanya',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    doctorId: drLavanya.doctor._id,
    type: 'registration_certificate',
    fileName: 'demo-registration-lavanya.pdf',
    fileSize: lavanyaCertBuf.length,
    mimeType: 'application/pdf',
    storageKey: `demo-${crypto.randomUUID()}.pdf`,
    sha256: crypto.createHash('sha256').update(lavanyaCertBuf).digest('hex'),
    version: 1,
    isCurrent: true,
    uploadedBy: drLavanya.user._id,
    fileDataBase64: lavanyaCertBuf.toString('base64')
  });

  const drArun = await createDoctorAccount({
    seedKey: 'demo_v1_doc_arun',
    email: 'dr.arun@medibridge.example',
    phone: '+91-9000002001',
    hospitalId: h2._id,
    name: 'Dr. Arun Pillai',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0004',
    opdRoom: 'H2-OPD-1',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'NONE',
    employmentConfirmedBy: adminH2._id,
    consultationFee: 700
  });

  const drSenthil = await createDoctorAccount({
    seedKey: 'demo_v1_doc_senthil',
    email: 'dr.senthil@medibridge.example',
    phone: '+91-9000003001',
    hospitalId: h3._id,
    name: 'Dr. Senthil Nathan',
    specialty: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD (General Medicine)',
    regNumber: 'DEMO-REG-0005',
    opdRoom: 'RURAL-1',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'NONE',
    employmentConfirmedBy: adminH3._id,
    consultationFee: 150,
    createdDaysAgo: 70
  });

  const drVikram = await createDoctorAccount({
    seedKey: 'demo_v1_doc_vikram',
    email: 'dr.vikram@medibridge.example',
    phone: '+91-9000004001',
    hospitalId: h4._id,
    name: 'Dr. Vikramaditya Rao',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD, DM (Cardiology)',
    regNumber: 'DEMO-REG-0006',
    opdRoom: 'H4-OPD-1',
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED',
    employmentConfirmedBy: adminH4._id,
    registrationCheckedAt: daysAgoDate(100),
    registrationCheckedBy: superAdmin._id,
    consultationFee: 550,
    createdDaysAgo: 102
  });

  const drNithya = await createDoctorAccount({
    seedKey: 'demo_v1_doc_nithya',
    email: 'dr.nithya@medibridge.example',
    phone: '+91-9000001004',
    hospitalId: h1._id,
    name: 'Dr. Nithya Prakash',
    specialty: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD (General Medicine)',
    regNumber: 'DEMO-REG-0007',
    opdRoom: 'OPD-105',
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED',
    employmentConfirmedBy: adminH1._id,
    registrationCheckedAt: daysAgoDate(50),
    registrationCheckedBy: superAdmin._id,
    consultationFee: 450,
    createdDaysAgo: 52
  });

  const drHari = await createDoctorAccount({
    seedKey: 'demo_v1_doc_hari',
    email: 'dr.hari@medibridge.example',
    phone: '+91-9000002002',
    hospitalId: h2._id,
    name: 'Dr. Harishankar Iyer',
    specialty: 'Neurology',
    department: 'Neurology',
    qualifications: 'MBBS, MD, DM (Neurology)',
    regNumber: 'DEMO-REG-0008',
    opdRoom: 'H2-OPD-2',
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED',
    employmentConfirmedBy: adminH2._id,
    registrationCheckedAt: daysAgoDate(10),
    registrationCheckedBy: superAdmin._id,
    consultationFee: 700,
    createdDaysAgo: 11
  });

  const drPriya = await createDoctorAccount({
    seedKey: 'demo_v1_doc_priya',
    email: 'dr.priya@medibridge.example',
    phone: '+91-9000003002',
    hospitalId: h3._id,
    name: 'Dr. Priya Madhavan',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0009',
    opdRoom: 'RURAL-2',
    verificationStatus: 'UNDER_REVIEW',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH3._id,
    consultationFee: 300,
    createdDaysAgo: 15
  });
  const priyaCertBuf = buildSyntheticPdfBuffer('Dr. Priya Madhavan Registration Sample');
  await CredentialDocument.create({
    seedKey: 'demo_v1_cred_priya',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h3._id,
    doctorId: drPriya.doctor._id,
    type: 'registration_certificate',
    fileName: 'demo-registration-priya.pdf',
    fileSize: priyaCertBuf.length,
    mimeType: 'application/pdf',
    storageKey: `demo-${crypto.randomUUID()}.pdf`,
    sha256: crypto.createHash('sha256').update(priyaCertBuf).digest('hex'),
    version: 1,
    isCurrent: true,
    uploadedBy: drPriya.user._id,
    fileDataBase64: priyaCertBuf.toString('base64')
  });

  const drRohan = await createDoctorAccount({
    seedKey: 'demo_v1_doc_rohan',
    email: 'dr.rohan@medibridge.example',
    phone: '+91-9000004002',
    hospitalId: h4._id,
    name: 'Dr. Rohan Deshmukh',
    specialty: 'Orthopedics',
    department: 'Orthopedics',
    qualifications: 'MBBS, MS (Orthopedics)',
    regNumber: 'DEMO-REG-0010',
    opdRoom: 'H4-OPD-2',
    verificationStatus: 'UNDER_REVIEW',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH4._id,
    consultationFee: 600,
    createdDaysAgo: 9
  });
  const rohanCertBuf = buildSyntheticPdfBuffer('Dr. Rohan Deshmukh Registration Sample');
  await CredentialDocument.create({
    seedKey: 'demo_v1_cred_rohan',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h4._id,
    doctorId: drRohan.doctor._id,
    type: 'registration_certificate',
    fileName: 'demo-registration-rohan.pdf',
    fileSize: rohanCertBuf.length,
    mimeType: 'application/pdf',
    storageKey: `demo-${crypto.randomUUID()}.pdf`,
    sha256: crypto.createHash('sha256').update(rohanCertBuf).digest('hex'),
    version: 1,
    isCurrent: true,
    uploadedBy: drRohan.user._id,
    fileDataBase64: rohanCertBuf.toString('base64')
  });

  const drShalini = await createDoctorAccount({
    seedKey: 'demo_v1_doc_shalini',
    email: 'dr.shalini@medibridge.example',
    phone: '+91-9000004003',
    hospitalId: h4._id,
    name: 'Dr. Shalini Nair',
    specialty: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD',
    regNumber: 'DEMO-REG-0011',
    opdRoom: 'H4-OPD-3',
    verificationStatus: 'SUBMITTED',
    reviewStage: 'HOSPITAL_STAGE',
    employmentConfirmedBy: null,
    consultationFee: 450,
    createdDaysAgo: 4
  });

  const drManojDoc = await createDoctorAccount({
    seedKey: 'demo_v1_doc_manoj',
    email: 'dr.manoj@medibridge.example',
    phone: '+91-9000002003',
    hospitalId: h2._id,
    name: 'Dr. Manoj Verma',
    specialty: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD',
    regNumber: 'DEMO-REG-0012',
    opdRoom: 'H2-OPD-3',
    verificationStatus: 'SUBMITTED',
    reviewStage: 'HOSPITAL_STAGE',
    employmentConfirmedBy: null,
    consultationFee: 500,
    createdDaysAgo: 2
  });

  // Backdate Meera/Karthik/Lavanya/Arun createdAt cohorts so 30d/90d/all doctor creation trends stay accurate
  await Promise.all([
    User.collection.updateOne({ _id: drMeera.user._id }, { $set: { createdAt: daysAgoDate(104) } }),
    Doctor.collection.updateOne({ _id: drMeera.doctor._id }, { $set: { createdAt: daysAgoDate(104) } }),
    User.collection.updateOne({ _id: drKarthik.user._id }, { $set: { createdAt: daysAgoDate(103) } }),
    Doctor.collection.updateOne({ _id: drKarthik.doctor._id }, { $set: { createdAt: daysAgoDate(103) } }),
    User.collection.updateOne({ _id: drArun.user._id }, { $set: { createdAt: daysAgoDate(97) } }),
    Doctor.collection.updateOne({ _id: drArun.doctor._id }, { $set: { createdAt: daysAgoDate(97) } }),
    User.collection.updateOne({ _id: drLavanya.user._id }, { $set: { createdAt: daysAgoDate(12) } }),
    Doctor.collection.updateOne({ _id: drLavanya.doctor._id }, { $set: { createdAt: daysAgoDate(12) } })
  ]);

  // 5. 9 Patient Users (patA..patE, patH2, patF, patG, patSuspended -> 26 total Users across all 4 roles)
  async function createPatientAccount({
    seedKey,
    email,
    phone,
    fullName,
    dob,
    gender,
    bloodGroup = 'O+',
    createdDaysAgo = 5,
    accountStatus = 'ACTIVE',
    suspensionReason = null
  }) {
    const isActive = accountStatus === 'ACTIVE';
    const user = await User.create({
      seedKey: `${seedKey}_user`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      email,
      phone,
      password: passwords.patient,
      role: 'patient',
      accountStatus,
      suspensionReason,
      isActive,
      isEmailVerified: true
    });
    const profile = await PatientProfile.create({
      seedKey: `${seedKey}_profile`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      userId: user._id,
      fullName,
      dateOfBirth: new Date(dob),
      gender,
      bloodGroup,
      phone,
      relationship: 'self',
      isDefault: true
    });
    await User.collection.updateOne({ _id: user._id }, { $set: { createdAt: daysAgoDate(createdDaysAgo) } });
    return { user, profile };
  }

  const patA = await createPatientAccount({
    seedKey: 'demo_v1_pat_a',
    email: 'patient.a@medibridge.example',
    phone: '+91-9000005001',
    fullName: 'Ananya Krishnan',
    dob: '1994-05-12T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'B+',
    createdDaysAgo: 100
  });
  const patAFamily = await PatientProfile.create({
    seedKey: 'demo_v1_pat_a_family',
    seedBatch: SEED_BATCH,
    isDemo: true,
    userId: patA.user._id,
    fullName: 'Raghav Krishnan',
    dateOfBirth: new Date('2016-08-20T00:00:00.000Z'),
    gender: 'male',
    bloodGroup: 'B+',
    phone: '+91-9000005001',
    relationship: 'child',
    isDefault: false
  });

  const patB = await createPatientAccount({
    seedKey: 'demo_v1_pat_b',
    email: 'patient.b@medibridge.example',
    phone: '+91-9000005002',
    fullName: 'Vikram Nair',
    dob: '1989-11-04T00:00:00.000Z',
    gender: 'male',
    bloodGroup: 'O+'
  });

  const patC = await createPatientAccount({
    seedKey: 'demo_v1_pat_c',
    email: 'patient.c@medibridge.example',
    phone: '+91-9000005003',
    fullName: 'Deepa Sundar',
    dob: '1991-02-19T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'A+'
  });

  const patD = await createPatientAccount({
    seedKey: 'demo_v1_pat_d',
    email: 'patient.d@medibridge.example',
    phone: '+91-9000005004',
    fullName: 'Suresh Babu',
    dob: '1980-07-15T00:00:00.000Z',
    gender: 'male',
    bloodGroup: 'AB+'
  });

  const patE = await createPatientAccount({
    seedKey: 'demo_v1_pat_e',
    email: 'patient.e@medibridge.example',
    phone: '+91-9000005005',
    fullName: 'Kavitha Selvam',
    dob: '1985-03-22T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'A-'
  });

  const patH2 = await createPatientAccount({
    seedKey: 'demo_v1_pat_h2',
    email: 'patient.h2@medibridge.example',
    phone: '+91-9000005006',
    fullName: 'Manoj Menon',
    dob: '1978-09-10T00:00:00.000Z',
    gender: 'male',
    bloodGroup: 'O-',
    createdDaysAgo: 19
  });

  const patF = await createPatientAccount({
    seedKey: 'demo_v1_pat_f',
    email: 'patient.f@medibridge.example',
    phone: '+91-9000005007',
    fullName: 'Lakshmi Narayanan',
    dob: '1986-04-17T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'B+',
    createdDaysAgo: 8
  });

  const patG = await createPatientAccount({
    seedKey: 'demo_v1_pat_g',
    email: 'patient.g@medibridge.example',
    phone: '+91-9000005008',
    fullName: 'Prakash Rajendran',
    dob: '1975-12-03T00:00:00.000Z',
    gender: 'male',
    bloodGroup: 'AB-',
    createdDaysAgo: 5
  });

  const patSuspended = await createPatientAccount({
    seedKey: 'demo_v1_pat_suspended',
    email: 'patient.suspended@medibridge.example',
    phone: '+91-9000005009',
    fullName: 'Sathya Balaji',
    dob: '1992-01-25T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'O+',
    createdDaysAgo: 4,
    accountStatus: 'SUSPENDED',
    suspensionReason: 'Duplicate synthetic demo account'
  });

  await Promise.all([
    User.collection.updateOne({ _id: patB.user._id }, { $set: { createdAt: daysAgoDate(96) } }),
    User.collection.updateOne({ _id: patC.user._id }, { $set: { createdAt: daysAgoDate(68) } }),
    User.collection.updateOne({ _id: patD.user._id }, { $set: { createdAt: daysAgoDate(42) } }),
    User.collection.updateOne({ _id: patE.user._id }, { $set: { createdAt: daysAgoDate(22) } })
  ]);

  // 6. Moment: Today's queue (3 appointments at now+1h, now+3h [teleconsult], now+5h) — clinical notes empty
  const q1Win = computeRelativeISTWindow(1, 30);
  const q2Win = computeRelativeISTWindow(3, 30);
  const q3Win = computeRelativeISTWindow(5, 30);
  const queueWindows = [
    { win: q1Win, mode: 'in_person', type: 'consultation_in_person', pat: patD },
    { win: q2Win, mode: 'teleconsult', type: 'consultation_tele', pat: patA },
    { win: q3Win, mode: 'in_person', type: 'consultation_in_person', pat: patE }
  ];

  const bookedTodayWindowsByDate = new Map();
  for (let i = 0; i < queueWindows.length; i++) {
    const item = queueWindows[i];
    const slot = await Slot.create({
      seedKey: `demo_v1_slot_meera_q${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drMeera.doctor._id,
      serviceId: svcH1Cardio._id,
      date: item.win.date,
      startTime: item.win.startTime,
      endTime: item.win.endTime,
      type: item.type,
      status: 'AVAILABLE'
    });
    await bookSlotViaService({
      slot,
      patientProfile: item.pat.profile,
      userId: item.pat.user._id,
      consultationMode: item.mode
    });
    if (!bookedTodayWindowsByDate.has(item.win.date)) bookedTodayWindowsByDate.set(item.win.date, []);
    bookedTodayWindowsByDate.get(item.win.date).push(item.win);
  }

  // 7. Moment: Last slot (Dr. Meera has tomorrow 10:00 as ONLY open slot; all other tomorrow slots reserved via bookingService)
  const tomorrow = getTodayIST(1);
  const tomorrowSlotSpecs = [
    { startTime: '09:00', endTime: '09:30', pat: { user: patD.user, profile: patD.profile } },
    { startTime: '09:30', endTime: '10:00', pat: { user: patE.user, profile: patE.profile } },
    { startTime: '10:00', endTime: '10:30', leaveAvailable: true },
    { startTime: '10:30', endTime: '11:00', pat: { user: patA.user, profile: patAFamily } },
    { startTime: '11:00', endTime: '11:30', pat: { user: patC.user, profile: patC.profile } },
    { startTime: '11:30', endTime: '12:00', pat: { user: patH2.user, profile: patH2.profile } }
  ];

  const tomorrowBookedFromQueue = bookedTodayWindowsByDate.get(tomorrow) || [];
  let lastSlotTomorrow = null;
  for (const spec of tomorrowSlotSpecs) {
    // Avoid overlapping a late-night now+3h/5h slot that wrapped onto tomorrow (unless it's 10:00, which we keep open)
    const overlapsQueue = tomorrowBookedFromQueue.some((w) =>
      intervalsOverlap(w.startTime, w.endTime, spec.startTime, spec.endTime)
    );
    if (overlapsQueue && !spec.leaveAvailable) continue;

    const slot = await Slot.create({
      seedKey: `demo_v1_slot_meera_tmrw_${spec.startTime.replace(':', '')}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drMeera.doctor._id,
      serviceId: svcH1Cardio._id,
      date: tomorrow,
      startTime: spec.startTime,
      endTime: spec.endTime,
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });
    if (spec.leaveAvailable) {
      lastSlotTomorrow = slot;
    } else {
      await bookSlotViaService({
        slot,
        patientProfile: spec.pat.profile,
        userId: spec.pat.user._id
      });
    }
  }

  // 8. Moment: Cover request on day+2 (Dr. Meera has 3 confirmed patients; Dr. Karthik has >= 3 free slots)
  const dayPlus2 = getTodayIST(2);
  const coverPatients = [
    { user: patA.user, profile: patA.profile },
    { user: patB.user, profile: patB.profile },
    { user: patC.user, profile: patC.profile }
  ];
  const day2Times = [
    ['09:00', '09:30'],
    ['09:30', '10:00'],
    ['10:00', '10:30']
  ];
  for (let i = 0; i < day2Times.length; i++) {
    const [startTime, endTime] = day2Times[i];
    const slot = await Slot.create({
      seedKey: `demo_v1_slot_meera_d2_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drMeera.doctor._id,
      serviceId: svcH1Cardio._id,
      date: dayPlus2,
      startTime,
      endTime,
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });
    await bookSlotViaService({
      slot,
      patientProfile: coverPatients[i].profile,
      userId: coverPatients[i].user._id
    });
  }

  const karthikTimes = [
    ['09:00', '09:30'],
    ['09:30', '10:00'],
    ['10:00', '10:30'],
    ['10:30', '11:00'],
    ['11:00', '11:30']
  ];
  for (let i = 0; i < karthikTimes.length; i++) {
    await Slot.create({
      seedKey: `demo_v1_slot_karthik_d2_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drKarthik.doctor._id,
      serviceId: svcH1Cardio._id,
      date: dayPlus2,
      startTime: karthikTimes[i][0],
      endTime: karthikTimes[i][1],
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });
  }

  // 9. Moment: Patient C Vault (2 synthetic files, 0 consents at start)
  for (const idx of [1, 2]) {
    const rec = await vaultService.uploadRecord({
      patientProfileId: patC.profile._id,
      title: `Synthetic Vault Record ${idx}`,
      category: idx === 1 ? 'lab_report' : 'radiology_scan',
      file: {
        buffer: buildSyntheticPdfBuffer(`Patient C Sample File ${idx}`),
        originalname: `synthetic-sample-${idx}.pdf`,
        mimetype: 'application/pdf'
      },
      userId: patC.user._id,
      ipAddress: '127.0.0.1'
    });
    await HealthRecord.updateOne(
      { _id: rec._id },
      { $set: { isDemo: true, seedBatch: SEED_BATCH } }
    );
    await PatientAccessLog.collection.updateMany(
      { healthRecordId: rec._id },
      { $set: { isDemo: true, seedBatch: SEED_BATCH } }
    );
  }

  // 10. Moment: Incoming Referral to Dr. Meera's specialty at H1 in state SENT, from H3 rural doctor
  const h1Referral = await referralService.createReferral({
    patientProfileId: patA.profile._id,
    referringHospitalId: h3._id,
    referringDoctorId: drSenthil.doctor._id,
    receivingHospitalId: h1._id,
    targetSpecialty: 'Cardiology',
    clinicalSummary: `${SYNTHETIC_FILE_TEXT} — Cardiology follow-up evaluation from Pollachi district desk.`,
    priority: 'URGENT',
    dedupeKey: `${SEED_BATCH}_ref_h3_to_h1_${Date.now()}`,
    userId: drSenthil.user._id
  });
  await Promise.all([
    Referral.updateOne({ _id: h1Referral._id }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    AuditLog.collection.updateMany({ resourceId: h1Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    OutboxEvent.updateMany({ aggregateId: h1Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    Notification.updateMany({ relatedEntityId: h1Referral._id }, { $set: { isDemo: true, seedBatch: SEED_BATCH } })
  ]);

  // 11. Moment: Isolation objects belonging exclusively to Hospital H2 (Dr. Arun Pillai & Patient H2)
  const h2Slot = await Slot.create({
    seedKey: 'demo_v1_slot_h2_isolation',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h2._id,
    doctorId: drArun.doctor._id,
    serviceId: svcH2Cardio._id,
    date: tomorrow,
    startTime: '14:00',
    endTime: '14:30',
    type: 'consultation_in_person',
    status: 'AVAILABLE'
  });
  const h2Appointment = await bookSlotViaService({
    slot: h2Slot,
    patientProfile: patH2.profile,
    userId: patH2.user._id
  });

  const h2Referral = await referralService.createReferral({
    patientProfileId: patH2.profile._id,
    referringHospitalId: h3._id,
    referringDoctorId: drSenthil.doctor._id,
    receivingHospitalId: h2._id,
    targetSpecialty: 'Cardiology',
    clinicalSummary: `${SYNTHETIC_FILE_TEXT} — Foreign H2 hospital isolation test record.`,
    priority: 'ROUTINE',
    dedupeKey: `${SEED_BATCH}_ref_h3_to_h2_${Date.now()}`,
    userId: drSenthil.user._id
  });
  await Promise.all([
    Referral.updateOne({ _id: h2Referral._id }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    AuditLog.collection.updateMany({ resourceId: h2Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    OutboxEvent.updateMany({ aggregateId: h2Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    Notification.updateMany({ relatedEntityId: h2Referral._id }, { $set: { isDemo: true, seedBatch: SEED_BATCH } })
  ]);

  // 12. Historical Past Appointments (56 across -100d, -50d, -10d cohorts -> 30d/90d/all report divergence)
  const todayStr = getTodayIST(0);
  const pastCohorts = [
    { daysAgo: 100, completed: 14, cancelled: 4 },
    { daysAgo: 50, completed: 15, cancelled: 3 },
    { daysAgo: 10, completed: 18, cancelled: 2 }
  ];
  const histDoctorsAndServices = [
    { hospitalId: h4._id, doctorId: drVikram.doctor._id, serviceId: svcH4Cardio._id, fee: 550 },
    { hospitalId: h3._id, doctorId: drSenthil.doctor._id, serviceId: svcH3GenMed._id, fee: 150 },
    { hospitalId: h2._id, doctorId: drHari.doctor._id, serviceId: svcH2Cardio._id, fee: 700 }
  ];
  const histProfiles = [patD.profile, patE.profile, patF.profile, patG.profile];
  let histSeq = 1;
  for (const cohort of pastCohorts) {
    const cohortDateStr = addDaysToDateStr(todayStr, -cohort.daysAgo);
    const cohortCreatedAt = daysAgoDate(cohort.daysAgo);
    const totalInCohort = cohort.completed + cohort.cancelled;
    for (let i = 0; i < totalInCohort; i++) {
      const isCancelled = i >= cohort.completed;
      const status = isCancelled ? 'CANCELLED' : 'COMPLETED';
      const isTele = i % 3 === 2;
      const type = isTele ? 'consultation_tele' : 'consultation_in_person';
      const target = histDoctorsAndServices[i % histDoctorsAndServices.length];
      const patProf = histProfiles[i % histProfiles.length];
      const slotHour = 8 + Math.floor(i / 2);
      const slotMin = (i % 2) * 30;
      const startTime = `${String(slotHour).padStart(2, '0')}:${String(slotMin).padStart(2, '0')}`;
      const endTotalMin = slotHour * 60 + slotMin + 25;
      const endTime = `${String(Math.floor(endTotalMin / 60)).padStart(2, '0')}:${String(endTotalMin % 60).padStart(2, '0')}`;

      const slot = await Slot.create({
        seedKey: `demo_v1_hist_slot_${histSeq}`,
        seedBatch: SEED_BATCH,
        isDemo: true,
        hospitalId: target.hospitalId,
        serviceId: target.serviceId,
        doctorId: target.doctorId,
        date: cohortDateStr,
        startTime,
        endTime,
        type,
        status: isCancelled ? 'AVAILABLE' : 'BOOKED'
      });

      const appt = await Appointment.create({
        seedKey: `demo_v1_hist_appt_${histSeq}`,
        seedBatch: SEED_BATCH,
        isDemo: true,
        referenceNumber: `MB-HIST-${String(histSeq).padStart(3, '0')}`,
        hospitalId: target.hospitalId,
        patientProfileId: patProf._id,
        doctorId: target.doctorId,
        serviceId: target.serviceId,
        slotId: slot._id,
        date: cohortDateStr,
        startTime,
        endTime,
        type,
        consultationFee: target.fee,
        status,
        completedAt: isCancelled ? null : cohortCreatedAt,
        cancelledAt: isCancelled ? cohortCreatedAt : null,
        cancelReason: isCancelled ? 'Patient rescheduled (Synthetic Demo)' : null
      });
      await Appointment.collection.updateOne(
        { _id: appt._id },
        { $set: { createdAt: cohortCreatedAt, updatedAt: cohortCreatedAt } }
      );
      histSeq += 1;
    }
  }

  // 13. 10 Backdated Referrals (total 12 with h1Referral & h2Referral)
  const backdatedReferralSpecs = [
    { idx: 1, daysAgo: 100, status: 'COMPLETED', targetHospital: h1._id },
    { idx: 2, daysAgo: 100, status: 'COMPLETED', targetHospital: h4._id },
    { idx: 3, daysAgo: 100, status: 'ARRIVED', targetHospital: h2._id },
    { idx: 4, daysAgo: 100, status: 'REJECTED', targetHospital: h4._id },
    { idx: 5, daysAgo: 50, status: 'COMPLETED', targetHospital: h1._id },
    { idx: 6, daysAgo: 50, status: 'COMPLETED', targetHospital: h4._id },
    { idx: 7, daysAgo: 50, status: 'ACCEPTED', targetHospital: h2._id },
    { idx: 8, daysAgo: 50, status: 'ACCEPTED', targetHospital: h1._id },
    { idx: 9, daysAgo: 10, status: 'COMPLETED', targetHospital: h4._id },
    { idx: 10, daysAgo: 10, status: 'ACCEPTED', targetHospital: h1._id }
  ];
  for (const rSpec of backdatedReferralSpecs) {
    const sentAt = daysAgoDate(rSpec.daysAgo);
    const refDoc = await Referral.create({
      seedKey: `demo_v1_hist_ref_${rSpec.idx}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      referralNumber: `MB-DEMO-REF-${String(rSpec.idx).padStart(3, '0')}`,
      patientProfileId: histProfiles[rSpec.idx % histProfiles.length]._id,
      referringHospitalId: h3._id,
      referringDoctorId: drSenthil.doctor._id,
      receivingHospitalId: rSpec.targetHospital,
      targetSpecialty: 'Cardiology',
      priority: rSpec.idx % 2 === 0 ? 'URGENT' : 'ROUTINE',
      clinicalSummary: `${SYNTHETIC_FILE_TEXT} — Historical coordinator referral sample #${rSpec.idx}.`,
      status: rSpec.status,
      dedupeKey: `${SEED_BATCH}_hist_ref_${rSpec.idx}_${Date.now()}`,
      responseDeadlineAt: new Date(sentAt.getTime() + 4 * 3600 * 1000),
      journeyMetrics: { sentAt }
    });
    await Referral.collection.updateOne(
      { _id: refDoc._id },
      { $set: { createdAt: sentAt, updatedAt: sentAt, 'journeyMetrics.sentAt': sentAt } }
    );
  }

  // 14. Operational System Settings (real behavioral keys only)
  await SystemSetting.deleteMany({
    key: { $in: ['DEMO_BANNER_ENABLED', 'SLOT_HOLD_TTL_SECONDS', 'BED_STALE_THRESHOLD_MINUTES', 'platform_name', 'maintenance_mode', 'enable_email_alerts'] }
  }).catch(() => {});
  const demoSettings = [
    { key: 'bed_stale_threshold_minutes', value: 120, category: 'general', description: 'Bed capacity staleness warning threshold (minutes) applied dynamically across Emergency Search, Hospital Search, and Platform Health.' },
    { key: 'booking_cutoff_minutes', value: 30, category: 'general', description: 'Minimum lead time in minutes before OPD slot start time after which new bookings and reschedules close.' },
    { key: 'support_email', value: 'support@medibridge.example', category: 'general', description: 'Centralized support escalation email displayed for platform operations.' },
    { key: 'support_phone', value: '+91 00000 00380', category: 'general', description: 'Support operations helpline number.' }
  ];
  for (const s of demoSettings) {
    await SystemSetting.findOneAndUpdate({ key: s.key }, { $set: s }, { upsert: true, new: true });
  }

  // 15. Backdated AuditLog Entries (~40 across cohorts, outcomes & roles)
  const auditDocs = [];
  const auditTemplates = [
    { eventType: 'HOSPITAL_APPROVED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h1._id, resourceType: 'Hospital', action: 'APPROVE_HOSPITAL', status: 'ALLOWED' },
    { eventType: 'HOSPITAL_SUSPENDED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h5._id, resourceType: 'Hospital', action: 'SUSPEND_HOSPITAL', status: 'ALLOWED' },
    { eventType: 'DOCTOR_REGISTRATION_CHECKED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h4._id, resourceType: 'Doctor', action: 'REGISTRATION_CHECK', status: 'ALLOWED' },
    { eventType: 'BED_CAPACITY_UPDATED', actorId: adminH1._id, actorRole: 'hospital_admin', hospitalId: h1._id, resourceType: 'Hospital', action: 'UPDATE_BEDS', status: 'ALLOWED' },
    { eventType: 'APPOINTMENT_CONFIRMED', actorId: patD.user._id, actorRole: 'patient', hospitalId: h4._id, resourceType: 'Appointment', action: 'BOOK_SLOT', status: 'ALLOWED' },
    { eventType: 'REFERRAL_CREATED', actorId: drSenthil.user._id, actorRole: 'doctor', hospitalId: h3._id, resourceType: 'Referral', action: 'CREATE_REFERRAL', status: 'ALLOWED' },
    { eventType: 'LOGIN_FAILED', actorId: null, actorRole: 'guest', hospitalId: null, resourceType: 'User', action: 'LOGIN', status: 'DENIED' },
    { eventType: 'CONSENT_DENIED', actorId: drMeera.user._id, actorRole: 'doctor', hospitalId: h1._id, resourceType: 'ConsentArtifact', action: 'READ_VAULT', status: 'DENIED' }
  ];
  for (let i = 0; i < 40; i++) {
    const tpl = auditTemplates[i % auditTemplates.length];
    const daysOffset = i < 12 ? 100 : i < 24 ? 50 : i < 36 ? 10 : 1;
    const ts = daysAgoDate(daysOffset);
    auditDocs.push({
      seedKey: `demo_v1_audit_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      eventType: tpl.eventType,
      actorId: tpl.actorId,
      actorRole: tpl.actorRole,
      hospitalId: tpl.hospitalId,
      resourceType: tpl.resourceType,
      resourceId: `demo-res-${i + 1}`,
      action: tpl.action,
      status: tpl.status,
      reason: tpl.status === 'DENIED' ? 'Access check denied (Synthetic Demo)' : null,
      timestamp: ts,
      metadata: { cohortDaysAgo: daysOffset, synthetic: true }
    });
  }
  await AuditLog.collection.insertMany(auditDocs);

  await AuditLog.create({
    seedKey: 'demo_v1_audit_seed_complete',
    seedBatch: SEED_BATCH,
    isDemo: true,
    eventType: 'DEMO_DATASET_SEEDED',
    actorId: superAdmin._id,
    actorRole: 'super_admin',
    hospitalId: h1._id,
    resourceType: 'System',
    action: 'SEED_DEMO_V1',
    status: 'ALLOWED',
    metadata: { seedBatch: SEED_BATCH, dbName }
  });

  console.log('====================================================');
  console.log(`DEMO-V1 READY (Database: ${dbName}, DEMO_MODE=true):`);
  console.log(`  Super Admin:      ${superAdmin.email} / ${passwords.superAdmin}`);
  console.log(`  H1 Admin (Riverside): ${adminH1.email} / ${passwords.admin}`);
  console.log(`  H2 Admin (Lakeview):  ${adminH2.email} / ${passwords.admin}`);
  console.log(`  Dr. Meera Raman (H1 Cardio):   ${drMeera.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Karthik (H1 Cover):        ${drKarthik.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Lavanya (H1 Stage-2 Queue):${drLavanya.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Arun (H2 Isolation):       ${drArun.user.email} / ${passwords.doctor}`);
  console.log(`  Patient A (Race + Family):     ${patA.user.email} / ${passwords.patient}`);
  console.log(`  Patient B (Race):              ${patB.user.email} / ${passwords.patient}`);
  console.log(`  Patient C (2 Vault, 0 Consent):${patC.user.email} / ${passwords.patient}`);
  console.log('====================================================');

  if (shouldManageConn) {
    await disconnectDB();
  }

  return {
    seedBatch: SEED_BATCH,
    dbName,
    lastSlotTomorrowId: lastSlotTomorrow?._id,
    h2AppointmentId: h2Appointment?._id,
    h2ReferralId: h2Referral?._id,
    h1ReferralId: h1Referral?._id
  };
}

if (require.main === module) {
  seedDemo({ allowTestDb: false })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[DemoSeed] Error:', err.message || err);
      process.exit(1);
    });
}

module.exports = {
  SEED_BATCH,
  seedDemo
};
