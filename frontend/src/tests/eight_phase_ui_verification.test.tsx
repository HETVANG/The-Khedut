// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const getMock = vi.fn();
const postMock = vi.fn();
const patchMock = vi.fn();
const putMock = vi.fn();
const setFarmLocationLocallyMock = vi.fn();

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    api: {
      get: (...args: any[]) => getMock(...args),
      post: (...args: any[]) => postMock(...args),
      patch: (...args: any[]) => patchMock(...args),
      put: (...args: any[]) => putMock(...args),
    },
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u-farmer-1',
      name: 'Maheshbhai Desai',
      role: 'farmer',
      plan: 'free',
      settings: { language: 'en', theme: 'light' },
    },
    token: 'test-token',
    isAuthenticated: true,
    farmLocation: null,
    setFarmLocationLocally: setFarmLocationLocallyMock,
    logout: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    toggleTheme: vi.fn(),
    setLanguage: vi.fn(),
  }),
}));

vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({
    notify: vi.fn(),
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, defaultOrOpts?: any) => {
      if (typeof defaultOrOpts === 'string') return defaultOrOpts;
      if (defaultOrOpts && typeof defaultOrOpts === 'object' && defaultOrOpts.defaultValue) {
        return String(defaultOrOpts.defaultValue);
      }
      return '';
    },
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

const getDeviceLocationMock = vi.fn();
vi.mock('../services/native/locationService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/native/locationService')>();
  return {
    ...actual,
    getDeviceLocation: (...args: any[]) => getDeviceLocationMock(...args),
  };
});

import { Weather } from '../pages/Weather';
import { FarmLifecycle } from '../pages/FarmLifecycle';
import { MarketDashboard } from '../pages/MarketDashboard';
import { Sidebar } from '../components/Sidebar';
import { Contact } from '../pages/Contact';
import { Support } from '../pages/Support';
import { VoiceAssistant } from '../components/VoiceAssistant';
import { loadSavedLocation } from '../services/native/locationService';

