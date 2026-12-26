// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

const postMock = vi.fn();
const getMock = vi.fn();
const putMock = vi.fn();

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    api: {
      get: (...args: any[]) => getMock(...args),
      post: (...args: any[]) => postMock(...args),
      put: (...args: any[]) => putMock(...args),
    },
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-farmer-1', name: 'Ramesh Patel', role: 'farmer', settings: { language: 'mr', theme: 'light' } },
    farmLocation: null,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, defaultOrOpts?: any) => {
      if (typeof defaultOrOpts === 'string') return defaultOrOpts;
      if (defaultOrOpts && typeof defaultOrOpts === 'object' && defaultOrOpts.defaultValue) {
        return String(defaultOrOpts.defaultValue)
          .replace('{{page}}', String(defaultOrOpts.page ?? ''))
          .replace('{{totalPages}}', String(defaultOrOpts.totalPages ?? ''))
          .replace('{{total}}', String(defaultOrOpts.total ?? ''))
          .replace('{{agents}}', String(defaultOrOpts.agents ?? ''))
          .replace('{{activities}}', String(defaultOrOpts.activities ?? ''))
          .replace('{{approvals}}', String(defaultOrOpts.approvals ?? ''));
      }
      return '';
    },
    i18n: { language: 'mr' },
  }),
}));

import { OrganizationOnboarding } from '../pages/OrganizationOnboarding';
import { FarmAgents } from '../pages/FarmAgents';
import { FarmCopilot } from '../pages/FarmCopilot';
import { extractApiError } from '../services/api';

