import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useTranslation } from 'react-i18next';
import { Phone, Lock, Eye, EyeOff, AlertCircle, CheckCircle2, Loader2, ShieldCheck, ArrowLeft, RefreshCw } from 'lucide-react';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';

export const Login: React.FC = () => {
  const { login, requestLoginOtp, verifyLoginOtp, token } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const redirectParam = searchParams.get('redirect');

  const getSafeRedirectPath = (param: string | null): string => {
    if (!param) return '/dashboard';
    if (param.startsWith('/') && !param.startsWith('//') && !param.includes('\\')) {
      return param;
    }
    return '/dashboard';
  };

  useEffect(() => {
    if (token) {
      navigate(getSafeRedirectPath(redirectParam), { replace: true });
    }
  }, [token, redirectParam, navigate]);

  const [authMode, setAuthMode] = useState<'otp' | 'password'>('otp');
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [phone, setPhone] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const normalizePhoneInput = (raw: string) => {
    const cleanDigits = raw.replace(/\D/g, '');
    return cleanDigits.startsWith('91') && cleanDigits.length === 12
      ? cleanDigits.slice(2)
      : cleanDigits.replace(/^0+/, '');
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (loading) return;

    setError('');
    setStatusMessage('');

    const normalizedPhone = normalizePhoneInput(phone);
    if (!normalizedPhone) {
      setError(t('auth.mobile_required', 'Please enter your mobile number.'));
      return;
    }

    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      setError(t('auth.invalid_mobile', 'Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).'));
      return;
    }

    setLoading(true);
    setSlowNotice(false);
    const slowTimer = setTimeout(() => setSlowNotice(true), 2500);

    try {
      const data = requestLoginOtp
        ? await requestLoginOtp(normalizedPhone)
        : (await api.post('/auth/login/request-otp', { phone: normalizedPhone, mobile: normalizedPhone })).data;

      setMaskedPhone(data?.maskedPhone || `******${normalizedPhone.slice(-4)}`);
      setResendCooldown(Number(data?.cooldownSeconds || 60));
      setOtpDigits(['', '', '', '', '', '']);
      setOtpStep('verify');
      setStatusMessage(data?.message || 'A 6-digit verification OTP has been sent to your mobile number.');
      setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === 'OTP_RESEND_COOLDOWN' && data?.retryAfterSeconds) {
        setResendCooldown(Number(data.retryAfterSeconds));
      }
      if (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout')) {
        setError(t('auth.timeout_error', 'Server connection timed out. Please wait a moment and try again.'));
      } else if (!err?.response) {
        setError(t('auth.network_error', 'Unable to connect to server. Please verify your internet connection and try again.'));
      } else {
        setError(data?.userMessage || data?.message || 'Unable to send OTP right now.');
      }
    } finally {
      clearTimeout(slowTimer);
      setLoading(false);
      setSlowNotice(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setError('');
    setStatusMessage('');

    const normalizedPhone = normalizePhoneInput(phone);
    const otpCode = otpDigits.join('');
    if (!/^\d{6}$/.test(otpCode)) {
      setError('Please enter the complete 6-digit verification OTP.');
      return;
    }

    setLoading(true);
    setSlowNotice(false);
    const slowTimer = setTimeout(() => setSlowNotice(true), 2500);

    try {
      const data = verifyLoginOtp
        ? await verifyLoginOtp(normalizedPhone, otpCode)
        : (await api.post('/auth/login/verify-otp', { phone: normalizedPhone, mobile: normalizedPhone, otp: otpCode })).data;

      if (data?.success) {
        setStatusMessage('OTP verified! Redirecting to your farm dashboard...');
        if (!verifyLoginOtp && data?.token && data?.user) {
          localStorage.setItem('token', data.token);
          localStorage.setItem('user', JSON.stringify(data.user));
          navigate(getSafeRedirectPath(redirectParam), { replace: true });
        }
      }
    } catch (err: any) {
      const data = err?.response?.data;
      if (err?.code === 'ECONNABORTED' || err?.message?.includes('timeout')) {
        setError(t('auth.timeout_error', 'Server connection timed out. Please wait a moment and try again.'));
      } else if (!err?.response) {
        setError(t('auth.network_error', 'Unable to connect to server. Please verify your internet connection and try again.'));
      } else {
        const remaining = typeof data?.remainingAttempts === 'number'
          ? ` (${data.remainingAttempts} ${data.remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining)`
          : '';
        setError(`${data?.userMessage || data?.message || 'Invalid or expired OTP.'}${remaining}`);
      }
    } finally {
      clearTimeout(slowTimer);
      setLoading(false);
      setSlowNotice(false);
    }
  };

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    if (!digitsOnly) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    // Support pasting 6 digits into any box
    if (digitsOnly.length > 1) {
      const next = [...otpDigits];
      for (let i = 0; i < 6; i++) {
        if (index + i < 6 && digitsOnly[i]) {
          next[index + i] = digitsOnly[i];
        }
      }
      setOtpDigits(next);
      const focusIdx = Math.min(5, index + digitsOnly.length);
      otpInputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly.slice(-1);
    setOtpDigits(next);
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setError('');
    setStatusMessage('');

    const normalizedPhone = normalizePhoneInput(phone);

    if (!normalizedPhone) {
      setError(t('auth.mobile_required', 'Please enter your mobile number.'));
      return;
    }

    // Indian mobile number validation (10 digits starting with 6, 7, 8, or 9)
    const indianMobileRegex = /^[6-9]\d{9}$/;
    if (!indianMobileRegex.test(normalizedPhone)) {
      setError(t('auth.invalid_mobile', 'Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).'));
      return;
    }

    if (!password) {
      setError(t('auth.password_required', 'Please enter your password.'));
      return;
    }

    setLoading(true);
    setSlowNotice(false);

    // Warm-up / cold-start notice timer if server response takes > 2.5s
    const slowTimer = setTimeout(() => {
      setSlowNotice(true);
    }, 2500);

    try {
      await login(normalizedPhone, password);
      navigate(getSafeRedirectPath(redirectParam), { replace: true });
    } catch (err: any) {
      if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
        setError(t('auth.timeout_error') || 'Server connection timed out. The server may be waking up from sleep. Please wait a moment and try again.');
      } else if (!err.response) {
        setError(t('auth.network_error') || 'Unable to connect to server. Please verify your internet connection or try again in a few moments.');
      } else {
        const status = err.response?.status;
        const data = err.response?.data;
        const rawMsg = data?.userMessage || data?.message;

        // Never display technical database error messages or CastErrors to users
        const isTechnicalOrCastError = 
          !rawMsg ||
          status === 401 ||
          data?.code === 'INVALID_RESOURCE_IDENTIFIER' ||
          typeof rawMsg !== 'string' ||
          rawMsg.includes('resource identifier') ||
          rawMsg.includes('CastError') ||
          rawMsg.includes('identifier format') ||
          rawMsg.includes('Mongoose');

        if (isTechnicalOrCastError) {
          setError(t('auth.invalid_credentials') || 'Invalid mobile number or password.');
        } else {
          setError(rawMsg);
        }
      }
    } finally {
      clearTimeout(slowTimer);
      setLoading(false);
      setSlowNotice(false);
    }
  };

  return (
    <main id="main-content" className="flex min-h-screen bg-gray-50 dark:bg-dark-950 safe-area-pt safe-area-pb">
      {/* Visual Banner on Left (Desktop & Tablets ≥ 1024px) */}
      <div 
        className="hidden lg:flex lg:w-1/2 bg-cover bg-center relative" 
        style={{ backgroundImage: `url('https://images.unsplash.com/photo-1500937386664-56d1dfef3854?q=80&w=1470')` }}
      >
        <div className="absolute inset-0 bg-brand-950/60 backdrop-blur-[2px]" />

        <div className="absolute bottom-16 left-16 right-16 z-20 text-white">
          <div className="mb-6">
            <BrandLogo variant="full" size="lg" className="text-white" />
          </div>
          <h2 className="font-black text-3xl md:text-4xl mb-4 leading-tight">
            Empowering Indian Farmers with Smart Agricultural Intelligence.
          </h2>
          <p className="text-brand-100 font-medium max-w-md text-sm md:text-base leading-relaxed">
            Access hyper-local weather forecast, diagnose crop diseases, verify APMC mandi prices, check eligible subsidies, and consult agronomy experts.
          </p>
        </div>
      </div>

      {/* Form Area on Right (All Viewports) */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-4 pb-48 sm:p-6 sm:pb-48 lg:p-8 lg:pb-8">
        <div className="w-full max-w-md bg-white dark:bg-dark-900 rounded-3xl shadow-xl p-6 sm:p-8 border border-slate-200/80 dark:border-dark-800/50 my-auto">
          
          {/* 1-3. Official Branding Block */}
          <div className="flex flex-col items-center text-center select-none mb-6">
            {/* 1. Official The Khedut logo artwork */}
            <div className="flex items-center justify-center mb-2">
              <picture className="flex items-center justify-center">
                <source srcSet="/brand/the-khedut-symbol.webp" type="image/webp" />
                <img
                  src="/brand/the-khedut-symbol.png"
                  alt="The Khedut"
                  className="h-16 sm:h-20 w-auto object-contain shrink-0 transition-transform duration-200"
                  loading="eager"
                  width={760}
                  height={425}
                />
              </picture>
            </div>

            {/* 2. The Khedut brand name */}
            <h1 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-dark-100 tracking-tight">
              The Khedut
            </h1>

            {/* 3. Tagline: Centered directly underneath brand name with brand green styling */}
            <p className="text-[11px] sm:text-xs font-bold tracking-widest uppercase text-brand-700 dark:text-brand-400 mt-1">
              {BRAND.tagline.toUpperCase()}
            </p>
          </div>

          {/* Visual Separation Between Branding and Authentication Form */}
          <div className="border-t border-slate-200/70 dark:border-dark-800/70 mb-6" />

          {/* 4-5. Authentication Form Heading & Supporting Description */}
          <div className="text-center mb-6">
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-dark-100 tracking-tight">
              {authMode === 'otp' && otpStep === 'verify'
                ? 'Verify Mobile OTP'
                : t('auth.login_title') || 'Sign In to The Khedut'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-400 mt-1.5 font-medium">
              {authMode === 'otp'
                ? otpStep === 'request'
                  ? 'Enter your registered mobile number to receive a 6-digit SMS login code.'
                  : `Enter the 6-digit code sent to +91 ${maskedPhone || `******${phone.slice(-4)}`}.`
                : t('auth.login_subtitle') || 'Please enter your mobile number and password to access your farm'}
            </p>
          </div>

          {/* Alerts */}
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200/50 dark:border-red-900/30 rounded-xl text-xs md:text-sm text-red-600 dark:text-red-400 animate-fadeIn"
            >
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 p-3.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-xl text-xs md:text-sm text-emerald-800 dark:text-emerald-300 animate-fadeIn"
            >
              <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* 6-8. Primary Passwordless OTP Flow or Password Fallback */}
          {authMode === 'otp' ? (
            otpStep === 'request' ? (
              <form onSubmit={handleRequestOtp} className="space-y-4 sm:space-y-5">
                <div>
                  <label htmlFor="login-mobile" className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5">
                    {t('auth.phone') || 'Mobile Number'}
                  </label>
                  <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all duration-200 dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
                    <div className="flex items-center gap-1.5 pr-2 mr-1 border-r border-gray-200 dark:border-dark-700 text-xs font-bold text-slate-700 dark:text-dark-300 select-none shrink-0">
                      <Phone size={14} className="text-gray-400 dark:text-dark-500 shrink-0" />
                      <span className="text-xs">🇮🇳 +91</span>
                    </div>
                    <input
                      id="login-mobile"
                      type="tel"
                      required
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('+91')) {
                          val = val.slice(3).trim();
                        } else if (val.startsWith('91') && val.length > 10) {
                          val = val.slice(2).trim();
                        }
                        val = val.replace(/\D/g, '').replace(/^0+/, '');
                        if (val.length <= 10) {
                          setPhone(val);
                        }
                      }}
                      placeholder="10-digit mobile number"
                      className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm leading-6 text-gray-800 outline-none placeholder:text-gray-400 placeholder:text-xs sm:placeholder:text-sm focus:outline-none focus:ring-0 dark:text-dark-50 dark:placeholder:text-dark-600 font-medium tracking-wide truncate"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full py-3.5 mt-2 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] transition-all disabled:opacity-70 disabled:cursor-not-allowed shadow-md hover:shadow-lg active:scale-[0.99]"
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className="animate-spin shrink-0" />
                      <span>Sending OTP...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={18} className="shrink-0" />
                      <span>Send OTP</span>
                    </>
                  )}
                </button>

                {loading && slowNotice && (
                  <p className="text-xs text-center text-slate-500 dark:text-dark-400 animate-pulse pt-1">
                    {t('auth.connecting_server') || 'Connecting to secure agricultural server, please wait...'}
                  </p>
                )}
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4 sm:space-y-5">
                <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-dark-800/60 px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-dark-800">
                  <span className="font-semibold text-slate-600 dark:text-dark-300">
                    +91 {phone}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpStep('request');
                      setOtpDigits(['', '', '', '', '', '']);
                      setError('');
                      setStatusMessage('');
                    }}
                    className="inline-flex items-center gap-1 font-bold text-brand-700 dark:text-brand-400 hover:underline"
                  >
                    <ArrowLeft size={13} />
                    <span>Change mobile number</span>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-2 text-center">
                    Enter 6-Digit OTP
                  </label>
                  <div className="grid grid-cols-6 gap-2 max-w-[320px] mx-auto">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => { otpInputRefs.current[idx] = el; }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        maxLength={6}
                        aria-label={`OTP digit ${idx + 1}`}
                        value={digit}
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="h-12 w-full text-center text-lg font-extrabold rounded-xl border border-gray-200 dark:border-dark-700 bg-white dark:bg-dark-900 text-slate-800 dark:text-dark-50 focus:border-brand-600 focus:ring-2 focus:ring-brand-500/20 outline-none transition-all"
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpDigits.join('').length !== 6}
                  className="btn-primary w-full py-3.5 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] transition-all disabled:opacity-60 disabled:cursor-not-allowed shadow-md hover:shadow-lg active:scale-[0.99]"
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className="animate-spin shrink-0" />
                      <span>Verifying OTP...</span>
                    </>
                  ) : (
                    <span>Verify &amp; Sign In</span>
                  )}
                </button>

                <div className="flex items-center justify-center pt-1">
                  {resendCooldown > 0 ? (
                    <span className="text-xs font-semibold text-slate-500 dark:text-dark-400">
                      Resend OTP in {resendCooldown}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleRequestOtp()}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-400 hover:underline disabled:opacity-50"
                    >
                      <RefreshCw size={13} />
                      <span>Resend OTP</span>
                    </button>
                  )}
                </div>
              </form>
            )
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-4 sm:space-y-5">
              {/* Mobile Number Field */}
              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5">
                  {t('auth.phone') || 'Mobile Number'}
                </label>
                <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all duration-200 dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
                  <div className="flex items-center gap-1.5 pr-2 mr-1 border-r border-gray-200 dark:border-dark-700 text-xs font-bold text-slate-700 dark:text-dark-300 select-none shrink-0">
                    <Phone size={14} className="text-gray-400 dark:text-dark-500 shrink-0" />
                    <span className="text-xs">🇮🇳 +91</span>
                  </div>
                  <input
                    type="tel"
                    required
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => {
                      let val = e.target.value;
                      if (val.startsWith('+91')) {
                        val = val.slice(3).trim();
                      } else if (val.startsWith('91') && val.length > 10) {
                        val = val.slice(2).trim();
                      }
                      val = val.replace(/\D/g, '').replace(/^0+/, '');
                      if (val.length <= 10) {
                        setPhone(val);
                      }
                    }}
                    placeholder="10-digit mobile number"
                    className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm leading-6 text-gray-800 outline-none placeholder:text-gray-400 placeholder:text-xs sm:placeholder:text-sm focus:outline-none focus:ring-0 dark:text-dark-50 dark:placeholder:text-dark-600 font-medium tracking-wide truncate"
                  />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider">
                    {t('auth.password') || 'Password'}
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline focus:outline-none focus:underline"
                  >
                    {t('auth.forgot_password') || 'Forgot Password?'}
                  </Link>
                </div>
                <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all duration-200 dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
                  <div className="flex h-10 w-7 shrink-0 items-center justify-center text-gray-400 dark:text-dark-500">
                    <Lock size={15} />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm leading-6 text-gray-800 outline-none placeholder:text-gray-400 placeholder:text-xs sm:placeholder:text-sm focus:outline-none focus:ring-0 dark:text-dark-50 dark:placeholder:text-dark-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="flex h-10 w-8 shrink-0 items-center justify-center text-gray-400 hover:text-gray-600 dark:text-dark-500 dark:hover:text-dark-300 focus:outline-none transition-colors"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full py-3.5 mt-2 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] transition-all disabled:opacity-70 disabled:cursor-not-allowed shadow-md hover:shadow-lg active:scale-[0.99]"
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="animate-spin shrink-0" />
                    <span>{t('auth.signing_in') || 'Signing in...'}</span>
                  </>
                ) : (
                  <span>{t('auth.sign_in') || 'Sign In'}</span>
                )}
              </button>

              {loading && slowNotice && (
                <p className="text-xs text-center text-slate-500 dark:text-dark-400 animate-pulse pt-1">
                  {t('auth.connecting_server') || 'Connecting to secure agricultural server, please wait...'}
                </p>
              )}
            </form>
          )}

          {/* Fallback Mode Toggle & Forgot Password Link */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode((prev) => (prev === 'otp' ? 'password' : 'otp'));
                setOtpStep('request');
                setError('');
                setStatusMessage('');
              }}
              className="font-bold text-slate-600 dark:text-dark-300 hover:text-brand-700 dark:hover:text-brand-400 transition-colors"
            >
              {authMode === 'otp' ? 'Sign in with password instead' : 'Sign in with Mobile OTP'}
            </button>
            {authMode === 'otp' && (
              <Link
                to="/forgot-password"
                className="font-semibold text-brand-700 dark:text-brand-400 hover:underline focus:outline-none focus:underline"
              >
                {t('auth.forgot_password') || 'Forgot Password?'}
              </Link>
            )}
          </div>

          {/* Registration Link */}
          <div className="mt-6 text-center text-xs md:text-sm text-gray-500 dark:text-dark-400 border-t border-gray-100 dark:border-dark-800/50 pt-5">
            <Link to="/register" className="font-bold text-brand-600 dark:text-brand-400 hover:underline">
              {t('auth.dont_have_account') || "Don't have an account? Register now"}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
};

export default Login;
