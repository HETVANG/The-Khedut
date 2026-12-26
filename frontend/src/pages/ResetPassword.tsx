import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import { api, extractApiError } from '../services/api';
import { BRAND } from '../config/brand';

interface PasswordStrength {
  score: number;
  label: string;
  colorClass: string;
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
}

function evaluatePasswordStrength(pwd: string): PasswordStrength {
  const hasMinLength = pwd.length >= 8;
  const hasLetter = /[A-Za-z]/.test(pwd);
  const hasNumber = /\d/.test(pwd);
  const hasUpperAndLower = /[a-z]/.test(pwd) && /[A-Z]/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);

  let score = 0;
  if (hasMinLength) score += 1;
  if (hasLetter && hasNumber) score += 1;
  if (hasUpperAndLower) score += 1;
  if (hasSpecial && pwd.length >= 10) score += 1;

  if (!pwd) {
    return {
      score: 0,
      label: 'Enter a new password',
      colorClass: 'bg-slate-200 dark:bg-dark-700',
      hasMinLength,
      hasLetter,
      hasNumber,
    };
  }
  if (score <= 1) {
    return { score: 1, label: 'Weak', colorClass: 'bg-red-500', hasMinLength, hasLetter, hasNumber };
  }
  if (score === 2) {
    return { score: 2, label: 'Fair', colorClass: 'bg-amber-500', hasMinLength, hasLetter, hasNumber };
  }
  if (score === 3) {
    return { score: 3, label: 'Good', colorClass: 'bg-lime-600', hasMinLength, hasLetter, hasNumber };
  }
  return { score: 4, label: 'Strong', colorClass: 'bg-emerald-600', hasMinLength, hasLetter, hasNumber };
}

interface ResetLocationState {
  phone?: string;
  resetToken?: string;
}

