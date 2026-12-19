// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getApiBaseUrl, getBackendOrigin } from '../services/api';

const postMock = vi.fn();
const getMock = vi.fn();

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    api: {
      get: (...args: any[]) => getMock(...args),
      post: (...args: any[]) => postMock(...args),
      put: vi.fn(),
    },
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-test-1', name: 'Test Farmer', role: 'farmer', settings: { language: 'en', theme: 'light' } },
    farmLocation: null,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string) => '',
    i18n: { language: 'en' },
  }),
}));

vi.mock('../components/voice/VoiceInputButton', () => ({
  VoiceInputButton: () => null,
}));

import { FarmCopilot } from '../pages/FarmCopilot';

describe('THE KHEDUT — AI Farm Copilot Connection & Recovery Verification', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    getMock.mockImplementation((url: string) => {
      if (url === '/auth/me') return Promise.resolve({ data: { success: true, user: { farms: [] } } });
      if (url.includes('/copilot/context')) {
        return Promise.resolve({
          data: {
            success: true,
            context: {
              farm: { name: 'Demo Farm', crops: [{ name: 'Cotton' }], location: { district: 'Rajkot', address: 'Rajkot, Gujarat' } },
              weather: { available: false },
              soil: { available: false },
              disease: { available: false },
              market: { available: false },
            },
          },
        });
      }
      if (url.includes('/health/live')) return Promise.resolve({ data: { status: 'live' } });
      return Promise.resolve({ data: { success: true, insights: [], tasks: [], schedule: [] } });
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('derives valid backend origin without /api suffix', () => {
    expect(getApiBaseUrl().endsWith('/api')).toBe(true);
    expect(getBackendOrigin().startsWith('http')).toBe(true);
    expect(getBackendOrigin().endsWith('/api')).toBe(false);
  });

  it('wakes backend and recovers automatically on transient network error', async () => {
    postMock
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
      .mockResolvedValueOnce({
        data: {
          success: true,
          conversationId: 'conv-recovered-1',
          structured: {
            answer: 'Irrigate early morning to conserve soil moisture.',
            summary: 'Morning irrigation advised.',
            observations: [],
            recommendations: [],
            actions: [],
            warnings: [],
            requiredInformation: [],
            confidence: 0.9,
            sources: ['The Khedut Context Engine'],
            generatedAt: new Date().toISOString(),
          },
        },
      });

    render(
      <MemoryRouter>
        <FarmCopilot />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/Ask Copilot anything/i);
    fireEvent.change(input, { target: { value: 'When should I irrigate cotton?' } });
    fireEvent.click(screen.getByTitle(/Send Query/i));

    await waitFor(() => {
      expect(screen.getByText(/Irrigate early morning to conserve soil moisture\./i)).toBeTruthy();
    });
    expect(postMock).toHaveBeenCalledTimes(2);
    expect(getMock.mock.calls.some((c) => String(c[0]).endsWith('/health/live'))).toBe(true);
  });

  it('surfaces backend userMessage on structured 429 rate-limit response without retry', async () => {
    postMock.mockRejectedValueOnce({
      response: {
        status: 429,
        data: {
          success: false,
          message: 'Too many requests',
          userMessage: 'AI analysis quota reached for this window. Please wait a few minutes.',
        },
      },
    });

    render(
      <MemoryRouter>
        <FarmCopilot />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/Ask Copilot anything/i);
    fireEvent.change(input, { target: { value: 'Check wheat price' } });
    fireEvent.click(screen.getByTitle(/Send Query/i));

    await waitFor(() => {
      expect(screen.getByText(/AI analysis quota reached for this window/i)).toBeTruthy();
    });
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('shows clear timeout message if both initial request and retry time out', async () => {
    postMock
      .mockRejectedValueOnce(Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' }))
      .mockRejectedValueOnce(Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' }));

    render(
      <MemoryRouter>
        <FarmCopilot />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/Ask Copilot anything/i);
    fireEvent.change(input, { target: { value: 'Check irrigation timing' } });
    fireEvent.click(screen.getByTitle(/Send Query/i));

    await waitFor(() => {
      expect(screen.getByText(/took too long to respond/i)).toBeTruthy();
    });
    expect(postMock).toHaveBeenCalledTimes(2);
  });
});
