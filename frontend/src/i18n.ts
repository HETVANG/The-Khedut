import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// Statically bundle English only as guaranteed fallback
import en from './locales/en.json';

// Dynamic loaders for regional languages to reduce initial bundle size by ~700 KB
const languageLoaders: Record<string, () => Promise<{ default: any }>> = {
  hi: () => import('./locales/hi.json'),
  gu: () => import('./locales/gu.json'),
  mr: () => import('./locales/mr.json'),
  pa: () => import('./locales/pa.json'),
  bn: () => import('./locales/bn.json'),
  ta: () => import('./locales/ta.json'),
  te: () => import('./locales/te.json'),
  kn: () => import('./locales/kn.json'),
  ml: () => import('./locales/ml.json'),
  or: () => import('./locales/or.json'),
  as: () => import('./locales/as.json'),
};

const savedLang = (typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem('km-lang') : null) || 'en';

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en }
    },
    lng: savedLang,
    fallbackLng: 'en',
    parseMissingKeyHandler: (key: string) => {
      const last = key.split('.').pop() || key;
      return last.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    },
    interpolation: {
      escapeValue: false // React handles escaping natively
    }
  });

// Wrap changeLanguage to dynamically fetch the requested language chunk on demand
const originalChangeLanguage = i18n.changeLanguage.bind(i18n);
i18n.changeLanguage = async (lng?: string, ...args: any[]) => {
  if (lng && lng !== 'en' && !i18n.hasResourceBundle(lng, 'translation') && languageLoaders[lng]) {
    try {
      const module = await languageLoaders[lng]();
      i18n.addResourceBundle(lng, 'translation', module.default, true, true);
    } catch (e) {
      console.error(`Failed to load translation bundle for ${lng}:`, e);
    }
  }
  return originalChangeLanguage(lng, ...args);
};

// If a non-English language was previously active, load its dictionary immediately
if (savedLang !== 'en' && languageLoaders[savedLang]) {
  languageLoaders[savedLang]().then((mod) => {
    i18n.addResourceBundle(savedLang, 'translation', mod.default, true, true);
    originalChangeLanguage(savedLang);
  }).catch((err) => {
    console.warn('[i18n] Failed to load saved regional language asynchronously:', err);
  });
}

export default i18n;
