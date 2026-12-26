export interface CookieConsentPreferences {
  version: number;
  timestamp: string;
  essential: true;
  analytics: boolean;
  functional: boolean;
}

const STORAGE_KEY = 'km_cookie_consent';
const CURRENT_VERSION = 1;

export const getStoredCookieConsent = (): CookieConsentPreferences | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.analytics === 'boolean' && typeof parsed.functional === 'boolean') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
};

export const saveCookieConsent = (
  analytics: boolean,
  functional: boolean = true
): CookieConsentPreferences => {
  const preferences: CookieConsentPreferences = {
    version: CURRENT_VERSION,
    timestamp: new Date().toISOString(),
    essential: true,
    analytics,
    functional
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch (err) {
    console.warn('[Cookie Consent] Failed to save to localStorage:', err);
  }

  // Notify listeners across the app
  window.dispatchEvent(
    new CustomEvent('km_cookie_consent_updated', { detail: preferences })
  );

  // Apply script gating
  applyAnalyticsGating(preferences);

  return preferences;
};

export const applyAnalyticsGating = (
  preferences: CookieConsentPreferences | null,
  ids?: { gaId?: string; clarityId?: string }
) => {
  const gaId = ids?.gaId ?? (import.meta as any).env?.VITE_GA_MEASUREMENT_ID;
  const clarityId = ids?.clarityId ?? (import.meta as any).env?.VITE_CLARITY_PROJECT_ID;

  if (!preferences || !preferences.analytics) {
    // Disable Google Analytics tracking if previously loaded
    if (gaId) {
      (window as any)[`ga-disable-${gaId}`] = true;
    }
    return;
  }

  // Consent given for analytics: initialize via external scripts without inline script injection (CSP-safe)
  if (gaId && !document.getElementById('km-ga-script')) {
    try {
      (window as any)[`ga-disable-${gaId}`] = false;
      (window as any).dataLayer = (window as any).dataLayer || [];
      const gtag = (...args: any[]) => {
        (window as any).dataLayer.push(args);
      };
      (window as any).gtag = gtag;
      gtag('js', new Date());
      gtag('config', gaId);

      const script1 = document.createElement('script');
      script1.id = 'km-ga-script';
      script1.async = true;
      script1.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
      document.head.appendChild(script1);
      console.log('[Analytics] Google Analytics initialized following user consent.');
    } catch (e) {
      console.warn('[Analytics] Failed to initialize Google Analytics:', e);
    }
  }

  if (clarityId && !document.getElementById('km-clarity-script')) {
    try {
      const w = window as any;
      w.clarity =
        w.clarity ||
        function (...args: any[]) {
          (w.clarity.q = w.clarity.q || []).push(args);
        };

      const script3 = document.createElement('script');
      script3.id = 'km-clarity-script';
      script3.async = true;
      script3.src = `https://www.clarity.ms/tag/${clarityId}`;
      document.head.appendChild(script3);
      console.log('[Analytics] Microsoft Clarity initialized following user consent.');
    } catch (e) {
      console.warn('[Analytics] Failed to initialize Microsoft Clarity:', e);
    }
  }
};
