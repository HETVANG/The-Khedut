import axios from 'axios';
import { Capacitor } from '@capacitor/core';

export const getApiBaseUrl = (): string => {
  const envUrl = import.meta.env.VITE_API_URL;
  if (!envUrl) {
    const isLocalWeb =
      typeof window !== 'undefined' &&
      !Capacitor.isNativePlatform() &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    if (isLocalWeb) {
      return 'http://localhost:5000/api';
    }
    return 'https://krishimitra-ai-8ni7.onrender.com/api';
  }
  return envUrl.endsWith('/api') ? envUrl : `${envUrl.replace(/\/$/, '')}/api`;
};

export const getBackendOrigin = (): string => {
  return getApiBaseUrl().replace(/\/api\/?$/, '');
};

export const getFullApiUrl = (path: string): string => {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const base = getApiBaseUrl();
  const cleaned = path.replace(/^\/?api\/?/, '');
  return `${base}/${cleaned}`;
};

/**
 * Returns the public web URL for external sharing (referrals, WhatsApp invites, deep links).
 * Always avoids mobile WebView internal origins (localhost, capacitor://, ionic://, file://)
 * and defaults to the production web deployment domain.
 */
export const getProductionAppUrl = (path: string = ''): string => {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const isMobileOrLocal =
    Capacitor.isNativePlatform() ||
    typeof window === 'undefined' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:' ||
    window.location.protocol === 'file:';

  const baseUrl = isMobileOrLocal
    ? 'https://krishi-mitra-ai-henna.vercel.app'
    : window.location.origin;

  return `${baseUrl}${cleanPath}`;
};

const API_BASE_URL = getApiBaseUrl();

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const extractApiError = (err: any, fallback = 'Request failed. Please try again.'): string => {
  if (!err) return fallback;
  if (typeof err === 'string') return err;

  const data = err.response?.data;
  if (data && typeof data === 'object') {
    if (typeof data.userMessage === 'string' && data.userMessage.trim()) return data.userMessage;
    if (typeof data.message === 'string' && data.message.trim()) return data.message;
    if (typeof data.error === 'string' && data.error.trim()) return data.error;
  }

  if (typeof data === 'string' && data.trim()) {
    const trimmed = data.trim();
    if (trimmed.startsWith('<')) {
      return 'Server returned an unexpected response. Please verify the API connection and try again.';
    }
    return trimmed.slice(0, 200);
  }

  if (err instanceof SyntaxError || /Unexpected end of JSON input/i.test(err.message || '')) {
    return 'Empty or invalid response received from server. Please try again.';
  }

  if (err.code === 'ECONNABORTED') {
    return 'Request timed out. The server may be waking up—please try again.';
  }

  if (err.message && typeof err.message === 'string') {
    return err.message;
  }

  return fallback;
};

// Request interceptor to attach JWT Token and selected language
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    const lang = localStorage.getItem('km-lang') || 'en';
    if (config.headers) {
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      config.headers['Accept-Language'] = lang;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle session expiration (401)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      const url = error.config?.url || '';
      // Only trigger session expiration cleanup if NOT an authentication/login attempt
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        console.warn('[Session Expiry] Token is invalid or expired. Logging out user...');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        // If we are not on the login or register page already, redirect
        const path = window.location.pathname;
        if (!path.includes('/login') && !path.includes('/register')) {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);
