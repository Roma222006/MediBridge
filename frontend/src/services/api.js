import axios from 'axios';
import i18n from '../i18n/config';

const API_BASE = import.meta.env.VITE_API_URL || (typeof window !== 'undefined' && window.location.origin ? `${window.location.origin}/api/v1` : 'http://localhost:5000/api/v1');

export function getApiErrorMessage(err, fallbackKey = 'errors.INTERNAL_SERVER_ERROR') {
  const code = err?.response?.data?.error?.code;
  const serverMsg = err?.response?.data?.error?.message;
  if (code && i18n.exists(`errors.${code}`)) {
    return i18n.t(`errors.${code}`);
  }
  if (!err?.response) {
    return i18n.t('errors.NETWORK_ERROR');
  }
  return serverMsg || i18n.t(fallbackKey);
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

  // Generate lightweight client request ID if not set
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
        const { data } = await axios.post(`${API_BASE}/auth/refresh-token`, { refreshToken });
        const newAccessToken = data.data.accessToken;
        const newRefreshToken = data.data.refreshToken;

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
        localStorage.clear();
        window.location.href = '/login';
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

const dynamicTranslationCache = new Map();

/**
 * Translate dynamic hospital/scheme description text via optional backend Bhashini proxy.
 * Automatically falls back to the original text if disabled, offline, or target is 'en'.
 */
export async function translateDynamicText(
  text,
  targetLanguage = i18n.resolvedLanguage || i18n.language || 'en',
  context = 'general'
) {
  if (!text || typeof text !== 'string') return '';
  const target = String(targetLanguage || 'en').trim().toLowerCase().split('-')[0];
  if (!target || target === 'en') return text;

  const cacheKey = `${target}|${text.trim()}`;
  if (dynamicTranslationCache.has(cacheKey)) {
    return dynamicTranslationCache.get(cacheKey);
  }

  try {
    const res = await api.post('/translate', {
      text,
      sourceLanguage: 'en',
      targetLanguage: target,
      context
    });
    const translated = res?.data?.data?.translatedText;
    if (typeof translated === 'string' && translated.trim()) {
      dynamicTranslationCache.set(cacheKey, translated);
      return translated;
    }
  } catch {
    // Graceful English fallback
  }
  return text;
}
