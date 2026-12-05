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
const BedReport = require(path.join(BACKEND_DIR, 'src/models/BedReport'));
const DoctorLeave = require(path.join(BACKEND_DIR, 'src/models/DoctorLeave'));
const DoctorLeaveRequest = require(path.join(BACKEND_DIR, 'src/models/DoctorLeaveRequest'));

const bookingService = require(path.join(BACKEND_DIR, 'src/services/bookingService'));
const referralService = require(path.join(BACKEND_DIR, 'src/services/referralService'));
const vaultService = require(path.join(BACKEND_DIR, 'src/services/vaultService'));
const { bedService } = require(path.join(BACKEND_DIR, 'src/services/bedService'));
const reassignmentService = require(path.join(BACKEND_DIR, 'src/services/reassignmentService'));
const departmentService = require(path.join(BACKEND_DIR, 'src/services/departmentService'));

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
  // Round up cleanly to 5-minute grid while staying inside OPD / same IST day when possible
  let startMin = Math.ceil(totalMinutes / 5) * 5;
  let dayShift = 0;
  if (startMin + durationMinutes > 1439) {
    dayShift = 1;
    // Move to tomorrow's OPD hours (09:00 + offset slot) rather than crossing into midnight hours
    startMin = 9 * 60 + Math.max(0, offsetHours) * 30;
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
  const minsAgoDate = (mins) => new Date(Date.now() - mins * 60 * 1000);
  const threeHoursAgo = minsAgoDate(180);
  const fourMinAgo = minsAgoDate(4);
  const twelveMinAgo = minsAgoDate(12);
  const twentyFiveMinAgo = minsAgoDate(25);

  const defaultH1OpdSchedule = {
    1: { enabled: true, start: '09:00', end: '17:00' },
    2: { enabled: true, start: '09:00', end: '17:00' },
    3: { enabled: true, start: '09:00', end: '17:00' },
    4: { enabled: true, start: '09:00', end: '17:00' },
    5: { enabled: true, start: '09:00', end: '17:00' },
    6: { enabled: true, start: '09:00', end: '17:00' },
    0: { enabled: false, start: '09:00', end: '13:00' }
  };

  const h1 = await Hospital.create({
    seedKey: 'demo_v1_h1_riverside',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Riverside Care Hospital',
    code: 'DEMO-HOSP-0001',
    licenseNumber: 'DEMO-LIC-0001',
    type: 'tertiary',
    location: { type: 'Point', coordinates: [76.9558, 11.0168] },
    address: {
      street: '12 Demo Street',
      area: 'Demo City',
      city: 'Demo City',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641002'
    },
    phone: '+91 00000 00001',
    email: 'contact.h1@demo.medibridge.test',
    schemesSupported: ['none'],
    departments: ['Cardiology', 'Neurology', 'Orthopaedics', 'Paediatrics'],
    facilities: ['Cardiology OPD', 'Neurology OPD', 'Orthopaedics OPD', 'Paediatrics OPD'],
    bedCapacity: {
      general: { total: 180, occupied: 158, reserved: 0, available: 22, lastUpdated: fourMinAgo },
      icu: { total: 24, occupied: 19, reserved: 0, available: 5, lastUpdated: fourMinAgo }
    },
    workspaceData: {
      settings: {
        opdSchedule: defaultH1OpdSchedule,
        receptionPhone: '+91 00000 00001',
        cancellationWindow: 2,
        enableTelemedicine: true,
        icuWarningThreshold: 2,
        generalWarningBelowPct: 10,
        inAppReferralAlert: true,
        outboxLeaveNotice: true,
        doctorChangedPatientAlert: true
      }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Riverside Care Hospital', 'Demo City', '#0f766e'),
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
    licenseNumber: 'DEMO-LIC-0002',
    type: 'private',
    location: { type: 'Point', coordinates: [77.0124, 11.0283] },
    address: {
      street: '22 Lakeview Lane',
      area: 'Demo City',
      city: 'Demo City',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641004'
    },
    phone: '+91 00000 00002',
    email: 'contact.h2@demo.medibridge.test',
    schemesSupported: ['none'],
    departments: ['Cardiology', 'Neurology', 'General Medicine'],
    facilities: ['Cardiology OPD', 'Telemetry Ward'],
    bedCapacity: {
      general: { total: 90, occupied: 79, reserved: 0, available: 11, lastUpdated: twelveMinAgo },
      icu: { total: 10, occupied: 8, reserved: 0, available: 2, lastUpdated: twelveMinAgo }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Lakeview Care Hospital', 'Demo City', '#1d4ed8'),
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
    licenseNumber: 'DEMO-LIC-0003',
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
    phone: '+91 00000 00003',
    email: 'contact.h3@demo.medibridge.test',
    schemesSupported: ['none'],
    departments: ['General Medicine', 'Cardiology'],
    facilities: ['Outpatient Desk', 'Teleconsult Hub'],
    bedCapacity: {
      general: { total: 60, occupied: 51, reserved: 0, available: 9, lastUpdated: threeHoursAgo },
      icu: { total: 4, occupied: 3, reserved: 0, available: 1, lastUpdated: threeHoursAgo }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Greenfield District Hospital', 'Pollachi', '#15803d'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE',
    approvedAt: daysAgoDate(92)
  });

  const h4 = await Hospital.create({
    seedKey: 'demo_v1_h4_valley',
    seedBatch: SEED_BATCH,
    isDemo: true,
    name: 'Valley Medical Center',
    licenseNumber: 'DEMO-LIC-0004',
    type: 'private',
    location: { type: 'Point', coordinates: [76.9688, 11.0045] },
    address: {
      street: '45 Race Course Extension',
      area: 'Race Course',
      city: 'Demo City',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      country: 'India',
      pincode: '641018'
    },
    phone: '+91 00000 00004',
    email: 'contact.h4@demo.medibridge.test',
    schemesSupported: ['none'],
    departments: ['Cardiology', 'Orthopaedics', 'General Medicine'],
    facilities: ['Outpatient Wing'],
    bedCapacity: {
      general: { total: 20, occupied: 14, reserved: 0, available: 6, lastUpdated: twentyFiveMinAgo },
      icu: { total: 0, occupied: 0, reserved: 0, available: 0, lastUpdated: twentyFiveMinAgo }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Valley Medical Center', 'Demo City', '#7c3aed'),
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
    licenseNumber: 'DEMO-LIC-0005',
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
    phone: '+91 00000 00005',
    email: 'contact.h5@demo.medibridge.test',
    schemesSupported: ['none'],
    departments: ['General Medicine'],
    facilities: ['OPD Consultation'],
    bedCapacity: {
      general: { total: 20, occupied: 5, reserved: 0, available: 15, lastUpdated: fourMinAgo },
      icu: { total: 4, occupied: 1, reserved: 0, available: 3, lastUpdated: fourMinAgo }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Hilltop Multispecialty Clinic', 'Erode', '#dc2626'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'SUSPENDED',
    suspensionReason: 'Temporary synthetic administrative audit hold',
    approvedAt: daysAgoDate(60)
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
    Hospital.collection.updateOne({ _id: h3._id }, { $set: { createdAt: daysAgoDate(95), approvedAt: daysAgoDate(92) } }),
    Hospital.collection.updateOne({ _id: h4._id }, { $set: { createdAt: daysAgoDate(45), approvedAt: daysAgoDate(44) } }),
    Hospital.collection.updateOne({ _id: h5._id }, { $set: { createdAt: daysAgoDate(62), approvedAt: daysAgoDate(60) } }),
    Hospital.collection.updateOne({ _id: h6._id }, { $set: { createdAt: daysAgoDate(12) } }),
    Hospital.collection.updateOne({ _id: h7._id }, { $set: { createdAt: daysAgoDate(5) } }),
    Hospital.collection.updateOne({ _id: h8._id }, { $set: { createdAt: daysAgoDate(50) } })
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

  const adminH5 = await User.create({
    seedKey: 'demo_v1_user_admin_h5',
    seedBatch: SEED_BATCH,
    isDemo: true,
    email: 'admin.h5@medibridge.example',
    phone: '+91-9000000501',
    password: passwords.admin,
    role: 'hospital_admin',
    hospitalId: h5._id,
    accountStatus: 'ACTIVE',
    isActive: true,
    isEmailVerified: true
  });

  await Promise.all([
    User.collection.updateOne({ _id: superAdmin._id }, { $set: { createdAt: daysAgoDate(115) } }),
    User.collection.updateOne({ _id: adminH1._id }, { $set: { createdAt: daysAgoDate(105) } }),
    User.collection.updateOne({ _id: adminH2._id }, { $set: { createdAt: daysAgoDate(98) } }),
    User.collection.updateOne({ _id: adminH3._id }, { $set: { createdAt: daysAgoDate(95) } }),
    User.collection.updateOne({ _id: adminH4._id }, { $set: { createdAt: daysAgoDate(45) } }),
    User.collection.updateOne({ _id: adminH5._id }, { $set: { createdAt: daysAgoDate(62) } })
  ]);

  // 3. Consultation Services (DEMO-SRV-xxx codes; H1 has 5 services)
  const svcH1Cardio = await Service.create({
    seedKey: 'demo_v1_svc_h1_cardio',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Cardiology OPD Consultation',
    code: 'DEMO-SRV-001',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 600,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH1CardioTele = await Service.create({
    seedKey: 'demo_v1_svc_h1_cardio_tele',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Cardiology Teleconsultation',
    code: 'DEMO-SRV-002',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 550,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH1Neuro = await Service.create({
    seedKey: 'demo_v1_svc_h1_neuro',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Neurology OPD Consultation',
    code: 'DEMO-SRV-003',
    category: 'consultation',
    specialty: 'Neurology',
    price: 650,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  const svcH1Ortho = await Service.create({
    seedKey: 'demo_v1_svc_h1_ortho',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Orthopaedics OPD Consultation',
    code: 'DEMO-SRV-004',
    category: 'consultation',
    specialty: 'Orthopaedics',
    price: 550,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    slotDurationMinutes: 30,
    isActive: true
  });

  await Service.create({
    seedKey: 'demo_v1_svc_h1_paed',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    name: 'Paediatrics OPD Consultation',
    code: 'DEMO-SRV-005',
    category: 'consultation',
    specialty: 'Paediatrics',
    price: 450,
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
    code: 'DEMO-SRV-201',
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
    name: 'General Outpatient Consultation',
    code: 'DEMO-SRV-301',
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
    code: 'DEMO-SRV-401',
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
      morning: { enabled: true, start: '00:00', end: '14:00' },
      afternoon: { enabled: true, start: '11:00', end: '20:00' },
      evening: { enabled: true, start: '17:00', end: '23:59' }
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
    phone: '+91 00000 01001',
    hospitalId: h1._id,
    name: 'Dr. Meera Raman',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD, DM (Cardiology)',
    regNumber: 'DEMO-REG-0001',
    opdRoom: 'OPD-101',
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED',
    employmentConfirmedBy: adminH1._id,
    registrationCheckedAt: daysAgoDate(100),
    registrationCheckedBy: superAdmin._id,
    consultationFee: 600,
    createdDaysAgo: 104
  });

  const drKarthik = await createDoctorAccount({
    seedKey: 'demo_v1_doc_karthik',
    email: 'dr.karthik@medibridge.example',
    phone: '+91 00000 01002',
    hospitalId: h1._id,
    name: 'Dr. Karthik Subramanian',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0002',
    opdRoom: 'OPD-102',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 600,
    createdDaysAgo: 103
  });

  const drLavanya = await createDoctorAccount({
    seedKey: 'demo_v1_doc_lavanya',
    email: 'dr.lavanya@medibridge.example',
    phone: '+91 00000 01003',
    hospitalId: h1._id,
    name: 'Dr. Lavanya Iyer',
    specialty: 'Neurology',
    department: 'Neurology',
    qualifications: 'MBBS, MD, DM (Neurology)',
    regNumber: 'DEMO-REG-0003',
    opdRoom: 'OPD-201',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 650,
    createdDaysAgo: 12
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

  const drRohan = await createDoctorAccount({
    seedKey: 'demo_v1_doc_rohan_h1',
    email: 'dr.rohan@medibridge.example',
    phone: '+91 00000 01004',
    hospitalId: h1._id,
    name: 'Dr. Rohan Das',
    specialty: 'Orthopaedics',
    department: 'Orthopaedics',
    qualifications: 'MBBS, MS (Orthopaedics)',
    regNumber: 'DEMO-REG-0007',
    opdRoom: 'OPD-301',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH1._id,
    consultationFee: 550,
    createdDaysAgo: 48
  });

  const drIshita = await createDoctorAccount({
    seedKey: 'demo_v1_doc_ishita_h1',
    email: 'dr.ishita@medibridge.example',
    phone: '+91 00000 01005',
    hospitalId: h1._id,
    name: 'Dr. Ishita Nair',
    specialty: 'Paediatrics',
    department: 'Paediatrics',
    qualifications: 'MBBS, MD (Paediatrics)',
    regNumber: 'DEMO-REG-0008',
    opdRoom: 'OPD-401',
    verificationStatus: 'SUBMITTED',
    reviewStage: 'HOSPITAL_STAGE',
    employmentConfirmedBy: null,
    consultationFee: 450,
    createdDaysAgo: 15
  });

  const drArun = await createDoctorAccount({
    seedKey: 'demo_v1_doc_arun',
    email: 'dr.arun@medibridge.example',
    phone: '+91 00000 02001',
    hospitalId: h2._id,
    name: 'Dr. Arun Pillai',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0004',
    opdRoom: 'H2-OPD-1',
    verificationStatus: 'VERIFIED',
    reviewStage: 'COMPLETED',
    employmentConfirmedBy: adminH2._id,
    registrationCheckedAt: daysAgoDate(95),
    registrationCheckedBy: superAdmin._id,
    consultationFee: 700,
    createdDaysAgo: 97
  });

  const drSenthil = await createDoctorAccount({
    seedKey: 'demo_v1_doc_senthil',
    email: 'dr.senthil@medibridge.example',
    phone: '+91 00000 03001',
    hospitalId: h3._id,
    name: 'Dr. Senthil Nathan',
    specialty: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD (General Medicine)',
    regNumber: 'DEMO-REG-0005',
    opdRoom: 'RURAL-1',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH3._id,
    consultationFee: 150,
    createdDaysAgo: 70
  });

  const drVikram = await createDoctorAccount({
    seedKey: 'demo_v1_doc_vikram',
    email: 'dr.vikram@medibridge.example',
    phone: '+91 00000 04001',
    hospitalId: h4._id,
    name: 'Dr. Vikramaditya Rao',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD, DM (Cardiology)',
    regNumber: 'DEMO-REG-0006',
    opdRoom: 'H4-OPD-1',
    verificationStatus: 'SUBMITTED',
    reviewStage: 'HOSPITAL_STAGE',
    employmentConfirmedBy: null,
    consultationFee: 550,
    createdDaysAgo: 40
  });

  const drHari = await createDoctorAccount({
    seedKey: 'demo_v1_doc_hari',
    email: 'dr.hari@medibridge.example',
    phone: '+91 00000 02002',
    hospitalId: h2._id,
    name: 'Dr. Harishankar Iyer',
    specialty: 'Neurology',
    department: 'Neurology',
    qualifications: 'MBBS, MD, DM (Neurology)',
    regNumber: 'DEMO-REG-0009',
    opdRoom: 'H2-OPD-2',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH2._id,
    consultationFee: 700,
    createdDaysAgo: 55
  });

  const drPriya = await createDoctorAccount({
    seedKey: 'demo_v1_doc_priya',
    email: 'dr.priya@medibridge.example',
    phone: '+91 00000 03002',
    hospitalId: h3._id,
    name: 'Dr. Priya Madhavan',
    specialty: 'Cardiology',
    department: 'Cardiology',
    qualifications: 'MBBS, MD (Cardiology)',
    regNumber: 'DEMO-REG-0010',
    opdRoom: 'RURAL-2',
    verificationStatus: 'DEMO_NOT_VERIFIED',
    reviewStage: 'PLATFORM_STAGE',
    employmentConfirmedBy: adminH3._id,
    consultationFee: 300,
    createdDaysAgo: 65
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

  const drShalini = await createDoctorAccount({
    seedKey: 'demo_v1_doc_shalini',
    email: 'dr.shalini@medibridge.example',
    phone: '+91 00000 04003',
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
    createdDaysAgo: 10
  });

  const drManojDoc = await createDoctorAccount({
    seedKey: 'demo_v1_doc_manoj',
    email: 'dr.manoj@medibridge.example',
    phone: '+91 00000 02003',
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
    createdDaysAgo: 8
  });

  // Ensure exact createdAt cohort timestamps across 12 doctors (split 2/6/4 across stages; 3/5/4 across 0-30/31-90/>90d)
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

  // 5. 8 Patient Users (patA..patE, patH2, patF, patG -> 26 total Users: 1 super_admin + 5 admins + 12 doctors + 8 patients)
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
    createdDaysAgo: 11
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

  await Promise.all([
    User.collection.updateOne({ _id: patB.user._id }, { $set: { createdAt: daysAgoDate(96) } }),
    User.collection.updateOne({ _id: patC.user._id }, { $set: { createdAt: daysAgoDate(68) } }),
    User.collection.updateOne({ _id: patD.user._id }, { $set: { createdAt: daysAgoDate(42) } }),
    User.collection.updateOne({ _id: patE.user._id }, { $set: { createdAt: daysAgoDate(52) } })
  ]);

  // 5b. Seed BedReports via bedService (H1: 1d, 3h, 4m; H2: 12m; H3: 3h stale; H4: 25m)
  const h1BedSeeds = [
    { gen: { total: 180, available: 18 }, icu: { total: 24, available: 6 }, ts: daysAgoDate(1) },
    { gen: { total: 180, available: 25 }, icu: { total: 24, available: 5 }, ts: threeHoursAgo },
    { gen: { total: 180, available: 22 }, icu: { total: 24, available: 5 }, ts: fourMinAgo }
  ];
  for (const b of h1BedSeeds) {
    const repSum = await bedService.recordBedReport(
      h1._id,
      { general: b.gen, icu: b.icu },
      { userId: adminH1._id, actorRole: 'hospital_admin' }
    );
    await BedReport.collection.updateOne(
      { _id: repSum.reportId },
      { $set: { reportedAt: b.ts, createdAt: b.ts, updatedAt: b.ts, isDemo: true, seedBatch: SEED_BATCH } }
    );
  }
  await Hospital.collection.updateOne(
    { _id: h1._id },
    {
      $set: {
        'bedCapacity.general.lastUpdated': fourMinAgo,
        'bedCapacity.icu.lastUpdated': fourMinAgo
      }
    }
  );

  for (const hSeed of [
    { h: h2, admin: adminH2, gen: { total: 90, available: 11 }, icu: { total: 10, available: 2 }, ts: twelveMinAgo },
    { h: h3, admin: adminH3, gen: { total: 60, available: 9 }, icu: { total: 4, available: 1 }, ts: threeHoursAgo },
    { h: h4, admin: adminH4, gen: { total: 20, available: 6 }, icu: { total: 0, available: 0 }, ts: twentyFiveMinAgo }
  ]) {
    const repSum = await bedService.recordBedReport(
      hSeed.h._id,
      { general: hSeed.gen, icu: hSeed.icu },
      { userId: hSeed.admin._id, actorRole: 'hospital_admin' }
    );
    await BedReport.collection.updateOne(
      { _id: repSum.reportId },
      { $set: { reportedAt: hSeed.ts, createdAt: hSeed.ts, updatedAt: hSeed.ts, isDemo: true, seedBatch: SEED_BATCH } }
    );
    await Hospital.collection.updateOne(
      { _id: hSeed.h._id },
      {
        $set: {
          'bedCapacity.general.lastUpdated': hSeed.ts,
          'bedCapacity.icu.lastUpdated': hSeed.ts
        }
      }
    );
  }
  await AuditLog.collection.updateMany({ eventType: 'BED_REPORT_RECORDED' }, { $set: { isDemo: true, seedBatch: SEED_BATCH } });

  // 6. Moment: Today's queue (now+1h Dr. Meera in-person, now+3h Dr. Karthik teleconsult, now+5h Dr. Lavanya in-person)
  const q1Win = computeRelativeISTWindow(1, 30);
  const q2Win = computeRelativeISTWindow(3, 30);
  const q3Win = computeRelativeISTWindow(5, 30);
  const queueWindows = [
    { win: q1Win, doc: drMeera.doctor, srv: svcH1Cardio, mode: 'in_person', type: 'consultation_in_person', pat: patD },
    { win: q2Win, doc: drKarthik.doctor, srv: svcH1CardioTele, mode: 'teleconsult', type: 'consultation_tele', pat: patA },
    { win: q3Win, doc: drLavanya.doctor, srv: svcH1Neuro, mode: 'in_person', type: 'consultation_in_person', pat: patE }
  ];

  const bookedTodayWindowsByDate = new Map();
  for (let i = 0; i < queueWindows.length; i++) {
    const item = queueWindows[i];
    const slot = await Slot.create({
      seedKey: `demo_v1_slot_queue_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: item.doc._id,
      serviceId: item.srv._id,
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
    if (item.doc._id.toString() === drMeera.doctor._id.toString()) {
      if (!bookedTodayWindowsByDate.has(item.win.date)) bookedTodayWindowsByDate.set(item.win.date, []);
      bookedTodayWindowsByDate.get(item.win.date).push(item.win);
    }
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

  // 10. Moment: Incoming Referral to Dr. Meera's specialty at H1 in state SENT, 20 min old, from H3 rural doctor
  const h1ReferralSentAt = minsAgoDate(20);
  const h1Referral = await referralService.createReferral({
    patientProfileId: patA.profile._id,
    referringHospitalId: h3._id,
    referringDoctorId: drSenthil.doctor._id,
    receivingHospitalId: h1._id,
    targetSpecialty: 'Cardiology',
    clinicalSummary: `${SYNTHETIC_FILE_TEXT} — Cardiology follow-up evaluation from District desk.`,
    priority: 'URGENT',
    dedupeKey: `${SEED_BATCH}_ref_h3_to_h1_${Date.now()}`,
    userId: drSenthil.user._id
  });
  await Promise.all([
    Referral.collection.updateOne(
      { _id: h1Referral._id },
      {
        $set: {
          isDemo: true,
          seedBatch: SEED_BATCH,
          createdAt: h1ReferralSentAt,
          updatedAt: h1ReferralSentAt,
          'journeyMetrics.sentAt': h1ReferralSentAt
        }
      }
    ),
    AuditLog.collection.updateMany({ resourceId: h1Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    OutboxEvent.updateMany({ aggregateId: h1Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    Notification.collection.updateMany(
      { relatedEntityId: h1Referral._id },
      {
        $set: {
          isDemo: true,
          seedBatch: SEED_BATCH,
          userId: adminH1._id,
          createdAt: h1ReferralSentAt,
          updatedAt: h1ReferralSentAt
        }
      }
    )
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

  const h2RefSentAt = daysAgoDate(12);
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
    Referral.collection.updateOne(
      { _id: h2Referral._id },
      {
        $set: {
          isDemo: true,
          seedBatch: SEED_BATCH,
          createdAt: h2RefSentAt,
          updatedAt: h2RefSentAt,
          'journeyMetrics.sentAt': h2RefSentAt
        }
      }
    ),
    AuditLog.collection.updateMany({ resourceId: h2Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    OutboxEvent.updateMany({ aggregateId: h2Referral._id.toString() }, { $set: { isDemo: true, seedBatch: SEED_BATCH } }),
    Notification.updateMany({ relatedEntityId: h2Referral._id }, { $set: { isDemo: true, seedBatch: SEED_BATCH } })
  ]);

  // 12A. Historical Cover Event (H1, 38 days ago: Dr. Karthik -> Dr. Meera, 2 appointments via leave & cover services)
  const todayStr = getTodayIST(0);
  const coverDaysAgo = 38;
  const coverDateStr = addDaysToDateStr(todayStr, -coverDaysAgo);
  const coverTs = daysAgoDate(coverDaysAgo);
  const coverTimes = [
    ['09:00', '09:30'],
    ['09:30', '10:00']
  ];
  const coverPats = [patD, patE];
  const createdCoverApptIds = [];
  for (let i = 0; i < coverTimes.length; i++) {
    const [st, et] = coverTimes[i];
    const kSlot = await Slot.create({
      seedKey: `demo_v1_hist_cover_karthik_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drKarthik.doctor._id,
      serviceId: svcH1Cardio._id,
      date: coverDateStr,
      startTime: st,
      endTime: et,
      type: 'consultation_in_person',
      status: 'BOOKED'
    });
    const mSlot = await Slot.create({
      seedKey: `demo_v1_hist_cover_meera_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      doctorId: drMeera.doctor._id,
      serviceId: svcH1Cardio._id,
      date: coverDateStr,
      startTime: st,
      endTime: et,
      type: 'consultation_in_person',
      status: 'AVAILABLE'
    });
    const cAppt = await Appointment.create({
      seedKey: `demo_v1_hist_cover_appt_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      referenceNumber: `MB-HIST-CVR-${i + 1}`,
      hospitalId: h1._id,
      patientProfileId: coverPats[i].profile._id,
      doctorId: drKarthik.doctor._id,
      serviceId: svcH1Cardio._id,
      slotId: kSlot._id,
      date: coverDateStr,
      startTime: st,
      endTime: et,
      type: 'consultation_in_person',
      consultationFee: 600,
      status: 'CONFIRMED'
    });
    await Slot.updateOne({ _id: kSlot._id }, { $set: { bookedAppointmentId: cAppt._id } });
    createdCoverApptIds.push({ apptId: cAppt._id, targetSlotId: mSlot._id });
  }

  const histLeaveReq = await DoctorLeaveRequest.create({
    seedKey: 'demo_v1_hist_leave_req_1',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    doctorId: drKarthik.doctor._id,
    coveringDoctorId: drMeera.doctor._id,
    startDate: coverDateStr,
    endDate: coverDateStr,
    reason: 'Conference symposium attendance (Synthetic Demo)',
    status: 'SUBMITTED'
  });

  const histLeaveResult = await reassignmentService.recordDoctorLeave({
    hospitalId: h1._id,
    doctorId: drKarthik.doctor._id,
    startDate: coverDateStr,
    endDate: coverDateStr,
    reason: 'Conference symposium attendance (Synthetic Demo)',
    coveringDoctorId: drMeera.doctor._id,
    recordedBy: adminH1._id,
    requireFullCoverage: true
  });

  for (const pair of createdCoverApptIds) {
    await Appointment.collection.updateOne(
      { _id: pair.apptId },
      {
        $set: {
          status: 'COMPLETED',
          completedAt: coverTs,
          createdAt: coverTs,
          updatedAt: coverTs
        }
      }
    );
  }
  await Promise.all([
    DoctorLeave.collection.updateOne(
      { _id: histLeaveResult.leave._id },
      { $set: { isDemo: true, seedBatch: SEED_BATCH, createdAt: coverTs, updatedAt: coverTs } }
    ),
    DoctorLeaveRequest.collection.updateOne(
      { _id: histLeaveReq._id },
      {
        $set: {
          status: 'RECORDED_BY_ADMIN',
          recordedEventId: histLeaveResult.leave.eventId,
          reviewedBy: adminH1._id,
          reviewedAt: coverTs,
          createdAt: coverTs,
          updatedAt: coverTs
        }
      }
    ),
    OutboxEvent.updateMany({ aggregateId: histLeaveResult.leave.eventId }, { $set: { isDemo: true, seedBatch: SEED_BATCH } })
  ]);

  // Additional realistic synthetic Leave Requests for H1 (Pending SUBMITTED w/ overlapping booking + DECLINED history)
  const dayPlus4 = getTodayIST(4);
  const dayPlus5 = getTodayIST(5);
  const rohanLeaveSlot = await Slot.create({
    seedKey: 'demo_v1_slot_rohan_d4_overlap',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    doctorId: drRohan.doctor._id,
    serviceId: svcH1Ortho._id,
    date: dayPlus4,
    startTime: '10:30',
    endTime: '11:00',
    type: 'consultation_in_person',
    status: 'AVAILABLE'
  });
  await bookSlotViaService({
    slot: rohanLeaveSlot,
    patientProfile: patF.profile,
    userId: patF.user._id
  });
  await DoctorLeaveRequest.create({
    seedKey: 'demo_v1_leave_req_pending_rohan',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    doctorId: drRohan.doctor._id,
    startDate: dayPlus4,
    endDate: dayPlus5,
    daysCount: 2,
    leaveType: 'Conference / Academic',
    reason: 'Annual Orthopaedics workshop participation (Synthetic Demo)',
    affectedAppointmentsCount: 1,
    status: 'SUBMITTED'
  });

  const declinedLeaveDate = addDaysToDateStr(todayStr, -18);
  const declinedLeaveReq = await DoctorLeaveRequest.create({
    seedKey: 'demo_v1_leave_req_declined_karthik',
    seedBatch: SEED_BATCH,
    isDemo: true,
    hospitalId: h1._id,
    doctorId: drKarthik.doctor._id,
    startDate: declinedLeaveDate,
    endDate: declinedLeaveDate,
    daysCount: 1,
    leaveType: 'Casual / Personal Leave',
    reason: 'Personal leave request during single-doctor Cardiology shift (Synthetic Demo)',
    adminNotes: 'Declined to maintain Cardiology OPD coverage on that shift (Synthetic Demo).',
    reviewedBy: adminH1._id,
    reviewedAt: daysAgoDate(19),
    status: 'DECLINED'
  });
  await DoctorLeaveRequest.collection.updateOne(
    { _id: declinedLeaveReq._id },
    { $set: { createdAt: daysAgoDate(20), updatedAt: daysAgoDate(19) } }
  );

  // Persist initial MongoDB departments workspace from real hospital departments & doctors
  for (const h of [h1, h2, h3, h4]) {
    const deptSum = await departmentService.getHospitalDepartmentsSummary(h._id);
    await Hospital.updateOne(
      { _id: h._id },
      {
        $set: {
          'workspaceData.departments': deptSum.departments.map((d) => ({
            id: d.id,
            name: d.name,
            code: d.code,
            hod: d.hod,
            opdRooms: d.opdRooms,
            status: d.status
          }))
        }
      }
    );
  }

  // Historical leave notification cleanup handled cleanly in step 14B below

  // 12B. Historical Past Appointments (total 56 across H1..H4 across 0-30 / 31-90 / 91-120 windows)
  // H1 gets 25 non-cover + 2 cover = 27 (22 COMPLETED / 5 CANCELLED):
  //   0-30d: 8/2 (2 tele), 31-90d: 11/2 (incl. 2 cover, 3 tele), 91-120d: 3/1 (1 tele)
  //   By doctor: Meera 9/2, Karthik 6/1, Lavanya 4/1, Rohan 3/1, Ishita 0/0
  const h1HistSpecs = [
    // 0-30d (8 Completed [2 tele], 2 Cancelled)
    { daysAgo: 9, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '09:00', refKey: 'H1_REF_2' },
    { daysAgo: 10, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '09:30' },
    { daysAgo: 12, doc: drKarthik.doctor, srv: svcH1CardioTele, fee: 500, type: 'consultation_tele', status: 'COMPLETED', time: '10:00' },
    { daysAgo: 15, doc: drKarthik.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '10:30' },
    { daysAgo: 18, doc: drKarthik.doctor, srv: svcH1CardioTele, fee: 500, type: 'consultation_tele', status: 'COMPLETED', time: '11:00' },
    { daysAgo: 21, doc: drLavanya.doctor, srv: svcH1Neuro, fee: 750, type: 'consultation_in_person', status: 'COMPLETED', time: '11:30', refKey: 'H1_REF_3' },
    { daysAgo: 23, doc: drLavanya.doctor, srv: svcH1Neuro, fee: 750, type: 'consultation_in_person', status: 'COMPLETED', time: '12:00' },
    { daysAgo: 25, doc: drRohan.doctor, srv: svcH1Ortho, fee: 650, type: 'consultation_in_person', status: 'COMPLETED', time: '14:00' },
    { daysAgo: 11, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'CANCELLED', time: '14:30' },
    { daysAgo: 24, doc: drKarthik.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'CANCELLED', time: '15:00' },
    // 31-90d (9 non-cover + 2 cover = 11 Completed [3 tele], 2 Cancelled)
    { daysAgo: 38, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '14:00', refKey: 'H1_REF_4' },
    { daysAgo: 44, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '09:00' },
    { daysAgo: 50, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '09:30' },
    { daysAgo: 52, doc: drRohan.doctor, srv: svcH1Ortho, fee: 650, type: 'consultation_in_person', status: 'COMPLETED', time: '10:00', refKey: 'H1_REF_5' },
    { daysAgo: 58, doc: drKarthik.doctor, srv: svcH1CardioTele, fee: 500, type: 'consultation_tele', status: 'COMPLETED', time: '10:30' },
    { daysAgo: 62, doc: drKarthik.doctor, srv: svcH1CardioTele, fee: 500, type: 'consultation_tele', status: 'COMPLETED', time: '11:00' },
    { daysAgo: 68, doc: drKarthik.doctor, srv: svcH1CardioTele, fee: 500, type: 'consultation_tele', status: 'COMPLETED', time: '11:30' },
    { daysAgo: 74, doc: drRohan.doctor, srv: svcH1Ortho, fee: 650, type: 'consultation_in_person', status: 'COMPLETED', time: '12:00' },
    { daysAgo: 81, doc: drLavanya.doctor, srv: svcH1Neuro, fee: 750, type: 'consultation_in_person', status: 'COMPLETED', time: '14:00', refKey: 'H1_REF_7' },
    { daysAgo: 55, doc: drLavanya.doctor, srv: svcH1Neuro, fee: 750, type: 'consultation_in_person', status: 'CANCELLED', time: '15:00' },
    { daysAgo: 70, doc: drRohan.doctor, srv: svcH1Ortho, fee: 650, type: 'consultation_in_person', status: 'CANCELLED', time: '15:30' },
    // 91-120d (3 Completed [1 tele], 1 Cancelled)
    { daysAgo: 98, doc: drLavanya.doctor, srv: svcH1Neuro, fee: 750, type: 'consultation_tele', status: 'COMPLETED', time: '09:30' },
    { daysAgo: 102, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '10:00' },
    { daysAgo: 104, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'COMPLETED', time: '10:30', refKey: 'H1_REF_8' },
    { daysAgo: 108, doc: drMeera.doctor, srv: svcH1Cardio, fee: 600, type: 'consultation_in_person', status: 'CANCELLED', time: '11:00' }
  ];

  // Other hospitals: H2 (4/1, 6/2, 2/0 = 15), H3 (3/1, 4/0, 1/0 = 9), H4 (1/0, 2/1, 1/0 = 5) -> 29 total; 27+29 = 56
  const otherHistCohorts = [
    // H2
    { daysAgo: 8, count: 4, status: 'COMPLETED', hospitalId: h2._id, docId: drArun.doctor._id, srvId: svcH2Cardio._id, fee: 700, startIdx: 1 },
    { daysAgo: 8, count: 1, status: 'CANCELLED', hospitalId: h2._id, docId: drArun.doctor._id, srvId: svcH2Cardio._id, fee: 700, startIdx: 6 },
    { daysAgo: 46, count: 6, status: 'COMPLETED', hospitalId: h2._id, docId: drHari.doctor._id, srvId: svcH2Cardio._id, fee: 700, startIdx: 1 },
    { daysAgo: 46, count: 2, status: 'CANCELLED', hospitalId: h2._id, docId: drHari.doctor._id, srvId: svcH2Cardio._id, fee: 700, startIdx: 8 },
    { daysAgo: 101, count: 2, status: 'COMPLETED', hospitalId: h2._id, docId: drArun.doctor._id, srvId: svcH2Cardio._id, fee: 700, startIdx: 1 },
    // H3
    { daysAgo: 14, count: 3, status: 'COMPLETED', hospitalId: h3._id, docId: drSenthil.doctor._id, srvId: svcH3GenMed._id, fee: 150, startIdx: 1 },
    { daysAgo: 14, count: 1, status: 'CANCELLED', hospitalId: h3._id, docId: drSenthil.doctor._id, srvId: svcH3GenMed._id, fee: 150, startIdx: 5 },
    { daysAgo: 56, count: 4, status: 'COMPLETED', hospitalId: h3._id, docId: drSenthil.doctor._id, srvId: svcH3GenMed._id, fee: 150, startIdx: 1 },
    { daysAgo: 105, count: 1, status: 'COMPLETED', hospitalId: h3._id, docId: drSenthil.doctor._id, srvId: svcH3GenMed._id, fee: 150, startIdx: 1 },
    // H4
    { daysAgo: 19, count: 1, status: 'COMPLETED', hospitalId: h4._id, docId: drVikram.doctor._id, srvId: svcH4Cardio._id, fee: 550, startIdx: 1 },
    { daysAgo: 64, count: 2, status: 'COMPLETED', hospitalId: h4._id, docId: drVikram.doctor._id, srvId: svcH4Cardio._id, fee: 550, startIdx: 1 },
    { daysAgo: 64, count: 1, status: 'CANCELLED', hospitalId: h4._id, docId: drVikram.doctor._id, srvId: svcH4Cardio._id, fee: 550, startIdx: 4 },
    { daysAgo: 112, count: 1, status: 'COMPLETED', hospitalId: h4._id, docId: drVikram.doctor._id, srvId: svcH4Cardio._id, fee: 550, startIdx: 1 }
  ];

  const histProfiles = [patD.profile, patE.profile, patF.profile, patG.profile];
  const referralLinkedAppts = {};
  let histSeq = 1;

  const createHistoricalAppt = async ({ hospitalId, doctorId, serviceId, fee, daysAgo, status, type, time, patientProfile }) => {
    const dateStr = addDaysToDateStr(todayStr, -daysAgo);
    const ts = daysAgoDate(daysAgo);
    const [hh, mm] = time.split(':').map(Number);
    const endMin = hh * 60 + mm + 30;
    const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
    const isCancelled = status === 'CANCELLED';

    const slot = await Slot.create({
      seedKey: `demo_v1_hist_slot_${histSeq}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId,
      serviceId,
      doctorId,
      date: dateStr,
      startTime: time,
      endTime,
      type,
      status: isCancelled ? 'AVAILABLE' : 'BOOKED'
    });

    const appt = await Appointment.create({
      seedKey: `demo_v1_hist_appt_${histSeq}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      referenceNumber: `MB-HIST-${String(histSeq).padStart(3, '0')}`,
      hospitalId,
      patientProfileId: patientProfile._id,
      doctorId,
      serviceId,
      slotId: slot._id,
      date: dateStr,
      startTime: time,
      endTime,
      type,
      consultationFee: fee,
      status,
      completedAt: isCancelled ? null : ts,
      cancelledAt: isCancelled ? ts : null,
      cancelReason: isCancelled ? 'Patient rescheduled (Synthetic Demo)' : null
    });
    await Appointment.collection.updateOne(
      { _id: appt._id },
      { $set: { createdAt: ts, updatedAt: ts } }
    );
    histSeq += 1;
    return appt;
  };

  for (let i = 0; i < h1HistSpecs.length; i++) {
    const item = h1HistSpecs[i];
    const appt = await createHistoricalAppt({
      hospitalId: h1._id,
      doctorId: item.doc._id,
      serviceId: item.srv._id,
      fee: item.fee,
      daysAgo: item.daysAgo,
      status: item.status,
      type: item.type,
      time: item.time,
      patientProfile: histProfiles[i % histProfiles.length]
    });
    if (item.refKey) {
      referralLinkedAppts[item.refKey] = appt;
    }
  }

  for (const grp of otherHistCohorts) {
    for (let j = 0; j < grp.count; j++) {
      const slotIdx = grp.startIdx + j;
      const slotHour = 8 + Math.floor(slotIdx / 2);
      const slotMin = (slotIdx % 2) * 30;
      const time = `${String(slotHour).padStart(2, '0')}:${String(slotMin).padStart(2, '0')}`;
      await createHistoricalAppt({
        hospitalId: grp.hospitalId,
        doctorId: grp.docId,
        serviceId: grp.srvId,
        fee: grp.fee,
        daysAgo: grp.daysAgo,
        status: grp.status,
        type: 'consultation_in_person',
        time,
        patientProfile: histProfiles[(j + grp.daysAgo) % histProfiles.length]
      });
    }
  }

  // 13. 10 Backdated Referrals (8 H1 total incl. h1Referral, 4 H2 total incl. h2Referral -> 12 platform)
  // H1 inbound (8): 20m SENT, 9d COMPLETED, 21d COMPLETED, 38d COMPLETED, 52d COMPLETED, 67d EXPIRED, 81d COMPLETED, 104d COMPLETED
  // H2 inbound (4): 12d SENT (h2Referral), 18d ACCEPTED, 42d COMPLETED, 74d COMPLETED
  const backdatedReferralSpecs = [
    { idx: 2, daysAgo: 9, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h1._id, specialty: 'Cardiology', status: 'COMPLETED', linkedApptKey: 'H1_REF_2' },
    { idx: 3, daysAgo: 21, fromHospital: h4._id, fromDoc: drVikram.doctor._id, targetHospital: h1._id, specialty: 'Neurology', status: 'COMPLETED', linkedApptKey: 'H1_REF_3' },
    { idx: 4, daysAgo: 38, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h1._id, specialty: 'Cardiology', status: 'COMPLETED', linkedApptKey: 'H1_REF_4' },
    { idx: 5, daysAgo: 52, fromHospital: h4._id, fromDoc: drVikram.doctor._id, targetHospital: h1._id, specialty: 'Orthopaedics', status: 'COMPLETED', linkedApptKey: 'H1_REF_5' },
    { idx: 6, daysAgo: 67, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h1._id, specialty: 'Cardiology', status: 'EXPIRED', linkedApptKey: null },
    { idx: 7, daysAgo: 81, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h1._id, specialty: 'Neurology', status: 'COMPLETED', linkedApptKey: 'H1_REF_7' },
    { idx: 8, daysAgo: 104, fromHospital: h4._id, fromDoc: drVikram.doctor._id, targetHospital: h1._id, specialty: 'Cardiology', status: 'COMPLETED', linkedApptKey: 'H1_REF_8' },
    { idx: 9, daysAgo: 18, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h2._id, specialty: 'Cardiology', status: 'ACCEPTED', linkedApptKey: null },
    { idx: 10, daysAgo: 42, fromHospital: h4._id, fromDoc: drVikram.doctor._id, targetHospital: h2._id, specialty: 'Cardiology', status: 'COMPLETED', linkedApptKey: null },
    { idx: 11, daysAgo: 74, fromHospital: h3._id, fromDoc: drSenthil.doctor._id, targetHospital: h2._id, specialty: 'Cardiology', status: 'COMPLETED', linkedApptKey: null }
  ];
  for (const rSpec of backdatedReferralSpecs) {
    const sentAt = daysAgoDate(rSpec.daysAgo);
    const linkedAppt = rSpec.linkedApptKey ? referralLinkedAppts[rSpec.linkedApptKey] : null;
    const isCompleted = rSpec.status === 'COMPLETED';
    const isAcceptedOrDone = isCompleted || rSpec.status === 'ACCEPTED';
    const accAt = isAcceptedOrDone ? new Date(sentAt.getTime() + 18 * 60000) : null;
    const compAt = isCompleted ? new Date(sentAt.getTime() + 120 * 60000) : null;
    const refDoc = await Referral.create({
      seedKey: `demo_v1_hist_ref_${rSpec.idx}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      referralNumber: `MB-DEMO-REF-${String(rSpec.idx).padStart(3, '0')}`,
      patientProfileId: linkedAppt ? linkedAppt.patientProfileId : histProfiles[rSpec.idx % histProfiles.length]._id,
      referringHospitalId: rSpec.fromHospital,
      referringDoctorId: rSpec.fromDoc,
      receivingHospitalId: rSpec.targetHospital,
      targetSpecialty: rSpec.specialty,
      priority: rSpec.idx % 2 === 0 ? 'URGENT' : 'ROUTINE',
      clinicalSummary: `${SYNTHETIC_FILE_TEXT} — Historical coordinator referral sample #${rSpec.idx}.`,
      status: rSpec.status,
      appointmentId: linkedAppt ? linkedAppt._id : null,
      dedupeKey: `${SEED_BATCH}_hist_ref_${rSpec.idx}_${Date.now()}`,
      responseDeadlineAt: new Date(sentAt.getTime() + 4 * 3600 * 1000),
      journeyMetrics: {
        sentAt,
        ...(accAt ? { acceptedAt: accAt } : {}),
        ...(isCompleted ? { arrivedAt: compAt, completedAt: compAt } : {})
      }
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

  // 14B. H1 Admin Notifications (exact 4: 2 unread, 2 read)
  await Notification.deleteMany({
    hospitalId: h1._id,
    $or: [{ userId: adminH1._id }, { 'metadata.audience': 'hospital_admin' }, { type: 'REFERRAL_NEW' }, { type: 'HOSPITAL_APPROVAL' }]
  });
  const extraH1Notifications = [
    {
      title: 'Incoming Urgent Referral',
      message: 'Cardiology referral received from Greenfield District Hospital (awaiting triage/acceptance).',
      type: 'REFERRAL_NEW',
      priority: 'URGENT',
      link: '/admin?tab=referrals',
      isRead: false,
      createdAt: h1ReferralSentAt,
      metadata: { audience: 'hospital_admin', referralId: h1Referral._id.toString() }
    },
    {
      title: 'Employment Confirmation Requested',
      message: 'Dr. Ishita Nair (Paediatrics) requested hospital employment confirmation (Stage 1).',
      type: 'GENERAL',
      priority: 'URGENT',
      link: '/admin?tab=doctors',
      isRead: false,
      createdAt: minsAgoDate(60),
      metadata: { audience: 'hospital_admin', doctorId: drIshita.doctor._id.toString() }
    },
    {
      title: 'Employment Confirmed',
      message: 'Dr. Rohan Das employment was confirmed at Stage 1.',
      type: 'GENERAL',
      priority: 'ROUTINE',
      link: '/admin?tab=doctors',
      isRead: true,
      createdAt: daysAgoDate(3),
      metadata: { audience: 'hospital_admin', doctorId: drRohan.doctor._id.toString() }
    },
    {
      title: 'Registration Check Pending',
      message: 'Dr. Lavanya Iyer employment confirmed; Stage 2 registration check pending with Super-Admin.',
      type: 'GENERAL',
      priority: 'ROUTINE',
      link: '/admin?tab=doctors',
      isRead: true,
      createdAt: daysAgoDate(5),
      metadata: { audience: 'hospital_admin', doctorId: drLavanya.doctor._id.toString() }
    }
  ];
  for (const nSpec of extraH1Notifications) {
    const nDoc = await Notification.create({
      seedBatch: SEED_BATCH,
      isDemo: true,
      userId: adminH1._id,
      hospitalId: h1._id,
      title: nSpec.title,
      message: nSpec.message,
      type: nSpec.type,
      priority: nSpec.priority,
      link: nSpec.link,
      isRead: nSpec.isRead,
      metadata: nSpec.metadata
    });
    await Notification.collection.updateOne(
      { _id: nDoc._id },
      { $set: { createdAt: nSpec.createdAt, updatedAt: nSpec.createdAt } }
    );
  }

  // 15. Hospital-scoped SHA-256 Audit Chain for H1 (>= 10 events in strict chronological order)
  // Remove earlier unordered H1 audit events so H1 forms one clean unbroken GENESIS -> tip chain
  await AuditLog.collection.deleteMany({ hospitalId: h1._id });
  const h1ChainSpecs = [
    { ts: daysAgoDate(95), eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'Doctor', resourceId: drMeera.doctor._id.toString(), action: 'CONFIRM_EMPLOYMENT', status: 'ALLOWED', beforeState: { stage: 'AWAITING_EMPLOYMENT' }, afterState: { stage: 'EMPLOYMENT_CONFIRMED' } },
    { ts: daysAgoDate(60), eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'Doctor', resourceId: drKarthik.doctor._id.toString(), action: 'CONFIRM_EMPLOYMENT', status: 'ALLOWED', beforeState: { stage: 'AWAITING_EMPLOYMENT' }, afterState: { stage: 'EMPLOYMENT_CONFIRMED' } },
    { ts: daysAgoDate(38), eventType: 'DOCTOR_LEAVE_COVER_RECORDED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'DoctorLeave', resourceId: histLeaveResult.leave.eventId, action: 'ASSIGN_COVER', status: 'ALLOWED', beforeState: { coveringDoctorId: null }, afterState: { coveringDoctorId: drMeera.doctor._id.toString(), movedCount: 2 } },
    { ts: daysAgoDate(5), eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'Doctor', resourceId: drLavanya.doctor._id.toString(), action: 'CONFIRM_EMPLOYMENT', status: 'ALLOWED', beforeState: { stage: 'AWAITING_EMPLOYMENT' }, afterState: { stage: 'EMPLOYMENT_CONFIRMED' } },
    { ts: daysAgoDate(3), eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'Doctor', resourceId: drRohan.doctor._id.toString(), action: 'CONFIRM_EMPLOYMENT', status: 'ALLOWED', beforeState: { stage: 'AWAITING_EMPLOYMENT' }, afterState: { stage: 'EMPLOYMENT_CONFIRMED' } },
    { ts: daysAgoDate(2), eventType: 'HOSPITAL_SETTINGS_UPDATED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'Hospital', resourceId: h1._id.toString(), action: 'UPDATE_SETTINGS', status: 'ALLOWED', beforeState: { cancellationWindowHours: 2 }, afterState: { cancellationWindowHours: 2, enableTelemedicine: true } },
    { ts: daysAgoDate(1), eventType: 'BED_REPORT_RECORDED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'BedReport', resourceId: h1._id.toString(), action: 'RECORD_BED_REPORT', status: 'ALLOWED', afterState: { generalAvailable: 18, icuAvailable: 6 } },
    { ts: minsAgoDate(180), eventType: 'BED_REPORT_RECORDED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'BedReport', resourceId: h1._id.toString(), action: 'RECORD_BED_REPORT', status: 'ALLOWED', afterState: { generalAvailable: 25, icuAvailable: 5 } },
    { ts: minsAgoDate(20), eventType: 'REFERRAL_CREATED', actorId: drSenthil.user._id, actorRole: 'doctor', resourceType: 'Referral', resourceId: h1Referral._id.toString(), action: 'CREATE_REFERRAL', status: 'ALLOWED', afterState: { status: 'SENT', targetSpecialty: 'Cardiology' } },
    { ts: minsAgoDate(4), eventType: 'BED_REPORT_RECORDED', actorId: adminH1._id, actorRole: 'hospital_admin', resourceType: 'BedReport', resourceId: h1._id.toString(), action: 'RECORD_BED_REPORT', status: 'ALLOWED', afterState: { generalAvailable: 22, icuAvailable: 5 } },
    { ts: new Date(), eventType: 'DEMO_DATASET_SEEDED', actorId: superAdmin._id, actorRole: 'super_admin', resourceType: 'System', resourceId: h1._id.toString(), action: 'SEED_DEMO_V1', status: 'ALLOWED', metadata: { seedBatch: SEED_BATCH, dbName } }
  ];
  for (let i = 0; i < h1ChainSpecs.length; i++) {
    const item = h1ChainSpecs[i];
    await AuditLog.create({
      seedKey: `demo_v1_h1_audit_${i + 1}`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      hospitalId: h1._id,
      eventType: item.eventType,
      actorId: item.actorId,
      actorRole: item.actorRole,
      resourceType: item.resourceType,
      resourceId: item.resourceId,
      action: item.action,
      status: item.status,
      beforeState: item.beforeState || null,
      afterState: item.afterState || null,
      timestamp: item.ts,
      metadata: { ...(item.metadata || {}), synthetic: true }
    });
  }

  // Non-H1 / Platform Backdated AuditLog Entries (~24 across other hospitals & roles)
  const platformAuditDocs = [];
  const auditTemplates = [
    { eventType: 'HOSPITAL_APPROVED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h2._id, resourceType: 'Hospital', action: 'APPROVE_HOSPITAL', status: 'ALLOWED' },
    { eventType: 'HOSPITAL_SUSPENDED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h5._id, resourceType: 'Hospital', action: 'SUSPEND_HOSPITAL', status: 'ALLOWED' },
    { eventType: 'DOCTOR_REGISTRATION_CHECKED', actorId: superAdmin._id, actorRole: 'super_admin', hospitalId: h2._id, resourceType: 'Doctor', action: 'REGISTRATION_CHECK', status: 'ALLOWED' },
    { eventType: 'BED_REPORT_RECORDED', actorId: adminH2._id, actorRole: 'hospital_admin', hospitalId: h2._id, resourceType: 'BedReport', action: 'RECORD_BED_REPORT', status: 'ALLOWED' },
    { eventType: 'APPOINTMENT_BOOKED', actorId: patD.user._id, actorRole: 'patient', hospitalId: h4._id, resourceType: 'Appointment', action: 'BOOK_SLOT', status: 'ALLOWED' },
    { eventType: 'REFERRAL_CREATED', actorId: drSenthil.user._id, actorRole: 'doctor', hospitalId: h3._id, resourceType: 'Referral', action: 'CREATE_REFERRAL', status: 'ALLOWED' },
    { eventType: 'LOGIN_FAILED', actorId: null, actorRole: 'guest', hospitalId: null, resourceType: 'User', action: 'LOGIN', status: 'DENIED' }
  ];
  for (let i = 0; i < 24; i++) {
    const tpl = auditTemplates[i % auditTemplates.length];
    const daysOffset = i < 8 ? 100 : i < 16 ? 50 : 10;
    const ts = daysAgoDate(daysOffset);
    platformAuditDocs.push({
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
  await AuditLog.collection.insertMany(platformAuditDocs);

  console.log('====================================================');
  console.log(`DEMO-V1 READY (Database: ${dbName}, DEMO_MODE=true):`);
  console.log(`  Super Admin:      ${superAdmin.email} / ${passwords.superAdmin}`);
  console.log(`  H1 Admin (Riverside): ${adminH1.email} / ${passwords.admin}`);
  console.log(`  H2 Admin (Lakeview):  ${adminH2.email} / ${passwords.admin}`);
  console.log(`  Dr. Meera Raman (H1 Cardio):   ${drMeera.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Karthik (H1 Cover):        ${drKarthik.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Lavanya (H1 Stage-2 Queue):${drLavanya.user.email} / ${passwords.doctor}`);
  console.log(`  Dr. Ishita (H1 Awaiting Stg1): ${drIshita.user.email} / ${passwords.doctor}`);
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
