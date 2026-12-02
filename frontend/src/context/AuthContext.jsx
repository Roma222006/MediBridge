import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';
import i18n, { LANGUAGE_STORAGE_KEY, normalizeLanguageCode } from '../i18n/config';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [activeProfile, setActiveProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // Initialize auth state
  useEffect(() => {
    const token = localStorage.getItem('medibridge_access_token');
    const storedUser = localStorage.getItem('medibridge_user');

    if (token && storedUser) {
      try {
        const parsed = JSON.parse(storedUser);
        setUser(parsed);
        const storedLang = localStorage.getItem(LANGUAGE_STORAGE_KEY);
        const preferred = parsed?.preferredLanguage || storedLang;
        if (preferred) {
          i18n.changeLanguage(normalizeLanguageCode(preferred));
        }
        if (parsed.role === 'patient') {
          fetchPatientProfiles();
        }
      } catch (e) {
        const keptLang = localStorage.getItem(LANGUAGE_STORAGE_KEY);
        localStorage.clear();
        if (keptLang) localStorage.setItem(LANGUAGE_STORAGE_KEY, keptLang);
      }
    }
    setLoading(false);
  }, []);

  const fetchPatientProfiles = async () => {
    try {
      const res = await api.get('/patient-profiles');
      if (res.data.success) {
        setProfiles(res.data.data);
        const defaultProfile = res.data.data.find((p) => p.isDefault) || res.data.data[0];
        setActiveProfile(defaultProfile || null);
      }
    } catch (err) {
      console.error('[Auth] Failed to load family profiles:', err.message);
    }
  };

  const login = async (email, password) => {
    // Clear any legacy un-namespaced patient cache to guarantee complete user isolation
    localStorage.removeItem('medibridge_family_profiles');
    localStorage.removeItem('medibridge_active_family_id');
    localStorage.removeItem('mb_settings_name');
    localStorage.removeItem('mb_settings_email');
    localStorage.removeItem('mb_settings_phone');
    localStorage.removeItem('mb_settings_dob');
    localStorage.removeItem('mb_settings_gender');
    localStorage.removeItem('mb_settings_blood');
    localStorage.removeItem('mb_settings_lang');

    const res = await api.post('/auth/login', { email, password });
    if (res.data.success) {
      const { user: userData, tokens } = res.data.data;
      localStorage.setItem('medibridge_access_token', tokens.accessToken);
      localStorage.setItem('medibridge_refresh_token', tokens.refreshToken);
      localStorage.setItem('medibridge_user', JSON.stringify(userData));
      setUser(userData);
      if (userData?.preferredLanguage) {
        const nextLng = normalizeLanguageCode(userData.preferredLanguage);
        localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLng);
        i18n.changeLanguage(nextLng);
      }

      if (userData.role === 'patient') {
        await fetchPatientProfiles();
      }
      return userData;
    }
  };

  const updateUser = (updatedFields) => {
    setUser((prev) => {
      const nextUser = { ...prev, ...updatedFields };
      localStorage.setItem('medibridge_user', JSON.stringify(nextUser));
      return nextUser;
    });
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('medibridge_refresh_token');
      await api.post('/auth/logout', { refreshToken });
    } catch (e) {
      // Ignore network errors on logout
    } finally {
      const keptLang = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      localStorage.clear();
      if (keptLang) {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, keptLang);
      }
      setUser(null);
      setProfiles([]);
      setActiveProfile(null);
      window.location.href = '/login';
    }
  };

  const switchProfile = (profileId) => {
    const selected = profiles.find((p) => p._id === profileId);
    if (selected) {
      setActiveProfile(selected);
    }
  };

  const switchDemoRole = async (roleName) => {
    let creds = { email: 'roma.patient@medibridge.org', password: 'PatientPass123!' };
    let targetPath = '/patient-dashboard';

    if (roleName === 'doctor') {
      creds = { email: 'dr.revathi@medibridge.org', password: 'DoctorPass123!' };
      targetPath = '/doctor-portal';
    } else if (roleName === 'hospital_admin') {
      creds = { email: 'admin.kmch@medibridge.org', password: 'AdminPass123!' };
      targetPath = '/admin-console';
    } else if (roleName === 'super_admin') {
      creds = { email: 'superadmin@medibridge.org', password: 'SuperAdmin123!' };
      targetPath = '/admin-console?tab=platform';
    }

    try {
      const res = await api.post('/auth/login', creds);
      if (res.data?.success) {
        const { user: userData, tokens } = res.data.data;
        localStorage.setItem('medibridge_access_token', tokens.accessToken);
        localStorage.setItem('medibridge_refresh_token', tokens.refreshToken);
        localStorage.setItem('medibridge_user', JSON.stringify(userData));
        setUser(userData);
        if (userData.role === 'patient') {
          await fetchPatientProfiles();
        }
      }
      return targetPath;
    } catch (err) {
      const mockUser = {
        _id: 'mock-user-1',
        fullName: roleName === 'doctor' ? 'Dr. Revathi' : roleName === 'hospital_admin' ? 'KMCH Admin' : roleName === 'super_admin' ? 'Super Admin' : 'Roma R',
        email: creds.email,
        role: roleName,
        phone: '+91 98421 55678'
      };
      localStorage.setItem('medibridge_user', JSON.stringify(mockUser));
      setUser(mockUser);
      return targetPath;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profiles,
        activeProfile,
        loading,
        login,
        logout,
        switchProfile,
        switchDemoRole,
        updateUser,
        refreshProfiles: fetchPatientProfiles
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
