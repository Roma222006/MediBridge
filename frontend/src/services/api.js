import axios from 'axios';
import i18n from '../i18n/config';

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location.origin
    ? `${window.location.origin}/api/v1`
    : 'http://localhost:5000/api/v1');

/**
 * Resolve API error payloads ({ code, message, details }) strictly via localized error codes.
 * Backend English error messages remain for logs; client UI uses `errors:*` keys with safe fallback.
 */
export function getApiErrorMessage(err, fallbackKey = 'errors:INTERNAL_SERVER_ERROR') {
  if (!err?.response) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return i18n.t('errors:OFFLINE_ERROR');
    }
    return i18n.t('errors:NETWORK_ERROR');
  }

  const code = err?.response?.data?.error?.code;
  const details = err?.response?.data?.error?.details;
  const status = err?.response?.status;

  if (code && i18n.exists(`errors:${code}`)) {
    return i18n.t(`errors:${code}`, details && typeof details === 'object' ? details : undefined);
  }

  if (status && i18n.exists(`errors:HTTP_${status}`)) {
    return i18n.t(`errors:HTTP_${status}`);
  }

  return i18n.t(fallbackKey);
}

export const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor to attach token & request ID
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('medibridge_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    if (typeof config.headers.delete === 'function') {
      config.headers.delete('Content-Type');
    } else {
      delete config.headers['Content-Type'];
    }
  }

  if (!config.headers['X-Request-Id']) {
    config.headers['X-Request-Id'] = 'req_' + Math.random().toString(36).substring(2, 11);
  }

  return config;
});

// Response interceptor for token refresh rotation
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && error.response?.data?.error?.code === 'TOKEN_EXPIRED' && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = localStorage.getItem('medibridge_refresh_token');
      if (!refreshToken) {
        localStorage.clear();
        window.location.href = '/login';
        return Promise.reject(error);
      }

      try {
        const res = await axios.post(`${API_BASE}/auth/refresh`, { refreshToken });
        const { accessToken: newAccessToken, refreshToken: newRefreshToken } = res.data.data;

        localStorage.setItem('medibridge_access_token', newAccessToken);
        if (newRefreshToken) {
          localStorage.setItem('medibridge_refresh_token', newRefreshToken);
        }

        api.defaults.headers.common.Authorization = `Bearer ${newAccessToken}`;
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;

        processQueue(null, newAccessToken);
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        const keptLang = localStorage.getItem('language');
        localStorage.clear();
        if (keptLang) localStorage.setItem('language', keptLang);
        window.location.href = '/login';
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);
