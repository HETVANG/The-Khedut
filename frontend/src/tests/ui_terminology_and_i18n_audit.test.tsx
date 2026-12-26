// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import path from 'path';
import i18n from '../i18n';
import { Register } from '../pages/Register';
import Login from '../pages/Login';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    user: null,
    loading: false,
  }),
}));

const SRC_ROOT = path.resolve(__dirname, '..');
const LOCALES_DIR = path.join(SRC_ROOT, 'locales');
const LOCALE_CODES = ['en', 'hi', 'gu', 'mr', 'pa', 'bn', 'ta', 'te', 'kn', 'ml', 'or', 'as'];

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['tests', '__tests__', 'node_modules', 'locales'].includes(entry.name)) continue;
      results.push(...walkSourceFiles(full));
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function flatten(obj: Record<string, any>, prefix = ''): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flatten(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

describe('UI Terminology, Translation & Content Quality Audit', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('every static t() key used across frontend/src exists in all 12 locale JSON files', () => {
    const files = walkSourceFiles(SRC_ROOT);
    const tCallRegex = /\bt\(\s*(['"`])([a-zA-Z0-9_.-]+)\1\s*(?:,|\))/g;
    const usedKeys = new Set<string>();

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      while ((match = tCallRegex.exec(content)) !== null) {
        usedKeys.add(match[2]);
      }
    }

    const localeMaps: Record<string, Record<string, any>> = {};
    for (const code of LOCALE_CODES) {
      const raw = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8'));
      localeMaps[code] = flatten(raw);
    }

    const missing: string[] = [];
    for (const key of usedKeys) {
      for (const code of LOCALE_CODES) {
        if (localeMaps[code][key] === undefined || localeMaps[code][key] === '') {
          missing.push(`${code}:${key}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('enforces updated role and agent terminology and zero raw dotted values across all 12 locales', () => {
    const en = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, 'en.json'), 'utf8'));
    expect(en.common.farmer).toBe('Farmer');
    expect(en.common.expert).toBe('Agriculture Expert');
    expect(en.agents.title).toBe('Farm AI Agents');
    expect(en.agents.subtitle).toBe('Your intelligent farming assistants');

    const rawPattern = /^(common|agents|dashboard|auth|weather|farm|settings|mandi|disease|copilot|irrigation|support|admin|nav)\.[a-z0-9_.]+$/i;
    const enFlat = flatten(en);
    for (const code of LOCALE_CODES) {
      const flat = flatten(JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8')));
      const bad = Object.entries(flat)
        .filter(([, v]) => typeof v === 'string' && rawPattern.test(v.trim()))
        .map(([k, v]) => `${code}:${k}=${v}`);
      expect(bad).toEqual([]);

      if (code !== 'en') {
        const untranslated = Object.keys(enFlat).filter(
          (k) =>
            flat[k] === enFlat[k] &&
            typeof enFlat[k] === 'string' &&
            enFlat[k].length > 3 &&
            !/^(OK|AI|OTP|NPK|APMC|ID|SMS|PDF|URL|pH)$/i.test(enFlat[k]) &&
            k !== 'reports.lang_hi' &&
            k !== 'reports.lang_gu'
        );
        expect(untranslated, `Untranslated English keys in ${code}.json`).toEqual([]);
      }
    }
  });

  it('never exposes raw dotted translation keys via parseMissingKeyHandler fallback', () => {
    const rendered = i18n.t('common.unlisted_feature_label');
    expect(rendered).not.toContain('common.');
    expect(rendered).toBe('Unlisted Feature Label');
  });

  it('renders Register page with Farmer and Agriculture Expert labels and zero raw keys', () => {
    const { container } = render(
      <MemoryRouter>
        <Register />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Farmer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agriculture Expert' })).toBeTruthy();

    const text = container.textContent || '';
    expect(text).not.toMatch(/\b(common|agents|dashboard|auth|weather|experts)\.[a-z0-9_]+/i);
    expect(text).not.toContain('[object Object]');
    expect(text).not.toContain('undefined');
  });

  it('renders Login page with clean labels and zero raw keys', () => {
    const { container } = render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    const text = container.textContent || '';
    expect(text).not.toMatch(/\b(common|agents|dashboard|auth|weather)\.[a-z0-9_]+/i);
    expect(text).not.toContain('[object Object]');
  });
});
