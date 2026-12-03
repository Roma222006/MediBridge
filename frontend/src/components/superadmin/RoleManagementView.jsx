import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  ShieldCheck,
  UserCheck,
  Stethoscope,
  Building2,
  Lock,
  Check,
  X,
  Edit,
  Save,
  RefreshCw,
  AlertCircle,
  Info
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

const PERMISSION_CATALOG = [
  // Patient Permissions
  { id: 'patient.dashboard.view', labelKey: 'superAdmin.roleManagement.viewPatientDashboard', role: 'patient' },
  { id: 'hospitals.discover', labelKey: 'superAdmin.roleManagement.searchDiscoverHospitals', role: 'patient' },
  { id: 'appointments.book', labelKey: 'superAdmin.roleManagement.bookOpdAppointments', role: 'patient' },
  { id: 'appointments.view_own', labelKey: 'superAdmin.roleManagement.viewOwnBookings', role: 'patient' },
  { id: 'appointments.cancel_own', labelKey: 'superAdmin.roleManagement.cancelOwnBookings', role: 'patient' },
  { id: 'vault.manage', labelKey: 'superAdmin.roleManagement.manageHealthVaultRecords', role: 'patient' },
  { id: 'consent.grant_revoke', labelKey: 'superAdmin.roleManagement.grantRevokeDoctorConsent', role: 'patient' },
  { id: 'family.manage', labelKey: 'superAdmin.roleManagement.manageFamilyProfiles', role: 'patient' },
  { id: 'referrals.view_own', labelKey: 'superAdmin.roleManagement.viewOwnTertiaryReferrals', role: 'patient' },
  { id: 'followups.view_own', labelKey: 'superAdmin.roleManagement.viewClinicalFollowUps', role: 'patient' },

  // Doctor Permissions
  { id: 'doctor.dashboard.view', labelKey: 'superAdmin.roleManagement.viewClinicalDoctorDashboard', role: 'doctor' },
  { id: 'doctor.profile.edit', labelKey: 'superAdmin.roleManagement.editProfessionalBioQualifications', role: 'doctor' },
  { id: 'doctor.credentials.submit', labelKey: 'superAdmin.roleManagement.submitStateMedicalCouncilCredentials', role: 'doctor' },
  { id: 'availability.manage', labelKey: 'superAdmin.roleManagement.manageClinicalScheduleDutyHours', role: 'doctor' },
  { id: 'appointments.view_assigned', labelKey: 'superAdmin.roleManagement.viewAssignedOpdQueue', role: 'doctor' },
  { id: 'clinical_desk.manage', labelKey: 'superAdmin.roleManagement.executeConsultationsTeleconsult', role: 'doctor' },
  { id: 'prescriptions.write', labelKey: 'superAdmin.roleManagement.generateSignDigitalPrescriptions', role: 'doctor' },
  { id: 'diagnostics.request', labelKey: 'superAdmin.roleManagement.orderDiagnosticTests', role: 'doctor' },
  { id: 'referrals.initiate_accept', labelKey: 'superAdmin.roleManagement.initiateAcceptReferrals', role: 'doctor' },
  { id: 'patient_records.view_consented', labelKey: 'superAdmin.roleManagement.readConsentedHealthRecords', role: 'doctor' },

  // Hospital Admin Permissions
  { id: 'hospital.dashboard.view', labelKey: 'superAdmin.roleManagement.viewHospitalAdministrativeDashboard', role: 'hospital_admin' },
  { id: 'hospital.profile.manage', labelKey: 'superAdmin.roleManagement.updateHospitalProfileFacilityData', role: 'hospital_admin' },
  { id: 'doctors.manage', labelKey: 'superAdmin.roleManagement.addManageMedicalStaff', role: 'hospital_admin' },
  { id: 'doctors.verify_hospital_stage', labelKey: 'superAdmin.roleManagement.stage1HospitalCredentialReview', role: 'hospital_admin' },
  { id: 'departments.manage', labelKey: 'superAdmin.roleManagement.manageClinicalDepartments', role: 'hospital_admin' },
  { id: 'services.manage', labelKey: 'superAdmin.roleManagement.manageHospitalMedicalServices', role: 'hospital_admin' },
  { id: 'slots.manage', labelKey: 'superAdmin.roleManagement.generateManageOpdTimeSlots', role: 'hospital_admin' },
  { id: 'appointments.coordinate', labelKey: 'superAdmin.roleManagement.coordinateFacilityAppointments', role: 'hospital_admin' },
  { id: 'cancellations.reassign', labelKey: 'superAdmin.roleManagement.executeDoctorReplacementReassignments', role: 'hospital_admin' },
  { id: 'beds.broadcast_capacity', labelKey: 'superAdmin.roleManagement.broadcastLive108EmergencyBeds', role: 'hospital_admin' },
  { id: 'referrals.coordinate', labelKey: 'superAdmin.roleManagement.coordinateInboundOutboundPatientTransfers', role: 'hospital_admin' },
  { id: 'hospital.reports.view', labelKey: 'superAdmin.roleManagement.accessHospitalOperationalAnalytics', role: 'hospital_admin' },
  { id: 'hospital.audit.view', labelKey: 'superAdmin.roleManagement.reviewInstitutionalAuditLogs', role: 'hospital_admin' },

  // Super Admin Permissions
  { id: 'platform.dashboard.view', labelKey: 'superAdmin.roleManagement.viewPlatformOverviewDashboard', role: 'super_admin' },
  { id: 'hospitals.manage_all', labelKey: 'superAdmin.roleManagement.manageAllRegisteredHealthcareCenters', role: 'super_admin' },
  { id: 'hospitals.approve_reject', labelKey: 'superAdmin.roleManagement.approveRejectHospitalEmpanelments', role: 'super_admin' },
  { id: 'users.manage_all', labelKey: 'superAdmin.roleManagement.manageAllPlatformAccountsSessions', role: 'super_admin' },
  { id: 'roles.manage_matrix', labelKey: 'superAdmin.roleManagement.configureRolePermissionMatrix', role: 'super_admin' },
  { id: 'monitoring.view_telemetry', labelKey: 'superAdmin.roleManagement.inspectLiveMicroserviceHealthLatency', role: 'super_admin' },
  { id: 'incidents.manage', labelKey: 'superAdmin.roleManagement.openTriageResolveOperationalIncidents', role: 'super_admin' },
  { id: 'audit.view_platform_chain', labelKey: 'superAdmin.roleManagement.inspectImmutablePlatformAuditTrail', role: 'super_admin' },
  { id: 'reports.generate_statewide', labelKey: 'superAdmin.roleManagement.generateStatewideHealthcareReportsCsv', role: 'super_admin' },
  { id: 'system.configure_settings', labelKey: 'superAdmin.roleManagement.configureGovernanceSecurityPolicies', role: 'super_admin' }
];

