import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Phone, KeyRound, AlertCircle, CheckCircle2, Loader2, ArrowLeft, RefreshCw } from 'lucide-react';
import { api, extractApiError } from '../services/api';
import { requestFirebaseWebPhoneOtp, verifyFirebaseWebPhoneOtp } from '../services/firebasePhoneAuth';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';

const RESEND_COOLDOWN_SECONDS = 60;
const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

export const ForgotPassword: React.FC = () => {
  const navigate = useNavigate();

  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const normalizePhone = (raw: string): string => {
    const cleanDigits = raw.replace(/\D/g, '');
    return cleanDigits.startsWith('91') && cleanDigits.length === 12
      ? cleanDigits.slice(2)
      : cleanDigits.replace(/^0+/, '');
  };

  const requestOtp = async (rawPhone: string) => {
    setError('');
    const normalizedPhone = normalizePhone(rawPhone);

    if (!INDIAN_MOBILE_REGEX.test(normalizedPhone)) {
      setError('Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).');
      return;
    }

    setLoading(true);
    try {
      const challenge = await requestFirebaseWebPhoneOtp(normalizedPhone);
      setPhone(normalizedPhone);
      setStatusMessage(
        challenge.message ||
          'A 6-digit verification OTP has been sent via Firebase SMS.'
      );
      setCooldown(challenge.cooldownSeconds || RESEND_COOLDOWN_SECONDS);
      setStep('verify');
    } catch (err: any) {
      const retrySec = err?.response?.data?.retryAfterSeconds;
      if (err?.response?.status === 429 && typeof retrySec === 'number' && retrySec > 0) {
        setCooldown(retrySec);
      }
      setError(err?.userMessage || extractApiError(err, 'Unable to dispatch verification OTP right now.'));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || cooldown > 0) return;
    await requestOtp(phone);
  };

  const handleResendOtp = async () => {
    if (loading || cooldown > 0) return;
    setOtp('');
    await requestOtp(phone);
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    const normalizedPhone = normalizePhone(phone);
    const cleanOtp = otp.replace(/\D/g, '');

    if (!INDIAN_MOBILE_REGEX.test(normalizedPhone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit numeric OTP sent to your mobile number.');
      return;
    }

    setLoading(true);
    try {
      const idToken = await verifyFirebaseWebPhoneOtp(cleanOtp);
      const res = await api.post('/auth/forgot-password/firebase-verify', { idToken });

      if (res.data?.verified && res.data?.resetToken) {
        navigate('/reset-password', {
          state: {
            phone: normalizedPhone,
            resetToken: res.data.resetToken,
          },
          replace: true,
        });
      } else {
        setError('Unable to verify OTP. Please try again.');
      }
    } catch (err: any) {
      const remaining = err?.response?.data?.remainingAttempts;
      const baseMsg = err?.userMessage || extractApiError(err, 'Invalid or expired OTP code.');
      setError(
        typeof remaining === 'number' && remaining > 0
          ? `${baseMsg} (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`
          : baseMsg
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main id="main-content" className="flex min-h-screen bg-gray-50 dark:bg-dark-950 safe-area-pt safe-area-pb">
      <div id="firebase-recaptcha-container" className="hidden" aria-hidden="true" />
      <div
        className="hidden lg:flex lg:w-1/2 bg-cover bg-center relative"
        style={{
          backgroundImage: `url('https://images.unsplash.com/photo-1500937386664-56d1dfef3854?q=80&w=1470')`,
        }}
      >
        <div className="absolute inset-0 bg-brand-950/65 backdrop-blur-[2px]" />
        <div className="absolute bottom-16 left-16 right-16 z-20 text-white">
          <div className="mb-6">
            <BrandLogo variant="full" size="lg" className="text-white" />
          </div>
          <h2 className="font-black text-3xl md:text-4xl mb-4 leading-tight">
            Mobile OTP Account Recovery for Farmers.
          </h2>
          <p className="text-brand-100 font-medium max-w-md text-sm md:text-base leading-relaxed">
            Verify your registered 10-digit mobile number with a one-time 5-minute SMS code to safely update your password.
          </p>
        </div>
      </div>

      <div className="w-full lg:w-1/2 flex items-center justify-center p-4 pb-48 sm:p-6 sm:pb-48 lg:p-8 lg:pb-8">
        <div className="w-full max-w-md bg-white dark:bg-dark-900 rounded-3xl shadow-xl p-6 sm:p-8 border border-slate-200/80 dark:border-dark-800/50 my-auto">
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
              {step === 'request' ? 'Forgot Password' : 'Verify Mobile OTP'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-400 mt-1.5 font-medium">
              {step === 'request'
                ? 'Enter your registered 10-digit mobile number to receive a one-time SMS verification code.'
                : `Enter the 6-digit OTP sent to +91 ******${phone.slice(-4)}.`}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200/60 dark:border-red-900/40 rounded-xl text-xs sm:text-sm text-red-700 dark:text-red-400"
            >
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'verify' && statusMessage && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 p-3.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl text-xs sm:text-sm text-emerald-800 dark:text-emerald-300"
            >
              <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{statusMessage}</p>
                <p className="text-xs opacity-80 mt-1">
                  OTP expires in 5 minutes and is valid for a single verification.
                </p>
              </div>
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequestSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="forgot-mobile"
                  className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5"
                >
                  Registered Mobile Number
                </label>
                <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
                  <div className="flex items-center gap-1.5 pr-2 mr-1 border-r border-gray-200 dark:border-dark-700 text-xs font-bold text-slate-700 dark:text-dark-300 select-none shrink-0">
                    <Phone size={14} className="text-gray-400 dark:text-dark-500 shrink-0" />
                    <span className="text-xs">🇮🇳 +91</span>
                  </div>
                  <input
                    id="forgot-mobile"
                    type="tel"
                    required
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => {
                      let val = e.target.value;
                      if (val.startsWith('+91')) val = val.slice(3).trim();
                      else if (val.startsWith('91') && val.length > 10) val = val.slice(2).trim();
                      val = val.replace(/\D/g, '').replace(/^0+/, '');
                      if (val.length <= 10) setPhone(val);
                    }}
                    placeholder="10-digit mobile number"
                    className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm text-gray-800 outline-none placeholder:text-gray-400 dark:text-dark-50 dark:placeholder:text-dark-600 font-medium tracking-wide"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || cooldown > 0}
                className="btn-primary w-full py-3.5 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] disabled:opacity-70 disabled:cursor-not-allowed shadow-md"
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="animate-spin shrink-0" />
                    <span>Sending OTP...</span>
                  </>
                ) : (
                  <span>{cooldown > 0 ? `Send OTP (${cooldown}s)` : 'Send OTP'}</span>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="otp-code"
                    className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider"
                  >
                    6-Digit Verification OTP
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('request');
                      setOtp('');
                      setError('');
                    }}
                    className="text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline"
                  >
                    Change Number
                  </button>
                </div>
                <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
                  <KeyRound size={16} className="text-gray-400 dark:text-dark-500 shrink-0 mr-2" />
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-base font-mono tracking-[0.35em] text-gray-800 outline-none placeholder:text-gray-400 placeholder:tracking-normal placeholder:text-sm dark:text-dark-50 dark:placeholder:text-dark-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full py-3.5 flex items-center justify-center gap-2 font-bold text-sm min-h-[44px] disabled:opacity-70 disabled:cursor-not-allowed shadow-md"
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="animate-spin shrink-0" />
                    <span>Verifying OTP...</span>
                  </>
                ) : (
                  <span>Verify OTP</span>
                )}
              </button>

              <button
                type="button"
                onClick={handleResendOtp}
                disabled={loading || cooldown > 0}
                className="w-full py-3 rounded-xl border border-brand-600 text-brand-700 dark:text-brand-400 dark:border-brand-500 font-bold text-sm min-h-[44px] flex items-center justify-center gap-2 hover:bg-brand-50 dark:hover:bg-brand-950/30 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <RefreshCw size={15} />
                <span>{cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}</span>
              </button>
            </form>
          )}

          <div className="mt-6 text-center text-xs sm:text-sm text-gray-500 dark:text-dark-400 border-t border-gray-100 dark:border-dark-800/50 pt-5">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-bold text-brand-700 dark:text-brand-400 hover:underline"
            >
              <ArrowLeft size={14} />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
};

export default ForgotPassword;
