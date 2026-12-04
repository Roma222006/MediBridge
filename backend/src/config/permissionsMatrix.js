/**
 * Canonical Code-Defined Role & Permission Matrix (Static, Read-Only at Runtime).
 * Single source of truth used by authorization middleware and the Role Management view.
 * Role assignment comes strictly from the verified JWT payload (deny by default).
 */

const ROLE_DEFINITIONS = [
  {
    role: 'patient',
    name: 'Patient',
    description: 'Citizens managing their appointments, family profiles, referrals, and Health Vault.',
    readOnly: true,
    permissions: [
      { id: 'patient.dashboard.view', labelKey: 'superAdmin.roleManagement.viewPatientDashboard', granted: true },
      { id: 'hospitals.discover', labelKey: 'superAdmin.roleManagement.searchDiscoverHospitals', granted: true },
      { id: 'appointments.book', labelKey: 'superAdmin.roleManagement.bookOpdAppointments', granted: true },
      { id: 'appointments.view_own', labelKey: 'superAdmin.roleManagement.viewOwnBookings', granted: true },
      { id: 'appointments.cancel_own', labelKey: 'superAdmin.roleManagement.cancelOwnBookings', granted: true },
      { id: 'vault.manage', labelKey: 'superAdmin.roleManagement.manageHealthVaultRecords', granted: true },
      { id: 'consent.grant_revoke', labelKey: 'superAdmin.roleManagement.grantRevokeDoctorConsent', granted: true },
      { id: 'family.manage', labelKey: 'superAdmin.roleManagement.manageFamilyProfiles', granted: true },
      { id: 'referrals.view_own', labelKey: 'superAdmin.roleManagement.viewOwnTertiaryReferrals', granted: true },
      { id: 'followups.view_own', labelKey: 'superAdmin.roleManagement.viewClinicalFollowUps', granted: true }
    ]
  },
  {
    role: 'doctor',
    name: 'Doctor',
    description: 'Medical practitioners conducting OPD/teleconsult sessions, notes, prescriptions, and referrals.',
    readOnly: true,
    permissions: [
      { id: 'doctor.dashboard.view', labelKey: 'superAdmin.roleManagement.viewClinicalDoctorDashboard', granted: true },
      { id: 'doctor.profile.edit', labelKey: 'superAdmin.roleManagement.editProfessionalBioQualifications', granted: true },
      { id: 'doctor.credentials.submit', labelKey: 'superAdmin.roleManagement.submitStateMedicalCouncilCredentials', granted: true },
      { id: 'availability.manage', labelKey: 'superAdmin.roleManagement.manageClinicalScheduleDutyHours', granted: true },
      { id: 'appointments.view_assigned', labelKey: 'superAdmin.roleManagement.viewAssignedOpdQueue', granted: true },
      { id: 'clinical_desk.manage', labelKey: 'superAdmin.roleManagement.executeConsultationsTeleconsult', granted: true },
      { id: 'prescriptions.write', labelKey: 'superAdmin.roleManagement.generateSignDigitalPrescriptions', granted: true },
      { id: 'consultation_notes.write', labelKey: 'superAdmin.roleManagement.orderDiagnosticTests', granted: true },
      { id: 'referrals.initiate_accept', labelKey: 'superAdmin.roleManagement.initiateAcceptReferrals', granted: true },
      { id: 'patient_records.view_consented', labelKey: 'superAdmin.roleManagement.readConsentedHealthRecords', granted: true }
    ]
  },
  {
    role: 'hospital_admin',
    name: 'Hospital Admin',
    description: 'Facility managers coordinating beds, doctors, slots, Stage 1 employment confirmation, and referrals.',
    readOnly: true,
    permissions: [
      { id: 'hospital.dashboard.view', labelKey: 'superAdmin.roleManagement.viewHospitalAdministrativeDashboard', granted: true },
      { id: 'hospital.profile.manage', labelKey: 'superAdmin.roleManagement.updateHospitalProfileFacilityData', granted: true },
      { id: 'doctors.manage', labelKey: 'superAdmin.roleManagement.addManageMedicalStaff', granted: true },
      { id: 'doctors.confirm_employment', labelKey: 'superAdmin.roleManagement.stage1HospitalCredentialReview', granted: true },
      { id: 'departments.manage', labelKey: 'superAdmin.roleManagement.manageClinicalDepartments', granted: true },
      { id: 'services.manage', labelKey: 'superAdmin.roleManagement.manageHospitalMedicalServices', granted: true },
      { id: 'slots.manage', labelKey: 'superAdmin.roleManagement.generateManageOpdTimeSlots', granted: true },
      { id: 'appointments.coordinate', labelKey: 'superAdmin.roleManagement.coordinateFacilityAppointments', granted: true },
      { id: 'cancellations.reassign', labelKey: 'superAdmin.roleManagement.executeDoctorReplacementReassignments', granted: true },
      { id: 'beds.update_capacity', labelKey: 'superAdmin.roleManagement.broadcastLive108EmergencyBeds', granted: true },
      { id: 'referrals.coordinate', labelKey: 'superAdmin.roleManagement.coordinateInboundOutboundPatientTransfers', granted: true },
      { id: 'hospital.reports.view', labelKey: 'superAdmin.roleManagement.accessHospitalOperationalAnalytics', granted: true },
      { id: 'hospital.audit.view', labelKey: 'superAdmin.roleManagement.reviewInstitutionalAuditLogs', granted: true },
      { id: 'vault_clinical.denied', labelKey: 'superAdmin.roleManagement.vaultClinicalDenied', granted: false }
    ]
  },
  {
    role: 'super_admin',
    name: 'Super Admin',
    description: 'Platform operators handling facility onboarding, Stage 2 doctor registration checks, health, audit, and settings.',
    readOnly: true,
    permissions: [
      { id: 'platform.dashboard.view', labelKey: 'superAdmin.roleManagement.viewPlatformOverviewDashboard', granted: true },
      { id: 'hospitals.manage_all', labelKey: 'superAdmin.roleManagement.manageAllRegisteredHealthcareCenters', granted: true },
      { id: 'hospitals.approve_reject', labelKey: 'superAdmin.roleManagement.approveRejectHospitalEmpanelments', granted: true },
      { id: 'doctors.check_registration', labelKey: 'superAdmin.roleManagement.checkDoctorRegistration', granted: true },
      { id: 'users.manage_all', labelKey: 'superAdmin.roleManagement.manageAllPlatformAccountsSessions', granted: true },
      { id: 'roles.view_matrix', labelKey: 'superAdmin.roleManagement.configureRolePermissionMatrix', granted: true },
      { id: 'monitoring.view_health', labelKey: 'superAdmin.roleManagement.inspectComponentHealthStatus', granted: true },
      { id: 'incidents.manage', labelKey: 'superAdmin.roleManagement.openTriageResolveOperationalIncidents', granted: true },
      { id: 'audit.view_platform_logs', labelKey: 'superAdmin.roleManagement.inspectPlatformAuditTrail', granted: true },
      { id: 'reports.generate_platform', labelKey: 'superAdmin.roleManagement.generatePlatformReportsCsv', granted: true },
      { id: 'system.configure_settings', labelKey: 'superAdmin.roleManagement.configureGovernanceSecurityPolicies', granted: true },
      { id: 'vault_clinical.denied', labelKey: 'superAdmin.roleManagement.vaultClinicalDenied', granted: false }
    ]
  }
];

const ROLE_PERMISSION_SET = new Map(
  ROLE_DEFINITIONS.map((r) => [
    r.role,
    new Set(r.permissions.filter((p) => p.granted).map((p) => p.id))
  ])
);

function getRoleMatrix() {
  return ROLE_DEFINITIONS.map((r) => ({
    role: r.role,
    name: r.name,
    description: r.description,
    readOnly: true,
    isProtected: true,
    grantedCount: r.permissions.filter((p) => p.granted).length,
    totalCount: r.permissions.length,
    permissions: r.permissions.filter((p) => p.granted).map((p) => p.id),
    permissionCatalog: r.permissions
  }));
}

function hasRolePermission(role, permissionId) {
  if (!role || !permissionId) return false;
  const set = ROLE_PERMISSION_SET.get(role);
  return set ? set.has(permissionId) : false;
}

module.exports = {
  ROLE_DEFINITIONS,
  getRoleMatrix,
  hasRolePermission
};
