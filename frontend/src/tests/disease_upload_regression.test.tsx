// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CameraSource } from '@capacitor/camera';

const getPhotoMock = vi.fn();
const postMock = vi.fn();
const getMock = vi.fn();

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => true,
  },
}));

vi.mock('@capacitor/camera', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/camera')>();
  return {
    ...actual,
    Camera: {
      checkPermissions: vi.fn(),
      requestPermissions: vi.fn(),
      getPhoto: (...args: any[]) => getPhotoMock(...args),
    },
  };
});

vi.mock('@capacitor/share', () => ({ Share: { canShare: vi.fn(), share: vi.fn() } }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: vi.fn() } }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile: vi.fn() }, Directory: { Cache: 'CACHE' } }));

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    api: {
      get: (...args: any[]) => getMock(...args),
      post: (...args: any[]) => postMock(...args),
    },
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    token: 'jwt-test-token',
    user: { id: 'u-1', name: 'Ramesh Patel', role: 'farmer' },
  }),
}));

vi.mock('../context/NotificationContext', () => ({
  useNotification: () => ({ notify: vi.fn() }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, opts?: any) => opts?.defaultValue || k,
    i18n: { language: 'en' },
  }),
}));

vi.mock('../components/voice/VoiceInputButton', () => ({ VoiceInputButton: () => null }));
vi.mock('../components/ReportPreviewModal', () => ({ ReportPreviewModal: () => null }));

import { DiseaseDetection } from '../pages/DiseaseDetection';

describe('THE KHEDUT — Crop Health Android Photo Picker & Upload Regression', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    globalThis.fetch = vi.fn().mockResolvedValue({
      blob: async () => new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' }),
    } as any);
    getMock.mockResolvedValue({ data: { success: true, farms: [] } });
    postMock.mockResolvedValue({
      data: {
        success: true,
        assessment: {
          id: 'scan-123',
          crop: 'Cotton',
          condition: 'POSSIBLE_DISEASE',
          diseaseName: 'Cotton Leaf Curl',
          scientificName: 'Begomovirus',
          localName: 'પાન વળવો',
          severity: 'moderate',
          confidence: 'HIGH',
          confidenceScore: 0.91,
          symptoms: ['Upward leaf curling'],
          causes: ['Whitefly vector'],
          recommendations: ['Use yellow sticky traps'],
        },
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('selects leaf photo via System Photo Picker, shows preview, uploads FormData, and renders AI analysis', async () => {
    getPhotoMock.mockResolvedValueOnce({
      webPath: 'https://localhost/_capacitor_file_/cotton_leaf.jpg',
      format: 'jpeg',
    });

    render(
      <MemoryRouter>
        <DiseaseDetection />
      </MemoryRouter>
    );

    const galleryBtn = await screen.findByText(/Open Gallery/i);
    fireEvent.click(galleryBtn);

    await waitFor(() => {
      expect(getPhotoMock).toHaveBeenCalledWith(
        expect.objectContaining({
          source: CameraSource.Photos,
          saveToGallery: false,
        })
      );
    });

    const previewImg = (await screen.findByAltText('Leaf preview')) as HTMLImageElement;
    expect(previewImg.src).toContain('cotton_leaf.jpg');

    const scanBtn = screen.getByText('disease.uploader.btn_scan');
    fireEvent.click(scanBtn);

    await waitFor(() => {
      expect(postMock).toHaveBeenCalledTimes(1);
    });

    const [endpoint, body] = postMock.mock.calls[0];
    expect(endpoint).toBe('/diseases/analyze?lang=en');
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('image')).toBeInstanceOf(File);

    await waitFor(() => {
      expect(screen.getByText('Cotton Leaf Curl')).toBeTruthy();
    });
  });
});
