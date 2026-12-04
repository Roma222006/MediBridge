import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import {
  Hospital,
  LayoutDashboard,
  Building2,
  Calendar,
  FolderLock,
  Users,
  Send,
  Clock,
  AlertTriangle,
  Settings,
  Stethoscope,
  ShieldCheck,
  CalendarCheck,
  FileText,
  Bell,
  SlidersHorizontal,
  Bed,
  Layers,
  Activity,
  History,
  CheckCircle,
  X,
  UserCheck,
  ClipboardList,
  CalendarX,
  ScrollText,
  BarChart3,
  UserPlus
} from 'lucide-react';

export default function Sidebar({ isOpen, onClose }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();

  const isCurrent = (path, tab) => {
    if (tab) {
      return location.pathname === path && location.search.includes(`tab=${tab}`);
    }
    if (path === '/' || path === '/discover') {
      return (location.pathname === '/' || location.pathname === '/discover') && !location.search.includes('tab=');
    }
    if (path === '/patient-dashboard') {
      return location.pathname === '/patient-dashboard' && (!location.search || location.search.includes('tab=dashboard'));
    }
    return location.pathname === path && (!location.search || !location.search.includes('tab='));
  };

  return (
    <>
      {isOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${isOpen ? 'open' : ''}`} aria-label={t('common:nav.mainNavAria')}>
        {/* Brand Logo Header */}
        <div className="sidebar-brand">
          <Link to="/" className="brand-logo" onClick={onClose} style={{ textDecoration: 'none' }}>
            <Hospital size={24} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontFamily: 'var(--font-heading)', fontSize: '1.25rem', fontWeight: '800', letterSpacing: '-0.02em' }}>
              <span style={{ color: 'var(--color-heading)' }}>Medi</span>
              <span style={{ color: 'var(--color-primary)' }}>Bridge</span>
            </span>
          </Link>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label={t('common.header.closeSidebar')}
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <nav className="sidebar-nav">
          {/* ========================================================
              1. PATIENT PORTAL SIDEBAR
              ======================================================== */}
          {(!user || user.role === 'patient') && (
            <div className="nav-group">
              <span className="nav-group-label" style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('common.nav.patientPortal')}
              </span>
              <ul className="nav-list">
                <li>
                  <Link
                    to="/patient-dashboard"
                    className={`nav-link ${isCurrent('/patient-dashboard') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <LayoutDashboard size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.dashboard')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/discover"
                    className={`nav-link ${isCurrent('/discover') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Building2 size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.discoverHospitals')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=appointments"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'appointments') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Calendar size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.appointments')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=vault"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'vault') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <FolderLock size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.healthVault')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=consent"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'consent') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <ShieldCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.consentAccess')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=family"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'family') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Users size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.familyProfiles')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=referrals"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'referrals') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Send size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.referrals')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=followups"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'followups') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Clock size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.followups')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/emergency"
                    className={`nav-link nav-link-emergency ${isCurrent('/emergency') ? 'active' : ''}`}
                    onClick={onClose}
                    style={{ color: 'var(--status-critical-solid)' }}
                  >
                    <AlertTriangle size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.emergency108')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=profile"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'profile') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <UserCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.myProfile')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/patient-dashboard?tab=settings"
                    className={`nav-link ${isCurrent('/patient-dashboard', 'settings') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Settings size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.settings')}</span>
                  </Link>
                </li>
              </ul>
            </div>
          )}

          {/* ========================================================
              2. DOCTOR PORTAL SIDEBAR
              ======================================================== */}
          {user?.role === 'doctor' && (
            <div className="nav-group">
              <span className="nav-group-label" style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('common.nav.doctorPortal')}
              </span>
              <ul className="nav-list">
                <li>
                  <Link
                    to="/doctor-portal"
                    className={`nav-link ${isCurrent('/doctor-portal') && !location.search ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <LayoutDashboard size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.dashboard')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=desk"
                    className={`nav-link ${isCurrent('/doctor-portal', 'desk') || isCurrent('/doctor-portal', 'appointments') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Stethoscope size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.clinicalDesk')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=availability"
                    className={`nav-link ${isCurrent('/doctor-portal', 'availability') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <CalendarCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.availability')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=prescriptions"
                    className={`nav-link ${isCurrent('/doctor-portal', 'prescriptions') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <FileText size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.prescriptions')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=referrals"
                    className={`nav-link ${isCurrent('/doctor-portal', 'referrals') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Send size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.referrals')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=followups"
                    className={`nav-link ${isCurrent('/doctor-portal', 'followups') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Clock size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.followups')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=shared-records"
                    data-testid="nav-doctor-shared-records"
                    className={`nav-link ${isCurrent('/doctor-portal', 'shared-records') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <FolderLock size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.sharedWithMe')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=notifications"
                    className={`nav-link ${isCurrent('/doctor-portal', 'notifications') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Bell size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.notifications')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=credentials"
                    className={`nav-link ${isCurrent('/doctor-portal', 'credentials') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <ShieldCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.credentialsVerification')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/doctor-portal?tab=settings"
                    className={`nav-link ${isCurrent('/doctor-portal', 'settings') || isCurrent('/doctor-portal', 'profile') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Settings size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.profileSettings')}</span>
                  </Link>
                </li>
              </ul>
            </div>
          )}

          {/* ========================================================
              3. HOSPITAL ADMIN SIDEBAR (Organized Grouped Navigation)
              ======================================================== */}
          {user?.role === 'hospital_admin' && (
            <>
              {/* GROUP 1: HOSPITAL OVERVIEW */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.hospitalOverview')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console"
                      className={`nav-link ${isCurrent('/admin-console') && (!location.search || location.search.includes('tab=dashboard')) ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <LayoutDashboard size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.dashboard')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=profile"
                      className={`nav-link ${isCurrent('/admin-console', 'profile') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Building2 size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.hospitalProfile')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 2: DOCTOR MANAGEMENT */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.doctorManagement')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=doctors"
                      className={`nav-link ${isCurrent('/admin-console', 'doctors') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <UserCheck size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.doctorManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=doctor-verification"
                      className={`nav-link ${isCurrent('/admin-console', 'doctor-verification') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <ShieldCheck size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.doctorVerification')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=doctor-availability"
                      className={`nav-link ${isCurrent('/admin-console', 'doctor-availability') || isCurrent('/admin-console', 'slots') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <CalendarCheck size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.doctorAvailability')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=leave-management"
                      className={`nav-link ${isCurrent('/admin-console', 'leave-management') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <CalendarX size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.leaveManagement')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 3: HOSPITAL STRUCTURE */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.hospitalStructure')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=departments"
                      className={`nav-link ${isCurrent('/admin-console', 'departments') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Layers size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.departmentManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=services"
                      className={`nav-link ${isCurrent('/admin-console', 'services') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <ClipboardList size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.serviceManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=diagnostics"
                      className={`nav-link ${isCurrent('/admin-console', 'diagnostics') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Activity size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.diagnosticServices')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 4: APPOINTMENT OPERATIONS */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.appointmentOperations')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=appointments"
                      className={`nav-link ${isCurrent('/admin-console', 'appointments') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Calendar size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.appointmentManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=pending-appointments"
                      className={`nav-link ${isCurrent('/admin-console', 'pending-appointments') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Clock size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.pendingAppointments')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=cancellations"
                      className={`nav-link ${isCurrent('/admin-console', 'cancellations') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <AlertTriangle size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.cancellationRequests')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=replacements"
                      className={`nav-link ${isCurrent('/admin-console', 'replacements') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <UserPlus size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.replacementDoctor')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 5: RESOURCE MANAGEMENT */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.resourceManagement')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=beds"
                      className={`nav-link ${isCurrent('/admin-console', 'beds') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Bed size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.bedManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=facilities"
                      className={`nav-link ${isCurrent('/admin-console', 'facilities') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Hospital size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.facilityAvailability')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 6: PATIENT COORDINATION */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.patientCoordination')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=referrals"
                      className={`nav-link ${isCurrent('/admin-console', 'referrals') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Send size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.referralManagement')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=checkin"
                      className={`nav-link ${isCurrent('/admin-console', 'checkin') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <UserCheck size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.patientCheckin')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 7: REPORTS AND COMMUNICATION */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.reportsCommunication')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=reports"
                      className={`nav-link ${isCurrent('/admin-console', 'reports') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <BarChart3 size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.operationalReports')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=notifications"
                      className={`nav-link ${isCurrent('/admin-console', 'notifications') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Bell size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.notifications')}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/admin-console?tab=audit"
                      className={`nav-link ${isCurrent('/admin-console', 'audit') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <ScrollText size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.auditLogs')}</span>
                    </Link>
                  </li>
                </ul>
              </div>

              {/* GROUP 8: SETTINGS */}
              <div className="nav-group">
                <span className="nav-group-label" style={{ fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {t('common.nav.settings')}
                </span>
                <ul className="nav-list">
                  <li>
                    <Link
                      to="/admin-console?tab=settings"
                      className={`nav-link ${isCurrent('/admin-console', 'settings') ? 'active' : ''}`}
                      onClick={onClose}
                    >
                      <Settings size={17} strokeWidth={1.75} />
                      <span>{t('common.nav.hospitalSettings')}</span>
                    </Link>
                  </li>
                </ul>
              </div>
            </>
          )}

          {/* ========================================================
              4. SUPER ADMIN SIDEBAR
              ======================================================== */}
          {user?.role === 'super_admin' && (
            <div className="nav-group">
              <span className="nav-group-label" style={{ fontSize: '0.8125rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('common.nav.superAdmin')}
              </span>
              <ul className="nav-list">
                <li>
                  <Link
                    to="/admin-console?tab=dashboard"
                    className={`nav-link ${isCurrent('/admin-console', 'dashboard') || isCurrent('/admin-console', 'platform') || (location.pathname === '/admin-console' && !location.search) ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <LayoutDashboard size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.dashboard')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=hospitals"
                    className={`nav-link ${isCurrent('/admin-console', 'hospitals') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Building2 size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.hospitalManagement')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=approvals"
                    className={`nav-link ${isCurrent('/admin-console', 'approvals') || isCurrent('/admin-console', 'hospital-approvals') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <CheckCircle size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.hospitalApprovals')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=doctor-verification"
                    className={`nav-link ${isCurrent('/admin-console', 'doctor-verification') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <UserCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.doctorRegistrationQueue')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=users"
                    className={`nav-link ${isCurrent('/admin-console', 'users') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Users size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.userManagement')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=roles"
                    className={`nav-link ${isCurrent('/admin-console', 'roles') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <ShieldCheck size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.roleManagement')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=monitoring"
                    className={`nav-link ${isCurrent('/admin-console', 'monitoring') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Activity size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.platformMonitoring')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=audit"
                    className={`nav-link ${isCurrent('/admin-console', 'audit') || isCurrent('/admin-console', 'audit-logs') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <History size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.auditLogs')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=reports"
                    className={`nav-link ${isCurrent('/admin-console', 'reports') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <FileText size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.reports')}</span>
                  </Link>
                </li>
                <li>
                  <Link
                    to="/admin-console?tab=settings"
                    className={`nav-link ${isCurrent('/admin-console', 'settings') || isCurrent('/admin-console', 'system') ? 'active' : ''}`}
                    onClick={onClose}
                  >
                    <Settings size={17} strokeWidth={1.75} />
                    <span>{t('common.nav.systemSettings')}</span>
                  </Link>
                </li>
              </ul>
            </div>
          )}
        </nav>
      </aside>
    </>
  );
}