describe('THE KHEDUT — Eight-Phase Repairs Frontend Verification', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it('Phase 1: Weather detects GPS coordinates, handles permission denial, and updates on manual selection', async () => {
    localStorage.setItem(
      'selectedLocation',
      JSON.stringify({ latitude: 22.3039, longitude: 70.8022, address: 'Rajkot, Gujarat (Default Farming Zone)' })
    );
    const loaded = loadSavedLocation(null);
    expect(loaded.source).toBe('fallback');

    getDeviceLocationMock.mockResolvedValueOnce({
      coords: null,
      isPermissionDenied: true,
      error: 'Location permission was denied by user.',
    });

    getMock.mockImplementation((url: string) => {
      if (url.startsWith('/weather?')) {
        return Promise.resolve({
          data: {
            success: true,
            weather: {
              current: { temp: 30, humidity: 50, windSpeed: 8, rainProb: 15, aqi: 40, condition: 'Clear', description: 'Clear sky' },
              forecast: [{ day: 'Mon', condition: 'Clear', tempMax: 32, tempMin: 21, rainProb: 10 }],
              alerts: [{ type: 'none', severity: 'info', message: 'Clear' }],
              aiAdvice: 'Ideal field conditions',
              source: 'Open-Meteo',
              fetchedAt: new Date().toISOString(),
              freshness: 'LIVE',
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true } });
    });

    render(
      <MemoryRouter>
        <Weather />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Location permission was denied by user/i)).toBeTruthy();
      expect(screen.getAllByText(/Fallback/i).length).toBeGreaterThanOrEqual(1);
    });

    // Open manual selector and pick Ahmedabad
    fireEvent.click(screen.getByRole('button', { name: /Select Manually/i }));
    const ahmedabadBtn = await screen.findByText('Ahmedabad');
    fireEvent.click(ahmedabadBtn);

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledWith(expect.stringContaining('lat=23.0225&lon=72.5714'));
      expect(screen.getAllByText(/Manual/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('Phase 2: FarmLifecycle opens crop Details and preserves complete info even if telemetry fails', async () => {
    const cycle1 = {
      _id: '507f1f77bcf86cd799439011',
      cropName: 'Wheat',
      variety: 'GW-496',
      fieldName: 'South Field',
      field: 'South Field',
      areaAcres: 3.5,
      area: 3.5,
      areaUnit: 'acres',
      irrigationMethod: 'Drip Irrigation',
      seedSource: 'Junagadh Univ Seeds',
      plantingDate: '2026-11-01T00:00:00.000Z',
      expectedHarvestDate: '2027-02-20T00:00:00.000Z',
      currentStage: 'VEGETATIVE',
      currentGrowthStage: 'VEGETATIVE',
      status: 'ACTIVE',
      notes: 'Basal DAP applied',
      createdAt: '2026-11-01T00:00:00.000Z',
    };
    const cycle2 = {
      _id: '507f1f77bcf86cd799439022',
      cropName: 'Cumin',
      variety: 'GC-4',
      fieldName: 'East Plot',
      field: 'East Plot',
      areaAcres: 2,
      area: 2,
      areaUnit: 'acres',
      irrigationMethod: 'Sprinkler',
      seedSource: 'Local Mandi Co-op',
      plantingDate: '2026-11-15T00:00:00.000Z',
      expectedHarvestDate: '2027-03-01T00:00:00.000Z',
      currentStage: 'FLOWERING',
      currentGrowthStage: 'FLOWERING',
      status: 'ACTIVE',
      notes: 'Watch humidity',
      createdAt: '2026-11-15T00:00:00.000Z',
    };

    getMock.mockImplementation((url: string) => {
      if (url === '/crop-cycles') {
        return Promise.resolve({ data: { success: true, cycles: [cycle1, cycle2], data: [cycle1, cycle2] } });
      }
      if (url.includes(cycle2._id)) {
        return Promise.reject({ response: { data: { message: 'Telemetry offline' } } });
      }
      return Promise.resolve({
        data: {
          success: true,
          cycle: cycle1,
          cropCycle: cycle1,
          growthStageInfo: { stage: 'VEGETATIVE', daysSincePlanting: 30, progressPercentage: 40, daysRemainingToHarvest: 60 },
          recentActivities: [],
        },
      });
    });

    render(
      <MemoryRouter>
        <FarmLifecycle />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('GW-496')).toBeTruthy();
      expect(screen.getByText('East Plot')).toBeTruthy();
    });

    // Click Cumin card Details -> must still show persisted Cumin details & irrigation even if /intelligence failed!
    fireEvent.click(screen.getByRole('button', { name: /Cumin/i }));

    await waitFor(() => {
      expect(screen.getByText(/Irrigation: Sprinkler/i)).toBeTruthy();
      expect(screen.getByText(/Seed Source: Local Mandi Co-op/i)).toBeTruthy();
      expect(screen.getByText(/Telemetry offline/i)).toBeTruthy();
    });
  });

  it('Phase 5: MarketDashboard renders Data Source & Provenance transparency panel', async () => {
    getMock.mockImplementation((url: string) => {
      if (url.startsWith('/market/commodities')) {
        return Promise.resolve({
          data: {
            success: true,
            commodities: [
              { category: 'Cereals', items: [{ id: 'wheat', displayName: 'Wheat', apiCommodity: 'Wheat' }] }
            ],
          },
        });
      }
      if (url.startsWith('/market/watchlist')) {
        return Promise.resolve({ data: { success: true, watchlist: [] } });
      }
      if (url.startsWith('/market/prices')) {
        return Promise.resolve({
          data: {
            success: true,
            prices: [{
              crop: 'Wheat',
              displayName: 'Wheat',
              market: 'Gondal APMC',
              district: 'Rajkot',
              state: 'Gujarat',
              minPrice: 2450,
              modalPrice: 2620,
              maxPrice: 2790,
              unit: 'Qtl',
              arrivalDate: '25/12/2026',
            }],
            pagination: { page: 1, totalPages: 1, total: 1 },
            dataSource: {
              providerName: 'Government of India — Agmarknet / eNAM Portal',
              providerUrl: 'https://agmarknet.gov.in/',
              isCached: true,
              isStale: false,
              reportedAt: '25/12/2026',
              lastUpdatedAt: '2026-12-25T10:00:00.000Z',
              primaryRecord: {
                commodity: 'Wheat',
                state: 'Gujarat',
                district: 'Rajkot',
                mandi: 'Gondal APMC',
                modalPrice: 2620,
                minPrice: 2450,
                maxPrice: 2790,
                unit: 'Qtl',
              },
            },
          },
        });
      }
      if (url.startsWith('/market/history')) {
        return Promise.resolve({ data: { success: true, history: [] } });
      }
      if (url.startsWith('/market/compare')) {
        return Promise.resolve({ data: { success: true, comparison: { comparisons: [] } } });
      }
      if (url.startsWith('/market/intelligence')) {
        return Promise.resolve({
          data: {
            success: true,
            intelligence: {
              commodity: 'Wheat',
              currentPrice: { modalPrice: 2620, minPrice: 2450, maxPrice: 2790, unit: 'Qtl' },
              trend7d: { averagePrice: 2600, lowestPrice: 2450, highestPrice: 2790, trend: 'RISING', percentageChange: 2.1 },
              advisory: { summary: 'Stable market.', keyInsights: [], sellingConsiderations: [] },
            },
          },
        });
      }
      return Promise.resolve({ data: { success: true } });
    });

    render(
      <MemoryRouter>
        <MarketDashboard />
      </MemoryRouter>
    );

    const panel = await screen.findByTestId('mandi-data-source-panel');
    expect(panel.textContent).toContain('Agmarknet / eNAM Portal');
    expect(panel.textContent).toContain('Gondal APMC');
    expect(panel.textContent).toContain('Cached Copy');
  });

  it('Phase 6 & 7: Sidebar collapse toggle and VoiceAssistant safe-area offset render cleanly', () => {
    const toggleCollapse = vi.fn();
    render(
      <MemoryRouter>
        <Sidebar isOpen={false} setIsOpen={vi.fn()} isCollapsed={false} onToggleCollapse={toggleCollapse} />
        <VoiceAssistant />
      </MemoryRouter>
    );

    const collapseBtn = screen.getByRole('button', { name: /Collapse sidebar navigation/i });
    fireEvent.click(collapseBtn);
    expect(toggleCollapse).toHaveBeenCalledTimes(1);

    const voiceWidget = screen.getByTestId('floating-voice-assistant');
    expect(voiceWidget.className).toContain('safe-area-inset-bottom');
  });

  it('Audit check: Weather manual selection cancels pending mount GPS & Market provenance stays visible on empty state', async () => {
    let resolveDelayedGps: ((val: any) => void) | null = null;
    getDeviceLocationMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayedGps = resolve;
        })
    );

    getMock.mockImplementation((url: string) => {
      if (url.startsWith('/weather/reverse-geocode')) {
        return Promise.resolve({
          data: { success: true, city: 'Surat', district: 'Surat', state: 'Gujarat', country: 'IN', displayName: 'Surat, Gujarat, IN' },
        });
      }
      if (url.startsWith('/weather?')) {
        return Promise.resolve({
          data: {
            success: true,
            weather: {
              current: { temp: 29, humidity: 52, windSpeed: 6, rainProb: 5, aqi: 38, condition: 'Clear', description: 'Clear sky' },
              forecast: [],
              alerts: [{ type: 'none', severity: 'info', message: 'Clear' }],
              aiAdvice: 'Clear',
              source: 'Open-Meteo',
              fetchedAt: new Date().toISOString(),
              freshness: 'LIVE',
            },
          },
        });
      }
      if (url.startsWith('/market/commodities')) {
        return Promise.resolve({ data: { success: true, commodities: [{ category: 'Cereals', items: [{ id: 'wheat', displayName: 'Wheat', apiCommodity: 'Wheat' }] }] } });
      }
      if (url.startsWith('/market/prices')) {
        return Promise.resolve({
          data: {
            success: true,
            prices: [],
            pagination: { page: 1, totalPages: 0, total: 0 },
            dataSource: { providerName: 'Government of India — Agmarknet / eNAM Portal', providerUrl: 'https://agmarknet.gov.in/', isCached: false, isStale: true },
          },
        });
      }
      return Promise.resolve({ data: { success: true, history: [], watchlist: [], comparison: { comparisons: [] } } });
    });

    render(
      <MemoryRouter>
        <Weather />
        <MarketDashboard />
      </MemoryRouter>
    );

    // User manually picks Nagpur before delayed GPS resolves
    fireEvent.click(screen.getByRole('button', { name: /Change/i }));
    fireEvent.click(await screen.findByText('Nagpur'));

    await waitFor(() => {
      expect(getMock).toHaveBeenCalledWith(expect.stringContaining('lat=21.1458&lon=79.0882'));
    });

    // Now resolve the delayed GPS response with Surat coordinates — manual Nagpur choice MUST win
    resolveDelayedGps?.({ coords: { latitude: 21.1702, longitude: 72.8311 } });
    await new Promise((r) => setTimeout(r, 40));
    expect(getMock).not.toHaveBeenCalledWith(expect.stringContaining('/weather?lat=21.1702&lon=72.8311'));

    // Empty market state must still render data source panel & stale status
    const emptyPanel = await screen.findByTestId('mandi-data-source-panel');
    expect(emptyPanel.textContent).toContain('No Live Rate Returned');
    expect(emptyPanel.textContent).toContain('Stale / Older than 24h');
  });

  it('Phase 8: Support & Contact provide mailto:thekhedut.support01@gmail.com and handle server 503 honestly vs confirmed delivery', async () => {
    render(
      <MemoryRouter>
        <Support />
        <Contact />
      </MemoryRouter>
    );

    const mailLinks = screen.getAllByRole('link', { name: /thekhedut\.support01@gmail\.com/i });
    expect(mailLinks.length).toBeGreaterThanOrEqual(2);
    expect(mailLinks[0].getAttribute('href')).toContain('mailto:thekhedut.support01@gmail.com?subject=');

    // 1. Server returns 503 NOT_CONFIGURED -> must show error alert and mailto fallback (never fake success)
    postMock.mockRejectedValueOnce({
      response: {
        status: 503,
        data: { success: false, delivered: false, message: 'Server email transport is not configured yet.' },
      },
    });

    fireEvent.change(screen.getByPlaceholderText('Ramesh Patel'), { target: { value: 'Ramesh Patel' } });
    fireEvent.change(screen.getByPlaceholderText('name@example.com'), { target: { value: 'ramesh@example.com' } });
    fireEvent.change(screen.getByPlaceholderText(/Please describe your crop/i), {
      target: { value: 'Testing contact form error reporting when mail server is off.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Message/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Server email transport is not configured yet.');
    });

    // 2. Server confirms real delivery (delivered: true)
    postMock.mockResolvedValueOnce({
      data: {
        success: true,
        delivered: true,
        recipient: 'thekhedut.support01@gmail.com',
        messageId: 'smtp-id-999',
        message: 'Your inquiry has been delivered to thekhedut.support01@gmail.com.',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Message/i }));

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('smtp-id-999');
    });
  });
});
