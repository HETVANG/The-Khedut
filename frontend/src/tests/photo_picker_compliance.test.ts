// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CameraSource } from '@capacitor/camera';

const checkPermissionsMock = vi.fn();
const requestPermissionsMock = vi.fn();
const getPhotoMock = vi.fn();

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
      checkPermissions: (...args: any[]) => checkPermissionsMock(...args),
      requestPermissions: (...args: any[]) => requestPermissionsMock(...args),
      getPhoto: (...args: any[]) => getPhotoMock(...args),
    },
  };
});

import { captureOrPickPhoto } from '../services/native/cameraService';

describe('THE KHEDUT — Android System Photo Picker & Permission Policy Compliance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.fetch = vi.fn().mockResolvedValue({
      blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
    } as any);
  });

  it('AndroidManifest removes broad photo/video and external storage permissions', () => {
    const manifestPath = path.resolve(__dirname, '../../android/app/src/main/AndroidManifest.xml');
    const xml = fs.readFileSync(manifestPath, 'utf-8');

    expect(xml).not.toContain('android.permission.READ_MEDIA_IMAGES');
    expect(xml).not.toContain('android.permission.READ_MEDIA_VIDEO');
    expect(xml).not.toContain('android.permission.READ_EXTERNAL_STORAGE');
    expect(xml).not.toContain('android.permission.WRITE_EXTERNAL_STORAGE');
    expect(xml).toContain('android.permission.CAMERA');
    expect(xml).toContain('android.permission.INTERNET');
    expect(xml).toContain('android.permission.POST_NOTIFICATIONS');
  });

  it('uses System Photo Picker (CameraSource.Photos) without requesting camera or storage permissions', async () => {
    getPhotoMock.mockResolvedValueOnce({
      webPath: 'https://localhost/_capacitor_file_/photo.png',
      format: 'png',
    });

    const result = await captureOrPickPhoto({ source: 'photos' });

    expect(checkPermissionsMock).not.toHaveBeenCalled();
    expect(requestPermissionsMock).not.toHaveBeenCalled();
    expect(getPhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: CameraSource.Photos,
        saveToGallery: false,
      })
    );
    expect(result.cancelled).toBe(false);
    expect(result.error).toBeUndefined();
    expect(result.file).toBeInstanceOf(File);
    expect(result.file?.type).toBe('image/jpeg');
    expect(result.previewUrl).toBe('https://localhost/_capacitor_file_/photo.png');
  });

  it('requests only camera permission (never photos) when capturing via device camera', async () => {
    checkPermissionsMock.mockResolvedValueOnce({ camera: 'prompt', photos: 'granted' });
    requestPermissionsMock.mockResolvedValueOnce({ camera: 'granted', photos: 'granted' });
    getPhotoMock.mockResolvedValueOnce({
      webPath: 'https://localhost/_capacitor_file_/cam.jpg',
      format: 'jpeg',
    });

    const result = await captureOrPickPhoto({ source: 'camera' });

    expect(requestPermissionsMock).toHaveBeenCalledWith({ permissions: ['camera'] });
    expect(getPhotoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: CameraSource.Camera,
        saveToGallery: false,
      })
    );
    expect(result.file).toBeInstanceOf(File);
  });

  it('infers image MIME type cleanly when blob type is empty on Android webPath fetch', async () => {
    (globalThis.fetch as any).mockResolvedValueOnce({
      blob: async () => new Blob([new Uint8Array([9, 8, 7])], { type: '' }),
    });
    getPhotoMock.mockResolvedValueOnce({
      webPath: 'https://localhost/_capacitor_file_/leaf.webp',
      format: 'webp',
    });

    const result = await captureOrPickPhoto({ source: 'photos' });

    expect(result.file?.name.endsWith('.webp')).toBe(true);
    expect(result.file?.type).toBe('image/webp');
  });
});
