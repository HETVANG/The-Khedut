import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Mail, Lock, Eye, EyeOff, AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { BRAND } from '../config/brand';
import { BrandLogo } from '../components/BrandLogo';

export const AdminLogin: React.FC = () => {
  const { adminLogin, token, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const redirectParam = searchParams.get('redirect');

  const getSafeAdminRedirectPath = (param: string | null): string => {
    if (!param) return '/admin';
    if (param.startsWith('/admin') && !param.startsWith('//') && !param.includes('\\')) {
      return param;
    }
    return '/admin';
  };

  useEffect(() => {
    if (token && user?.role === 'admin') {
      navigate(getSafeAdminRedirectPath(redirectParam), { replace: true });
    }
  }, [token, user, redirectParam, navigate]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Please enter a valid administrator email address.');
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    setSlowNotice(false);

    const slowTimer = setTimeout(() => {
      setSlowNotice(true);
    }, 2500);

    try {
      await adminLogin(normalizedEmail, password);
      navigate(getSafeAdminRedirectPath(redirectParam), { replace: true });
    } catch (err: any) {
      if (err?.isRoleRejected || err?.response?.status === 403) {
        setError(
          err?.response?.data?.message ||
            err?.message ||
            'Access denied: Administrator privileges are required for this portal.'
        );
      } else if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
        setError('Server connection timed out. The server may be waking up from sleep. Please wait a moment and try again.');
      } else if (!err.response) {
        setError('Unable to connect to server. Please verify your internet connection or try again in a few moments.');
      } else {
        const status = err.response?.status;
        const data = err.response?.data;
        const rawMsg = data?.userMessage || data?.message;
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
          setError('Invalid administrator email or password.');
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
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-dark-950 p-4 sm:p-6 safe-area-pt safe-area-pb">
      <div className="w-full max-w-md bg-white dark:bg-dark-900 rounded-3xl shadow-xl p-6 sm:p-8 border border-slate-200/80 dark:border-dark-800/50">
        {/* Branding Header */}
        <div className="flex flex-col items-center text-center select-none mb-6">
          <div className="flex items-center justify-center mb-3">
            <BrandLogo variant="horizontal" size="md" />
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-slate-900 text-white dark:bg-brand-950 dark:text-brand-300 border border-slate-800 dark:border-brand-800/50">
            <ShieldCheck size={13} />
            Administrator Control Center
          </span>
          <p className="text-[11px] font-bold tracking-widest uppercase text-brand-700 dark:text-brand-400 mt-2">
            {BRAND.tagline.toUpperCase()}
          </p>
        </div>

        <div className="border-t border-slate-200/70 dark:border-dark-800/70 mb-6" />

        <div className="text-center mb-6">
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-dark-100 tracking-tight">
            Admin Sign In
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-400 mt-1.5 font-medium">
            Sign in with your verified administrator email and password
          </p>
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2.5 p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200/50 dark:border-red-900/30 rounded-xl text-xs md:text-sm text-red-600 dark:text-red-400">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5"
            >
              Administrator Email
            </label>
            <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all duration-200 dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
              <div className="flex h-10 w-7 shrink-0 items-center justify-center text-gray-400 dark:text-dark-500">
                <Mail size={15} />
              </div>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm leading-6 text-gray-800 outline-none placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:text-dark-50 dark:placeholder:text-dark-600 font-medium"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-bold text-gray-500 dark:text-dark-400 uppercase tracking-wider mb-1.5"
            >
              Password
            </label>
            <div className="flex h-12 w-full items-center rounded-xl border border-gray-200 bg-white/70 px-3 transition-all duration-200 dark:border-dark-800 dark:bg-dark-900/50 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 overflow-hidden">
              <div className="flex h-10 w-7 shrink-0 items-center justify-center text-gray-400 dark:text-dark-500">
                <Lock size={15} />
              </div>
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 px-2 text-sm leading-6 text-gray-800 outline-none placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:text-dark-50 dark:placeholder:text-dark-600"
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
                <span>Verifying Admin Access...</span>
              </>
            ) : (
              <span>Sign In to Admin Panel</span>
            )}
          </button>

          {loading && slowNotice && (
            <p className="text-xs text-center text-slate-500 dark:text-dark-400 animate-pulse pt-1">
              Connecting to secure server, please wait...
            </p>
          )}
        </form>

        <div className="mt-8 text-center text-xs text-gray-500 dark:text-dark-400 border-t border-gray-100 dark:border-dark-800/50 pt-5 space-y-2">
          <Link to="/login" className="block font-bold text-brand-600 dark:text-brand-400 hover:underline">
            Farmer Login (Mobile Number)
          </Link>
        </div>
      </div>
    </main>
  );
};

export default AdminLogin;
