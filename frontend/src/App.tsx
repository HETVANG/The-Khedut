import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { NotificationProvider } from './context/NotificationContext';
import { ErrorBoundary } from './components/ErrorBoundary';

// Import Layouts & widgets
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { VoiceAssistant } from './components/VoiceAssistant';
import { OfflineBanner } from './components/OfflineBanner';
import { RegionalSettingsModal } from './components/RegionalSettingsModal';
import { SeoManager } from './components/SeoManager';
import { Landing } from './pages/Landing';
import { BRAND } from './config/brand';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { initNativeLifecycle, initPushNotifications } from './services/native';

// Lazy Loaded Pages for performance route splitting
const Login = React.lazy(() => import('./pages/Login').then(m => ({ default: m.Login })));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword').then(m => ({ default: m.ForgotPassword })));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword').then(m => ({ default: m.ResetPassword })));
const AdminLogin = React.lazy(() => import('./pages/AdminLogin').then(m => ({ default: m.AdminLogin })));
const Register = React.lazy(() => import('./pages/Register').then(m => ({ default: m.Register })));
const Dashboard = React.lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const AIChat = React.lazy(() => import('./pages/AIChat').then(m => ({ default: m.AIChat })));
const FarmCopilot = React.lazy(() => import('./pages/FarmCopilot').then(m => ({ default: m.FarmCopilot })));
const FarmAgents = React.lazy(() => import('./pages/FarmAgents').then(m => ({ default: m.FarmAgents })));
const FarmLifecycle = React.lazy(() => import('./pages/FarmLifecycle').then(m => ({ default: m.FarmLifecycle })));
const PredictiveIntelligence = React.lazy(() => import('./pages/PredictiveIntelligence').then(m => ({ default: m.PredictiveIntelligence })));
const SmartIrrigation = React.lazy(() => import('./pages/SmartIrrigation').then(m => ({ default: m.SmartIrrigation })));
const DiseaseDetection = React.lazy(() => import('./pages/DiseaseDetection').then(m => ({ default: m.DiseaseDetection })));
const SoilAnalysis = React.lazy(() => import('./pages/SoilAnalysis').then(m => ({ default: m.SoilAnalysis })));
const Weather = React.lazy(() => import('./pages/Weather').then(m => ({ default: m.Weather })));
const MarketDashboard = React.lazy(() => import('./pages/MarketDashboard').then(m => ({ default: m.MarketDashboard })));
const Marketplace = React.lazy(() => import('./pages/Marketplace').then(m => ({ default: m.Marketplace })));
const GovSchemes = React.lazy(() => import('./pages/GovSchemes').then(m => ({ default: m.GovSchemes })));
const Forum = React.lazy(() => import('./pages/Forum').then(m => ({ default: m.Forum })));
const Experts = React.lazy(() => import('./pages/Experts').then(m => ({ default: m.Experts })));
const Expenses = React.lazy(() => import('./pages/Expenses').then(m => ({ default: m.Expenses })));
const Reports = React.lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports })));
const OrganizationList = React.lazy(() => import('./pages/OrganizationList').then(m => ({ default: m.OrganizationList })));
const OrganizationOnboarding = React.lazy(() => import('./pages/OrganizationOnboarding').then(m => ({ default: m.OrganizationOnboarding })));
const OrganizationWorkspace = React.lazy(() => import('./pages/OrganizationWorkspace').then(m => ({ default: m.OrganizationWorkspace })));
const PartnerDiscovery = React.lazy(() => import('./pages/PartnerDiscovery').then(m => ({ default: m.PartnerDiscovery })));
const PartnerApplication = React.lazy(() => import('./pages/PartnerApplication').then(m => ({ default: m.PartnerApplication })));
const PartnerPortal = React.lazy(() => import('./pages/PartnerPortal').then(m => ({ default: m.PartnerPortal })));
const AdminPanel = React.lazy(() => import('./pages/AdminPanel').then(m => ({ default: m.AdminPanel })));
const AdminProviders = React.lazy(() => import('./pages/AdminProviders').then(m => ({ default: m.AdminProviders })));
const AdminPartners = React.lazy(() => import('./pages/AdminPartners').then(m => ({ default: m.AdminPartners })));
const AdminAnalytics = React.lazy(() => import('./pages/AdminAnalytics').then(m => ({ default: m.AdminAnalytics })));
const AdminGrowth = React.lazy(() => import('./pages/AdminGrowth').then(m => ({ default: m.AdminGrowth })));
const AdminSuccess = React.lazy(() => import('./pages/AdminSuccess').then(m => ({ default: m.AdminSuccess })));
const AdminAIGovernance = React.lazy(() => import('./pages/AdminAIGovernance').then(m => ({ default: m.AdminAIGovernance })));
const PublicShare = React.lazy(() => import('./pages/PublicShare').then(m => ({ default: m.PublicShare })));
const PublicReportVerify = React.lazy(() => import('./pages/PublicReportVerify').then(m => ({ default: m.PublicReportVerify })));
const Pricing = React.lazy(() => import('./pages/Pricing').then(m => ({ default: m.Pricing })));
const PaymentSuccess = React.lazy(() => import('./pages/PaymentSuccess').then(m => ({ default: m.PaymentSuccess })));
const PaymentFailed = React.lazy(() => import('./pages/PaymentFailed').then(m => ({ default: m.PaymentFailed })));
const PaymentPending = React.lazy(() => import('./pages/PaymentPending').then(m => ({ default: m.PaymentPending })));
const Subscription = React.lazy(() => import('./pages/Subscription').then(m => ({ default: m.Subscription })));
const BillingHistory = React.lazy(() => import('./pages/BillingHistory').then(m => ({ default: m.BillingHistory })));
const NotFound = React.lazy(() => import('./pages/NotFound').then(m => ({ default: m.NotFound })));
const About = React.lazy(() => import('./pages/About').then(m => ({ default: m.About })));
const Contact = React.lazy(() => import('./pages/Contact').then(m => ({ default: m.Contact })));
const Privacy = React.lazy(() => import('./pages/Privacy').then(m => ({ default: m.Privacy })));
const Terms = React.lazy(() => import('./pages/Terms').then(m => ({ default: m.Terms })));
const RefundPolicy = React.lazy(() => import('./pages/RefundPolicy').then(m => ({ default: m.RefundPolicy })));
const Settings = React.lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })));
const Support = React.lazy(() => import('./pages/Support').then(m => ({ default: m.Support })));
const CookiePolicy = React.lazy(() => import('./pages/CookiePolicy').then(m => ({ default: m.CookiePolicy })));
const CookieSettings = React.lazy(() => import('./pages/CookieSettings').then(m => ({ default: m.CookieSettings })));
const BusinessInformation = React.lazy(() => import('./pages/BusinessInformation').then(m => ({ default: m.BusinessInformation })));
const Accessibility = React.lazy(() => import('./pages/Accessibility').then(m => ({ default: m.Accessibility })));
const DataDeletion = React.lazy(() => import('./pages/DataDeletion').then(m => ({ default: m.DataDeletion })));
const Unsubscribe = React.lazy(() => import('./pages/Unsubscribe').then(m => ({ default: m.Unsubscribe })));
import { CookieConsentBanner } from './components/common/CookieConsentBanner';
import { getStoredCookieConsent, applyAnalyticsGating } from './utils/cookieConsent';

