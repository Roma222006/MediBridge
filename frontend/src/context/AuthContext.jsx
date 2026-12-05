import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';
import i18n, { getGuestDeviceLanguage, loadPortalNamespaces } from '../i18n/config';
import {
  GUEST_STORAGE_KEY,
  isSupportedLanguage,
  normalizeLanguageCode,
  resolvePortalFromContext
} from '../i18n/languageConfig';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profiles, setProfiles] = useState([]);
  const [activeProfile, setActiveProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(false);
  const [demoRoles, setDemoRoles] = useState([]);
  const [demoAccounts, setDemoAccounts] = useState([]);

  useEffect(() => {
    let active = true;
    api
      .get('/auth/demo-config')
      .then((res) => {
        if (active && res.data?.success && res.data.data?.demoMode) {
          setDemoMode(true);
          setDemoRoles(res.data.data.roles || []);
          setDemoAccounts(res.data.data.accounts || []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const applyAccountLanguageOnSessionStart = async (userData) => {
    const portal = resolvePortalFromContext('/', userData);
    const hasAccountPref = userData?.preferredLanguage && isSupportedLanguage(userData.preferredLanguage);

    if (hasAccountPref) {
      const accountLng = normalizeLanguageCode(userData.preferredLanguage);
      await loadPortalNamespaces(portal, accountLng);
      await i18n.changeLanguage(accountLng);
      return;
    }

    // Account has no saved preference yet: adopt current guest device language and persist to account
    const deviceLng = getGuestDeviceLanguage();
    await loadPortalNamespaces(portal, deviceLng);
    await i18n.changeLanguage(deviceLng);
    if (deviceLng !== 'qps') {
      api.patch('/auth/preferred-language', { preferredLanguage: deviceLng })
        .then(() => {
          setUser((prev) => {
            if (!prev) return prev;
            const next = { ...prev, preferredLanguage: deviceLng };
            localStorage.setItem('medibridge_user', JSON.stringify(next));
            return next;
          });
        })
        .catch(() => {});
    }
  };

  const clearStaleSession = () => {
    const keptLang = localStorage.getItem(GUEST_STORAGE_KEY);
    localStorage.clear();
    if (keptLang) localStorage.setItem(GUEST_STORAGE_KEY, keptLang);
    setUser(null);
    setProfiles([]);
    setActiveProfile(null);
  };

  // Initialize auth state
  useEffect(() => {
    const token = localStorage.getItem('medibridge_access_token');
    const storedUser = localStorage.getItem('medibridge_user');

    if (token && storedUser) {
      try {
        const parsed = JSON.parse(storedUser);
        setUser(parsed);
        applyAccountLanguageOnSessionStart(parsed);
        if (parsed.role === 'patient') {
          fetchPatientProfiles();
        }
      } catch {
        clearStaleSession();
      }
    }
    setLoading(false);
  }, []);

  const fetchPatientProfiles = async () => {
    try {
      const res = await api.get('/patient-profiles');
      if (res.data.success) {
        const list = res.data.data || [];
        setProfiles(list);
        const savedId = localStorage.getItem('medibridge_active_family_id');
        const matchedSaved = savedId ? list.find((p) => p._id === savedId) : null;
        const defaultProfile = matchedSaved || list.find((p) => p.isDefault) || list[0] || null;
        setActiveProfile(defaultProfile);
        return list;
      }
    } catch (err) {
      if (err.response?.status === 401) {
        clearStaleSession();
        return null;
      }
      console.error('[Auth] Failed to load family profiles:', err.message);
    }
    return [];
  };

  const login = async (email, password, mfaCode = null) => {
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

    const res = await api.post('/auth/login', mfaCode ? { email, password, mfaCode } : { email, password });
    if (res.data.success) {
      const { user: userData, tokens } = res.data.data;
      localStorage.setItem('medibridge_access_token', tokens.accessToken);
      localStorage.setItem('medibridge_refresh_token', tokens.refreshToken);
      localStorage.setItem('medibridge_user', JSON.stringify(userData));
      setUser(userData);
      await applyAccountLanguageOnSessionStart(userData);

      if (userData.role === 'patient') {
        await fetchPatientProfiles();
      }
      return userData;
    }
  };

  const updateUser = (updatedFields) => {
    setUser((prev) => {
      if (!prev) return prev;
      const nextUser = { ...prev, ...updatedFields };
      localStorage.setItem('medibridge_user', JSON.stringify(nextUser));
      return nextUser;
    });
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('medibridge_refresh_token');
      await api.post('/auth/logout', { refreshToken });
    } catch {
      // Ignore network errors on logout
    } finally {
      const keptDeviceLang = localStorage.getItem(GUEST_STORAGE_KEY);
      localStorage.clear();
      if (keptDeviceLang) {
        localStorage.setItem(GUEST_STORAGE_KEY, keptDeviceLang);
      }
      setUser(null);
      setProfiles([]);
      setActiveProfile(null);
      window.location.replace('/login');
    }
  };

  const switchProfile = (profileId) => {
    const selected = profiles.find((p) => p._id === profileId);
    if (selected) {
      setActiveProfile(selected);
    }
  };

  const switchDemoRole = async (roleOrEmail) => {
    if (!demoMode) return null;
    const isEmail = String(roleOrEmail || '').includes('@');
    const targetPath =
      roleOrEmail === 'doctor' || String(roleOrEmail).startsWith('dr.')
        ? '/doctor-portal'
        : roleOrEmail === 'hospital_admin' || String(roleOrEmail).startsWith('admin.')
          ? '/admin-console'
          : roleOrEmail === 'super_admin' || String(roleOrEmail).startsWith('superadmin')
            ? '/admin-console?tab=platform'
            : '/patient-dashboard';

    const payload = isEmail ? { email: roleOrEmail } : { role: roleOrEmail };
    const res = await api.post('/auth/demo-login', payload);
    if (res.data?.success) {
      const { user: userData, tokens } = res.data.data;
      localStorage.setItem('medibridge_access_token', tokens.accessToken);
      localStorage.setItem('medibridge_refresh_token', tokens.refreshToken);
      localStorage.setItem('medibridge_user', JSON.stringify(userData));
      setUser(userData);
      await applyAccountLanguageOnSessionStart(userData);
      if (userData.role === 'patient') {
        await fetchPatientProfiles();
      }
      window.location.assign(targetPath);
      return userData;
    }
    return null;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profiles,
        activeProfile,
        loading,
        demoMode,
        demoRoles,
        demoAccounts,
        login,
        logout,
        updateUser,
        switchProfile,
        switchDemoRole,
        fetchPatientProfiles,
        refreshProfiles: fetchPatientProfiles
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
