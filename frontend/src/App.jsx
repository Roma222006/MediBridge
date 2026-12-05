import React, { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { preloadNamespacesForRoute, areNamespacesLoadedForRoute } from './i18n/config';
import { isLanguagePendingReview } from './i18n/languageConfig';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Footer from './components/Footer';
import ErrorBoundary from './components/ErrorBoundary';
import { socket } from './services/socket';
import { attachSocketSync } from './utils/syncBus';

const SearchPage = lazy(() => import('./pages/SearchPage'));
const HospitalDetailsPage = lazy(() => import('./pages/HospitalDetailsPage'));
const PatientDashboardPage = lazy(() => import('./pages/PatientDashboardPage'));
const DoctorPortalPage = lazy(() => import('./pages/DoctorPortalPage'));
const AdminConsolePage = lazy(() => import('./pages/AdminConsolePage'));
const EmergencyPage = lazy(() => import('./pages/EmergencyPage'));
const TeleconsultRoomPage = lazy(() => import('./pages/TeleconsultRoomPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));

function PageFallbackSpinner() {
  return (
    <div style={{ minHeight: '50vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div
        style={{
          width: '36px',
          height: '36px',
          border: '3px solid var(--border)',
          borderTopColor: 'var(--color-primary)',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite'
        }}
      />
    </div>
  );
}

function getHomePathForRole(role) {
  if (role === 'doctor') return '/doctor-portal';
  if (role === 'hospital_admin') return '/admin-console';
  if (role === 'super_admin') return '/admin-console?tab=platform';
  return '/patient-dashboard';
}

function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth();
  const { t } = useTranslation();

  if (loading) {
    return (
      <div
        style={{
          minHeight: '60vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px'
        }}
      >
        <div
          style={{
            width: '42px',
            height: '42px',
            border: '3px solid var(--border)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }}
        />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', fontWeight: '600' }}>
          {t('common.actions.verifyingCredentials')}
        </p>
      </div>
    );
  }

  // Strictly enforce authentication and single-role portal isolation
  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForRole(user.role)} replace />;
  }

  return children;
}

function RootRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-app)' }}>
        <div style={{ width: '42px', height: '42px', border: '3px solid var(--border)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    );
  }

  if (user) {
    if (user.role === 'doctor') return <Navigate to="/doctor-portal" replace />;
    if (user.role === 'hospital_admin') return <Navigate to="/admin-console" replace />;
    if (user.role === 'super_admin') return <Navigate to="/admin-console?tab=platform" replace />;
    return <Navigate to="/patient-dashboard" replace />;
  }

  return <LoginPage />;
}

function PortalNamespaceGate({ children }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const activeLang = i18n.language || i18n.resolvedLanguage;
  const [ready, setReady] = useState(() => areNamespacesLoadedForRoute(pathname, user, activeLang));

  useEffect(() => {
    let active = true;
    if (areNamespacesLoadedForRoute(pathname, user, activeLang)) {
      setReady(true);
      return () => {
        active = false;
      };
    }
    setReady(false);
    preloadNamespacesForRoute(pathname, user, activeLang).then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [pathname, user, activeLang]);

  if (!ready) {
    return (
      <div style={{ minHeight: '50vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div
          style={{
            width: '36px',
            height: '36px',
            border: '3px solid var(--border)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }}
        />
      </div>
    );
  }

  return children;
}

function MainLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { t, i18n } = useTranslation();
  const activeLang = i18n.resolvedLanguage || i18n.language;
  const showDraftBanner = isLanguagePendingReview(activeLang);

  return (
    <div className="app-shell">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="app-main">
        <Header onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
        {showDraftBanner && (
          <div role="status" data-testid="draft-translation-banner" className="draft-translation-banner">
            {t('common.header.draftTranslationNotice')}
          </div>
        )}
        <main className="main-content">
          <ErrorBoundary>
            <PortalNamespaceGate>
              <Suspense fallback={<PageFallbackSpinner />}>
                <Routes>
                  <Route path="/discover" element={<SearchPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/hospital/:id" element={<HospitalDetailsPage />} />
                  <Route path="/emergency" element={<EmergencyPage />} />

                  {/* Protected Routes */}
                  <Route
                    path="/patient-dashboard"
                    element={
                      <ProtectedRoute allowedRoles={['patient']}>
                        <PatientDashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/doctor-portal"
                    element={
                      <ProtectedRoute allowedRoles={['doctor']}>
                        <DoctorPortalPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/admin-console"
                    element={
                      <ProtectedRoute allowedRoles={['hospital_admin', 'super_admin']}>
                        <AdminConsolePage />
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/teleconsult/room/:id"
                    element={
                      <ProtectedRoute>
                        <TeleconsultRoomPage />
                      </ProtectedRoute>
                    }
                  />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </PortalNamespaceGate>
          </ErrorBoundary>
        </main>
        <Footer />
      </div>
    </div>
  );
}

function DocumentTitleSync() {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();

  useEffect(() => {
    const detach = attachSocketSync(socket);
    return detach;
  }, []);

  useEffect(() => {
    preloadNamespacesForRoute(pathname, user, i18n.resolvedLanguage || i18n.language);
    if (pathname === '/discover' || pathname === '/search' || pathname === '/patient-dashboard') {
      import('./pages/SearchPage').catch(() => {});
    }
  }, [pathname, user, i18n.resolvedLanguage, i18n.language]);

  useEffect(() => {
    let titleKey = 'common.titles.default';
    if (pathname === '/login') titleKey = 'common.titles.login';
    else if (pathname === '/register') titleKey = 'common.titles.register';
    else if (pathname === '/discover' || pathname === '/search') titleKey = 'common.titles.discover';
    else if (pathname.startsWith('/hospital/')) titleKey = 'common.titles.hospitalDetails';
    else if (pathname === '/emergency') titleKey = 'common.titles.emergency';
    else if (pathname.startsWith('/patient-dashboard')) titleKey = 'common.titles.patientDashboard';
    else if (pathname.startsWith('/doctor-portal')) titleKey = 'common.titles.doctorPortal';
    else if (pathname.startsWith('/admin-console')) titleKey = 'common.titles.adminConsole';
    else if (pathname.startsWith('/teleconsult/room/')) titleKey = 'common.titles.teleconsult';

    document.title = t(titleKey);
  }, [pathname, t, i18n.resolvedLanguage]);

  return null;
}

function DemoModeBanner() {
  const { demoMode } = useAuth();
  const { t } = useTranslation();
  if (!demoMode) return null;
  return (
    <div role="status" data-testid="demo-mode-banner" className="demo-mode-banner">
      {t('common.header.demoBanner', { defaultValue: 'Demonstration environment. Synthetic data.' })}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <DocumentTitleSync />
        <DemoModeBanner />
        <PortalNamespaceGate>
          <Suspense fallback={<PageFallbackSpinner />}>
            <Routes>
              {/* Default Root / Route directly displays Login Page (or role dashboard if authenticated) */}
              <Route path="/" element={<RootRoute />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />

              {/* All other routes render within MainLayout */}
              <Route path="/*" element={<MainLayout />} />
            </Routes>
          </Suspense>
        </PortalNamespaceGate>
      </BrowserRouter>
    </AuthProvider>
  );
}
