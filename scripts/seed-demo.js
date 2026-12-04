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
const { getTodayIST, timeToMinutes, minutesToTime, intervalsOverlap } = require(path.join(BACKEND_DIR, 'src/utils/dateTime'));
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
  const dbName = assertDemoDatabaseSafe(mongoUri);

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

  // 1. Hospitals H1, H2, H3 (all strictly fictional)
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
    schemesSupported: ['none', 'cmchis', 'pmjay'],
    departments: ['Cardiology', 'Neurology', 'General Medicine'],
    facilities: ['Emergency Desk', 'Cardiology OPD', 'Neurology OPD'],
    bedCapacity: {
      general: { total: 40, occupied: 18, reserved: 2, available: 20, lastUpdated: new Date() },
      icu: { total: 10, occupied: 4, reserved: 0, available: 6, lastUpdated: new Date() }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Riverside Care Hospital', 'Coimbatore', '#0f766e'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE'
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
    departments: ['Cardiology', 'General Medicine'],
    facilities: ['Cardiology OPD', 'Telemetry Ward'],
    bedCapacity: {
      general: { total: 30, occupied: 10, reserved: 0, available: 20, lastUpdated: new Date() },
      icu: { total: 8, occupied: 2, reserved: 0, available: 6, lastUpdated: new Date() }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Lakeview Care Hospital', 'Coimbatore', '#1d4ed8'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE'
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
    schemesSupported: ['none', 'cmchis', 'pmjay'],
    departments: ['General Medicine', 'Emergency'],
    facilities: ['Rural Triage Desk', 'Teleconsult Hub'],
    bedCapacity: {
      general: { total: 60, occupied: 32, reserved: 0, available: 28, lastUpdated: new Date() },
      icu: { total: 6, occupied: 2, reserved: 0, available: 4, lastUpdated: new Date() }
    },
    logoSvg: generateHospitalLogoSvgDataUri('Greenfield District Hospital', 'Pollachi', '#15803d'),
    emergencyAvailable: true,
    isVerified: true,
    approvalStatus: 'APPROVED',
    accountStatus: 'ACTIVE'
  });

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

  await Service.create({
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

  // 4. Doctors (5 fictional clinicians with DEMO-REG-0001..0005)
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
    consultationFee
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
      employmentConfirmedAt: employmentConfirmedBy ? new Date() : null,
      employmentConfirmedBy: employmentConfirmedBy || null,
      registrationCheckedAt: null,
      registrationCheckedBy: null,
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
    consultationFee: 150
  });

  // 5. Patients A (self + 1 family member), B, C, plus filler accounts for Tomorrow/Day+2 & H2 isolation
  async function createPatientAccount({ seedKey, email, phone, fullName, dob, gender, bloodGroup = 'O+' }) {
    const user = await User.create({
      seedKey: `${seedKey}_user`,
      seedBatch: SEED_BATCH,
      isDemo: true,
      email,
      phone,
      password: passwords.patient,
      role: 'patient',
      accountStatus: 'ACTIVE',
      isActive: true,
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
    return { user, profile };
  }

  const patA = await createPatientAccount({
    seedKey: 'demo_v1_pat_a',
    email: 'patient.a@medibridge.example',
    phone: '+91-9000005001',
    fullName: 'Ananya Krishnan',
    dob: '1994-05-12T00:00:00.000Z',
    gender: 'female',
    bloodGroup: 'B+'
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
    bloodGroup: 'O-'
  });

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
    status: 'EXECUTED',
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
  seedDemo()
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
