// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const mockApiPost = vi.fn();
const mockRequestFirebaseWebPhoneOtp = vi.fn();
const mockVerifyFirebaseWebPhoneOtp = vi.fn();

vi.mock('../services/firebasePhoneAuth', () => ({
  requestFirebaseWebPhoneOtp: (...args: any[]) => mockRequestFirebaseWebPhoneOtp(...args),
  verifyFirebaseWebPhoneOtp: (...args: any[]) => mockVerifyFirebaseWebPhoneOtp(...args),
}));

vi.mock('../services/api', () => ({
  api: {
    post: (...args: any[]) => mockApiPost(...args),
  },
  extractApiError: (err: any, fallback = 'Error') =>
    err?.response?.data?.message || err?.message || fallback,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    token: null,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, defaultOrOpts?: any) => (typeof defaultOrOpts === 'string' ? defaultOrOpts : ''),
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

import { Login } from '../pages/Login';
import { Register } from '../pages/Register';
import { ForgotPassword } from '../pages/ForgotPassword';
import { ResetPassword } from '../pages/ResetPassword';

describe('THE KHEDUT — Mobile OTP Password Recovery & Auth UI Verification', () => {
  beforeEach(() => {
    cleanup();
    mockApiPost.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('Login renders visible Forgot Password? link pointing to /forgot-password with mobile-only form', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    );

    const forgotLink = screen.getByRole('link', { name: /Forgot Password\?/i });
    expect(forgotLink).toBeTruthy();
    expect(forgotLink.getAttribute('href')).toBe('/forgot-password');
    expect(screen.queryByPlaceholderText(/email/i)).toBeNull();
  });

  it('Register enforces Confirm Password match without requiring email', async () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<Register />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByPlaceholderText(/name@example\.com/i)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Rajesh Kumar/i), { target: { value: 'Ramesh' } });
    fireEvent.change(screen.getByPlaceholderText(/10-digit mobile number/i), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByPlaceholderText(/At least 6 characters/i), { target: { value: 'Farmer123' } });
    fireEvent.change(screen.getByPlaceholderText(/Re-enter password/i), { target: { value: 'Different123' } });
    fireEvent.click(screen.getByLabelText(/Terms of Service/i));
    fireEvent.submit(screen.getByPlaceholderText(/Re-enter password/i).closest('form')!);

    expect(screen.getByText(/Passwords do not match/i)).toBeTruthy();
  });

  it('ForgotPassword validates mobile, handles unconfigured Firebase, verifies Firebase OTP, and enforces cooldown', async () => {
    vi.useFakeTimers();
    mockRequestFirebaseWebPhoneOtp.mockReset();
    mockVerifyFirebaseWebPhoneOtp.mockReset();

    mockRequestFirebaseWebPhoneOtp.mockRejectedValueOnce({
      code: 'FIREBASE_WEB_NOT_CONFIGURED',
      userMessage: 'Firebase configuration is missing for web OTP login. Please sign in with your password.',
    });

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>
    );

    const mobileInput = screen.getByLabelText(/Registered Mobile Number/i);

    // Rejects invalid 10-digit number client-side
    fireEvent.change(mobileInput, { target: { value: '12345' } });
    await act(async () => {
      fireEvent.submit(mobileInput.closest('form')!);
    });
    expect(screen.getByRole('alert').textContent).toContain('valid 10-digit Indian mobile number');
    expect(mockRequestFirebaseWebPhoneOtp).not.toHaveBeenCalled();

    // Honest surface on unconfigured Firebase Web
    fireEvent.change(mobileInput, { target: { value: '+91 9876543210' } });
    await act(async () => {
      fireEvent.submit(mobileInput.closest('form')!);
    });
    expect(screen.getByRole('alert').textContent).toContain('Firebase configuration is missing');

    // Successful Firebase OTP send -> Stage 2 + 60s resend cooldown
    mockRequestFirebaseWebPhoneOtp.mockResolvedValueOnce({
      success: true,
      maskedPhone: '******3210',
      cooldownSeconds: 60,
      message: 'A 6-digit verification OTP has been sent via Firebase SMS.',
    });

    await act(async () => {
      fireEvent.submit(mobileInput.closest('form')!);
    });

    expect(mockRequestFirebaseWebPhoneOtp).toHaveBeenLastCalledWith('9876543210');
    expect(screen.getByRole('status').textContent).toContain('6-digit verification OTP has been sent');
    const resendBtn = screen.getByRole('button', { name: /Resend OTP \(60s\)/i }) as HTMLButtonElement;
    expect(resendBtn.disabled).toBe(true);

    // Cooldown expires after 60s
    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect((screen.getByRole('button', { name: /^Resend OTP$/i }) as HTMLButtonElement).disabled).toBe(false);

    // Verify OTP exchanges Firebase ID token at /auth/forgot-password/firebase-verify -> navigates to ResetPassword
    mockVerifyFirebaseWebPhoneOtp.mockResolvedValueOnce('firebase-reset-id-token');
    mockApiPost.mockResolvedValueOnce({
      data: { success: true, verified: true, resetToken: 'r'.repeat(64) },
    });

    const otpInput = screen.getByLabelText(/6-Digit Verification OTP/i);
    fireEvent.change(otpInput, { target: { value: '739264' } });
    await act(async () => {
      fireEvent.submit(otpInput.closest('form')!);
    });

    expect(mockVerifyFirebaseWebPhoneOtp).toHaveBeenLastCalledWith('739264');
    expect(mockApiPost).toHaveBeenLastCalledWith('/auth/forgot-password/firebase-verify', {
      idToken: 'firebase-reset-id-token',
    });
    expect(screen.getByText(/Set New Password/i)).toBeTruthy();
  });

  it('ResetPassword requires verified OTP state when accessed directly without token', () => {
    render(
      <MemoryRouter initialEntries={['/reset-password']}>
        <Routes>
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('alert').textContent).toContain('OTP Verification Required');
    expect(screen.getByRole('link', { name: /Verify Mobile Number via OTP/i }).getAttribute('href')).toBe('/forgot-password');
  });

  it('ResetPassword handles show/hide toggles, strength meter, mismatch guard, and completion', async () => {
    const validToken = 'b'.repeat(64);
    mockApiPost.mockResolvedValueOnce({ data: { success: true, message: 'Password updated' } });

    render(
      <MemoryRouter initialEntries={[{ pathname: '/reset-password', state: { phone: '9876543210', resetToken: validToken } }]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPassword />} />
        </Routes>
      </MemoryRouter>
    );

    const newPwdInput = screen.getByLabelText(/^New Password$/i) as HTMLInputElement;
    const confirmPwdInput = screen.getByLabelText(/^Confirm Password$/i) as HTMLInputElement;

    expect(newPwdInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: /Show new password/i }));
    expect(newPwdInput.type).toBe('text');

    fireEvent.change(newPwdInput, { target: { value: 'StrongKhedut#2026' } });
    expect(screen.getByText('Strong', { exact: true })).toBeTruthy();

    fireEvent.change(confirmPwdInput, { target: { value: 'Mismatch2026' } });
    fireEvent.click(screen.getByRole('button', { name: /^Reset Password$/i }));
    expect(screen.getByRole('alert').textContent).toContain('Passwords do not match');
    expect(mockApiPost).not.toHaveBeenCalled();

    fireEvent.change(confirmPwdInput, { target: { value: 'StrongKhedut#2026' } });
    fireEvent.click(screen.getByRole('button', { name: /^Reset Password$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Password Updated/i)).toBeTruthy();
    });
    expect(mockApiPost).toHaveBeenCalledWith('/auth/forgot-password/reset-password', {
      phone: '9876543210',
      resetToken: validToken,
      password: 'StrongKhedut#2026',
      confirmPassword: 'StrongKhedut#2026',
    });
    expect(screen.getByRole('link', { name: /Return to Login/i }).getAttribute('href')).toBe('/login');
  });
});
