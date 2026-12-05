const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../config');
const { connectDB, disconnectDB } = require('../config/database');
const { assertDemoDatabaseSafe } = require('../utils/demoGuard');
const { generateHospitalLogoSvgDataUri, generateDoctorAvatarSvgDataUri } = require('../utils/svgGenerator');
const { buildDailyWindowsFromConfig } = require('../services/slotGenerationService');

const User = require('../models/User');
const Hospital = require('../models/Hospital');
const Doctor = require('../models/Doctor');
const Service = require('../models/Service');
const SharedResource = require('../models/SharedResource');
const Slot = require('../models/Slot');
const Appointment = require('../models/Appointment');
const FollowUp = require('../models/FollowUp');
const ConsultationNote = require('../models/ConsultationNote');
const Prescription = require('../models/Prescription');
const PatientProfile = require('../models/PatientProfile');
const Referral = require('../models/Referral');
const HealthRecord = require('../models/HealthRecord');
const ConsentArtifact = require('../models/ConsentArtifact');
const PatientAccessLog = require('../models/PatientAccessLog');
const DoctorLeave = require('../models/DoctorLeave');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const PlatformIncident = require('../models/PlatformIncident');
const SystemSetting = require('../models/SystemSetting');
const RolePermission = require('../models/RolePermission');
const vaultStorageService = require('../services/vaultStorageService');

function istDateStr(daysOffset = 0) {
  const istNowMs = Date.now() + 5.5 * 3600 * 1000 + daysOffset * 86400 * 1000;
  return new Date(istNowMs).toISOString().split('T')[0];
}

function getDayOfWeek(dateStr) {
  return new Date(`${dateStr}T10:00:00Z`).getUTCDay();
}

function nextMatchingDayStr(startOffset, allowedDays) {
  for (let d = startOffset; d < startOffset + 14; d++) {
    const candidate = istDateStr(d);
    if (allowedDays.includes(getDayOfWeek(candidate))) return candidate;
  }
  return istDateStr(startOffset);
}

function prevMatchingDayStr(startOffset, allowedDays) {
  for (let d = startOffset; d > startOffset - 14; d--) {
    const candidate = istDateStr(d);
    if (allowedDays.includes(getDayOfWeek(candidate))) return candidate;
  }
  return istDateStr(startOffset);
}