export const ResetPassword: React.FC = () => {
  const location = useLocation();
  const state = (location.state as ResetLocationState | null) || {};
  const phone = (state.phone || '').trim();
  const resetToken = (state.resetToken || '').trim();

  const [sessionState, setSessionState] = useState<'valid' | 'invalid' | 'expired'>(
    resetToken ? 'valid' : 'invalid'
  );
  const [sessionError, setSessionError] = useState(
    resetToken ? '' : 'Please verify your registered mobile number with an OTP before resetting your password.'
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);

  const strength = evaluatePasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (!strength.hasMinLength || !strength.hasLetter || !strength.hasNumber) {
      setError('Password must be at least 8 characters long and include both a letter and a number.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/auth/forgot-password/reset-password', {
        phone: phone || undefined,
        resetToken,
        password,
        confirmPassword,
      });
      setResetSuccess(true);
    } catch (err: any) {
      const code = err?.response?.data?.code;
      const msg = extractApiError(err, 'Unable to reset password right now.');
      if (code === 'RESET_SESSION_EXPIRED') {
        setSessionState('expired');
        setSessionError(msg);
      } else if (code === 'INVALID_RESET_SESSION') {
        setSessionState('invalid');
        setSessionError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-dark-950 p-4 pb-28 sm:p-6 safe-area-pt">
      <div className="w-full max-w-md bg-white dark:bg-dark-900 rounded-3xl shadow-xl p-6 sm:p-8 border border-slate-200/80 dark:border-dark-800/50">
        <div className="flex flex-col items-center text-center select-none mb-5">
          <picture className="flex items-center justify-center mb-2">
            <source srcSet="/brand/the-khedut-symbol.webp" type="image/webp" />
            <img
              src="/brand/the-khedut-symbol.png"
              alt="The Khedut"
              className="h-14 sm:h-16 w-auto object-contain"
              width={760}
              height={425}
            />
          </picture>
          <p className="text-[11px] font-bold tracking-widest uppercase text-brand-700 dark:text-brand-400">
            {BRAND.tagline.toUpperCase()}
          </p>
        </div>

        <div className="text-center mb-6">
          <h1 className="text-2xl font-black text-slate-800 dark:text-dark-100 tracking-tight">
            Set New Password
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-400 mt-1.5 font-medium">
            {phone
              ? `Create a new password for mobile +91 ******${phone.slice(-4)}.`
              : 'Create a strong new password for your The Khedut account.'}
          </p>
        </div>

        {resetSuccess ? (
          <div className="text-center space-y-5 py-2">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 size={30} />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-800 dark:text-dark-100">
                Password Updated
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-dark-400 mt-1.5">
                Your password has been updated cleanly and all prior sessions have been signed out. You can now sign in with your mobile number and new password.
              </p>
            </div>
            <Link
              to="/login"
              className="btn-primary w-full py-3.5 inline-flex items-center justify-center gap-2 font-bold text-sm min-h-[44px]"
            >
              <span>Return to Login</span>
            </Link>
          </div>
        ) : sessionState !== 'valid' ? (
          <div className="space-y-5 py-2">
            <div
              role="alert"
              className="flex items-start gap-2.5 p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-xl text-xs sm:text-sm text-amber-800 dark:text-amber-300"
            >
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {sessionState === 'expired' ? 'OTP Verification Expired' : 'OTP Verification Required'}
                </p>
                <p className="mt-1">{sessionError}</p>
              </div>
            </div>
            <Link
              to="/forgot-password"
              className="btn-primary w-full py-3.5 inline-flex items-center justify-center font-bold text-sm min-h-[44px]"
            >
              Verify Mobile Number via OTP
            </Link>
            <div className="text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand-700 dark:text-brand-400 hover:underline"
              >
                <ArrowLeft size={14} />
                <span>Back to Sign In</span>
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200/60 dark:border-red-900/40 rounded-xl text-xs sm:text-sm text-red-700 dark:text-red-400"
              >
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5"
              >
                New Password
              </label>
              <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
                <Lock size={15} className="text-gray-400 dark:text-dark-500 shrink-0 mr-2" />
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 chars with letter & number"
                  className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-sm text-gray-800 outline-none placeholder:text-gray-400 dark:text-dark-50 dark:placeholder:text-dark-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                  className="flex h-10 w-8 shrink-0 items-center justify-center text-gray-400 hover:text-gray-600 dark:text-dark-500 dark:hover:text-dark-300"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <div className="mt-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-dark-400 font-medium">Password strength:</span>
                  <span className="font-bold text-slate-700 dark:text-dark-200">{strength.label}</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 h-1.5">
                  {[1, 2, 3, 4].map((bar) => (
                    <div
                      key={bar}
                      className={`rounded-full transition-colors ${
                        strength.score >= bar ? strength.colorClass : 'bg-slate-200 dark:bg-dark-800'
                      }`}
                    />
                  ))}
                </div>
                <ul className="text-[11px] text-slate-500 dark:text-dark-400 space-y-0.5 pt-1">
                  <li className={strength.hasMinLength ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                    {strength.hasMinLength ? '✓' : '•'} Minimum 8 characters
                  </li>
                  <li className={strength.hasLetter ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                    {strength.hasLetter ? '✓' : '•'} Contains at least one letter
                  </li>
                  <li className={strength.hasNumber ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                    {strength.hasNumber ? '✓' : '•'} Contains at least one number
                  </li>
                </ul>
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5"
              >
                Confirm Password
              </label>
              <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
                <ShieldCheck size={15} className="text-gray-400 dark:text-dark-500 shrink-0 mr-2" />
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-sm text-gray-800 outline-none placeholder:text-gray-400 dark:text-dark-50 dark:placeholder:text-dark-600"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="flex h-10 w-8 shrink-0 items-center justify-center text-gray-400 hover:text-gray-600 dark:text-dark-500 dark:hover:text-dark-300"
                >
                  {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {confirmPassword && confirmPassword !== password && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">
                  Passwords do not match.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-3.5 mt-2 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] disabled:opacity-70 disabled:cursor-not-allowed shadow-md"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin shrink-0" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Reset Password</span>
              )}
            </button>

            <div className="pt-2 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand-700 dark:text-brand-400 hover:underline"
              >
                <ArrowLeft size={14} />
                <span>Back to Sign In</span>
              </Link>
            </div>
          </form>
        )}
      </div>
    </main>
  );
};

export default ResetPassword;