// Protected Route Guard
const ProtectedRoute = () => {
  const { token, isLoading } = useAuth();
  const location = React.useMemo(() => window.location, []);

  if (isLoading) {
    return (
      <main id="main-content" className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-dark-950">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-t-transparent border-brand-500 rounded-full animate-spin"></div>
          <span className="text-xs font-bold text-gray-500 dark:text-dark-400">Loading The Khedut...</span>
        </div>
      </main>
    );
  }

  if (!token) {
    const targetPath = window.location.pathname + window.location.search;
    const redirectUrl = encodeURIComponent(targetPath);
    const loginPath = window.location.pathname.startsWith('/admin') ? '/admin-login' : '/login';
    return <Navigate to={`${loginPath}?redirect=${redirectUrl}`} replace />;
  }

  return <Outlet />;
};

// Admin Route Guard
const AdminRoute = () => {
  const { user } = useAuth();

  if (!user) {
    return <Navigate to="/admin-login" replace />;
  }

  if (user.role !== 'admin') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center my-12">
        <div className="bg-white dark:bg-dark-900 border p-8 rounded-3xl max-w-sm shadow-sm space-y-4">
          <div className="w-16 h-16 bg-red-50 dark:bg-red-955/20 text-red-500 rounded-full flex items-center justify-center mx-auto text-xl font-extrabold border border-red-100">
            403
          </div>
          <h1 className="text-lg font-extrabold text-gray-800 dark:text-dark-100">Access Denied</h1>
          <p className="text-[11px] text-gray-500 leading-relaxed">
            You do not have administrative privileges to access the control center. Please sign in with an administrator account or contact support.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              to="/admin-login"
              className="inline-block px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-sm transition-colors"
            >
              Admin Login
            </Link>
            <a
              href="/"
              className="inline-block px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs rounded-xl shadow-sm transition-colors"
            >
              Return to Home
            </a>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
};

