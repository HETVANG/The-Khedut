import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

const PRODUCTION_ORIGIN = 'https://the-khedut-jet.vercel.app';
const DEFAULT_TITLE = 'THE KHEDUT — Smart Multilingual Agriculture Platform';
const DEFAULT_DESCRIPTION =
  'AI agricultural platform for Indian farmers. Detect crop diseases, track APMC mandi prices, analyze soil NPK, and plan irrigation in 12 languages.';

interface PublicRouteSeo {
  canonicalPath: string;
  title: string;
  description: string;
}

const PUBLIC_SEO_ROUTES: Record<string, PublicRouteSeo> = {
  '/': {
    canonicalPath: '/',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  '/about': {
    canonicalPath: '/about',
    title: 'About Us — THE KHEDUT',
    description:
      'Learn how THE KHEDUT empowers Indian farmers with AI crop pathology, localized weather forecasts, APMC mandi rates, and scientific agronomy tools.',
  },
  '/contact': {
    canonicalPath: '/contact',
    title: 'Contact Support — THE KHEDUT',
    description:
      'Get in touch with THE KHEDUT agritech support team for farmer assistance, technical guidance, FPO partnerships, and platform inquiries.',
  },
  '/support': {
    canonicalPath: '/support',
    title: 'Help & Support FAQ — THE KHEDUT',
    description:
      'Explore FAQs and farmer guides for leaf disease scanning, soil NPK scheduling, mandi price filters, PDF reports, and 12 regional languages.',
  },
  '/privacy': {
    canonicalPath: '/privacy',
    title: 'Privacy Policy — THE KHEDUT',
    description:
      'Read how THE KHEDUT protects farmer privacy, farm coordinates, crop records, and personal data under DPDP Act 2023 security standards.',
  },
  '/privacy-policy': {
    canonicalPath: '/privacy',
    title: 'Privacy Policy — THE KHEDUT',
    description:
      'Read how THE KHEDUT protects farmer privacy, farm coordinates, crop records, and personal data under DPDP Act 2023 security standards.',
  },
  '/terms': {
    canonicalPath: '/terms',
    title: 'Terms of Service — THE KHEDUT',
    description:
      'Review the terms of service, agronomic advisory guidelines, and user responsibilities for accessing THE KHEDUT digital agriculture platform.',
  },
  '/terms-and-conditions': {
    canonicalPath: '/terms',
    title: 'Terms of Service — THE KHEDUT',
    description:
      'Review the terms of service, agronomic advisory guidelines, and user responsibilities for accessing THE KHEDUT digital agriculture platform.',
  },
  '/refund': {
    canonicalPath: '/refund',
    title: 'Refund & Cancellation Policy — THE KHEDUT',
    description:
      'View transparent subscription refund timelines and expert consultation cancellation rules for THE KHEDUT accounts and services.',
  },
  '/refund-policy': {
    canonicalPath: '/refund',
    title: 'Refund & Cancellation Policy — THE KHEDUT',
    description:
      'View transparent subscription refund timelines and expert consultation cancellation rules for THE KHEDUT accounts and services.',
  },
  '/cookie-policy': {
    canonicalPath: '/cookie-policy',
    title: 'Cookie Policy — THE KHEDUT',
    description:
      'Understand essential session storage and optional privacy-first analytics preferences across THE KHEDUT agricultural web platform.',
  },
  '/business-information': {
    canonicalPath: '/business-information',
    title: 'Business Information — THE KHEDUT',
    description:
      'Official platform identity, agronomic data sources, and compliance details for THE KHEDUT digital agricultural intelligence system.',
  },
  '/accessibility': {
    canonicalPath: '/accessibility',
    title: 'Accessibility Statement — THE KHEDUT',
    description:
      'Discover THE KHEDUT commitments to WCAG keyboard navigation, semantic landmarks, screen-reader support, and 12-language voice accessibility.',
  },
  '/login': {
    canonicalPath: '/login',
    title: 'Farmer Sign In — THE KHEDUT',
    description:
      'Sign in securely with your mobile number to view farm weather alerts, mandi rates, crop health scans, and AI Farm Copilot insights.',
  },
  '/register': {
    canonicalPath: '/register',
    title: 'Create Farmer Account — THE KHEDUT',
    description:
      'Register free on THE KHEDUT with your mobile number for crop disease scanning, live APMC mandi prices, and multilingual AI farming advice.',
  },
};

function upsertMeta(attrName: 'name' | 'property', attrValue: string, content: string) {
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(url: string | null) {
  const existing = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!url) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('href', url);
  } else {
    const link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    link.setAttribute('href', url);
    document.head.appendChild(link);
  }
}

export const SeoManager = () => {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
    const publicSeo = PUBLIC_SEO_ROUTES[normalizedPath];

    if (publicSeo) {
      const canonicalUrl =
        publicSeo.canonicalPath === '/'
          ? `${PRODUCTION_ORIGIN}/`
          : `${PRODUCTION_ORIGIN}${publicSeo.canonicalPath}`;

      document.title = publicSeo.title;
      upsertMeta('name', 'description', publicSeo.description);
      upsertMeta('name', 'robots', 'index, follow');
      upsertMeta('property', 'og:title', publicSeo.title);
      upsertMeta('property', 'og:description', publicSeo.description);
      upsertMeta('property', 'og:url', canonicalUrl);
      setCanonical(canonicalUrl);
    } else {
      // Authenticated dashboards, admin routes, ephemeral share/verify/payment pages must never be indexed
      const privateTitles: Record<string, string> = {
        '/forgot-password': 'Forgot Password — THE KHEDUT',
        '/reset-password': 'Reset Password — THE KHEDUT',
      };
      document.title = privateTitles[normalizedPath] || DEFAULT_TITLE;
      upsertMeta('name', 'description', DEFAULT_DESCRIPTION);
      upsertMeta('name', 'robots', 'noindex, nofollow');
      setCanonical(null);
    }
  }, [pathname]);

  return null;
};
