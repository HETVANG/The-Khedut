// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: null,
    token: null,
    isAuthenticated: false,
    login: vi.fn(),
    adminLogin: vi.fn(),
    register: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    toggleTheme: vi.fn(),
    setLanguage: vi.fn(),
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, defaultOrOpts?: any) => (typeof defaultOrOpts === 'string' ? defaultOrOpts : ''),
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

import { SeoManager } from '../components/SeoManager';
import { Landing } from '../pages/Landing';
import { Login } from '../pages/Login';
import { Register } from '../pages/Register';
import { AdminLogin } from '../pages/AdminLogin';
import { Contact } from '../pages/Contact';
import { NotFound } from '../pages/NotFound';
import { applyAnalyticsGating } from '../utils/cookieConsent';

describe('THE KHEDUT — J.A.R.V.I.S. Deep Security, SEO & Accessibility Verification', () => {
  beforeEach(() => {
    cleanup();
    document.head.innerHTML = '';
  });

  afterEach(() => {
    cleanup();
  });

  it('vercel.json enforces security headers and CSP supporting PDF iframes, Razorpay, Fonts, and API without unsafe scripts', () => {
    const vercelPath = path.resolve(__dirname, '../../vercel.json');
    const vercelCfg = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
    const catchAllRule = vercelCfg.headers.find((h: any) => h.source === '/(.*)');
    expect(catchAllRule).toBeTruthy();

    const headerMap = Object.fromEntries(
      catchAllRule.headers.map((item: { key: string; value: string }) => [item.key, item.value])
    );

    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['X-Frame-Options']).toBe('DENY');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');

    const csp = headerMap['Content-Security-Policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://krishimitra-ai-8ni7.onrender.com');
    expect(csp).toContain('https://checkout.razorpay.com');
    expect(csp).toContain('https://fonts.googleapis.com');

    const scriptDirective = csp.split(';').find((d: string) => d.trim().startsWith('script-src')) || '';
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(scriptDirective).not.toContain("'unsafe-eval'");

    const frameDirective = csp.split(';').find((d: string) => d.trim().startsWith('frame-src')) || '';
    expect(frameDirective).toContain("'self'");
    expect(frameDirective).toContain('blob:');
    expect(frameDirective).toContain('https://krishimitra-ai-8ni7.onrender.com');
    expect(frameDirective).toContain('https://checkout.razorpay.com');
  });

  it('cookieConsent analytics gating loads external scripts without inline script injection', () => {
    applyAnalyticsGating(
      {
        version: 1,
        timestamp: new Date().toISOString(),
        essential: true,
        analytics: true,
        functional: true,
      },
      { gaId: 'G-TEST12345', clarityId: 'clarity123' }
    );

    const scripts = Array.from(document.head.querySelectorAll('script'));
    expect(scripts.length).toBe(2);
    for (const s of scripts) {
      expect(s.innerHTML).toBe('');
      expect(s.src).toMatch(/^https:\/\/(www\.googletagmanager\.com|www\.clarity\.ms)\//);
    }
  });

  it('index.html & sitemap.xml have matching production origin, canonical URL, 120-160 char description, main landmark, and H1', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
    const sitemap = fs.readFileSync(path.resolve(__dirname, '../../public/sitemap.xml'), 'utf8');

    expect(html).toContain('<meta name="google-site-verification" content="_PwVkfLDjs7PaxrAhkGG-SPSKrZffLAfEt3CLZQKCU8" />');
    expect(html).toContain('<link rel="canonical" href="https://the-khedut-jet.vercel.app/" />');
    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin" />');

    const descMatch = html.match(/<meta name="description" content="([^"]+)"/i);
    expect(descMatch).toBeTruthy();
    const descLen = descMatch![1].length;
    expect(descLen).toBeGreaterThanOrEqual(120);
    expect(descLen).toBeLessThanOrEqual(160);

    expect(html).toContain('<main id="main-content"');
    expect((html.match(/<h1\b/gi) || []).length).toBe(1);

    // Sitemap points exclusively to production Vercel origin and excludes gated routes
    expect(sitemap).toContain('https://the-khedut-jet.vercel.app/');
    expect(sitemap).not.toContain('thekhedut.ai');
    expect(sitemap).not.toContain('/pricing');
  });

  it('SeoManager sets canonical & index/follow for public routes and noindex for protected/admin/pricing routes', () => {
    render(
      <MemoryRouter initialEntries={['/privacy-policy']}>
        <SeoManager />
      </MemoryRouter>
    );
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
      .toBe('https://the-khedut-jet.vercel.app/privacy');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content'))
      .toBe('index, follow');

    for (const privatePath of ['/dashboard', '/admin', '/admin-login', '/pricing', '/verify/rep-1']) {
      cleanup();
      document.head.innerHTML = '';
      render(
        <MemoryRouter initialEntries={[privatePath]}>
          <SeoManager />
        </MemoryRouter>
      );
      expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content'), privatePath)
        .toBe('noindex, nofollow');
      expect(document.head.querySelector('link[rel="canonical"]'), privatePath).toBeNull();
    }
  });

  it('Landing, Login, Register, AdminLogin, Contact, and NotFound each render exactly one main and one H1 without concatenation', () => {
    const landing = render(<MemoryRouter><Landing /></MemoryRouter>);
    expect(landing.container.querySelectorAll('main').length).toBe(1);
    const h1 = landing.container.querySelector('h1');
    expect(h1).toBeTruthy();
    expect(h1?.textContent).toMatch(/THE KHEDUT\s+Smart Agriculture/);
    expect(screen.getByText(/Skip to main content/i)).toBeTruthy();
    cleanup();

    for (const [name, ui] of [
      ['Login', <Login />],
      ['Register', <Register />],
      ['AdminLogin', <AdminLogin />],
      ['Contact', <Contact />],
      ['NotFound', <NotFound />]
    ] as const) {
      const rendered = render(<MemoryRouter>{ui}</MemoryRouter>);
      expect(rendered.container.querySelectorAll('main').length, `${name} main`).toBe(1);
      expect(rendered.container.querySelectorAll('main main').length, `${name} nested main`).toBe(0);
      expect(rendered.container.querySelectorAll('h1').length, `${name} h1`).toBe(1);
      cleanup();
    }
  });
});