// Layout Wrapper
const DashboardLayout = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [showRegionalModal, setShowRegionalModal] = useState(false);
  const { user } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar-collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Auto-close mobile drawer on route navigation
  React.useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  // Lock background scroll while mobile drawer is open and support Escape key dismissal
  React.useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    if (sidebarOpen) {
      document.body.classList.add('sidebar-open');
      if (window.innerWidth < 1024) {
        document.body.style.overflow = 'hidden';
      }
    } else {
      document.body.classList.remove('sidebar-open');
      document.body.style.overflow = '';
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.classList.remove('sidebar-open');
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sidebarOpen]);

  // Dynamically set navbar header title matching pathname with reactive translation
  const getHeaderTitle = () => {
    const path = location.pathname;
    if (path === '/' || path === '/dashboard') return t('nav.dashboard', 'Dashboard');
    if (path === '/weather') return t('nav.weather', 'Weather Forecast');
    if (path === '/agents') return t('nav.agents', 'Farm AI Agents');
    if (path === '/crop-cycles') return t('nav.my_farm', 'Farm Lifecycle');
    if (path === '/predictive-intelligence') return t('predictive.title', 'Predictive Crop Intelligence');
    if (path === '/irrigation') return t('nav.irrigation', 'Smart Irrigation');
    if (path === '/copilot') return t('nav.copilot', 'AI Farm Copilot');
    if (path === '/chat') return t('nav.chatbot', 'AI Farm Assistant');
    if (path === '/disease') return t('nav.disease', 'Crop Health Diagnosis');
    if (path === '/soil') return t('nav.soil', 'Soil Health & Fertilizer Planner');
    if (path === '/market') return t('nav.market', 'Market Prices');
    if (path === '/schemes') return t('nav.schemes', 'Government Schemes');
    if (path === '/forum') return t('nav.forum', 'Farmer Community');
    if (path === '/experts') return t('nav.expert', 'Agriculture Experts');
    if (path === '/expenses') return t('nav.expense', 'Farm Expenses');
    if (path === '/reports') return t('nav.reports', 'Farm Reports');
    if (path === '/pricing') return t('subscription.pricing', 'Plans & Pricing');
    if (path === '/subscription') return t('subscription.title', 'My Subscription');
    if (path === '/billing-history') return t('subscription.billing_history', 'Billing History');
    if (path === '/settings') return t('nav.settings', 'Account Settings');
    if (path === '/admin') return t('nav.admin', 'Admin Dashboard');
    return BRAND.name;
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-dark-950 flex text-left max-w-full overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-brand-700 focus:text-white focus:rounded-xl focus:text-xs focus:font-bold"
      >
        Skip to main content
      </a>
      {/* Sidebar navigation */}
      <Sidebar 
        isOpen={sidebarOpen} 
        setIsOpen={setSidebarOpen}
        isCollapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
        onOpenRegionalSettings={() => setShowRegionalModal(true)} 
      />

      {/* Main viewport */}
      <div className={`flex-1 flex flex-col ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'} min-h-screen max-w-full overflow-x-hidden transition-all duration-250`}>
        {/* Offline Connectivity Notification Banner */}
        <OfflineBanner />

        {/* Navbar */}
        <Navbar 
          onMenuToggle={() => setSidebarOpen(prev => !prev)} 
          title={getHeaderTitle()} 
          onOpenRegionalSettings={() => setShowRegionalModal(true)} 
        />

        {/* View content pages with generous bottom padding for mobile bottom nav & floating VoiceAssistant */}
        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-grow p-3 sm:p-4 md:p-6 overflow-y-auto overflow-x-hidden max-w-full focus:outline-none ${
            location.pathname === '/copilot' || location.pathname === '/chat'
              ? 'pb-20 lg:pb-6'
              : 'pb-32 lg:pb-24'
          }`}
        >
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Persistent 1-tap farmer navigation) */}
      <MobileBottomNav onOpenMenu={() => setSidebarOpen(true)} />

      {/* Voice Assistant Widget floating on non-chat routes (inline inside /copilot and /chat headers to prevent input overlap) */}
      {user && location.pathname !== '/copilot' && location.pathname !== '/chat' && (
        <VoiceAssistant />
      )}

      {/* Global Regional Settings Modal */}
      <RegionalSettingsModal 
        isOpen={showRegionalModal} 
        onClose={() => setShowRegionalModal(false)} 
      />
    </div>
  );
};

const HomeRoute = () => {
  const { token } = useAuth();
  return token ? <Navigate to="/dashboard" replace /> : <Landing />;
};

const NativePushNotifier: React.FC = () => {
  const navigate = useNavigate();

  React.useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      const cleanupPush = initPushNotifications((path) => {
        navigate(path);
      });
      return () => {
        cleanupPush();
      };
    }
  }, [navigate]);

  return null;
};

export const AppContent = () => {
  console.log('[The Khedut Startup Log] Loading Routes & React Router');

  React.useEffect(() => {
    // DPDP Act 2023 / GDPR Compliant Cookie-Gated Analytics Initialization
    const initialConsent = getStoredCookieConsent();
    applyAnalyticsGating(initialConsent);

    const handleConsentChange = (e: any) => {
      applyAnalyticsGating(e.detail || getStoredCookieConsent());
    };
    window.addEventListener('km_cookie_consent_updated', handleConsentChange);

    // Native Capacitor initialization
    let cleanupLifecycle: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      try {
        StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
        StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
        StatusBar.setBackgroundColor({ color: '#15803d' }).catch(() => {});
        SplashScreen.hide().catch(() => {});

        cleanupLifecycle = initNativeLifecycle();
      } catch (nativeErr) {
        console.warn('[Capacitor Native Init Warning]', nativeErr);
      }
    }

    return () => {
      window.removeEventListener('km_cookie_consent_updated', handleConsentChange);
      if (cleanupLifecycle) {
        cleanupLifecycle();
      }
    };
  }, []);

  return (
    <BrowserRouter>
      {/* Route-aware dynamic SEO metadata, canonical links, and private-route noindex */}
      <SeoManager />
      {/* Native Push Notification Lifecycle & Router Navigation Integration */}
      <NativePushNotifier />

      {/* Toast Notification Container for react-toastify alerts */}
      <ToastContainer
        position="top-right"
        autoClose={3500}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="colored"
      />
      <React.Suspense fallback={
        <main id="main-content" className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-dark-950">
          <div className="w-10 h-10 border-4 border-t-transparent border-brand-500 rounded-full animate-spin"></div>
        </main>
      }>
        <Routes>
          {/* Public auth pages */}
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/admin-login" element={<AdminLogin />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/register" element={<Register />} />

          {/* Public Trust & Legal Pages */}
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/privacy-policy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/terms-and-conditions" element={<Terms />} />
          <Route path="/refund" element={<RefundPolicy />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/cookie-policy" element={<CookiePolicy />} />
          <Route path="/cookie-settings" element={<CookieSettings />} />
          <Route path="/business-information" element={<BusinessInformation />} />
          <Route path="/accessibility" element={<Accessibility />} />
          <Route path="/data-deletion" element={<DataDeletion />} />
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          <Route path="/support" element={<Support />} />

          {/* Public Report Authenticity Verification (QR code target) */}
          <Route path="/verify/report/:reportId" element={<PublicReportVerify />} />
          <Route path="/verify/:reportId" element={<PublicReportVerify />} />

          {/* Public Share Landing Routes */}
          <Route path="/share/:type/:shareId" element={<PublicShare />} />
          <Route path="/share/:shareId" element={<PublicShare />} />

          {/* Dynamic selector for root path */}
          <Route path="/" element={<HomeRoute />} />

          {/* Protected Dashboard pages */}
          <Route element={<ProtectedRoute />}>
            <Route element={<DashboardLayout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/weather" element={<Weather />} />
              <Route path="/disease" element={<DiseaseDetection />} />
              <Route path="/market" element={<MarketDashboard />} />
              <Route path="/schemes" element={<GovSchemes />} />
              <Route path="/organizations" element={<OrganizationList />} />
              <Route path="/organizations/new" element={<OrganizationOnboarding />} />
              <Route path="/organizations/:id" element={<OrganizationWorkspace />} />
              <Route path="/partners/discover" element={<PartnerDiscovery />} />
              <Route path="/partners/apply" element={<PartnerApplication />} />
              <Route path="/partners/portal" element={<PartnerPortal />} />
              <Route path="/marketplace" element={<Marketplace />} />
              <Route path="/agents" element={<FarmAgents />} />
              <Route path="/crop-cycles" element={<FarmLifecycle />} />
              <Route path="/predictive-intelligence" element={<PredictiveIntelligence />} />
              <Route path="/irrigation" element={<SmartIrrigation />} />
              <Route path="/copilot" element={<FarmCopilot />} />
              <Route path="/chat" element={<AIChat />} />
              <Route path="/soil" element={<SoilAnalysis />} />
              <Route path="/forum" element={<Forum />} />
              <Route path="/experts" element={<Experts />} />
              <Route path="/expenses" element={<Expenses />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/payment/success" element={<PaymentSuccess />} />
              <Route path="/payment/failed" element={<PaymentFailed />} />
              <Route path="/payment/pending" element={<PaymentPending />} />
              <Route path="/subscription" element={<Subscription />} />
              <Route path="/billing-history" element={<BillingHistory />} />
              <Route path="/settings" element={<Settings />} />
              
              {/* Admin only dashboard portal */}
              <Route element={<AdminRoute />}>
                <Route path="/admin" element={<AdminPanel />} />
                <Route path="/admin/providers" element={<AdminProviders />} />
                <Route path="/admin/partners" element={<AdminPartners />} />
                <Route path="/admin/analytics" element={<AdminAnalytics />} />
                <Route path="/admin/growth" element={<AdminGrowth />} />
                <Route path="/admin/success" element={<AdminSuccess />} />
                <Route path="/admin/ai-governance" element={<AdminAIGovernance />} />
              </Route>
            </Route>
          </Route>

          {/* Fallback 404 handler */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </React.Suspense>
      <CookieConsentBanner />
    </BrowserRouter>
  );
};

export const App = () => {
  console.log('[The Khedut Startup Log] React Mounted - App initialized - Loading Context & Providers');
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <NotificationProvider>
            <AppContent />
          </NotificationProvider>
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
