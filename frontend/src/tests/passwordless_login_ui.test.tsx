// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const mockRequestLoginOtp = vi.fn();
const mockVerifyLoginOtp = vi.fn();
const mockLogin = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    requestLoginOtp: mockRequestLoginOtp,
    verifyLoginOtp: mockVerifyLoginOtp,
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

describe('THE KHEDUT — Passwordless Mobile OTP Login UI', () => {
  beforeEach(() => {
    cleanup();
    mockRequestLoginOtp.mockReset();
    mockVerifyLoginOtp.mockReset();
    mockLogin.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('renders passwordless mobile OTP as the primary login flow with registration link', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: /Send OTP/i })).toBeTruthy();
    expect(screen.getByPlaceholderText('10-digit mobile number')).toBeTruthy();
    expect(screen.queryByPlaceholderText(/Enter your password/i)).toBeNull();
    expect(screen.getByRole('link', { name: /Register now/i }).getAttribute('href')).toBe('/register');
  });

  it('transitions to 6-digit OTP verification, shows 60s countdown, handles invalid/expired OTP, and supports change number', async () => {
    mockRequestLoginOtp.mockResolvedValueOnce({
      success: true,
      maskedPhone: '******3210',
      cooldownSeconds: 60,
      message: 'OTP sent to your mobile number.',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verify Mobile OTP/i)).toBeTruthy();
      expect(screen.getByText(/Resend OTP in 60s/i)).toBeTruthy();
    });

    const digits = ['1', '2', '3', '4', '5', '6'];
    digits.forEach((d, idx) => {
      fireEvent.change(screen.getByLabelText(`OTP digit ${idx + 1}`), { target: { value: d } });
    });

    // Invalid OTP state
    mockVerifyLoginOtp.mockRejectedValueOnce({
      response: { data: { code: 'INVALID_OTP', remainingAttempts: 4, message: 'Incorrect OTP code.' } },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Incorrect OTP code.');
    });

    // Expired OTP state
    mockVerifyLoginOtp.mockRejectedValueOnce({
      response: { data: { code: 'OTP_EXPIRED', message: 'This OTP has expired after 5 minutes.' } },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('expired after 5 minutes');
    });

    // Successful verification state
    mockVerifyLoginOtp.mockResolvedValueOnce({ success: true, token: 'jwt-123', user: { name: 'Ramesh' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Sign In/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('OTP verified!');
    });

    // Change mobile number returns to step 1
    fireEvent.click(screen.getByRole('button', { name: /Change mobile number/i }));
    expect(screen.getByRole('button', { name: /Send OTP/i })).toBeTruthy();
  });

  it('allows switching to password fallback and back to Mobile OTP', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Sign in with password instead/i }));
    expect(screen.getByPlaceholderText(/Enter your password/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Sign In$/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Sign in with Mobile OTP/i }));
    expect(screen.getByRole('button', { name: /Send OTP/i })).toBeTruthy();
  });

  it('enables Resend OTP button once countdown reaches 0', async () => {
    vi.useFakeTimers();
    mockRequestLoginOtp.mockResolvedValueOnce({
      success: true,
      maskedPhone: '******3210',
      cooldownSeconds: 2,
      message: 'OTP sent.',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Send OTP/i }));
    });

    expect(screen.getByText(/Resend OTP in 2s/i)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(1000); });
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole('button', { name: /Resend OTP/i })).toBeTruthy();
  });
});
