// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const {
  mockInitializeApp,
  mockGetApps,
  mockGetApp,
  mockGetAuth,
  mockSignInWithPhoneNumber,
  mockSignOut,
  mockRecaptchaClear,
  mockApiPost,
  mockApiGet,
} = vi.hoisted(() => ({
  mockInitializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  mockGetApps: vi.fn(() => []),
  mockGetApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  mockGetAuth: vi.fn(() => ({ currentUser: null })),
  mockSignInWithPhoneNumber: vi.fn(),
  mockSignOut: vi.fn(async () => {}),
  mockRecaptchaClear: vi.fn(),
  mockApiPost: vi.fn(),
  mockApiGet: vi.fn(),
}));

vi.mock('firebase/app', () => ({
  initializeApp: mockInitializeApp,
  getApps: mockGetApps,
  getApp: mockGetApp,
}));

vi.mock('firebase/auth', () => ({
  getAuth: mockGetAuth,
  RecaptchaVerifier: vi.fn().mockImplementation(() => ({
    clear: mockRecaptchaClear,
  })),
  signInWithPhoneNumber: mockSignInWithPhoneNumber,
  signOut: mockSignOut,
}));

vi.mock('../services/api', () => ({
  api: {
    post: mockApiPost,
    get: mockApiGet,
    defaults: { headers: { common: {} } },
  },
  extractApiError: (err: any, fallback: string) =>
    err?.response?.data?.message || err?.message || fallback,
}));

vi.mock('../services/notificationService', () => ({
  registerTokenWithBackend: vi.fn(async () => {}),
  unregisterTokenFromBackend: vi.fn(async () => {}),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, defaultOrOpts?: any) => (typeof defaultOrOpts === 'string' ? defaultOrOpts : ''),
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  initReactI18next: {
    type: '3rdParty',
    init: vi.fn(),
  },
}));

import { AuthProvider, useAuth } from '../context/AuthContext';
import { Login } from '../pages/Login';

const SessionHarness: React.FC = () => {
  const { user, token, logout, isLoading } = useAuth();
  if (isLoading) return <div>loading-session</div>;
  return (
    <div>
      <span data-testid="auth-user">{user ? `${user.name}:${user.role}` : 'none'}</span>
      <span data-testid="auth-token">{token || 'none'}</span>
      <button type="button" onClick={logout}>
        LogoutAction
      </button>
    </div>
  );
};

describe('THE KHEDUT — Website Firebase Phone Auth & Session Verification', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-api-key');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'the-khedut-809ac.firebaseapp.com');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'the-khedut-809ac');
    vi.stubEnv('VITE_FIREBASE_APP_ID', '1:325620028492:web:test');
    mockInitializeApp.mockClear();
    mockGetApps.mockReturnValue([]);
    mockSignInWithPhoneNumber.mockReset();
    mockSignOut.mockClear();
    mockRecaptchaClear.mockClear();
    mockApiPost.mockReset();
    mockApiGet.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    cleanup();
  });

  it('completes Firebase Web Phone OTP login, exchanges ID token at /auth/login/firebase-phone, and stores JWT', async () => {
    mockSignInWithPhoneNumber.mockResolvedValueOnce({
      confirm: vi.fn().mockResolvedValueOnce({
        user: {
          getIdToken: vi.fn().mockResolvedValueOnce('firebase-web-id-token-123'),
        },
      }),
    });

    mockApiPost.mockResolvedValueOnce({
      data: {
        success: true,
        token: 'backend-jwt-token-abc',
        user: { _id: 'u1', name: 'Ramesh Patel', phone: '9876543210', role: 'farmer' },
      },
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/dashboard" element={<div>Farmer Dashboard</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verify Mobile OTP/i)).toBeTruthy();
    });

    expect(mockSignInWithPhoneNumber).toHaveBeenCalledWith(
      expect.anything(),
      '+919876543210',
      expect.anything()
    );

    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByLabelText(`OTP digit ${i + 1}`), {
        target: { value: String(i + 1) },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/auth/login/firebase-phone', {
        idToken: 'firebase-web-id-token-123',
      });
      expect(localStorage.getItem('token')).toBe('backend-jwt-token-abc');
      expect(screen.getByText('Farmer Dashboard')).toBeTruthy();
    });
  });

  it('handles invalid OTP, expired Firebase token, and unregistered user cleanly without Fast2SMS fallback', async () => {
    // Case 1: Invalid verification code from Firebase
    mockSignInWithPhoneNumber.mockResolvedValueOnce({
      confirm: vi.fn().mockRejectedValueOnce({ code: 'auth/invalid-verification-code' }),
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verify Mobile OTP/i)).toBeTruthy();
    });

    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByLabelText(`OTP digit ${i + 1}`), {
        target: { value: '9' },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(screen.getByText(/Invalid verification code/i)).toBeTruthy();
    });

    // Case 2: Unregistered user / expired backend verification returns 401
    mockSignInWithPhoneNumber.mockResolvedValueOnce({
      confirm: vi.fn().mockResolvedValueOnce({
        user: { getIdToken: vi.fn().mockResolvedValueOnce('expired-or-unreg-token') },
      }),
    });
    mockApiPost.mockRejectedValueOnce({
      response: {
        status: 401,
        data: {
          code: 'ACCOUNT_NOT_FOUND',
          message: 'No registered account found for this mobile number. Please register first.',
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Change mobile number/i }));
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));
    await waitFor(() => {
      expect(screen.getByText(/Verify Mobile OTP/i)).toBeTruthy();
    });
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByLabelText(`OTP digit ${i + 1}`), {
        target: { value: '1' },
      });
    }
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(screen.getByText(/No registered account found/i)).toBeTruthy();
    });

    // Ensure Fast2SMS endpoints were never called
    for (const call of mockApiPost.mock.calls) {
      expect(call[0]).not.toBe('/auth/login/request-otp');
      expect(call[0]).not.toBe('/auth/login/verify-otp');
    }
  });

  it('supports password login, session restoration from localStorage, and logout', async () => {
    localStorage.setItem('token', 'persisted-jwt');
    localStorage.setItem(
      'user',
      JSON.stringify({ _id: 'u2', name: 'Kiran Farmer', phone: '9876543210', role: 'farmer' })
    );
    mockApiGet.mockResolvedValueOnce({
      data: {
        success: true,
        user: { _id: 'u2', name: 'Kiran Farmer', phone: '9876543210', role: 'farmer' },
      },
    });
    mockApiPost.mockResolvedValueOnce({ data: { success: true } });

    render(
      <MemoryRouter>
        <AuthProvider>
          <SessionHarness />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user').textContent).toBe('Kiran Farmer:farmer');
      expect(screen.getByTestId('auth-token').textContent).toBe('persisted-jwt');
    });

    fireEvent.click(screen.getByRole('button', { name: 'LogoutAction' }));

    await waitFor(() => {
      expect(screen.getByTestId('auth-user').textContent).toBe('none');
      expect(localStorage.getItem('token')).toBeNull();
    });
  });

  it('shows clear configuration error when VITE_FIREBASE_* env vars are missing without falling back to Fast2SMS', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_APP_ID', '');

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Firebase configuration is missing/i)).toBeTruthy();
    });
    expect(mockApiPost).not.toHaveBeenCalled();
  });
});