async function upsertBySeedKey(Model, seedKey, data) {
  const naturalFilter = data.referenceNumber
    ? { referenceNumber: data.referenceNumber }
    : data.referralNumber
      ? { referralNumber: data.referralNumber }
      : data.eventId
        ? { eventId: data.eventId }
        : data.licenseNumber
          ? { licenseNumber: data.licenseNumber }
          : data.incidentNumber
            ? { incidentNumber: data.incidentNumber }
            : data.consentId
              ? { consentId: data.consentId }
              : data.rxNumber
                ? { rxNumber: data.rxNumber }
                : null;
  if (naturalFilter) {
    await Model.deleteMany({
      ...naturalFilter,
      seedKey: { $ne: seedKey },
      isDemo: { $ne: false }
    });
  }
  return Model.findOneAndUpdate(
    { seedKey },
    { $set: { ...data, isDemo: true, seedKey } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function upsertUser(seedKey, { email, phone, passwordHash, role, hospitalId = null, accountStatus = 'ACTIVE' }) {
  return User.findOneAndUpdate(
    { email: email.toLowerCase() },
    {
      $set: {
        email: email.toLowerCase(),
        phone,
        password: passwordHash,
        role,
        hospitalId,
        accountStatus,
        isActive: accountStatus === 'ACTIVE',
        isEmailVerified: true,
        failedLoginAttempts: 0,
        lockUntil: null,
        preferredLanguage: null,
        isDemo: true,
        seedKey
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function purgeDemoRecords() {
  const models = [
    Appointment,
    FollowUp,
    ConsultationNote,
    Prescription,
    Slot,
    Referral,
    HealthRecord,
    ConsentArtifact,
    PatientAccessLog,
    DoctorLeave,
    DoctorLeaveRequest,
    Notification,
    AuditLog,
    PlatformIncident,
    Service,
    SharedResource,
    Doctor,
    PatientProfile,
    Hospital,
    User
  ];
  await Promise.all(
    models.map((M) =>
      M === PatientAccessLog || M === AuditLog
        ? M.collection.deleteMany({ isDemo: true })
        : M.deleteMany({ isDemo: true })
    )
  );
  // Also purge any legacy pre-isDemo unflagged demo seed records in safe demo DB
  await Promise.all(
    models.map((M) =>
      M === PatientAccessLog || M === AuditLog
        ? M.collection.deleteMany({ isDemo: { $ne: true }, seedKey: null })
        : M.deleteMany({ isDemo: { $ne: true }, seedKey: null })
    )
  );
}

async function seedDemoData(options = {}) {
  const reset = options.reset || process.argv.includes('--reset');
  const dbName = assertDemoDatabaseSafe(config.mongoUri, options);

  console.log(`[Seed] Connecting to MongoDB demo DB "${dbName}" (DEMO_MODE=true)...`);
  await connectDB(config.mongoUri);
  await ConsentArtifact.syncIndexes().catch(() => {});

  if (reset) {
    console.log('[Seed] --reset flag detected: purging existing isDemo records...');
    await purgeDemoRecords();
  } else {
    // Reconcile/refresh dynamic appointments & slots safely without wiping unrelated custom user records
    await Promise.all([
      Appointment.deleteMany({ isDemo: true }),
      Slot.deleteMany({ isDemo: true }),
      DoctorLeave.deleteMany({ isDemo: true })
    ]);
  }

  // Drop obsolete legacy prototype indexes if present in demo DB
  await Referral.collection.dropIndex('referralCode_1').catch(() => {});
  await HealthRecord.collection.dropIndex('storageKey_1').catch(() => {});
  await HealthRecord.collection.dropIndex('checksumSha256_1').catch(() => {});

  const passwords = {
    superAdmin: process.env.DEMO_SUPERADMIN_PASSWORD || 'SuperAdmin123!',
    admin: process.env.DEMO_ADMIN_PASSWORD || 'AdminPass123!',
    doctor: process.env.DEMO_DOCTOR_PASSWORD || 'DoctorPass123!',
    patient: process.env.DEMO_PATIENT_PASSWORD || 'PatientPass123!'
  };

  const hashes = {
    superAdmin: await bcrypt.hash(passwords.superAdmin, 10),
    admin: await bcrypt.hash(passwords.admin, 10),
    doctor: await bcrypt.hash(passwords.doctor, 10),
    patient: await bcrypt.hash(passwords.patient, 10)
  };

  const hospitalSpecs = [
    {
      key: 'hosp_kmch',
      name: 'Kovai Medical Center & Hospital (KMCH)',
      licenseNumber: 'TN-CEA-CBE-2026-001',
      type: 'tertiary',
      coords: [77.0384, 11.0267],
      address: { street: 'Avinashi Road, Civil Aerodrome Post', area: 'Peelamedu', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641014' },
      phone: '+914224323800',
      email: 'contact@kmchhealth.in',
      schemesSupported: ['plan_a', 'plan_b', 'private_star', 'private_hdfc'],
      gen: { total: 350, occupied: 292, reserved: 10 },
      icu: { total: 45, occupied: 36, reserved: 2 },
      staleMinutes: 5,
      departments: ['Cardiology', 'Radiology', 'Neurology', 'Orthopedics', 'General Medicine'],
      facilities: ['3T MRI Suite', '24/7 Cath Lab', 'Trauma Bay', 'Dialysis Unit', 'Central Pharmacy']
    },
    {
      key: 'hosp_psg',
      name: 'PSG Institute of Medical Sciences & Research',
      licenseNumber: 'TN-CEA-CBE-2026-002',
      type: 'tertiary',
      coords: [77.0145, 11.0248],
      address: { street: 'Avinashi Road', area: 'Peelamedu', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641004' },
      phone: '+914222570170',
      email: 'info@psghospitals.in',
      schemesSupported: ['plan_b', 'private_star'],
      gen: { total: 500, occupied: 428, reserved: 10 },
      icu: { total: 60, occupied: 55, reserved: 2 },
      staleMinutes: 25,
      departments: ['Cardiology', 'Radiology', 'Pediatrics', 'General Medicine', 'Nephrology'],
      facilities: ['1.5T MRI Wing', 'Academic Blood Bank', 'NICU', 'CT Scan']
    },
    {
      key: 'hosp_pollachi',
      name: 'Kongu District Headquarters Government Hospital (Pollachi)',
      licenseNumber: 'TN-DHS-POL-2026-003',
      type: 'district_hq',
      coords: [77.0048, 10.6609],
      address: { street: 'Palakkad Road', area: 'Town Center', city: 'Pollachi', district: 'Pollachi', state: 'Tamil Nadu', pincode: '642001' },
      phone: '+914259223344',
      email: 'gh.pollachi@tnhealth.gov.in',
      schemesSupported: ['plan_b', 'plan_a'],
      gen: { total: 180, occupied: 162, reserved: 4 },
      icu: { total: 12, occupied: 10, reserved: 1 },
      staleMinutes: 215, // Delayed update (>3.5h ago)
      departments: ['General Medicine', 'Radiology', 'Emergency & Trauma', 'Pediatrics'],
      facilities: ['District 1.5T MRI Wing', 'Patient Assistance Desk', '24/7 Trauma Triage']
    },
    {
      key: 'hosp_rspuram',
      name: 'Coimbatore Multispecialty Care Center (RS Puram)',
      licenseNumber: 'TN-CEA-CBE-2026-004',
      type: 'private',
      coords: [76.9522, 11.0085],
      address: { street: '112 Diwan Bahadur Road', area: 'R.S. Puram', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641002' },
      phone: '+914222548800',
      email: 'care@rspuramhealth.in',
      schemesSupported: ['private_star', 'private_hdfc', 'private_icici'],
      gen: { total: 140, occupied: 105, reserved: 5 },
      icu: { total: 18, occupied: 12, reserved: 1 },
      staleMinutes: 12,
      departments: ['Orthopedics', 'Cardiology', 'Dermatology', 'General Medicine'],
      facilities: ['Digital X-Ray', 'Physiotherapy Wing', 'Daycare Surgery']
    },
    // Pollachi (2 additional -> 3 total with hosp_pollachi)
    {
      key: 'hosp_pol_anaimalai',
      name: 'Anaimalai Road Multi-Care Hospital (Pollachi)',
      licenseNumber: 'TN-CEA-POL-2026-013',
      type: 'private',
      coords: [77.0112, 10.6542],
      address: { street: 'Anaimalai Main Road, Udumalpet Junction', area: 'Mahalingapuram', city: 'Pollachi', district: 'Pollachi', state: 'Tamil Nadu', pincode: '642002' },
      phone: '+914259228800',
      email: 'care@anaimalaimulticare.in',
      schemesSupported: ['plan_b', 'private_star', 'private_hdfc'],
      gen: { total: 115, occupied: 84, reserved: 4 },
      icu: { total: 14, occupied: 9, reserved: 1 },
      staleMinutes: 14,
      departments: ['Cardiology', 'Orthopedics', 'General Medicine', 'Pediatrics'],
      facilities: ['24/7 Casualty & Trauma', 'CT Scan', 'Dialysis Unit']
    },
    {
      key: 'hosp_pol_mahalingam',
      name: 'Pollachi Maternal & Eye Care Specialty Centre',
      licenseNumber: 'TN-CEA-POL-2026-014',
      type: 'private',
      coords: [77.0185, 10.6624],
      address: { street: 'New Scheme Road, Sakthi Garden', area: 'New Scheme Road', city: 'Pollachi', district: 'Pollachi', state: 'Tamil Nadu', pincode: '642001' },
      phone: '+914259231100',
      email: 'desk@pollachimaternal.in',
      schemesSupported: ['private_star', 'private_icici'],
      gen: { total: 68, occupied: 46, reserved: 2 },
      icu: { total: 8, occupied: 5, reserved: 0 },
      staleMinutes: 20,
      emergencyAvailable: false,
      departments: ['Obstetrics', 'Pediatrics', 'Ophthalmology'],
      facilities: ['Maternal Ward', 'NICU', 'Ophthalmology Laser OPD']
    },
    // Tiruppur (3 hospitals)
    {
      key: 'hosp_avinashi',
      name: 'Avinashi Community Primary Health Centre',
      licenseNumber: 'TN-PHC-TIR-2026-005',
      type: 'phc',
      coords: [77.2686, 11.1926],
      address: { street: 'NH-47 Main Junction', area: 'Avinashi', city: 'Tiruppur', district: 'Tiruppur', state: 'Tamil Nadu', pincode: '641654' },
      phone: '+914296272108',
      email: 'phc.avinashi@tnhealth.gov.in',
      schemesSupported: ['plan_b'],
      gen: { total: 40, occupied: 24, reserved: 2 },
      icu: { total: 4, occupied: 2, reserved: 0 },
      staleMinutes: 40,
      departments: ['General Medicine', 'Pediatrics', 'Obstetrics'],
      facilities: ['108 Ambulance Staging', 'Basic Pathology Lab', 'Maternal Ward']
    },
    {
      key: 'hosp_tiruppur_gh',
      name: 'Tiruppur Textiles Belt Medical College Hospital',
      licenseNumber: 'TN-DHS-TIR-2026-006',
      type: 'district_hq',
      coords: [77.3411, 11.1085],
      address: { street: 'Dharapuram Road', area: 'Velampalayam', city: 'Tiruppur', district: 'Tiruppur', state: 'Tamil Nadu', pincode: '641604' },
      phone: '+914212240100',
      email: 'mch.tiruppur@tnhealth.gov.in',
      schemesSupported: ['plan_b', 'plan_a'],
      gen: { total: 260, occupied: 215, reserved: 8 },
      icu: { total: 24, occupied: 18, reserved: 2 },
      staleMinutes: 18,
      departments: ['Cardiology', 'General Medicine', 'Orthopedics', 'Obstetrics'],
      facilities: ['Trauma Care', 'CT Scan', 'Blood Component Bank']
    },
    {
      key: 'hosp_tir_kangayam',
      name: 'Kangayam Road Specialty & Cardiac Centre (Tiruppur)',
      licenseNumber: 'TN-CEA-TIR-2026-015',
      type: 'tertiary',
      coords: [77.3622, 11.0940],
      address: { street: 'Kangayam Cross Road, Kumaran Nagar', area: 'Kangayam Road', city: 'Tiruppur', district: 'Tiruppur', state: 'Tamil Nadu', pincode: '641604' },
      phone: '+914212426600',
      email: 'heart@tiruppurcardiac.in',
      schemesSupported: ['plan_a', 'plan_b', 'private_star'],
      gen: { total: 175, occupied: 132, reserved: 6 },
      icu: { total: 22, occupied: 16, reserved: 1 },
      staleMinutes: 10,
      departments: ['Cardiology', 'Neurology', 'Nephrology', 'General Medicine'],
      facilities: ['24/7 Cath Lab', 'Hemodialysis Suite', 'Emergency Trauma Bay']
    },
    // Karnataka - Bangalore (3 hospitals)
    {
      key: 'hosp_blr_indira',
      name: 'Indiranagar Institute of Cardiac & Neuro Sciences',
      licenseNumber: 'KA-KPME-BLR-2026-101',
      type: 'tertiary',
      coords: [77.6408, 12.9784],
      address: { street: '100 Feet Road, HAL 2nd Stage', area: 'Indiranagar', city: 'Bengaluru', district: 'Bengaluru', state: 'Karnataka', pincode: '560038' },
      phone: '+918041239800',
      email: 'desk@indiranagarneurocardio.in',
      schemesSupported: ['plan_a', 'private_star', 'private_hdfc', 'private_icici'],
      gen: { total: 340, occupied: 268, reserved: 14 },
      icu: { total: 52, occupied: 39, reserved: 3 },
      staleMinutes: 6,
      departments: ['Cardiology', 'Neurology', 'Radiology', 'Emergency Medicine'],
      facilities: ['3T MRI Neuro Suite', 'Biplane Cath Lab', 'Level-1 Stroke Unit', '24/7 Central Lab']
    },
    {
      key: 'hosp_blr_whitefield',
      name: 'Whitefield Apex Multispecialty Hospital',
      licenseNumber: 'KA-KPME-BLR-2026-102',
      type: 'private',
      coords: [77.7499, 12.9698],
      address: { street: 'ITPL Main Road, Brookefield', area: 'Whitefield', city: 'Bengaluru', district: 'Bengaluru', state: 'Karnataka', pincode: '560066' },
      phone: '+918028456700',
      email: 'care@whitefieldapex.in',
      schemesSupported: ['private_star', 'private_hdfc', 'private_icici'],
      gen: { total: 210, occupied: 158, reserved: 8 },
      icu: { total: 28, occupied: 20, reserved: 2 },
      staleMinutes: 11,
      departments: ['Orthopedics', 'Pediatrics', 'Dermatology', 'General Medicine'],
      facilities: ['Robotic Joint Theatre', 'Pediatric ICU', 'Digital Mammography', 'Daycare Surgery']
    },
    {
      key: 'hosp_blr_jayanagar',
      name: 'Jayanagar General & Maternal Government Hospital',
      licenseNumber: 'KA-DHS-BLR-2026-103',
      type: 'district_hq',
      coords: [77.5838, 12.9308],
      address: { street: '32nd Cross, 4th Block', area: 'Jayanagar', city: 'Bengaluru', district: 'Bengaluru', state: 'Karnataka', pincode: '560041' },
      phone: '+918022443355',
      email: 'ms.jayanagargh@karnatakahealth.gov.in',
      schemesSupported: ['plan_a'],
      gen: { total: 290, occupied: 238, reserved: 10 },
      icu: { total: 30, occupied: 24, reserved: 2 },
      staleMinutes: 19,
      departments: ['General Medicine', 'Pediatrics', 'Obstetrics', 'Cardiology'],
      facilities: ['Care Assistance Desk', 'Regional Blood Bank', 'Maternal ICU', '108 Trauma Bay']
    },
    // Kerala - Kochi (3 hospitals)
    {
      key: 'hosp_koc_malabar',
      name: 'Ernakulam Malabar Heart & Transplant Institute',
      licenseNumber: 'KL-CEA-EKM-2026-201',
      type: 'tertiary',
      coords: [76.2673, 9.9312],
      address: { street: 'Mahatma Gandhi Road, Ravipuram', area: 'Ravipuram', city: 'Kochi', district: 'Kochi', state: 'Kerala', pincode: '682016' },
      phone: '+914842357900',
      email: 'referrals@malabarheartkochi.in',
      schemesSupported: ['plan_a', 'private_star', 'private_hdfc', 'private_icici'],
      gen: { total: 360, occupied: 282, reserved: 14 },
      icu: { total: 56, occupied: 42, reserved: 4 },
      staleMinutes: 7,
      departments: ['Cardiology', 'Nephrology', 'Neurology', 'Radiology'],
      facilities: ['Transplant ICU', 'Dual-Source CT', '24/7 Cath Lab', 'ECMO Unit']
    },
    {
      key: 'hosp_koc_lakeshore',
      name: 'Lakeshore Spine & Women Care Centre (Kochi)',
      licenseNumber: 'KL-CEA-EKM-2026-202',
      type: 'private',
      coords: [76.3180, 9.9182],
      address: { street: 'NH-66 Bypass, Maradu', area: 'Maradu', city: 'Kochi', district: 'Kochi', state: 'Kerala', pincode: '682040' },
      phone: '+914842701200',
      email: 'desk@lakeshorecarekochi.in',
      schemesSupported: ['private_star', 'private_hdfc'],
      gen: { total: 175, occupied: 132, reserved: 6 },
      icu: { total: 24, occupied: 17, reserved: 1 },
      staleMinutes: 13,
      departments: ['Orthopedics', 'Pediatrics', 'Obstetrics', 'General Medicine'],
      facilities: ['Minimally Invasive Spine OT', 'NICU Level-III', 'Obstetric High-Dependency Unit']
    },
    {
      key: 'hosp_koc_edappally',
      name: 'Edappally Civic Neuro & Diagnostic Hospital (Kochi)',
      licenseNumber: 'KL-CEA-EKM-2026-205',
      type: 'private',
      coords: [76.3084, 10.0261],
      address: { street: 'NH-66 Salem Highway, Edappally Bypass', area: 'Edappally', city: 'Kochi', district: 'Kochi', state: 'Kerala', pincode: '682024' },
      phone: '+914842547900',
      email: 'care@edappallycivic.in',
      schemesSupported: ['plan_a', 'private_star', 'private_icici'],
      gen: { total: 195, occupied: 148, reserved: 6 },
      icu: { total: 24, occupied: 18, reserved: 2 },
      staleMinutes: 11,
      departments: ['Neurology', 'General Medicine', 'Cardiology', 'Radiology'],
      facilities: ['1.5T MRI', 'Stroke Emergency Wing', 'Hemodialysis Center']
    },
    // Kerala - Thrissur (3 hospitals)
    {
      key: 'hosp_ker_thrissur',
      name: 'Swaraj Round Heritage Heart & Neuro Hospital (Thrissur)',
      licenseNumber: 'KL-CEA-TSR-2026-206',
      type: 'tertiary',
      coords: [76.2144, 10.5276],
      address: { street: 'Round East Road, Poonkunnam', area: 'Swaraj Round', city: 'Thrissur', district: 'Thrissur', state: 'Kerala', pincode: '680001' },
      phone: '+914872427900',
      email: 'referrals@thrissurheritage.in',
      schemesSupported: ['plan_a', 'private_star', 'private_icici'],
      gen: { total: 290, occupied: 226, reserved: 10 },
      icu: { total: 38, occupied: 28, reserved: 2 },
      staleMinutes: 10,
      departments: ['Cardiology', 'Neurology', 'Orthopedics', 'Pediatrics'],
      facilities: ['24/7 Cath Lab', 'Neuro ICU', 'Neonatal Care Wing']
    },
    {
      key: 'hosp_tsr_poonkunnam',
      name: 'Poonkunnam Surgical & Critical Care Centre (Thrissur)',
      licenseNumber: 'KL-CEA-TSR-2026-207',
      type: 'private',
      coords: [76.2012, 10.5335],
      address: { street: 'Shornur Road, Poonkunnam Crossing', area: 'Poonkunnam', city: 'Thrissur', district: 'Thrissur', state: 'Kerala', pincode: '680002' },
      phone: '+914872384100',
      email: 'surgical@poonkunnamcare.in',
      schemesSupported: ['private_star', 'private_hdfc'],
      gen: { total: 155, occupied: 118, reserved: 5 },
      icu: { total: 20, occupied: 14, reserved: 1 },
      staleMinutes: 15,
      departments: ['Orthopedics', 'General Medicine', 'Nephrology'],
      facilities: ['Laparoscopic Theatre', 'Dialysis Unit', '24/7 Casualty']
    },
    {
      key: 'hosp_tsr_mulagunnathukavu',
      name: 'Thrissur District General & Maternal Care Hospital',
      licenseNumber: 'KL-DHS-TSR-2026-208',
      type: 'district_hq',
      coords: [76.2190, 10.5892],
      address: { street: 'Medical College Road, Mulagunnathukavu', area: 'Mulagunnathukavu', city: 'Thrissur', district: 'Thrissur', state: 'Kerala', pincode: '680581' },
      phone: '+914872200300',
      email: 'gh.thrissur@keralahealth.gov.in',
      schemesSupported: ['plan_a'],
      gen: { total: 340, occupied: 285, reserved: 10 },
      icu: { total: 32, occupied: 25, reserved: 2 },
      staleMinutes: 18,
      departments: ['General Medicine', 'Obstetrics', 'Pediatrics', 'Oncology'],
      facilities: ['Karunya Health Desk', 'Blood Bank', 'Maternal ICU']
    },
    // Kerala - Kozhikode (3 hospitals)
    {
      key: 'hosp_koz_northbay',
      name: 'Malabar North Bay Multispecialty Hospital',
      licenseNumber: 'KL-CEA-KZD-2026-204',
      type: 'tertiary',
      coords: [75.7804, 11.2588],
      address: { street: 'Mavoor Road, Arayidathupalam', area: 'Mavoor Road', city: 'Kozhikode', district: 'Kozhikode', state: 'Kerala', pincode: '673004' },
      phone: '+914952741800',
      email: 'appointments@northbaycalicut.in',
      schemesSupported: ['plan_a', 'private_star', 'private_icici'],
      gen: { total: 245, occupied: 192, reserved: 8 },
      icu: { total: 30, occupied: 22, reserved: 2 },
      staleMinutes: 17,
      departments: ['Neurology', 'Orthopedics', 'Pediatrics', 'General Medicine'],
      facilities: ['24/7 Stroke Thrombectomy Unit', 'Trauma & Ortho Wing', 'Digital Radiology']
    },
    {
      key: 'hosp_kzd_beach',
      name: 'Kozhikode Coastal Taluk General Hospital',
      licenseNumber: 'KL-DHS-KZD-2026-209',
      type: 'district_hq',
      coords: [75.7689, 11.2543],
      address: { street: 'Beach Road, Red Cross Junction', area: 'Beach Road', city: 'Kozhikode', district: 'Kozhikode', state: 'Kerala', pincode: '673032' },
      phone: '+914952365400',
      email: 'gh.kozhikode@keralahealth.gov.in',
      schemesSupported: ['plan_a'],
      gen: { total: 310, occupied: 255, reserved: 10 },
      icu: { total: 28, occupied: 22, reserved: 2 },
      staleMinutes: 16,
      departments: ['General Medicine', 'Emergency Medicine', 'Pediatrics', 'Obstetrics'],
      facilities: ['Karunya Health Desk', '24/7 Trauma Triage', 'Regional Blood Bank']
    },
    {
      key: 'hosp_kzd_thondayad',
      name: 'Thondayad Bypass Heart & Orthopaedic Institute (Kozhikode)',
      licenseNumber: 'KL-CEA-KZD-2026-210',
      type: 'tertiary',
      coords: [75.8165, 11.2682],
      address: { street: 'NH-66 Thondayad Bypass', area: 'Thondayad Bypass', city: 'Kozhikode', district: 'Kozhikode', state: 'Kerala', pincode: '673016' },
      phone: '+914952359200',
      email: 'cardiac@thondayadheart.in',
      schemesSupported: ['plan_a', 'private_star', 'private_hdfc'],
      gen: { total: 220, occupied: 172, reserved: 6 },
      icu: { total: 28, occupied: 21, reserved: 2 },
      staleMinutes: 12,
      departments: ['Cardiology', 'Orthopedics', 'Radiology', 'Nephrology'],
      facilities: ['24/7 Cath Lab', 'Joint Replacement Theatre', '3T MRI Suite']
    },
    // Governance Review Workflow Hospitals (Pending, Under Review, Rejected, Suspended)
    {
      key: 'hosp_ganga_pending',
      name: 'Ganga Medical Centre & Hospital (Ram Nagar)',
      licenseNumber: 'TN-CEA-CBE-2026-044',
      type: 'tertiary',
      coords: [76.9614, 11.0118],
      address: { street: '313, Mettupalayam Road, Ram Nagar', area: 'Ram Nagar', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641009' },
      phone: '+914222485000',
      email: 'administration@gangacbe.in',
      schemesSupported: ['plan_a', 'plan_b', 'private_star'],
      gen: { total: 220, occupied: 170, reserved: 8 },
      icu: { total: 30, occupied: 22, reserved: 2 },
      staleMinutes: 15,
      approvalStatus: 'PENDING',
      accountStatus: 'INACTIVE',
      isVerified: false,
      departments: ['Orthopedics', 'Trauma Surgery'],
      facilities: ['Plastic & Microvascular OT']
    },
    {
      key: 'hosp_childtrust_review',
      name: 'Coimbatore Child Trust Hospital (R.S. Puram)',
      licenseNumber: 'TN-CEA-CBE-2026-052',
      type: 'private',
      coords: [76.9482, 11.0084],
      address: { street: 'DB Road, R.S. Puram West', area: 'R.S. Puram', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641002' },
      phone: '+914222543322',
      email: 'contact@childtrustcbe.in',
      schemesSupported: ['plan_b', 'private_hdfc'],
      gen: { total: 85, occupied: 66, reserved: 3 },
      icu: { total: 14, occupied: 10, reserved: 1 },
      staleMinutes: 20,
      approvalStatus: 'UNDER_REVIEW',
      accountStatus: 'INACTIVE',
      isVerified: false,
      departments: ['Pediatrics', 'Neonatology'],
      facilities: ['Level-3 NICU']
    },
    {
      key: 'hosp_marutham_rejected',
      name: 'Marutham Diagnostic & Eye Care Center',
      licenseNumber: 'TN-CEA-CBE-2026-089',
      type: 'private',
      coords: [76.9821, 11.0350],
      address: { street: '74 Cross Cut Road', area: 'Gandhipuram', city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', pincode: '641012' },
      phone: '+914222499800',
      email: 'reg@maruthameyecare.in',
      schemesSupported: ['none'],
      gen: { total: 30, occupied: 20, reserved: 0 },
      icu: { total: 4, occupied: 2, reserved: 0 },
      staleMinutes: 90,
      approvalStatus: 'REJECTED',
      accountStatus: 'INACTIVE',
      isVerified: false,
      rejectionReason: 'Clinical Establishments Act certificate expired; biomedical waste clearance missing.',
      departments: ['Ophthalmology', 'Radiology'],
      facilities: ['Diagnostic Ultrasound']
    },
    {
      key: 'hosp_periyar_suspended',
      name: 'Periyar Metro Health Clinic',
      licenseNumber: 'TN-CEA-ERO-2026-099',
      type: 'private',
      coords: [77.7280, 11.3520],
      address: { street: 'Brough Road', area: 'Central Market', city: 'Erode', district: 'Erode', state: 'Tamil Nadu', pincode: '638001' },
      phone: '+914242255600',
      email: 'admin@periyarmetro-demo.org',
      schemesSupported: ['private_star'],
      gen: { total: 50, occupied: 35, reserved: 0 },
      icu: { total: 6, occupied: 4, reserved: 0 },
      staleMinutes: 140,
      approvalStatus: 'APPROVED',
      accountStatus: 'SUSPENDED',
      isVerified: true,
      suspensionReason: 'Temporary audit suspension pending quarterly fire safety recertification.',
      departments: ['General Medicine'],
      facilities: ['Outpatient Clinic']
    }
  ];

  console.log(`[Seed] Upserting ${hospitalSpecs.length} Hospitals across Tamil Nadu, Karnataka & Kerala...`);
  const hospitalsMap = {};
  for (const h of hospitalSpecs) {
    const updatedAtTs = new Date(Date.now() - h.staleMinutes * 60 * 1000);
    const genAvail = Math.max(0, h.gen.total - h.gen.occupied - h.gen.reserved);
    const icuAvail = Math.max(0, h.icu.total - h.icu.occupied - h.icu.reserved);
    const doc = await upsertBySeedKey(Hospital, h.key, {
      name: h.name,
      licenseNumber: h.licenseNumber,
      type: h.type,
      location: { type: 'Point', coordinates: h.coords },
      address: { ...h.address, country: h.address.country || 'India' },
      phone: h.phone,
      emergencyPhone: h.emergencyPhone || h.phone || null,
      email: h.email,
      schemesSupported: h.schemesSupported,
      bedCapacity: {
        general: { total: h.gen.total, occupied: h.gen.occupied, reserved: h.gen.reserved, available: genAvail, version: 1, lastUpdated: updatedAtTs },
        icu: { total: h.icu.total, occupied: h.icu.occupied, reserved: h.icu.reserved, available: icuAvail, version: 1, lastUpdated: updatedAtTs }
      },
      logoSvg: generateHospitalLogoSvgDataUri(h.name, h.type),
      departments: h.departments,
      facilities: h.facilities,
      operatingHours: '24/7 Emergency & OPD (08:00 - 20:00)',
      emergencyAvailable: h.emergencyAvailable !== undefined ? h.emergencyAvailable : true,
      approvalStatus: h.approvalStatus || 'APPROVED',
      accountStatus: h.accountStatus || 'ACTIVE',
      isVerified: h.isVerified !== undefined ? h.isVerified : true,
      rejectionReason: h.rejectionReason || null,
      suspensionReason: h.suspensionReason || null,
      documents: [
        {
          title: 'Clinical Establishments Act Registration Certificate',
          docType: 'REGISTRATION_CERTIFICATE',
          url: `/api/v1/doctor/documents/download?token=demo_${h.key}`,
          uploadedAt: new Date(Date.now() - 48 * 3600 * 1000),
          status: (h.approvalStatus || 'APPROVED') === 'APPROVED' ? 'VERIFIED' : 'PENDING'
        }
      ]
    });
    hospitalsMap[h.key] = doc;
  }

  console.log('[Seed] Creating SuperAdmin & Hospital Admin Accounts...');
  const superAdminUser = await upsertUser('user_superadmin', {
    email: 'superadmin@medibridge.org',
    phone: '+919876500000',
    passwordHash: hashes.superAdmin,
    role: 'super_admin'
  });

  const adminUsers = {};
  const adminHospKeys = [
    'hosp_kmch',
    'hosp_psg',
    'hosp_rspuram',
    'hosp_pollachi',
    'hosp_pol_anaimalai',
    'hosp_pol_mahalingam',
    'hosp_avinashi',
    'hosp_tiruppur_gh',
    'hosp_tir_kangayam',
    'hosp_blr_indira',
    'hosp_blr_whitefield',
    'hosp_blr_jayanagar',
    'hosp_koc_malabar',
    'hosp_koc_lakeshore',
    'hosp_koc_edappally',
    'hosp_ker_thrissur',
    'hosp_tsr_poonkunnam',
    'hosp_tsr_mulagunnathukavu',
    'hosp_koz_northbay',
    'hosp_kzd_beach',
    'hosp_kzd_thondayad',
    'hosp_ganga_pending',
    'hosp_childtrust_review'
  ];
  const adminEmailAlias = {
    hosp_kmch: 'admin.kmch@medibridge.org',
    hosp_psg: 'admin.psg@medibridge.org',
    hosp_pollachi: 'admin.pollachi@medibridge.org',
    hosp_ganga_pending: 'admin.ganga@medibridge.org',
    hosp_childtrust_review: 'admin.childtrust@medibridge.org'
  };
  let adminPhoneIdx = 1;
  for (const hKey of adminHospKeys) {
    const email = adminEmailAlias[hKey] || `admin.${hKey.replace('hosp_', '')}@medibridge.org`;
    adminUsers[hKey] = await upsertUser(`user_admin_${hKey}`, {
      email,
      phone: `+9198765001${String(adminPhoneIdx++).padStart(2, '0')}`,
      passwordHash: hashes.admin,
      role: 'hospital_admin',
      hospitalId: hospitalsMap[hKey]._id
    });
  }

  const doctorSeeds = [
    // Lead scripted doctors (fixed emails matching DemoAccountSwitcher & tests)
    { key: 'doc_sundaram', email: 'dr.sundaram@medibridge.org', name: 'Dr. K. Sundaram', hosp: 'hosp_kmch', spec: 'Cardiology', qual: 'MBBS, MD, DM (Cardiology), FACC', reg: 'TNMC/2012/04819', exp: 14, fee: 800, ver: 'DEMO_NOT_VERIFIED', days: [0, 1, 2, 3, 4, 5, 6] },
    { key: 'doc_revathi', email: 'dr.revathi@medibridge.org', name: 'Dr. M. Revathi', hosp: 'hosp_kmch', spec: 'Cardiology', qual: 'MBBS, MD, DNB (Cardiology)', reg: 'TNMC/2016/09283', exp: 9, fee: 750, ver: 'DEMO_NOT_VERIFIED', days: [0, 1, 2, 3, 4, 5, 6] },
    { key: 'doc_arumugam', email: 'dr.arumugam@medibridge.org', name: 'Dr. P. Arumugam', hosp: 'hosp_pollachi', spec: 'General Medicine', qual: 'MBBS, MD (General Medicine)', reg: 'TNMC/2008/01123', exp: 18, fee: 200, ver: 'DEMO_NOT_VERIFIED', days: [0, 1, 2, 3, 4, 5, 6] },
    { key: 'doc_lavanya', email: 'dr.lavanya@medibridge.org', name: 'Dr. S. Lavanya', hosp: 'hosp_kmch', spec: 'Neurology', qual: 'MBBS, MD, DM (Neurology)', reg: 'TNMC/2015/07412', exp: 11, fee: 900, ver: 'DEMO_NOT_VERIFIED', days: [1, 2, 3, 4, 5, 6] },
    { key: 'doc_prakash', email: 'dr.prakash@medibridge.org', name: 'Dr. R. Prakash', hosp: 'hosp_kmch', spec: 'Orthopedics', qual: 'MBBS, MS (Ortho)', reg: 'TNMC/2014/06321', exp: 12, fee: 700, ver: 'DEMO_NOT_VERIFIED', days: [1, 2, 3, 4, 5, 6] },
    { key: 'doc_anand', email: 'dr.anand@medibridge.org', name: 'Dr. K. Anand', hosp: 'hosp_kmch', spec: 'Radiology', qual: 'MBBS, MD (Radiodiagnosis)', reg: 'TNMC/2013/05541', exp: 13, fee: 850, ver: 'DEMO_NOT_VERIFIED', days: [1, 2, 3, 4, 5, 6] },
    { key: 'doc_priya_pending', email: 'dr.priya.unverified@medibridge.org', name: 'Dr. B. Priya Dharshini', hosp: 'hosp_kmch', spec: 'Pediatrics', qual: 'MBBS, MD (Pediatrics)', reg: 'TNMC/2023/18402', exp: 3, fee: 550, ver: 'SUBMITTED', days: [1, 2, 3, 4, 5] }
  ];

  const extraNames = [
    ['Dr. V. Karthikeyan', 'hosp_psg', 'Cardiology', 'MBBS, DM (Cardio)', 750],
    ['Dr. N. Senthil Nathan', 'hosp_psg', 'Radiology', 'MBBS, MD (Radiology)', 600],
    ['Dr. S. Meenakshi', 'hosp_psg', 'Nephrology', 'MBBS, DM (Nephrology)', 800],
    ['Dr. T. Balasubramanian', 'hosp_psg', 'General Medicine', 'MBBS, MD', 400],
    ['Dr. G. Divya', 'hosp_psg', 'Pediatrics', 'MBBS, DCH, MD', 500],
    ['Dr. R. Muthukumar', 'hosp_pollachi', 'Emergency Medicine', 'MBBS, MD (Emergency)', 150],
    ['Dr. K. Saranya', 'hosp_pollachi', 'Pediatrics', 'MBBS, MD (Pediatrics)', 150],
    ['Dr. S. Elangovan', 'hosp_pollachi', 'Radiology', 'MBBS, DMRD', 250],
    ['Dr. A. Nithya', 'hosp_rspuram', 'Orthopedics', 'MBBS, MS (Ortho)', 650],
    ['Dr. M. Vignesh', 'hosp_rspuram', 'Cardiology', 'MBBS, DNB (Cardio)', 700],
    ['Dr. L. Deepika', 'hosp_rspuram', 'Dermatology', 'MBBS, MD (DVL)', 550],
    ['Dr. C. Rajeshwari', 'hosp_rspuram', 'General Medicine', 'MBBS, MD', 450],
    ['Dr. R. Aarthi', 'hosp_rspuram', 'Neurology', 'MBBS, DM (Neuro)', 850],
    // Pollachi (2 extra hospitals)
    ['Dr. S. Thangavelu', 'hosp_pol_anaimalai', 'Cardiology', 'MBBS, DM (Cardio)', 650],
    ['Dr. P. Malarvizhi', 'hosp_pol_anaimalai', 'Orthopedics', 'MBBS, MS (Ortho)', 600],
    ['Dr. K. Anupama', 'hosp_pol_mahalingam', 'Obstetrics', 'MBBS, MS (OBG)', 550],
    ['Dr. L. Nandhini', 'hosp_pol_mahalingam', 'Ophthalmology', 'MBBS, MS (Ophth)', 450],
    // Tiruppur (3 hospitals)
    ['Dr. K. Pandian', 'hosp_avinashi', 'General Medicine', 'MBBS', 100],
    ['Dr. M. Kalaiselvi', 'hosp_avinashi', 'Pediatrics', 'MBBS, DCH', 100],
    ['Dr. R. Selvaraj', 'hosp_avinashi', 'Obstetrics', 'MBBS, DGO', 150],
    ['Dr. P. Subramaniam', 'hosp_tiruppur_gh', 'Cardiology', 'MBBS, DM (Cardio)', 200],
    ['Dr. S. Gomathi', 'hosp_tiruppur_gh', 'General Medicine', 'MBBS, MD', 150],
    ['Dr. J. Ashok Kumar', 'hosp_tiruppur_gh', 'Orthopedics', 'MBBS, MS', 200],
    ['Dr. R. Hemalatha', 'hosp_tiruppur_gh', 'Obstetrics', 'MBBS, MS (OBG)', 200],
    ['Dr. V. Balaji', 'hosp_tir_kangayam', 'Cardiology', 'MBBS, DM (Cardio)', 750],
    ['Dr. D. Velmurugan', 'hosp_tir_kangayam', 'Neurology', 'MBBS, DM (Neuro)', 800],
    ['Dr. K. Padmavathi', 'hosp_tir_kangayam', 'Nephrology', 'MBBS, DM (Nephro)', 750],
    // Pending hospital verification workflow doctor
    ['Dr. S. Vivek', 'hosp_ganga_pending', 'Orthopedics', 'MBBS, MS (Ortho)', 700],
    // Bangalore (3 hospitals)
    ['Dr. Raghavendra Rao', 'hosp_blr_indira', 'Cardiology', 'MBBS, MD, DM (Cardiology)', 1100],
    ['Dr. Deepthi Deshpande', 'hosp_blr_indira', 'Neurology', 'MBBS, MD, DM (Neurology)', 1150],
    ['Dr. Vinay Kulkarni', 'hosp_blr_indira', 'Radiology', 'MBBS, MD (Radiodiagnosis)', 850],
    ['Dr. Manjunath Gowda', 'hosp_blr_whitefield', 'Orthopedics', 'MBBS, MS (Ortho)', 850],
    ['Dr. Sneha Hegde', 'hosp_blr_whitefield', 'Pediatrics', 'MBBS, MD (Pediatrics)', 650],
    ['Dr. Abhishek Nair', 'hosp_blr_whitefield', 'Dermatology', 'MBBS, MD (DVL)', 700],
    ['Dr. Kavitha Shivakumar', 'hosp_blr_jayanagar', 'General Medicine', 'MBBS, MD', 250],
    ['Dr. Suresh Kamath', 'hosp_blr_jayanagar', 'Obstetrics', 'MBBS, MS (OBG)', 300],
    // Kerala - Kochi (3 hospitals)
    ['Dr. Mathew Varghese', 'hosp_koc_malabar', 'Cardiology', 'MBBS, MD, DM (Cardiology)', 950],
    ['Dr. Meera Kurian', 'hosp_koc_malabar', 'Nephrology', 'MBBS, DM (Nephrology)', 900],
    ['Dr. Harikrishnan Menon', 'hosp_koc_malabar', 'Neurology', 'MBBS, DM (Neuro)', 950],
    ['Dr. George Thomas', 'hosp_koc_lakeshore', 'Orthopedics', 'MBBS, MS (Ortho Spine)', 850],
    ['Dr. Anjali Nambiar', 'hosp_koc_lakeshore', 'Pediatrics', 'MBBS, MD (Pediatrics)', 650],
    ['Dr. Jose Mathew', 'hosp_koc_edappally', 'Neurology', 'MBBS, DM (Neuro)', 850],
    ['Dr. Smitha Nair', 'hosp_koc_edappally', 'Cardiology', 'MBBS, DM (Cardio)', 850],
    // Kerala - Thrissur (3 hospitals)
    ['Dr. Unnikrishnan Menon', 'hosp_ker_thrissur', 'Neurology', 'MBBS, DM (Neuro)', 850],
    ['Dr. Divya Varma', 'hosp_ker_thrissur', 'Pediatrics', 'MBBS, MD (Pediatrics)', 650],
    ['Dr. Thomas Zachariah', 'hosp_tsr_poonkunnam', 'Orthopedics', 'MBBS, MS (Ortho)', 750],
    ['Dr. Asha Abraham', 'hosp_tsr_poonkunnam', 'Nephrology', 'MBBS, DM (Nephro)', 800],
    ['Dr. Ajith Kumar', 'hosp_tsr_mulagunnathukavu', 'General Medicine', 'MBBS, MD', 200],
    ['Dr. Resmi Rajendran', 'hosp_tsr_mulagunnathukavu', 'Obstetrics', 'MBBS, MS (OBG)', 250],
    // Kerala - Kozhikode (3 hospitals)
    ['Dr. Fathima Rasheed', 'hosp_koz_northbay', 'Neurology', 'MBBS, DM (Neuro)', 800],
    ['Dr. Pradeepan Warrier', 'hosp_koz_northbay', 'General Medicine', 'MBBS, MD', 500],
    ['Dr. Shameer Ali', 'hosp_kzd_beach', 'General Medicine', 'MBBS, MD', 200],
    ['Dr. Vidya Karunakaran', 'hosp_kzd_beach', 'Pediatrics', 'MBBS, MD (Pediatrics)', 250],
    ['Dr. Rajeshwari Menon', 'hosp_kzd_thondayad', 'Cardiology', 'MBBS, DM (Cardio)', 850],
    ['Dr. Sreenath Panicker', 'hosp_kzd_thondayad', 'Orthopedics', 'MBBS, MS (Ortho)', 750]
  ];

  extraNames.forEach(([name, hosp, spec, qual, fee], idx) => {
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.+|\.+$/g, '');
    const councilPrefix = /^hosp_blr_/.test(hosp)
      ? 'KMC'
      : /^hosp_(koc|tsr|kzd|koz|ker)_/.test(hosp)
        ? 'TCMC'
        : 'TNMC';
    doctorSeeds.push({
      key: `doc_ext_${idx + 1}`,
      email: `${slug}.${idx + 1}@medibridge.org`,
      name,
      hosp,
      spec,
      qual,
      reg: `${councilPrefix}/${2010 + (idx % 14)}/${String(12000 + idx * 137)}`,
      exp: 5 + (idx % 16),
      fee,
      ver: idx === 11 ? 'UNDER_REVIEW' : idx === 22 ? 'REJECTED' : idx % 5 === 0 ? 'VERIFIED' : 'DEMO_NOT_VERIFIED',
      days: [0, 1, 2, 3, 4, 5, 6]
    });
  });

  console.log(`[Seed] Creating ${doctorSeeds.length} Doctor Profiles across Hospitals...`);
  const doctorsList = [];
  const doctorsByKey = {};
  for (let i = 0; i < doctorSeeds.length; i++) {
    const d = doctorSeeds[i];
    const hDoc = hospitalsMap[d.hosp];
    const userDoc = await upsertUser(`user_${d.key}`, {
      email: d.email,
      phone: `+9198766${String(10000 + i)}`,
      passwordHash: hashes.doctor,
      role: 'doctor',
      hospitalId: hDoc._id
    });
    const schedulePresets = [
      {
        slotDurationMinutes: 30,
        maxDailyCapacity: 16,
        sessions: {
          morning: { enabled: true, start: '09:00', end: '12:00' },
          afternoon: { enabled: true, start: '14:00', end: '16:00' },
          evening: { enabled: true, start: '16:00', end: '18:00' }
        },
        breaks: [{ start: '13:00', end: '14:00' }],
        unavailableDates: []
      },
      {
        slotDurationMinutes: 30,
        maxDailyCapacity: 12,
        sessions: {
          morning: { enabled: true, start: '09:30', end: '12:00' },
          afternoon: { enabled: true, start: '13:30', end: '16:00' },
          evening: { enabled: false, start: '16:00', end: '18:00' }
        },
        breaks: [{ start: '12:00', end: '13:30' }],
        unavailableDates: []
      },
      {
        slotDurationMinutes: 30,
        maxDailyCapacity: 14,
        sessions: {
          morning: { enabled: true, start: '10:00', end: '12:00' },
          afternoon: { enabled: true, start: '14:00', end: '15:30' },
          evening: { enabled: true, start: '16:30', end: '18:30' }
        },
        breaks: [{ start: '13:00', end: '14:00' }],
        unavailableDates: []
      }
    ];
    const docScheduleConfig =
      d.key === 'doc_revathi'
        ? {
            slotDurationMinutes: 30,
            maxDailyCapacity: 20,
            sessions: {
              morning: { enabled: true, start: '09:00', end: '12:00' },
              afternoon: { enabled: true, start: '12:00', end: '16:00' },
              evening: { enabled: true, start: '16:00', end: '20:00' }
            },
            breaks: [{ start: '13:00', end: '14:00' }],
            unavailableDates: []
          }
        : schedulePresets[i % schedulePresets.length];

    const docRecord = await upsertBySeedKey(Doctor, d.key, {
      userId: userDoc._id,
      hospitalId: hDoc._id,
      name: d.name,
      specialty: d.spec,
      qualifications: d.qual,
      regNumber: d.reg,
      verificationStatus: d.ver,
      reviewStage: d.ver === 'VERIFIED' ? 'COMPLETED' : d.ver === 'SUBMITTED' ? 'HOSPITAL_STAGE' : 'NONE',
      verifiedAt: d.ver === 'VERIFIED' ? new Date(Date.now() - 15 * 86400 * 1000) : null,
      experienceYears: d.exp,
      consultationFee: d.fee,
      availableDays: d.days,
      scheduleConfig: docScheduleConfig,
      department: d.spec,
      teleconsultAvailable: true,
      inPersonAvailable: true,
      consultModes: { inPerson: true, teleconsult: true },
      avatarSvg: generateDoctorAvatarSvgDataUri(d.name),
      isActive: true
    });
    doctorsList.push({ ...d, doc: docRecord, user: userDoc, hospDoc: hDoc });
    doctorsByKey[d.key] = { ...d, doc: docRecord, user: userDoc, hospDoc: hDoc };
  }

  console.log('[Seed] Creating 16 Patient Accounts & 22 Family Profiles...');
  const patientSeeds = [
    { key: 'pat_roma', email: 'roma.patient@medibridge.org', name: 'Roma R', phone: '+917904468928', dob: '2004-06-15', gender: 'female', blood: 'B+', scheme: 'private', provider: 'Star Health Allied', policy: 'SH-DEMO-7140' },
    { key: 'pat_ragavi', email: 'ragavi.patient@medibridge.org', name: 'Ragavi R', phone: '+919876500022', dob: '2004-08-10', gender: 'female', blood: 'A+', scheme: 'none' },
    { key: 'pat_rithika', email: 'rithika.patient@medibridge.org', name: 'Rithika KP', phone: '+919876500023', dob: '2004-12-05', gender: 'female', blood: 'AB+', scheme: 'plan_b', provider: 'Coverage Plan B Tamil Nadu', policy: 'CM-DEMO-2201' },
    { key: 'pat_karthik', email: 'karthik.patient@medibridge.org', name: 'Karthik S', phone: '+919876500031', dob: '1989-02-14', gender: 'male', blood: 'O+', scheme: 'plan_a' },
    { key: 'pat_anitha', email: 'anitha.patient@medibridge.org', name: 'Anitha K', phone: '+919876500032', dob: '1991-07-21', gender: 'female', blood: 'B+', scheme: 'plan_b' },
    { key: 'pat_meena', email: 'meena.patient@medibridge.org', name: 'Meena M', phone: '+919876500033', dob: '1978-11-03', gender: 'female', blood: 'A+', scheme: 'plan_b' },
    { key: 'pat_suresh', email: 'suresh.patient@medibridge.org', name: 'Suresh Babu V', phone: '+919876500034', dob: '1982-04-18', gender: 'male', blood: 'O-', scheme: 'private' },
    { key: 'pat_lakshmi', email: 'lakshmi.patient@medibridge.org', name: 'Lakshmi Narayanan', phone: '+919876500035', dob: '1967-09-29', gender: 'female', blood: 'B-', scheme: 'plan_b' },
    { key: 'pat_arjun', email: 'arjun.patient@medibridge.org', name: 'Arjun Krishna', phone: '+919876500036', dob: '1995-01-12', gender: 'male', blood: 'A+', scheme: 'none' },
    { key: 'pat_divya', email: 'divya.patient@medibridge.org', name: 'Divya Bharathi', phone: '+919876500037', dob: '1993-05-27', gender: 'female', blood: 'O+', scheme: 'private' },
    { key: 'pat_murugan', email: 'murugan.patient@medibridge.org', name: 'Murugesan T', phone: '+919876500038', dob: '1974-08-09', gender: 'male', blood: 'AB+', scheme: 'plan_a' },
    { key: 'pat_saravanan', email: 'saravanan.patient@medibridge.org', name: 'Saravanan K', phone: '+919876500039', dob: '1986-12-19', gender: 'male', blood: 'B+', scheme: 'plan_b' },
    { key: 'pat_revathi_p', email: 'revathi.p@medibridge.org', name: 'Revathi Balasubramanian', phone: '+919876500040', dob: '1979-03-25', gender: 'female', blood: 'O+', scheme: 'plan_b' },
    { key: 'pat_vijay', email: 'vijay.patient@medibridge.org', name: 'Vijayakumar R', phone: '+919876500041', dob: '1965-10-08', gender: 'male', blood: 'A-', scheme: 'plan_a' },
    { key: 'pat_nandhini', email: 'nandhini.patient@medibridge.org', name: 'Nandhini P', phone: '+919876500042', dob: '1999-06-30', gender: 'female', blood: 'B+', scheme: 'none' },
    { key: 'pat_harish', email: 'harish.patient@medibridge.org', name: 'Harishankar G', phone: '+919876500043', dob: '1988-09-17', gender: 'male', blood: 'O+', scheme: 'private' }
  ];

  const patientsByKey = {};
  const allProfiles = [];
  for (const p of patientSeeds) {
    const uDoc = await upsertUser(`user_${p.key}`, {
      email: p.email,
      phone: p.phone,
      passwordHash: hashes.patient,
      role: 'patient'
    });
    const prof = await upsertBySeedKey(PatientProfile, `prof_${p.key}_self`, {
      userId: uDoc._id,
      fullName: p.name,
      dateOfBirth: new Date(p.dob),
      gender: p.gender,
      bloodGroup: p.blood,
      phone: p.phone,
      relationship: 'self',
      insurance: p.provider ? { provider: p.provider, policyNumber: p.policy, schemeType: p.scheme } : { schemeType: p.scheme || 'none' },
      isDefault: true
    });
    patientsByKey[p.key] = { user: uDoc, selfProfile: prof };
    allProfiles.push({ user: uDoc, profile: prof });
  }

  // Family dependents
  const romaFatherProfile = await upsertBySeedKey(PatientProfile, 'prof_roma_father', {
    userId: patientsByKey.pat_roma.user._id,
    fullName: 'Rengadurai K (Father)',
    dateOfBirth: new Date('1970-03-22'),
    gender: 'male',
    bloodGroup: 'O+',
    phone: '+919443322110',
    relationship: 'parent',
    insurance: { provider: 'Chief Minister Comprehensive Scheme', policyNumber: 'Coverage Plan B-DEMO-0982', schemeType: 'plan_b' },
    emergencyContact: { name: 'Roma R (Optional Emergency Nominee)', phone: '+917904468928', relationship: 'daughter' },
    isDefault: false
  });
  const romaDaughterProfile = await upsertBySeedKey(PatientProfile, 'prof_roma_child', {
    userId: patientsByKey.pat_roma.user._id,
    fullName: 'Ananya R (Daughter)',
    dateOfBirth: new Date('2019-01-12'),
    gender: 'female',
    bloodGroup: 'B+',
    phone: '+917904468928',
    relationship: 'child',
    emergencyContact: { name: 'Roma R (Parent Contact)', phone: '+917904468928', relationship: 'other' },
    isDefault: false
  });
  const karthikMotherProfile = await upsertBySeedKey(PatientProfile, 'prof_karthik_parent', {
    userId: patientsByKey.pat_karthik.user._id,
    fullName: 'Saraswathi S (Mother)',
    dateOfBirth: new Date('1961-05-11'),
    gender: 'female',
    bloodGroup: 'O+',
    phone: '+919876500049',
    relationship: 'parent',
    insurance: { provider: 'Coverage Plan A Beneficiary Card', policyNumber: 'Coverage Plan A-DEMO-3302', schemeType: 'plan_a' },
    isDefault: false
  });
  const anithaSpouseProfile = await upsertBySeedKey(PatientProfile, 'prof_anitha_spouse', {
    userId: patientsByKey.pat_anitha.user._id,
    fullName: 'Praveen Kumar (Spouse)',
    dateOfBirth: new Date('1988-11-19'),
    gender: 'male',
    bloodGroup: 'A+',
    phone: '+919876500050',
    relationship: 'spouse',
    isDefault: false
  });
  allProfiles.push(
    { user: patientsByKey.pat_roma.user, profile: romaFatherProfile },
    { user: patientsByKey.pat_roma.user, profile: romaDaughterProfile },
    { user: patientsByKey.pat_karthik.user, profile: karthikMotherProfile },
    { user: patientsByKey.pat_anitha.user, profile: anithaSpouseProfile }
  );

  console.log('[Seed] Creating Services & Shared MRI Resources...');
  const kmchMriResource = await upsertBySeedKey(SharedResource, 'res_kmch_mri', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    name: 'Siemens Magnetom Vida 3T MRI Scanner',
    type: 'scanner_mri',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    dailyCapacity: 16
  });
  const mriServiceKmch = await upsertBySeedKey(Service, 'srv_kmch_mri', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    name: 'MRI Brain with Contrast (3T)',
    code: 'SRV-RAD-MRI-3T',
    category: 'radiology',
    specialty: 'Radiology',
    price: 6500,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    sharedResourceId: kmchMriResource._id,
    slotDurationMinutes: 45
  });
  const psgMriService = await upsertBySeedKey(Service, 'srv_psg_mri', {
    hospitalId: hospitalsMap.hosp_psg._id,
    name: 'MRI Brain & Whole Spine (1.5T)',
    code: 'SRV-PSG-MRI-15T',
    category: 'radiology',
    specialty: 'Radiology',
    price: 4800,
    operatingDays: [1, 2, 3, 4, 5] // No open MRI slots seeded for PSG (Scenario 5: no slots!)
  });
  const pollachiMriService = await upsertBySeedKey(Service, 'srv_pollachi_mri', {
    hospitalId: hospitalsMap.hosp_pollachi._id,
    name: 'MRI District Referral Screening (1.5T)',
    code: 'SRV-POL-MRI',
    category: 'radiology',
    specialty: 'Radiology',
    price: 2200,
    operatingDays: [0, 1, 2, 3, 4, 5, 6]
  });

  // Ensure every hospital has Consultation Services matching its doctors' specialties
  const serviceByHospSpec = {};
  for (const h of hospitalSpecs) {
    const hDoc = hospitalsMap[h.key];
    for (const dept of h.departments) {
      const sKey = `${h.key}_${dept.toLowerCase().replace(/[^a-z]+/g, '_')}`;
      const srv = await upsertBySeedKey(Service, `srv_${sKey}`, {
        hospitalId: hDoc._id,
        name: `${dept} Specialist OPD`,
        code: `SRV-${sKey.toUpperCase().slice(0, 14)}`,
        category: 'consultation',
        specialty: dept,
        price: h.type === 'phc' ? 100 : h.type === 'district_hq' ? 200 : 700,
        operatingDays: [0, 1, 2, 3, 4, 5, 6]
      });
      serviceByHospSpec[`${h.key}:${dept}`] = srv;
    }
  }
  const teleCardioService = await upsertBySeedKey(Service, 'srv_kmch_tele_cardio', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    name: 'Cardiology Teleconsultation',
    code: 'SRV-CARD-TELE',
    category: 'consultation',
    specialty: 'Cardiology',
    price: 600,
    operatingDays: [0, 1, 2, 3, 4, 5, 6]
  });

  console.log('[Seed] Creating Scripted Scenarios & 135+ Consistent Appointments...');
  const todayStr = istDateStr(0);
  const tomorrowStr = istDateStr(1);
  const dayAfterStr = istDateStr(2);
  const nextWeekStr = istDateStr(5);

  // Scenario 5 MRI slots: KMCH AVAILABLE (today + tomorrow), Pollachi STALE hospital with 1 AVAILABLE MRI slot, PSG 0 MRI slots
  await upsertBySeedKey(Slot, 'slot_mri_kmch_1', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    serviceId: mriServiceKmch._id,
    sharedResourceId: kmchMriResource._id,
    date: todayStr,
    startTime: '14:00',
    endTime: '14:45',
    type: 'procedure_scan',
    status: 'AVAILABLE'
  });
  await upsertBySeedKey(Slot, 'slot_mri_kmch_2', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    serviceId: mriServiceKmch._id,
    sharedResourceId: kmchMriResource._id,
    date: todayStr,
    startTime: '15:00',
    endTime: '15:45',
    type: 'procedure_scan',
    status: 'AVAILABLE'
  });
  await upsertBySeedKey(Slot, 'slot_mri_pollachi_1', {
    hospitalId: hospitalsMap.hosp_pollachi._id,
    serviceId: pollachiMriService._id,
    date: tomorrowStr,
    startTime: '11:00',
    endTime: '11:45',
    type: 'procedure_scan',
    status: 'AVAILABLE'
  });

  // Scenario 1: Last-slot race between Roma & Ragavi (Tomorrow 11:30 AM with Dr. Revathi)
  const kmchCardioSrv = serviceByHospSpec['hosp_kmch:Cardiology'];
  await upsertBySeedKey(Slot, 'slot_race_revathi', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_revathi.doc._id,
    serviceId: kmchCardioSrv._id,
    date: tomorrowStr,
    startTime: '11:30',
    endTime: '12:00',
    type: 'consultation_in_person',
    status: 'AVAILABLE'
  });

  // Scenario 2: Dr. K. Sundaram leave tomorrow affecting Rengadurai K & Rithika KP
  const leaveEventId = `LV-${tomorrowStr.replace(/-/g, '')}-DEMO`;
  const erodeLeaveEventId = `LV-${dayAfterStr.replace(/-/g, '')}-ERO`;
  await DoctorLeave.deleteMany({ eventId: leaveEventId, seedKey: { $ne: 'leave_sundaram_demo' } });
  await DoctorLeave.deleteMany({ eventId: erodeLeaveEventId, seedKey: { $ne: 'leave_erode_demo' } });
  await upsertBySeedKey(DoctorLeave, 'leave_sundaram_demo', {
    eventId: leaveEventId,
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    startDate: tomorrowStr,
    endDate: tomorrowStr,
    reason: 'Hospital Cardiology Peer Review Board',
    affectedAppointmentsCount: 2,
    recordedBy: adminUsers.hosp_kmch._id
  });
  await upsertBySeedKey(DoctorLeave, 'leave_erode_demo', {
    eventId: erodeLeaveEventId,
    hospitalId: hospitalsMap.hosp_tiruppur_gh._id,
    doctorId: doctorsByKey.doc_ext_21.doc._id,
    startDate: dayAfterStr,
    endDate: dayAfterStr,
    reason: 'Regional Medical CME Symposium',
    affectedAppointmentsCount: 0,
    recordedBy: adminUsers.hosp_tiruppur_gh._id
  });

  await upsertBySeedKey(DoctorLeaveRequest, 'leave_req_submitted_lavanya', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_lavanya.doc._id,
    startDate: istDateStr(8),
    endDate: istDateStr(9),
    daysCount: 2,
    leaveType: 'Conference / Academic',
    reason: 'Annual Neurology CME Seminar (Synthetic Demo)',
    status: 'SUBMITTED'
  });

  await upsertBySeedKey(DoctorLeaveRequest, 'leave_req_declined_prakash', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_prakash.doc._id,
    startDate: istDateStr(-15),
    endDate: istDateStr(-15),
    daysCount: 1,
    leaveType: 'Casual / Personal Leave',
    reason: 'Personal leave during Orthopedics OPD shift (Synthetic Demo)',
    adminNotes: 'Declined to maintain Orthopedics OPD coverage (Synthetic Demo).',
    reviewedBy: adminUsers.hosp_kmch._id,
    status: 'DECLINED'
  });

  const slotSundaramB1 = await upsertBySeedKey(Slot, 'slot_sundaram_blk1', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    serviceId: kmchCardioSrv._id,
    date: tomorrowStr,
    startTime: '09:30',
    endTime: '10:00',
    status: 'BLOCKED_LEAVE'
  });
  const slotSundaramB2 = await upsertBySeedKey(Slot, 'slot_sundaram_blk2', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    serviceId: kmchCardioSrv._id,
    date: tomorrowStr,
    startTime: '10:00',
    endTime: '10:30',
    status: 'BLOCKED_LEAVE'
  });
  const slotRevathiSug = await upsertBySeedKey(Slot, 'slot_revathi_suggested', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_revathi.doc._id,
    serviceId: kmchCardioSrv._id,
    date: tomorrowStr,
    startTime: '10:30',
    endTime: '11:00',
    status: 'AVAILABLE'
  });
  await upsertBySeedKey(Slot, 'slot_sundaram_future', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    serviceId: kmchCardioSrv._id,
    date: nextWeekStr,
    startTime: '10:00',
    endTime: '10:30',
    status: 'AVAILABLE'
  });

  // 2 Reassignment Pending Appointments
  await upsertBySeedKey(Appointment, 'appt_leave_1', {
    referenceNumber: `MB-${tomorrowStr.replace(/-/g, '')}-LEAV1`,
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    serviceId: kmchCardioSrv._id,
    slotId: slotSundaramB1._id,
    patientProfileId: romaFatherProfile._id,
    date: tomorrowStr,
    startTime: '09:30',
    endTime: '10:00',
    consultationFee: 800,
    status: 'REASSIGNMENT_PENDING',
    reassignmentDetails: {
      originalDoctorId: doctorsByKey.doc_sundaram.doc._id,
      eventId: leaveEventId,
      reason: 'Hospital Cardiology Peer Review Board',
      suggestedDoctorId: doctorsByKey.doc_revathi.doc._id,
      suggestedSlotId: slotRevathiSug._id,
      deadlineAt: new Date(Date.now() + 24 * 3600 * 1000),
      resolutionChoice: 'NONE'
    }
  });
  await upsertBySeedKey(Appointment, 'appt_leave_2', {
    referenceNumber: `MB-${tomorrowStr.replace(/-/g, '')}-LEAV2`,
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    serviceId: kmchCardioSrv._id,
    slotId: slotSundaramB2._id,
    patientProfileId: patientsByKey.pat_rithika.selfProfile._id,
    date: tomorrowStr,
    startTime: '10:00',
    endTime: '10:30',
    consultationFee: 800,
    status: 'REASSIGNMENT_PENDING',
    reassignmentDetails: {
      originalDoctorId: doctorsByKey.doc_sundaram.doc._id,
      eventId: leaveEventId,
      reason: 'Hospital Cardiology Peer Review Board',
      suggestedDoctorId: doctorsByKey.doc_revathi.doc._id,
      suggestedSlotId: null,
      deadlineAt: new Date(Date.now() + 24 * 3600 * 1000),
      resolutionChoice: 'NONE'
    }
  });

  // Pre-seeded live Teleconsult for Roma's Father today
  const teleSlot = await upsertBySeedKey(Slot, 'slot_tele_demo', {
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_revathi.doc._id,
    serviceId: teleCardioService._id,
    date: todayStr,
    startTime: '16:00',
    endTime: '16:30',
    type: 'consultation_tele',
    status: 'BOOKED'
  });
  const teleAppt = await upsertBySeedKey(Appointment, 'appt_tele_demo', {
    referenceNumber: `MB-${todayStr.replace(/-/g, '')}-TELE`,
    hospitalId: hospitalsMap.hosp_kmch._id,
    doctorId: doctorsByKey.doc_revathi.doc._id,
    serviceId: teleCardioService._id,
    slotId: teleSlot._id,
    patientProfileId: romaFatherProfile._id,
    date: todayStr,
    startTime: '16:00',
    endTime: '16:30',
    type: 'consultation_tele',
    consultationFee: 600,
    status: 'CONFIRMED'
  });
  await Slot.updateOne({ _id: teleSlot._id }, { $set: { bookedAppointmentId: teleAppt._id } });

  // Bulk structured Appointments (132+ total across all statuses) + Available Multi-Session Slots
  // Track occupied (profileId + date + time) and (doc + doctorId + date + time) so ZERO overlaps ever occur
  const usedProfileSlots = new Set([
    `${romaFatherProfile._id}:${tomorrowStr}:09:30`,
    `${patientsByKey.pat_rithika.selfProfile._id}:${tomorrowStr}:10:00`,
    `${romaFatherProfile._id}:${todayStr}:16:00`,
    `doc:${doctorsByKey.doc_revathi.doc._id}:${todayStr}:16:00`,
    `doc:${doctorsByKey.doc_revathi.doc._id}:${tomorrowStr}:10:30`,
    `doc:${doctorsByKey.doc_revathi.doc._id}:${tomorrowStr}:11:30`,
    `doc:${doctorsByKey.doc_sundaram.doc._id}:${tomorrowStr}:09:30`,
    `doc:${doctorsByKey.doc_sundaram.doc._id}:${tomorrowStr}:10:00`,
    `doc:${doctorsByKey.doc_sundaram.doc._id}:${nextWeekStr}:10:00`
  ]);

  const timeBands = [
    ['09:00', '09:30'],
    ['09:30', '10:00'],
    ['10:00', '10:30'],
    ['10:30', '11:00'],
    ['11:00', '11:30'],
    ['14:00', '14:30'],
    ['14:30', '15:00'],
    ['15:00', '15:30'],
    ['16:30', '17:00']
  ];

  // Seed 132 varied appointments across statuses cleanly anchored in Slot
  const pastStatuses = ['COMPLETED', 'COMPLETED', 'COMPLETED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED'];
  const todayStatuses = ['CHECKED_IN', 'IN_CONSULTATION', 'CONFIRMED', 'CONFIRMED'];
  const futureStatuses = ['CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'RESERVED', 'CANCELLED'];

  const eligibleDoctors = doctorsList.filter(
    (d) => d.hospDoc.approvalStatus === 'APPROVED' && d.hospDoc.accountStatus === 'ACTIVE' && ['VERIFIED', 'DEMO_NOT_VERIFIED'].includes(d.ver)
  );

  let createdAppts = 0;
  let attempts = 0;
  while (createdAppts < 130 && attempts < 400) {
    const idx = attempts++;
    const dItem = eligibleDoctors[idx % eligibleDoctors.length];
    const srv = serviceByHospSpec[`${dItem.hosp}:${dItem.spec}`] || serviceByHospSpec[`${dItem.hosp}:${dItem.hospDoc.departments[0]}`];
    if (!srv) continue;

    const bucket = idx % 10;
    let status;
    let dOffset;
    if (bucket < 5) {
      // Past appointments
      status = pastStatuses[idx % pastStatuses.length];
      dOffset = -2 - (idx % 25);
    } else if (bucket === 5) {
      status = todayStatuses[idx % todayStatuses.length];
      dOffset = 0;
    } else {
      status = futureStatuses[idx % futureStatuses.length];
      dOffset = 2 + (idx % 12);
    }

    const apptDate = bucket === 5
      ? todayStr
      : (status === 'COMPLETED' || status === 'NO_SHOW')
        ? prevMatchingDayStr(-((idx % 20) + 1), dItem.days)
        : nextMatchingDayStr(dOffset, dItem.days);

    const finalApptDate = apptDate;
    if ((status === 'COMPLETED' || status === 'NO_SHOW') && finalApptDate >= todayStr) continue;
    if (!dItem.days.includes(getDayOfWeek(finalApptDate))) continue;

    const timeIdx = (Math.floor(idx / eligibleDoctors.length) + 4) % timeBands.length;
    const [startTime, endTime] = timeBands[timeIdx];
    const profObj = allProfiles[(idx * 3 + 1) % allProfiles.length];
    const lockKey = `${profObj.profile._id}:${finalApptDate}:${startTime}`;
    if (usedProfileSlots.has(lockKey)) continue;
    if (dItem.key === 'doc_sundaram' && finalApptDate === tomorrowStr) continue;
    // Also ensure same doctor isn't double-booked on the exact same slot key
    const docLockKey = `doc:${dItem.doc._id}:${finalApptDate}:${startTime}`;
    if (usedProfileSlots.has(docLockKey)) continue;
    usedProfileSlots.add(lockKey);
    usedProfileSlots.add(docLockKey);

    const slotStatus = status === 'CANCELLED' || status === 'RESCHEDULED'
      ? 'AVAILABLE'
      : status === 'RESERVED'
        ? 'HOLD'
        : 'BOOKED';

    const seedSlot = await upsertBySeedKey(Slot, `slot_hist_${createdAppts}`, {
      hospitalId: dItem.hospDoc._id,
      doctorId: dItem.doc._id,
      serviceId: srv._id,
      date: finalApptDate,
      startTime,
      endTime,
      type: idx % 4 === 0 ? 'consultation_tele' : 'consultation_in_person',
      status: slotStatus,
      holdExpiresAt: slotStatus === 'HOLD' ? new Date(Date.now() + 20 * 60 * 1000) : null,
      heldByPatientId: slotStatus === 'HOLD' ? profObj.profile._id : null
    });

    const appt = await upsertBySeedKey(Appointment, `appt_bulk_${createdAppts}`, {
      referenceNumber: `MB-${finalApptDate.replace(/-/g, '')}-D${String(createdAppts).padStart(3, '0')}`,
      hospitalId: dItem.hospDoc._id,
      doctorId: dItem.doc._id,
      serviceId: srv._id,
      slotId: seedSlot._id,
      patientProfileId: profObj.profile._id,
      date: finalApptDate,
      startTime,
      endTime,
      type: seedSlot.type,
      consultationFee: dItem.fee,
      schemeApplied: profObj.profile.insurance?.schemeType || 'none',
      status,
      statusHistory: [
        { fromStatus: 'RESERVED', toStatus: status, reason: `Synthetic demo seed appointment (${status})`, changedBy: profObj.user._id, timestamp: new Date() }
      ],
      version: 1
    });

    if (slotStatus === 'BOOKED') {
      await Slot.updateOne({ _id: seedSlot._id }, { $set: { bookedAppointmentId: appt._id } });
    }
    createdAppts++;
  }

  // Generate multi-session (Morning, Afternoon, Evening) available slots for every active doctor
  const slotBulkOps = [];
  for (const dItem of doctorsList) {
    if (dItem.hospDoc.approvalStatus !== 'APPROVED' || dItem.hospDoc.accountStatus !== 'ACTIVE') continue;
    if (!['VERIFIED', 'DEMO_NOT_VERIFIED'].includes(dItem.ver)) continue;

    const srv = serviceByHospSpec[`${dItem.hosp}:${dItem.spec}`] || serviceByHospSpec[`${dItem.hosp}:${dItem.hospDoc.departments[0]}`];
    if (!srv) continue;

    const windows = buildDailyWindowsFromConfig(dItem.doc.scheduleConfig);
    const candidateDates = [];
    for (let offset = dItem.key === 'doc_sundaram' ? 2 : 0; offset <= 5 && candidateDates.length < 3; offset++) {
      const candidateStr = istDateStr(offset);
      if (dItem.key === 'doc_sundaram' && candidateStr === tomorrowStr) continue;
      if (dItem.key === 'doc_ext_21' && candidateStr === dayAfterStr) continue;
      if (!dItem.days.includes(getDayOfWeek(candidateStr))) continue;
      candidateDates.push(candidateStr);
    }

    for (const dStr of candidateDates) {
      windows.forEach(([sTime, eTime], wIdx) => {
        const docKey = `doc:${dItem.doc._id}:${dStr}:${sTime}`;
        if (usedProfileSlots.has(docKey)) return;
        usedProfileSlots.add(docKey);
        const seedKey = `slot_open_${dItem.key}_${dStr}_${sTime.replace(':', '')}`;
        slotBulkOps.push({
          updateOne: {
            filter: { seedKey },
            update: {
              $set: {
                hospitalId: dItem.hospDoc._id,
                doctorId: dItem.doc._id,
                serviceId: srv._id,
                date: dStr,
                startTime: sTime,
                endTime: eTime,
                type: wIdx % 4 === 3 ? 'consultation_tele' : 'consultation_in_person',
                status: 'AVAILABLE',
                isDemo: true,
                seedKey
              }
            },
            upsert: true
          }
        });
      });
    }
  }
  if (slotBulkOps.length > 0) {
    await Slot.bulkWrite(slotBulkOps, { ordered: false });
  }
  console.log(`[Seed] Generated ${slotBulkOps.length} multi-session available slots across ${doctorsList.length} doctors.`);

  console.log(`[Seed] Created ${createdAppts + 3} Appointments across all 9 statuses.`);

  console.log('[Seed] Creating Referrals across all 11 statuses (Scenario 3)...');
  const completedConsultAppt = await Appointment.findOne({ isDemo: true, status: 'COMPLETED' }).lean();
  const referralStatuses = [
    'SENT', 'RECEIVED', 'UNDER_REVIEW', 'ACCEPTED', 'PATIENT_NOTIFIED',
    'ARRIVED', 'COMPLETED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'TRANSFERRED'
  ];

  for (let rIdx = 0; rIdx < referralStatuses.length; rIdx++) {
    const rStatus = referralStatuses[rIdx];
    const targetDoc = rStatus === 'ACCEPTED' ? romaFatherProfile : allProfiles[(rIdx + 2) % allProfiles.length].profile;
    const refNumber = rStatus === 'ACCEPTED' ? `REF-${todayStr.replace(/-/g, '')}-DEMO` : `REF-${todayStr.replace(/-/g, '')}-${String(rIdx + 10).padStart(3, '0')}`;
    const recHosp = rStatus === 'COMPLETED' ? hospitalsMap.hosp_tiruppur_gh : hospitalsMap.hosp_kmch;

    await upsertBySeedKey(Referral, `ref_status_${rStatus.toLowerCase()}`, {
      referralNumber: refNumber,
      dedupeKey: `SEED_REF_KEY_${rStatus}`,
      patientProfileId: targetDoc._id,
      referringHospitalId: hospitalsMap.hosp_pollachi._id,
      referringDoctorId: doctorsByKey.doc_arumugam.doc._id,
      receivingHospitalId: recHosp._id,
      targetSpecialty: rStatus === 'COMPLETED' ? 'General Medicine' : 'Cardiology',
      clinicalSummary: `Synthetic referral case in ${rStatus} stage for rural-to-tertiary specialty coordination (Synthetic Data).`,
      priority: rIdx % 3 === 0 ? 'CRITICAL' : rIdx % 2 === 0 ? 'URGENT' : 'ROUTINE',
      initialTeleconsultAppointmentId: rStatus === 'COMPLETED' && completedConsultAppt ? completedConsultAppt._id : null,
      status: rStatus,
      assignedCityDoctorId: ['ACCEPTED', 'PATIENT_NOTIFIED', 'ARRIVED', 'COMPLETED'].includes(rStatus)
        ? doctorsByKey.doc_sundaram.doc._id
        : null,
      responseDeadlineAt: rStatus === 'EXPIRED' ? new Date(Date.now() - 12 * 3600 * 1000) : new Date(Date.now() + 48 * 3600 * 1000),
      patientConfirmedAt: ['PATIENT_NOTIFIED', 'ARRIVED', 'COMPLETED'].includes(rStatus) ? new Date(Date.now() - 2 * 3600 * 1000) : null,
      alternativeHospitals: rStatus === 'REJECTED' ? [
        { hospitalId: hospitalsMap.hosp_psg._id, suggestedReason: 'Nearest verified tertiary backup (PSG)' },
        { hospitalId: hospitalsMap.hosp_tiruppur_gh._id, suggestedReason: 'Regional government referral hub' },
        { hospitalId: hospitalsMap.hosp_blr_indira._id, suggestedReason: 'Bangalore tertiary specialty desk' }
      ] : [],
      journeyMetrics: {
        sentAt: new Date(Date.now() - 8 * 3600 * 1000),
        receivedAt: rStatus !== 'SENT' ? new Date(Date.now() - 6 * 3600 * 1000) : null,
        acceptedAt: ['ACCEPTED', 'PATIENT_NOTIFIED', 'ARRIVED', 'COMPLETED'].includes(rStatus) ? new Date(Date.now() - 4 * 3600 * 1000) : null,
        arrivedAt: ['ARRIVED', 'COMPLETED'].includes(rStatus) ? new Date(Date.now() - 2 * 3600 * 1000) : null,
        completedAt: rStatus === 'COMPLETED' ? new Date(Date.now() - 1 * 3600 * 1000) : null,
        sentToReceivedMinutes: rStatus !== 'SENT' ? 120 : null,
        arrivalToCompletionMinutes: rStatus === 'COMPLETED' ? 60 : null
      },
      statusHistory: [
        { fromStatus: 'INITIATED', toStatus: rStatus, reason: `Synthetic demo seed in status ${rStatus}`, changedBy: adminUsers.hosp_kmch._id, timestamp: new Date() }
      ]
    });
  }

  console.log('[Seed] Creating Synthetic Health Vault Records, 24h Consent (Scenario 4) & Notifications...');
  const buildSyntheticPdfBuffer = ({ key, title, category, issuerHospital, issuerDoctor }) => {
    const clean = (value) => String(value || '').replace(/[()\\]/g, ' ');
    const textCommands = [
      'BT',
      '/F1 14 Tf',
      '50 750 Td',
      `(MediBridge Health Vault - Synthetic Demo File) Tj`,
      '0 -24 Td',
      '/F1 11 Tf',
      `(Document: ${clean(title)}) Tj`,
      '0 -18 Td',
      `(Category: ${clean(category)} | Record Key: ${clean(key)}) Tj`,
      '0 -18 Td',
      `(Issuer Facility: ${clean(issuerHospital)}) Tj`,
      '0 -18 Td',
      `(Clinician: ${clean(issuerDoctor)}) Tj`,
      '0 -18 Td',
      '(Notice: Synthetic demonstration document only. Not clinical data.) Tj',
      'ET'
    ].join('\n');
    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
      `4 0 obj\n<< /Length ${Buffer.byteLength(textCommands, 'utf8')} >>\nstream\n${textCommands}\nendstream\nendobj\n`,
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += obj;
    }
    const xrefOffset = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let idx = 1; idx <= objects.length; idx += 1) {
      pdf += `${String(offsets[idx]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(pdf, 'utf8');
  };

  const vaultFixtures = [
    { key: 'vault_roma_father_mri', profile: romaFatherProfile, owner: patientsByKey.pat_roma.user, title: 'Cardiac MRI Contrast Assessment (Synthetic)', cat: 'radiology_scan', fname: 'MRI_Cardiac_Evaluation_Synthetic.pdf', issuerHospital: 'Kovai Medical Center & Hospital (KMCH)', issuerDoctor: 'Dr. M. Revathi' },
    { key: 'vault_roma_lipid', profile: patientsByKey.pat_roma.selfProfile, owner: patientsByKey.pat_roma.user, title: 'Comprehensive Lipid Profile & Fasting Glucose (Synthetic)', cat: 'lab_report', fname: 'Lipid_Panel_Synthetic.pdf', issuerHospital: 'Kovai Medical Center & Hospital (KMCH)', issuerDoctor: 'Dr. K. Sundaram' },
    { key: 'vault_roma_ecg', profile: patientsByKey.pat_roma.selfProfile, owner: patientsByKey.pat_roma.user, title: '12-Lead ECG Cardiology Summary (Synthetic)', cat: 'cardiology', fname: 'ECG_Tracing_Synthetic.pdf', issuerHospital: 'PSG Institute of Medical Sciences & Research', issuerDoctor: 'Dr. K. Sundaram' },
    { key: 'vault_ragavi_cbc', profile: patientsByKey.pat_ragavi.selfProfile, owner: patientsByKey.pat_ragavi.user, title: 'Complete Blood Count & Wellness Panel (Synthetic)', cat: 'lab_report', fname: 'CBC_Wellness_Synthetic.pdf', issuerHospital: 'PSG Institute of Medical Sciences & Research', issuerDoctor: 'Dr. K. Sundaram' },
    { key: 'vault_rithika_rx', profile: patientsByKey.pat_rithika.selfProfile, owner: patientsByKey.pat_rithika.user, title: 'Outpatient Cardiology Prescription (Synthetic)', cat: 'prescription', fname: 'Cardio_Rx_Synthetic.pdf', issuerHospital: 'Sri Ramakrishna Hospital, Coimbatore', issuerDoctor: 'Dr. Prakash R' }
  ];

  const vaultDocs = {};
  for (const vf of vaultFixtures) {
    const pdfBuffer = buildSyntheticPdfBuffer({
      key: vf.key,
      title: vf.title,
      category: vf.cat,
      issuerHospital: vf.issuerHospital,
      issuerDoctor: vf.issuerDoctor
    });
    const saved = vaultStorageService.saveFile(pdfBuffer, vf.fname, 'application/pdf');
    vaultDocs[vf.key] = await upsertBySeedKey(HealthRecord, vf.key, {
      patientProfileId: vf.profile._id,
      ownerUserId: vf.owner._id,
      title: vf.title,
      category: vf.cat,
      fileKey: saved.fileKey,
      fileName: vf.fname,
      mimeType: 'application/pdf',
      fileSizeBytes: saved.fileSizeBytes,
      sha256Hash: saved.sha256Hash,
      version: 1,
      metadata: {
        synthetic: true,
        issuerHospital: vf.issuerHospital,
        issuerDoctor: vf.issuerDoctor
      }
    });
  }

  // Scenario 4: Active 24h consent to Dr. Revathi (ready for live revoke demo) + 1 historical revoked consent
  const activeConsent = await upsertBySeedKey(ConsentArtifact, 'consent_roma_father_24h', {
    patientProfileId: romaFatherProfile._id,
    ownerUserId: patientsByKey.pat_roma.user._id,
    grantedToDoctorId: doctorsByKey.doc_revathi.doc._id,
    grantedToHospitalId: hospitalsMap.hosp_kmch._id,
    allowedRecordIds: [vaultDocs.vault_roma_father_mri._id],
    purpose: 'Pre-referral Teleconsultation & Cardiac Risk Stratification (Synthetic)',
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    revokedAt: null
  });
  await upsertBySeedKey(ConsentArtifact, 'consent_roma_revoked_hist', {
    patientProfileId: patientsByKey.pat_roma.selfProfile._id,
    ownerUserId: patientsByKey.pat_roma.user._id,
    grantedToDoctorId: doctorsByKey.doc_sundaram.doc._id,
    grantedToHospitalId: hospitalsMap.hosp_kmch._id,
    allowedRecordIds: [vaultDocs.vault_roma_lipid._id],
    purpose: 'Completed Lipid Review',
    status: 'REVOKED',
    expiresAt: new Date(Date.now() - 48 * 3600 * 1000),
    revokedAt: new Date(Date.now() - 40 * 3600 * 1000),
    revocationReason: 'Consultation completed'
  });

  const existingPal = await PatientAccessLog.findOne({ seedKey: 'pal_demo_1' });
  if (!existingPal) {
    await PatientAccessLog.create({
      seedKey: 'pal_demo_1',
      isDemo: true,
      patientProfileId: romaFatherProfile._id,
      healthRecordId: vaultDocs.vault_roma_father_mri._id,
      consentArtifactId: activeConsent._id,
      actorId: doctorsByKey.doc_revathi.user._id,
      actorRole: 'doctor',
      actorName: doctorsByKey.doc_revathi.name,
      action: 'VIEW_METADATA',
      accessGranted: true,
      clinicalPurpose: activeConsent.purpose,
      timestamp: new Date(Date.now() - 30 * 60 * 1000)
    });
  }

  // Seed doctor-created FollowUp records (explicit single source of truth for Patient Follow-ups tab)
  const completedNote = completedConsultAppt
    ? await ConsultationNote.findOneAndUpdate(
        { appointmentId: completedConsultAppt._id, doctorId: completedConsultAppt.doctorId },
        {
          $set: {
            patientProfileId: completedConsultAppt.patientProfileId,
            hospitalId: completedConsultAppt.hospitalId,
            content: 'Resting ECG shows sinus rhythm at 72 bpm; blood pressure 122/78 mmHg. Continue regular light walks.',
            isDraft: false,
            savedAt: new Date(Date.now() - 3 * 86400 * 1000)
          }
        },
        { upsert: true, new: true }
      )
    : null;

  await upsertBySeedKey(FollowUp, 'fu_roma_cardio_upcoming', {
    patientProfileId: patientsByKey.pat_roma.selfProfile._id,
    doctorId: doctorsByKey.doc_sundaram.doc._id,
    hospitalId: hospitalsMap.hosp_kmch._id,
    appointmentId: null,
    title: 'Post-Consultation Cardiology Review',
    scheduledDate: istDateStr(3),
    scheduledTime: '10:30',
    mode: 'teleconsult',
    instructions: 'Maintain a 7-day morning blood pressure log and continue prescribed medication.',
    carePlanGoals: ['Morning BP log before follow-up', '15-minute daily brisk walk'],
    clinicalSummary: '',
    priority: 'HIGH_PRIORITY',
    status: 'SCHEDULED',
    createdByDoctorUserId: doctorsByKey.doc_sundaram.user._id
  });

  await upsertBySeedKey(FollowUp, 'fu_roma_completed_review', {
    patientProfileId: patientsByKey.pat_roma.selfProfile._id,
    doctorId: doctorsByKey.doc_revathi.doc._id,
    hospitalId: hospitalsMap.hosp_kmch._id,
    appointmentId: completedConsultAppt?._id || null,
    title: 'Cardiology Lipid & ECG Review',
    scheduledDate: istDateStr(-4),
    scheduledTime: '11:00',
    mode: 'in_person',
    instructions: '',
    carePlanGoals: [],
    clinicalSummary: completedNote?.content || 'Vitals within baseline range; continue prescribed routine check.',
    priority: 'ROUTINE',
    status: 'COMPLETED',
    createdByDoctorUserId: doctorsByKey.doc_revathi.user._id
  });

  // Seed realistic synthetic Prescriptions across demo doctors cleanly & idempotently
  const demoPrescriptionsSpec = [
    {
      seedKey: 'rx_demo_revathi_1',
      hospitalId: hospitalsMap.hosp_kmch._id,
      doctorId: doctorsByKey.doc_revathi.doc._id,
      doctorName: doctorsByKey.doc_revathi.name,
      patientProfileId: patientsByKey.pat_roma.selfProfile._id,
      patientCode: 'MB-PAT-DEMO101',
      appointmentId: completedConsultAppt?._id || null,
      rxNumber: 'RX-2612-DEMO01',
      patientName: patientsByKey.pat_roma.selfProfile.fullName,
      patientAge: '30 yrs / Female',
      date: istDateStr(-4),
      followUpDate: istDateStr(14),
      diagnosis: 'Essential Hypertension (Sample Demo)',
      instructions: 'Monitor fasting blood pressure twice weekly and reduce dietary sodium below 2g/day.',
      status: 'Saved to patient vault',
      medications: [
        { name: 'Tab Amlodipine', dose: '5mg', freq: '1-0-0 (Morning)', duration: '30 Days', instructions: 'Take after breakfast with water' },
        { name: 'Tab Atorvastatin', dose: '10mg', freq: '0-0-1 (Night)', duration: '30 Days', instructions: 'Take after dinner' }
      ]
    },
    {
      seedKey: 'rx_demo_revathi_2',
      hospitalId: hospitalsMap.hosp_kmch._id,
      doctorId: doctorsByKey.doc_revathi.doc._id,
      doctorName: doctorsByKey.doc_revathi.name,
      patientProfileId: romaFatherProfile._id,
      patientCode: 'MB-PAT-DEMO102',
      appointmentId: null,
      rxNumber: 'RX-2612-DEMO02',
      patientName: romaFatherProfile.fullName,
      patientAge: '62 yrs / Male',
      date: istDateStr(-2),
      followUpDate: istDateStr(10),
      diagnosis: 'Stable Effort Angina (Sample Demo)',
      instructions: 'Avoid strenuous exertion; report chest tightness immediately via emergency hotline 108/112.',
      status: 'Active',
      medications: [
        { name: 'Tab Metoprolol Succinate', dose: '25mg', freq: '1-0-0 (Morning)', duration: '30 Days', instructions: 'Do not skip morning dose' },
        { name: 'Tab Ecosprin', dose: '75mg', freq: '0-1-0 (Afternoon)', duration: '30 Days', instructions: 'Take strictly after lunch' },
        { name: 'Tab Pantoprazole', dose: '40mg', freq: '1-0-0 (Before Breakfast)', duration: '15 Days', instructions: 'Take 30 mins before breakfast' }
      ]
    },
    {
      seedKey: 'rx_demo_revathi_3',
      hospitalId: hospitalsMap.hosp_kmch._id,
      doctorId: doctorsByKey.doc_revathi.doc._id,
      doctorName: doctorsByKey.doc_revathi.name,
      patientProfileId: patientsByKey.pat_ragavi.selfProfile._id,
      patientCode: 'MB-PAT-DEMO103',
      appointmentId: null,
      rxNumber: 'RX-2612-DEMO03',
      patientName: patientsByKey.pat_ragavi.selfProfile.fullName,
      patientAge: '28 yrs / Female',
      date: istDateStr(-6),
      followUpDate: istDateStr(21),
      diagnosis: 'Sinus Tachycardia & Vitamin D Deficiency (Sample Demo)',
      instructions: 'Maintain adequate oral hydration (2.5L/day) and limit caffeine intake.',
      status: 'Saved to patient vault',
      medications: [
        { name: 'Cap Cholecalciferol (Vit D3)', dose: '60000 IU', freq: 'Once Weekly', duration: '8 Weeks', instructions: 'Take after Sunday lunch with milk' }
      ]
    },
    {
      seedKey: 'rx_demo_revathi_4',
      hospitalId: hospitalsMap.hosp_kmch._id,
      doctorId: doctorsByKey.doc_revathi.doc._id,
      doctorName: doctorsByKey.doc_revathi.name,
      patientProfileId: patientsByKey.pat_rithika.selfProfile._id,
      patientCode: 'MB-PAT-DEMO104',
      appointmentId: null,
      rxNumber: 'RX-2612-DEMO04',
      patientName: patientsByKey.pat_rithika.selfProfile.fullName,
      patientAge: '34 yrs / Female',
      date: istDateStr(-10),
      followUpDate: '',
      diagnosis: 'Mild Dyslipidemia Preventive Regimen (Sample Demo)',
      instructions: 'Repeat fasting lipid profile after 90 days of lifestyle modification.',
      status: 'Completed',
      medications: [
        { name: 'Tab Rosuvastatin', dose: '10mg', freq: '0-0-1 (Night)', duration: '60 Days', instructions: 'Take after evening meal' }
      ]
    },
    {
      seedKey: 'rx_demo_sundaram_1',
      hospitalId: hospitalsMap.hosp_kmch._id,
      doctorId: doctorsByKey.doc_sundaram.doc._id,
      doctorName: doctorsByKey.doc_sundaram.name,
      patientProfileId: patientsByKey.pat_roma.selfProfile._id,
      patientCode: 'MB-PAT-DEMO101',
      appointmentId: null,
      rxNumber: 'RX-2612-DEMO05',
      patientName: patientsByKey.pat_roma.selfProfile.fullName,
      patientAge: '30 yrs / Female',
      date: istDateStr(-3),
      followUpDate: istDateStr(3),
      diagnosis: 'Cardiology Lipid & BP Control Review (Sample Demo)',
      instructions: 'Bring 7-day morning BP diary to upcoming teleconsultation follow-up.',
      status: 'Saved to patient vault',
      medications: [
        { name: 'Tab Telmisartan', dose: '40mg', freq: '1-0-0 (Morning)', duration: '30 Days', instructions: 'Take at consistent time daily' }
      ]
    },
    {
      seedKey: 'rx_demo_arumugam_1',
      hospitalId: hospitalsMap.hosp_pollachi._id,
      doctorId: doctorsByKey.doc_arumugam.doc._id,
      doctorName: doctorsByKey.doc_arumugam.name,
      patientProfileId: patientsByKey.pat_ragavi.selfProfile._id,
      patientCode: 'MB-PAT-DEMO103',
      appointmentId: null,
      rxNumber: 'RX-2612-DEMO06',
      patientName: patientsByKey.pat_ragavi.selfProfile.fullName,
      patientAge: '28 yrs / Female',
      date: istDateStr(-5),
      followUpDate: istDateStr(7),
      diagnosis: 'Seasonal Allergic Rhinitis (Sample Demo)',
      instructions: 'Saline nasal rinse twice daily; avoid cold dust exposure.',
      status: 'Active',
      medications: [
        { name: 'Tab Levocetirizine', dose: '5mg', freq: '0-0-1 (Night)', duration: '10 Days', instructions: 'Take before sleep' },
        { name: 'Nasal Spray Fluticasone', dose: '50mcg', freq: '1-0-1 (2 Puffs)', duration: '14 Days', instructions: 'Two puffs each nostril morning & night' }
      ]
    }
  ];
  for (const rxSpec of demoPrescriptionsSpec) {
    const { seedKey, ...rxBody } = rxSpec;
    await upsertBySeedKey(Prescription, seedKey, rxBody);
  }

  console.log('[Seed] Seeding Notifications, Audit Logs, Role Permissions, System Settings & SuperAdmin Incidents...');
  const notifSpecs = [
    { key: 'notif_pat_1', userId: patientsByKey.pat_roma.user._id, type: 'REASSIGNMENT_OUTCOME', priority: 'URGENT', title: 'Reassignment Pending for Father', message: `Dr. K. Sundaram is scheduled on leave on ${tomorrowStr}. Please select a suggested replacement slot.` },
    { key: 'notif_pat_2', userId: patientsByKey.pat_roma.user._id, type: 'APPOINTMENT_NEW', priority: 'ROUTINE', title: 'Teleconsultation Confirmed Today', message: 'Cardiology Teleconsultation with Dr. M. Revathi at 16:00 IST.' },
    { key: 'notif_doc_1', userId: doctorsByKey.doc_revathi.user._id, hospitalId: hospitalsMap.hosp_kmch._id, type: 'CONSENT_GRANTED', priority: 'ROUTINE', title: '24h Vault Consent Granted', message: 'Patient granted 24-hour consented access to Cardiac MRI Contrast Assessment.' },
    { key: 'notif_adm_1', userId: adminUsers.hosp_kmch._id, hospitalId: hospitalsMap.hosp_kmch._id, type: 'LEAVE_STATUS', priority: 'URGENT', title: 'Doctor Leave Active Tomorrow', message: `Dr. K. Sundaram leave event ${leaveEventId} flagged 2 appointments for patient reassignment.` },
    { key: 'notif_sa_1', userId: superAdminUser._id, type: 'HOSPITAL_REGISTRATION', priority: 'URGENT', title: '2 Hospital Applications Pending Verification', message: 'Ganga Medical Centre & Coimbatore Child Trust Hospital await onboarding inspection.' }
  ];
  for (const n of notifSpecs) {
    await upsertBySeedKey(Notification, n.key, { ...n, isRead: false });
  }

  await upsertBySeedKey(PlatformIncident, 'inc_demo_1', {
    incidentNumber: 'INC-2026-101',
    service: 'discovery-telemetry',
    severity: 'LOW',
    title: 'Pollachi GH Bed Feed Latency Warning',
    description: 'Telemetry heartbeat exceeded 2h SLA window for Kongu District HQ Pollachi.',
    status: 'INVESTIGATING',
    assignedTo: 'Super Admin Ops',
    assignedAdminId: superAdminUser._id
  });
  await upsertBySeedKey(PlatformIncident, 'inc_demo_2', {
    incidentNumber: 'INC-2026-102',
    service: 'notification-outbox',
    severity: 'MEDIUM',
    title: 'SMS Gateway Sandbox Fallback Check',
    description: 'Demonstration environment using simulated outbox queue with multilingual UCS-2 flagging.',
    status: 'ACKNOWLEDGED',
    assignedTo: 'Platform Reliability',
    assignedAdminId: superAdminUser._id
  });

  const existingDemoSeedAudit = await AuditLog.findOne({ seedKey: 'audit_demo_seed' });
  if (!existingDemoSeedAudit) {
    await AuditLog.create({
      seedKey: 'audit_demo_seed',
      isDemo: true,
      eventType: 'DEMO_DATASET_SEEDED',
      actorId: superAdminUser._id,
      actorRole: 'super_admin',
      hospitalId: hospitalsMap.hosp_kmch._id,
      resourceType: 'System',
      action: 'SEED_IDEMPOTENT',
      status: 'ALLOWED',
      metadata: { synthetic: true, demoMode: true }
    });
  }

  await SystemSetting.deleteMany({
    key: { $in: ['DEMO_BANNER_ENABLED', 'SLOT_HOLD_TTL_SECONDS', 'BED_STALE_THRESHOLD_MINUTES', 'platform_name'] }
  }).catch(() => {});

  const defaultSettings = [
    {
      key: 'bed_stale_threshold_minutes',
      value: 120,
      category: 'general',
      description: 'Bed capacity staleness warning threshold (minutes) applied dynamically across Emergency Search, Hospital Search, and Platform Health.'
    },
    {
      key: 'booking_cutoff_minutes',
      value: 30,
      category: 'general',
      description: 'Minimum lead time in minutes before OPD slot start time after which new bookings and reschedules close.'
    },
    {
      key: 'support_email',
      value: 'support@medibridge.example',
      category: 'general',
      description: 'Centralized support escalation email displayed for platform operations.'
    },
    {
      key: 'support_phone',
      value: '+91 00000 00380',
      category: 'general',
      description: 'Support operations helpline number.'
    }
  ];
  for (const st of defaultSettings) {
    await SystemSetting.findOneAndUpdate(
      { key: st.key },
      { $set: st },
      { upsert: true, new: true }
    );
  }

  const defaultRoles = [
    { role: 'patient', name: 'Patient', description: 'Discovers hospitals, books/reschedules slots, manages own Health Vault consents', permissions: ['discovery:read', 'booking:create', 'booking:manage_own', 'vault:manage_own'] },
    { role: 'doctor', name: 'Doctor', description: 'Manages own clinic schedule, transitions appointments, creates referrals, views consented vault records', permissions: ['schedule:read_own', 'appointment:transition_own', 'referral:create', 'vault:read_consented'] },
    { role: 'hospital_admin', name: 'Hospital Administrator', description: 'Manages hospital slots, bed capacity, leave recording, and stage-1 doctor verification', permissions: ['hospital:manage_own', 'slots:manage_own', 'beds:update_own', 'doctor:verify_hospital_stage'] },
    { role: 'super_admin', name: 'Super Administrator', description: 'Platform governance, hospital approvals, stage-2 verification, audit export, incident triage', permissions: ['platform:admin', 'hospital:approve', 'hospital:suspend', 'doctor:verify_platform_stage', 'audit:export'] }
  ];
  for (const r of defaultRoles) {
    await RolePermission.findOneAndUpdate(
      { role: r.role },
      { $set: { role: r.role, name: r.name, description: r.description, permissions: r.permissions, lastModifiedBy: superAdminUser._id } },
      { upsert: true, new: true }
    );
  }

  console.log('[Seed] Synthetic demonstration dataset seeded idempotently.');
  console.log('====================================================');
  console.log(`DEMO ACCOUNTS READY (Database: ${dbName}, DEMO_MODE=true):`);
  console.log(`  1. Super Admin:      superadmin@medibridge.org      / ${passwords.superAdmin}`);
  console.log(`  2. Hospital Admin:   admin.kmch@medibridge.org      / ${passwords.admin}`);
  console.log(`  3. Hospital Admin 2: admin.psg@medibridge.org       / ${passwords.admin}`);
  console.log(`  4. Doctor (City):    dr.revathi@medibridge.org      / ${passwords.doctor}`);
  console.log(`  5. Doctor (Leave):   dr.sundaram@medibridge.org     / ${passwords.doctor}`);
  console.log(`  6. Doctor (Rural):   dr.arumugam@medibridge.org     / ${passwords.doctor}`);
  console.log(`  7. Patient (Lead):   roma.patient@medibridge.org    / ${passwords.patient}`);
  console.log(`  8. Patient (Peer 1): ragavi.patient@medibridge.org  / ${passwords.patient}`);
  console.log(`  9. Patient (Peer 2): rithika.patient@medibridge.org / ${passwords.patient}`);
  console.log('  10. Emergency Guest: (Zero-auth /emergency route)');
  console.log('====================================================');

  await disconnectDB();
}

if (require.main === module) {
  seedDemoData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Seed] Error:', err.message || err);
      process.exit(1);
    });
}

module.exports = seedDemoData;
