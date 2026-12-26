import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { Position, PermissionStatus } from '@capacitor/geolocation';

export interface DeviceCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  altitude?: number | null;
}

export type LocationSource = 'gps' | 'manual' | 'profile' | 'fallback';

export interface ActiveLocation {
  latitude: number;
  longitude: number;
  address: string;
  village?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
  source: LocationSource;
  updatedAt?: string;
}

export const DEFAULT_FALLBACK_LOCATION: ActiveLocation = {
  latitude: 22.3039,
  longitude: 70.8022,
  address: 'Rajkot, Gujarat (Default Reference Zone)',
  city: 'Rajkot',
  district: 'Rajkot',
  state: 'Gujarat',
  country: 'IN',
  source: 'fallback',
};

export interface DeviceLocationResult {
  coords: DeviceCoordinates | null;
  error?: string;
  isPermissionDenied?: boolean;
  isLocationDisabled?: boolean;
  isTimeout?: boolean;
  isUnavailable?: boolean;
}

const LOCATION_STORAGE_KEY = 'selectedLocation';

/**
 * Formats a concise human-readable label showing district, state and country where available.
 */
export function formatLocationLabel(parts: {
  village?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
}): string {
  const locality = parts.village || parts.city || '';
  const ordered = [locality, parts.district, parts.state, parts.country].filter(Boolean);
  const unique = Array.from(new Set(ordered));
  if (unique.length > 0) {
    return unique.join(', ');
  }
  if (parts.address) {
    return parts.address;
  }
  if (typeof parts.latitude === 'number' && typeof parts.longitude === 'number') {
    return `${parts.latitude.toFixed(3)}, ${parts.longitude.toFixed(3)}`;
  }
  return 'Location not set';
}

/**
 * Loads saved location from localStorage or user profile without silently masking fallback origin.
 */
export function loadSavedLocation(userFarmLocation?: any): ActiveLocation {
  try {
    const saved = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      const lat = Number(parsed?.latitude);
      const lon = Number(parsed?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        const isLegacyDefault =
          !parsed.source &&
          Math.abs(lat - 22.3039) < 0.001 &&
          Math.abs(lon - 70.8022) < 0.001 &&
          String(parsed.address || '').includes('Default Farming Zone');

        const source: LocationSource = isLegacyDefault
          ? 'fallback'
          : (parsed.source as LocationSource) || 'manual';

        return {
          latitude: lat,
          longitude: lon,
          address: parsed.address || formatLocationLabel({ ...parsed, latitude: lat, longitude: lon }),
          village: parsed.village || '',
          city: parsed.city || '',
          district: parsed.district || '',
          state: parsed.state || '',
          country: parsed.country || 'IN',
          source,
          updatedAt: parsed.updatedAt,
        };
      }
    }
  } catch {
    // Ignore malformed stored location JSON
  }

  if (
    userFarmLocation &&
    Number.isFinite(Number(userFarmLocation.latitude)) &&
    Number.isFinite(Number(userFarmLocation.longitude))
  ) {
    return {
      latitude: Number(userFarmLocation.latitude),
      longitude: Number(userFarmLocation.longitude),
      address:
        userFarmLocation.address ||
        formatLocationLabel({
          ...userFarmLocation,
          latitude: Number(userFarmLocation.latitude),
          longitude: Number(userFarmLocation.longitude),
        }),
      village: userFarmLocation.village || '',
      city: userFarmLocation.city || '',
      district: userFarmLocation.district || '',
      state: userFarmLocation.state || '',
      country: userFarmLocation.country || 'IN',
      source: 'profile',
    };
  }

  return { ...DEFAULT_FALLBACK_LOCATION };
}

/**
 * Persists user-confirmed or GPS-resolved location to localStorage (does not save silent defaults as explicit choices).
 */
export function persistLocation(location: ActiveLocation): void {
  try {
    localStorage.setItem(
      LOCATION_STORAGE_KEY,
      JSON.stringify({
        ...location,
        updatedAt: location.updatedAt || new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Retrieve device geographic coordinates.
 * On Android, uses @capacitor/geolocation with runtime fine/coarse permission checks.
 * On web, falls back cleanly to navigator.geolocation.
 */
export async function getDeviceLocation(options?: {
  enableHighAccuracy?: boolean;
  timeout?: number;
}): Promise<DeviceLocationResult> {
  const enableHighAccuracy = options?.enableHighAccuracy ?? true;
  const timeout = options?.timeout ?? 12000;

  if (Capacitor.isNativePlatform()) {
    try {
      // 1. Check current permissions
      let perms: PermissionStatus = await Geolocation.checkPermissions();

      if (perms.location === 'prompt' || perms.location === 'prompt-with-rationale') {
        perms = await Geolocation.requestPermissions({ permissions: ['location'] });
      }

      if (perms.location === 'denied') {
        return {
          coords: null,
          isPermissionDenied: true,
          error: 'Location permission denied. Please grant location access in device Settings to view localized weather and Mandi prices.'
        };
      }

      // 2. Fetch current coordinates with timeout
      const position: Position = await Geolocation.getCurrentPosition({
        enableHighAccuracy,
        timeout,
        maximumAge: 60000,
      });

      return {
        coords: {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          altitude: position.coords.altitude,
        }
      };
    } catch (err: any) {
      const msg = err?.message?.toLowerCase() || '';
      console.warn('[NativeLocation] Geolocation error:', err);

      if (msg.includes('disabled') || msg.includes('location services') || msg.includes('gps')) {
        return {
          coords: null,
          isLocationDisabled: true,
          error: 'Device location (GPS) is turned off. Please turn on location services.'
        };
      }

      if (msg.includes('denied') || msg.includes('permission')) {
        return {
          coords: null,
          isPermissionDenied: true,
          error: 'Location access was not granted.'
        };
      }

      if (msg.includes('timeout') || msg.includes('timed out')) {
        return {
          coords: null,
          isTimeout: true,
          error: 'Location request timed out. Please check GPS signal or select your district manually.'
        };
      }

      if (msg.includes('unavailable')) {
        return {
          coords: null,
          isUnavailable: true,
          error: 'Location service is temporarily unavailable. You can choose your district manually.'
        };
      }

      return {
        coords: null,
        error: err?.message || 'Unable to retrieve location coordinates.'
      };
    }
  }

  // Web fallback using standard navigator.geolocation
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({
        coords: null,
        error: 'Geolocation is not supported by this browser.'
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coords: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            altitude: pos.coords.altitude,
          }
        });
      },
      (err) => {
        let errorMsg = 'Failed to retrieve location.';
        let isDenied = false;
        let isTimeout = false;
        let isUnavailable = false;
        if (err.code === err.PERMISSION_DENIED) {
          errorMsg = 'Location permission was denied.';
          isDenied = true;
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          errorMsg = 'Location information is unavailable.';
          isUnavailable = true;
        } else if (err.code === err.TIMEOUT) {
          errorMsg = 'Location request timed out.';
          isTimeout = true;
        }
        resolve({
          coords: null,
          isPermissionDenied: isDenied,
          isTimeout,
          isUnavailable,
          error: errorMsg,
        });
      },
      { enableHighAccuracy, timeout, maximumAge: 60000 }
    );
  });
}