export default function RoleManagementView({ onToast }) {
  const { t } = useTranslation();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeRole, setActiveRole] = useState('patient');
  const [selectedPermissions, setSelectedPermissions] = useState([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchRoles = async () => {
    try {
      setLoading(true);
      const res = await api.get('/super-admin/roles');
      if (res.data?.success) {
        setRoles(res.data.data);
        const current = res.data.data.find((r) => r.role === activeRole) || res.data.data[0];
        if (current) {
          setSelectedPermissions(current.permissions || []);
        }
      }
    } catch (err) {
      console.error('[Role Management] Error loading roles:', err);
      if (onToast) onToast(t('superAdmin.roleManagement.failedToLoadRolePermissions'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoles();
  }, []);

  const handleSelectRole = (rName) => {
    setActiveRole(rName);
    const target = roles.find((r) => r.role === rName);
    if (target) {
      setSelectedPermissions(target.permissions || []);
    }
    setHasChanges(false);
  };

  const handleTogglePermission = (permId) => {
    if (activeRole === 'super_admin' && permId === 'platform.dashboard.view') {
      if (onToast) onToast(t('superAdmin.roleManagement.corePlatformDashboardPermissionCannot'));
      return;
    }

    if (selectedPermissions.includes(permId)) {
      setSelectedPermissions(selectedPermissions.filter((p) => p !== permId));
    } else {
      setSelectedPermissions([...selectedPermissions, permId]);
    }
    setHasChanges(true);
  };

  const handleSavePermissions = async () => {
    setSaving(true);
    try {
      const res = await api.patch(`/super-admin/roles/${activeRole}`, {
        permissions: selectedPermissions,
        reason: 'Authorized permission adjustment in Role Management matrix'
      });

      if (res.data?.success) {
        if (onToast) onToast(`Permissions updated and enforced on backend for ${activeRole}.`);
        setHasChanges(false);
        fetchRoles();
      }
    } catch (err) {
      console.error('[Save Permissions] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to update permissions.');
    } finally {
      setSaving(false);
    }
  };

  const currentRoleDoc = roles.find((r) => r.role === activeRole);
  const rolePermissionsList = PERMISSION_CATALOG.filter((p) => p.role === activeRole);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1
            style={{
              margin: '0 0 4px 0',
              fontFamily: 'var(--font-heading, "Manrope", sans-serif)',
              fontSize: '1.625rem',
              fontWeight: '800',
              color: 'var(--color-heading, #702B59)'
            }}
          > {t('superAdmin.roleManagement.rolePermissionManagement')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.roleManagement.centralRoleBasedAccessControl')} </p>
        </div>

        <button
          type="button"
          onClick={fetchRoles}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border, #E8E3E5)',
            backgroundColor: '#FFFFFF',
            color: 'var(--color-heading, #702B59)',
            fontSize: '0.8125rem',
            fontWeight: '700',
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          <span>{t('superAdmin.roleManagement.reloadMatrix')}</span>
        </button>
      </div>

      {/* 4 Role Selector Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '16px'
        }}
      >
        {[
          { id: 'patient', name: 'Patient', icon: UserCheck, desc: 'Citizens & health vault managers' },
          { id: 'doctor', name: 'Clinical Doctor', icon: Stethoscope, desc: 'OPD & teleconsult specialists' },
          { id: 'hospital_admin', name: 'Hospital Admin', icon: Building2, desc: 'Facility & bed telemetry coordinators' },
          { id: 'super_admin', name: 'Super Admin', icon: ShieldCheck, desc: 'State Directorate platform governance' }
        ].map((r) => {
          const Icon = r.icon;
          const isSelected = activeRole === r.id;
          const rDoc = roles.find((item) => item.role === r.id);
          return (
            <div
              key={r.id}
              onClick={() => handleSelectRole(r.id)}
              style={{
                backgroundColor: isSelected ? '#FAF6F7' : '#FFFFFF',
                border: isSelected ? '2px solid var(--color-primary, #B83D83)' : '1px solid var(--border, #E8E3E5)',
                borderRadius: '12px',
                padding: '18px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: isSelected ? '0 4px 14px rgba(184, 61, 131, 0.12)' : '0 2px 6px rgba(112, 43, 89, 0.04)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: isSelected ? 'var(--color-blush-pink, #F8DDE3)' : '#F3F4F6',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isSelected ? 'var(--color-primary, #B83D83)' : 'var(--color-heading, #702B59)'
                  }}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading, #702B59)' }}>
                    {r.name}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)' }}>
                    {rDoc?.userCount || 0} {t('superAdmin.roleManagement.activeUsers')} </div>
                </div>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)', lineHeight: '1.4' }}>
                {r.desc}
              </div>
            </div>
          );
        })}
      </div>

      {/* Permission Matrix Panel for Selected Role */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '12px',
          border: '1px solid var(--border, #E8E3E5)',
          padding: '24px',
          boxShadow: '0 2px 8px rgba(112, 43, 89, 0.04)'
        }}
      >
        {/* Panel Header with Save Button */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '16px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.roleManagement.permissionsMatrix')} {currentRoleDoc?.name || activeRole}
            </h2>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
              {selectedPermissions.length} {t('superAdmin.roleManagement.of')} {rolePermissionsList.length} {t('superAdmin.roleManagement.permissionsGrantedEnforcedViaBackend')} </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {hasChanges && (
              <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#B77A32' }}> {t('superAdmin.roleManagement.unsavedChangesPending')} </span>
            )}
            <button
              type="button"
              onClick={handleSavePermissions}
              disabled={!hasChanges || saving}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 18px',
                borderRadius: '8px',
                backgroundColor: hasChanges ? 'var(--color-primary, #B83D83)' : '#E8E3E5',
                color: hasChanges ? '#FFFFFF' : 'var(--text-muted, #702B59)',
                border: 'none',
                fontSize: '0.8125rem',
                fontWeight: '800',
                cursor: hasChanges && !saving ? 'pointer' : 'not-allowed',
                boxShadow: hasChanges ? '0 2px 8px rgba(184, 61, 131, 0.25)' : 'none'
              }}
            >
              <Save size={14} />
              <span>{saving ? t('superAdmin.roleManagement.enforcing') : t('superAdmin.roleManagement.saveEnforcePermissions')}</span>
            </button>
          </div>
        </div>

        {/* Permissions Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px' }}>
          {rolePermissionsList.map((perm) => {
            const isGranted = selectedPermissions.includes(perm.id);
            return (
              <div
                key={perm.id}
                onClick={() => handleTogglePermission(perm.id)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '14px',
                  borderRadius: '8px',
                  border: isGranted ? '1px solid #86EFAC' : '1px solid var(--border, #E8E3E5)',
                  backgroundColor: isGranted ? '#F0FDF4' : '#FFFFFF',
                  cursor: 'pointer',
                  transition: 'all 0.12s ease'
                }}
              >
                <input
                  type="checkbox"
                  checked={isGranted}
                  onChange={() => {}} // Handled by parent div
                  style={{ accentColor: 'var(--color-primary, #B83D83)', marginTop: '3px', cursor: 'pointer' }}
                />
                <div>
                  <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--text, #29252A)' }}>
                    {t(perm.labelKey)}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '2px', fontFamily: 'monospace' }}>
                    {perm.id}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Security Notice */}
        <div style={{ marginTop: '24px', padding: '14px 16px', borderRadius: '8px', backgroundColor: '#FAF6F7', border: '1px solid var(--border, #E8E3E5)', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Info size={18} style={{ color: 'var(--color-primary, #B83D83)', flexShrink: 0 }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--color-heading, #702B59)', lineHeight: '1.45' }}>
            <strong>{t('superAdmin.roleManagement.backendSecurityProtocol')}</strong> {t('superAdmin.roleManagement.permissionMatrixUpdatesAreValidated')} </span>
        </div>
      </div>
    </div>
  );
}