describe('THE KHEDUT — Full Bug-Fix & Restoration Regression Suite', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it('extractApiError safely handles empty/HTML/SyntaxError responses without raw JSON crash', () => {
    expect(extractApiError(new SyntaxError('Unexpected end of JSON input'))).toMatch(/Empty or invalid response/i);
    expect(extractApiError({ response: { data: '<html><body>405 Not Allowed</body></html>' } })).toMatch(/unexpected response/i);
    expect(extractApiError({ response: { data: { error: 'Organization name must be at least 2 characters long.' } } }))
      .toBe('Organization name must be at least 2 characters long.');
  });

  it('OrganizationOnboarding validates input, prevents double submission, and navigates to created org workspace', async () => {
    let resolvePost: (val: any) => void;
    const pendingPromise = new Promise(resolve => {
      resolvePost = resolve;
    });
    postMock.mockReturnValueOnce(pendingPromise);

    render(
      <MemoryRouter initialEntries={['/organizations/new']}>
        <Routes>
          <Route path="/organizations/new" element={<OrganizationOnboarding />} />
          <Route path="/organizations/:id" element={<div>Workspace Page Loaded</div>} />
        </Routes>
      </MemoryRouter>
    );

    const nameInput = screen.getByPlaceholderText(/Green Valley Farmers Producer Co\./i);
    fireEvent.change(nameInput, { target: { value: 'Sahyadri Farmers Collective' } });

    const submitBtn = screen.getByRole('button', { name: /Initialize Organization/i });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn); // rapid second click must be ignored by submit lock

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock).toHaveBeenCalledWith(
      '/organizations',
      expect.objectContaining({ name: 'Sahyadri Farmers Collective', type: 'FPO' })
    );

    resolvePost!({ data: { success: true, data: { id: 'org_12345' } } });

    await waitFor(() => {
      expect(screen.getByText('Workspace Page Loaded')).toBeTruthy();
    });
  });

  it('FarmAgents displays all 5 agents with real status, runnable task lifecycle actions, and linked audit log', async () => {
    getMock.mockImplementation((url: string) => {
      if (url === '/agents/status') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              agents: [
                { id: 'farm_monitoring', name: 'Farm Monitoring Agent', description: 'Monitors farm environment', purpose: 'Detect shifts', capabilities: ['Weather risk'], status: 'ACTIVE', contextSummary: 'Farm A: 30°C' },
                { id: 'crop_health', name: 'Crop Health Agent', description: 'Tracks pathology', purpose: 'Follow ups', capabilities: ['Pathology triage'], status: 'LIMITED_DATA', contextSummary: 'Upload leaf scan' },
                { id: 'irrigation', name: 'Irrigation Agent', description: 'Water schedules', purpose: 'Balance moisture', capabilities: ['Rain delay'], status: 'ACTIVE', contextSummary: 'Rain 10%' },
                { id: 'market', name: 'Market Intelligence Agent', description: 'Mandi prices', purpose: 'Track APMC', capabilities: ['Mandi rates'], status: 'UNAVAILABLE', contextSummary: 'Configure farm location' },
                { id: 'planning', name: 'Farm Planning Agent', description: 'Crop lifecycle plans', purpose: 'Task planning', capabilities: ['Checklists'], status: 'ACTIVE', contextSummary: 'Tracking Wheat' }
              ]
            }
          }
        });
      }
      if (url === '/agents/tasks') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              pendingApprovals: [],
              activeTasks: [
                { _id: '507f1f77bcf86cd799439011', title: 'Inspect Cotton Leaves', reason: 'Severity follow-up', priority: 'high', dueDate: '2026-12-25', status: 'PENDING', progress: 0, agentType: 'crop_health' },
                { _id: '507f1f77bcf86cd799439012', title: 'Verify Drip Moisture', reason: 'Heat wave check', priority: 'medium', dueDate: '2026-12-25', status: 'FAILED', progress: 55, failureReason: 'Weather telemetry offline', agentType: 'irrigation' }
              ],
              completedTasks: []
            }
          }
        });
      }
      if (url.startsWith('/agents/activity')) {
        return Promise.resolve({
          data: {
            success: true,
            total: 1,
            page: 1,
            totalPages: 1,
            data: [
              {
                _id: 'act_1',
                agentId: 'crop_health',
                agentType: 'crop_health',
                taskId: '507f1f77bcf86cd799439011',
                eventType: 'TASK_EXECUTED',
                observation: 'Inspect Cotton Leaves',
                reasoningSummary: 'Verified leaf scan',
                action: { toolName: 'createFarmTask', summary: 'Follow-up task' },
                status: 'VERIFIED',
                approvalRequired: false,
                createdAt: new Date().toISOString()
              }
            ]
          }
        });
      }
      if (url === '/agents/policies') {
        return Promise.resolve({ data: { success: true, data: { autoAlertsEnabled: true, autoRemindersEnabled: true, autoTaskCreationEnabled: false, expertConsultationPolicy: 'ALWAYS_ASK', externalActionsEnabled: false } } });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    });

    postMock.mockResolvedValue({ data: { success: true, message: 'Agent task executed and completed successfully.', data: { status: 'COMPLETED' } } });

    render(
      <MemoryRouter>
        <FarmAgents />
      </MemoryRouter>
    );

    // Wait for all 5 agent cards
    await waitFor(() => {
      expect(screen.getByTestId('agent-card-farm_monitoring')).toBeTruthy();
      expect(screen.getByTestId('agent-card-crop_health')).toBeTruthy();
      expect(screen.getByTestId('agent-card-irrigation')).toBeTruthy();
      expect(screen.getByTestId('agent-card-market')).toBeTruthy();
      expect(screen.getByTestId('agent-card-planning')).toBeTruthy();
    });

    // Verify honest status labels (Limited Data & Unavailable)
    expect(screen.getByText('Limited Data')).toBeTruthy();
    expect(screen.getByText('Unavailable')).toBeTruthy();

    // Verify actionable Start & Retry buttons + Failure reason
    expect(screen.getByText('Weather telemetry offline')).toBeTruthy();
    const startBtn = screen.getByRole('button', { name: /Start/i });
    fireEvent.click(startBtn);
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/agents/tasks/507f1f77bcf86cd799439011/start');
    });

    const retryBtn = screen.getByRole('button', { name: /Retry/i });
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/agents/tasks/507f1f77bcf86cd799439012/retry');
    });

    // Switch to Audit Log tab and verify linked Task ID
    fireEvent.click(screen.getByRole('button', { name: /Agent Activity Audit Log/i }));
    await waitFor(() => {
      expect(screen.getByText('#439011')).toBeTruthy();
      expect(screen.getByText('TASK_EXECUTED')).toBeTruthy();
    });
  });

  it('FarmCopilot mounts inline VoiceAssistant without fixed bottom-right overlay overlapping composer', async () => {
    getMock.mockImplementation((url: string) => {
      if (url === '/auth/me') return Promise.resolve({ data: { success: true, user: { farms: [] } } });
      if (url.includes('/copilot/context')) {
        return Promise.resolve({
          data: {
            success: true,
            context: {
              farm: { name: 'Pune Farm', crops: [{ name: 'Sugarcane' }], location: { district: 'Pune' } },
              weather: { available: false },
              soil: { available: false },
              disease: { available: false },
              market: { available: false },
            }
          }
        });
      }
      return Promise.resolve({ data: { success: true, insights: [], tasks: [], schedule: [] } });
    });

    const { container } = render(
      <MemoryRouter>
        <FarmCopilot />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTitle(/Send Query/i)).toBeTruthy();
    });

    // Inline VoiceAssistant exists cleanly in header, while floating overlay class is NOT present
    expect(container.querySelector('.voice-assistant-inline')).toBeTruthy();
    expect(container.querySelector('.voice-assistant-overlay')).toBeNull();
  });

  it('All 12 locale JSON files share exact key parity and mr.json uses authentic Marathi without English market fallbacks', () => {
    const localesDir = path.resolve(__dirname, '../locales');
    const en = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8'));
    const mr = JSON.parse(fs.readFileSync(path.join(localesDir, 'mr.json'), 'utf8'));

    const flatten = (obj: any, prefix = ''): Record<string, any> => {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(obj || {})) {
        const nk = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, nk));
        else out[nk] = v;
      }
      return out;
    };

    const enFlat = flatten(en);
    const mrFlat = flatten(mr);

    const localeFiles = ['en', 'hi', 'gu', 'mr', 'pa', 'bn', 'ta', 'te', 'kn', 'ml', 'or', 'as'];
    for (const code of localeFiles) {
      const content = flatten(JSON.parse(fs.readFileSync(path.join(localesDir, `${code}.json`), 'utf8')));
      for (const k of Object.keys(enFlat)) {
        expect(content[k], `Missing ${k} in ${code}.json`).toBeDefined();
      }
    }

    // Verify Marathi market keys and core UI are NOT left in English
    const mrVerbatimEn = Object.keys(enFlat).filter(
      k => mrFlat[k] === enFlat[k] && /[a-zA-Z]{2,}/.test(String(enFlat[k]))
    );
    expect(mrVerbatimEn).toEqual([]);
    // Verify genuine Marathi vocabulary (not Hindi copy) in key UI navigation & copilot strings
    expect(mr.nav.weather).toBe('हवामान अंदाज');
    expect(mr.nav.tasks).toBe('आजची कामे');
    expect(mr.agents.title).toBe('फार्म AI एजंट्स');
    expect(mr.organizations.create_title).toBe('नवीन संस्था तयार करा');
  });
});
