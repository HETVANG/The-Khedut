import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  CloudSun, 
  Sun, 
  CloudRain, 
  Wind, 
  Droplets, 
  AlertTriangle, 
  RefreshCw, 
  MapPin, 
  Calendar, 
  ShieldCheck, 
  Activity, 
  ArrowLeft,
  Navigation,
  Search,
  X,
  Check
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import {
  getDeviceLocation,
  loadSavedLocation,
  persistLocation,
  formatLocationLabel
} from '../services/native/locationService';
import type { ActiveLocation } from '../services/native/locationService';

const QUICK_AGRICULTURAL_CENTERS = [
  { city: 'Rajkot', district: 'Rajkot', state: 'Gujarat', lat: 22.3039, lon: 70.8022 },
  { city: 'Ahmedabad', district: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lon: 72.5714 },
  { city: 'Surat', district: 'Surat', state: 'Gujarat', lat: 21.1702, lon: 72.8311 },
  { city: 'Karnal', district: 'Karnal', state: 'Haryana', lat: 29.6857, lon: 76.9905 },
  { city: 'Nagpur', district: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lon: 79.0882 },
  { city: 'Ludhiana', district: 'Ludhiana', state: 'Punjab', lat: 30.9010, lon: 75.8573 },
  { city: 'Indore', district: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lon: 75.8577 },
  { city: 'Nashik', district: 'Nashik', state: 'Maharashtra', lat: 19.9975, lon: 73.7898 }
];

export const Weather: React.FC = () => {
  const { user, setFarmLocationLocally } = useAuth();
  const { t, i18n } = useTranslation();

  const [weatherData, setWeatherData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [locationNotice, setLocationNotice] = useState<{
    type: 'denied' | 'timeout' | 'unavailable' | 'info' | 'error';
    message: string;
  } | null>(null);

  const [activeLocation, setActiveLocation] = useState<ActiveLocation>(() =>
    loadSavedLocation(user?.farmLocation)
  );
  const [refreshNonce, setRefreshNonce] = useState<number>(0);
  const locationSeqRef = useRef<number>(0);

  const [showLocationModal, setShowLocationModal] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchingLocation, setSearchingLocation] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<any[]>([]);

  const applyAndSaveLocation = async (newLoc: ActiveLocation, syncBackend: boolean = true, incrementSeq: boolean = true) => {
    if (incrementSeq) {
      locationSeqRef.current += 1;
    }
    const withTimestamp: ActiveLocation = {
      ...newLoc,
      updatedAt: new Date().toISOString()
    };
    setActiveLocation(withTimestamp);
    if (withTimestamp.source !== 'fallback') {
      persistLocation(withTimestamp);
    }
    if (syncBackend && user && withTimestamp.source !== 'fallback') {
      setFarmLocationLocally(withTimestamp);
      try {
        await api.put('/auth/settings', {
          language: i18n.language,
          theme: user.settings?.theme || 'light',
          farmLocation: withTimestamp
        });
      } catch (saveErr) {
        console.warn('[Weather] Could not persist farmLocation to user profile:', saveErr);
      }
    }
  };

  const handleDetectGps = async (isAutoOnMount: boolean = false) => {
    const requestSeq = ++locationSeqRef.current;
    setLocating(true);
    setLocationNotice(null);
    const result = await getDeviceLocation({ enableHighAccuracy: true, timeout: 10000 });

    if (locationSeqRef.current !== requestSeq) {
      setLocating(false);
      return;
    }

    if (!result.coords) {
      setLocating(false);
      if (result.isPermissionDenied) {
        setLocationNotice({
          type: 'denied',
          message:
            result.error ||
            'Location permission was denied. Please enable browser/device location access or select your district manually.'
        });
      } else if (result.isTimeout) {
        setLocationNotice({
          type: 'timeout',
          message:
            result.error ||
            'GPS location request timed out. Showing available reference/saved location — please retry or pick a location manually.'
        });
      } else if (result.isLocationDisabled || result.isUnavailable) {
        setLocationNotice({
          type: 'unavailable',
          message:
            result.error ||
            'Device location is currently unavailable. Please choose your village/district manually.'
        });
      } else if (!isAutoOnMount || activeLocation.source === 'fallback') {
        setLocationNotice({
          type: 'error',
          message: result.error || 'Could not detect GPS coordinates automatically.'
        });
      }
      return;
    }

    const { latitude, longitude } = result.coords;
    try {
      const geoRes = await api.get(`/weather/reverse-geocode?lat=${latitude}&lon=${longitude}`);
      if (locationSeqRef.current !== requestSeq) return;
      const d = geoRes.data || {};
      const resolvedLabel = formatLocationLabel({
        village: d.village,
        city: d.city,
        district: d.district,
        state: d.state,
        country: d.country || 'IN',
        address: d.displayName,
        latitude,
        longitude
      });

      await applyAndSaveLocation({
        latitude,
        longitude,
        address: resolvedLabel,
        village: d.village || '',
        city: d.city || '',
        district: d.district || '',
        state: d.state || '',
        country: d.country || 'IN',
        source: 'gps'
      }, true, false);
      setLocationNotice(null);
    } catch (geoErr) {
      if (locationSeqRef.current !== requestSeq) return;
      console.warn('[Weather] Reverse geocoding failed after GPS fix:', geoErr);
      await applyAndSaveLocation({
        latitude,
        longitude,
        address: `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`,
        source: 'gps'
      }, true, false);
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    if (activeLocation.source === 'fallback') {
      void handleDetectGps(true);
    }
  }, []);

  const handleSearchLocation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSuggestions([]);
      setSearchError(null);
      return;
    }
    setSearchingLocation(true);
    setSearchError(null);
    try {
      const res = await api.get(`/weather/geocode?query=${encodeURIComponent(q)}`);
      if (res.data?.success && Array.isArray(res.data.suggestions)) {
        setSuggestions(res.data.suggestions);
      } else {
        setSuggestions([]);
      }
    } catch (err: any) {
      setSearchError(err?.response?.data?.message || 'Unable to search locations right now.');
    } finally {
      setSearchingLocation(false);
    }
  };

  const fetchWeather = async (forceRefresh: boolean = false) => {
    setLoading(true);
    setError(null);
    try {
      const cacheBust = forceRefresh ? `&_t=${Date.now()}` : '';
      const res = await api.get(
        `/weather?lat=${activeLocation.latitude}&lon=${activeLocation.longitude}&lang=${i18n.language}${cacheBust}`
      );
      if (res.data?.success && res.data.weather) {
        setWeatherData(res.data.weather);
      } else {
        setError(t('weather.telemetry_unavailable', 'Live weather data unavailable for this location.'));
      }
    } catch (err: any) {
      console.error('[Weather Page Error]', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load weather telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchWeather(refreshNonce > 0);
  }, [activeLocation.latitude, activeLocation.longitude, activeLocation.updatedAt, refreshNonce, i18n.language]);

  const getWeatherIcon = (condition: string = '') => {
    const cond = condition.toLowerCase();
    if (cond.includes('rain') || cond.includes('drizzle') || cond.includes('shower')) {
      return <CloudRain className="w-10 h-10 text-blue-500" />;
    }
    if (cond.includes('cloud')) {
      return <CloudSun className="w-10 h-10 text-amber-500" />;
    }
    if (cond.includes('storm')) {
      return <AlertTriangle className="w-10 h-10 text-red-500" />;
    }
    return <Sun className="w-10 h-10 text-amber-500" />;
  };

  const isSuitableForSpray = (weather: any): boolean => {
    if (!weather?.current) return false;
    const { rainProb, windSpeed } = weather.current;
    // Favorable if low rain chance (<40%) and gentle wind (<10 km/h)
    return (rainProb || 0) < 40 && (windSpeed || 0) < 12;
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto text-left pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-dark-800">
        <div>
          <div className="flex items-center gap-2">
            <Link 
              to="/dashboard"
              className="p-1.5 rounded-xl text-slate-500 hover:text-slate-800 dark:hover:text-dark-100 hover:bg-slate-100 dark:hover:bg-dark-800 transition-colors"
              title={t('common.back') || 'Back to Dashboard'}
            >
              <ArrowLeft size={18} />
            </Link>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-slate-800 dark:text-dark-100 tracking-tight">
              {t('weather.title') || 'Weather Forecast & Spray Advisory'}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-dark-400 mt-1 pl-8">
            {t('weather.subtitle') || 'Hyper-local agricultural weather forecasts, spray suitability radar, and precipitation tracking.'}
          </p>
        </div>

        {/* Location & Refresh Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-8 sm:pl-0">
          <button
            type="button"
            onClick={() => setShowLocationModal(true)}
            className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-dark-900 border border-slate-200 dark:border-dark-800 hover:border-brand-500 rounded-xl text-xs font-semibold text-slate-700 dark:text-dark-200 shadow-2xs max-w-[280px] transition-colors"
            title="Click to select or change district/location"
          >
            <MapPin size={14} className="text-brand-600 shrink-0" />
            <span className="truncate">{activeLocation.address}</span>
            <span
              className={`shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md ${
                activeLocation.source === 'gps'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : activeLocation.source === 'manual'
                  ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                  : activeLocation.source === 'profile'
                  ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
              }`}
            >
              {activeLocation.source === 'gps'
                ? 'GPS'
                : activeLocation.source === 'manual'
                ? 'Manual'
                : activeLocation.source === 'profile'
                ? 'Saved'
                : 'Fallback'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleDetectGps(false)}
            disabled={locating}
            className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-50 min-h-[38px] flex items-center gap-1.5"
            title="Detect current farm location via GPS"
          >
            <Navigation size={14} className={locating ? 'animate-pulse' : ''} />
            <span>{locating ? 'Locating...' : 'Use GPS'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLocationModal(true)}
            className="px-3 py-2 bg-white dark:bg-dark-900 border border-slate-200 dark:border-dark-800 rounded-xl text-xs font-bold text-slate-700 dark:text-dark-200 hover:bg-slate-50 dark:hover:bg-dark-800 transition-colors min-h-[38px] flex items-center gap-1.5"
          >
            <Search size={14} />
            <span>Change</span>
          </button>

          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            disabled={loading}
            className="p-2 bg-white dark:bg-dark-900 border border-slate-200 dark:border-dark-800 rounded-xl text-slate-600 dark:text-dark-300 hover:text-brand-600 dark:hover:text-brand-400 hover:bg-slate-50 dark:hover:bg-dark-800 transition-colors disabled:opacity-50 shadow-2xs min-h-[38px] min-w-[38px] flex items-center justify-center"
            title={t('common.refresh', 'Refresh Weather')}
            aria-label="Refresh Weather"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin text-brand-600' : ''} />
          </button>
        </div>
      </div>

      {/* Location Provenance & Permission Feedback */}
      {(locationNotice || activeLocation.source === 'fallback') && (
        <div
          role="status"
          className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            locationNotice?.type === 'denied' || locationNotice?.type === 'error'
              ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800/50 dark:text-amber-200'
              : 'bg-slate-100 border-slate-200 text-slate-700 dark:bg-dark-900 dark:border-dark-800 dark:text-dark-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-bold">
                {locationNotice
                  ? locationNotice.message
                  : 'Showing fallback reference coordinates (Rajkot, Gujarat) until GPS or a manual district is chosen.'}
              </p>
              <p className="text-[11px] opacity-80 mt-0.5">
                Active coordinates: {activeLocation.latitude.toFixed(4)}°N, {activeLocation.longitude.toFixed(4)}°E
                {activeLocation.district || activeLocation.state
                  ? ` • ${[activeLocation.district, activeLocation.state, activeLocation.country].filter(Boolean).join(', ')}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleDetectGps(false)}
              disabled={locating}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors"
            >
              Retry GPS
            </button>
            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-dark-800 border border-slate-300 dark:border-dark-700 font-bold text-xs hover:bg-slate-50 transition-colors"
            >
              Select Manually
            </button>
          </div>
        </div>
      )}

      {/* Weather Content */}
      {loading ? (
        <div className="py-24 flex flex-col items-center justify-center gap-3">
          <div className="w-10 h-10 border-4 border-t-transparent border-brand-500 rounded-full animate-spin"></div>
          <p className="text-xs font-bold text-slate-500 dark:text-dark-400">
            {t('weather.fetching', 'Fetching live weather data...')}
          </p>
        </div>
      ) : error || !weatherData?.current ? (
        <div className="p-8 bg-white dark:bg-dark-900 rounded-3xl border border-slate-200 dark:border-dark-800 text-center space-y-4 max-w-md mx-auto shadow-sm">
          <div className="w-14 h-14 bg-amber-50 dark:bg-amber-950/30 text-amber-600 rounded-full flex items-center justify-center mx-auto">
            <AlertTriangle size={28} />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-slate-800 dark:text-dark-100">
              {t('weather.telemetry_unavailable', 'Live weather data unavailable')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-dark-400 mt-1">
              {error || t('weather.unavailable_desc', 'Select your district or verify your connection to view local weather.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="btn-primary py-2.5 px-6 text-xs font-bold mx-auto"
          >
            <RefreshCw size={14} />
            <span>{t('common.retry') || 'Retry'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Alerts Banner */}
          {weatherData.alerts && weatherData.alerts.length > 0 && weatherData.alerts[0].type !== 'none' && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-4 rounded-2xl flex items-start gap-3 text-amber-900 dark:text-amber-200">
              <AlertTriangle size={20} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  {weatherData.alerts[0].type.toUpperCase()} ALERT
                </h4>
                <p className="text-xs mt-0.5 font-medium leading-relaxed">
                  {weatherData.alerts[0].message}
                </p>
              </div>
            </div>
          )}

          {/* Primary Weather Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Current Weather Card */}
            <div className="lg:col-span-2 bg-gradient-to-br from-brand-700 via-brand-600 to-emerald-800 text-white rounded-3xl p-6 sm:p-8 shadow-md relative overflow-hidden flex flex-col justify-between">
              <div className="flex items-start justify-between gap-4 z-10">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-200 bg-white/10 px-2.5 py-1 rounded-full border border-white/20">
                    {weatherData.source || 'Live Agricultural Telemetry'}
                  </span>
                  <div className="flex items-baseline gap-3 mt-4">
                    <span className="text-5xl sm:text-6xl font-black tracking-tight">
                      {weatherData.current.temp}°C
                    </span>
                    <span className="text-lg font-bold text-emerald-100 uppercase">
                      {t(`weather.${(weatherData.current.condition || '').toLowerCase()}`, weatherData.current.condition || '')}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-emerald-100 mt-1">
                    {weatherData.current.description}
                  </p>
                </div>
                <div className="p-3 bg-white/10 backdrop-blur-md rounded-2xl border border-white/20 shrink-0">
                  {getWeatherIcon(weatherData.current.condition)}
                </div>
              </div>

              {/* Weather Telemetry Matrix */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-8 pt-6 border-t border-white/15 z-10">
                <div className="bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-1.5 text-emerald-200 text-[10px] font-bold uppercase">
                    <Droplets size={12} />
                    <span>{t('dashboard.humidity') || 'Humidity'}</span>
                  </div>
                  <span className="text-lg font-extrabold mt-1 block">
                    {weatherData.current.humidity}%
                  </span>
                </div>

                <div className="bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-1.5 text-emerald-200 text-[10px] font-bold uppercase">
                    <CloudRain size={12} />
                    <span>{t('dashboard.rain') || 'Rain Chance'}</span>
                  </div>
                  <span className="text-lg font-extrabold mt-1 block">
                    {weatherData.current.rainProb}%
                  </span>
                </div>

                <div className="bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-1.5 text-emerald-200 text-[10px] font-bold uppercase">
                    <Wind size={12} />
                    <span>{t('weather.wind', 'Wind Speed')}</span>
                  </div>
                  <span className="text-lg font-extrabold mt-1 block">
                    {weatherData.current.windSpeed} km/h
                  </span>
                </div>

                <div className="bg-white/10 backdrop-blur-xs p-3 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-1.5 text-emerald-200 text-[10px] font-bold uppercase">
                    <Activity size={12} />
                    <span>Air Quality</span>
                  </div>
                  <span className="text-lg font-extrabold mt-1 block">
                    {weatherData.current.aqi || 45} AQI
                  </span>
                </div>
              </div>
            </div>

            {/* Spray Suitability & Agronomic Advisory Card */}
            <div className="bg-white dark:bg-dark-900 border border-slate-200/80 dark:border-dark-800 rounded-3xl p-6 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-dark-800">
                  <ShieldCheck size={18} className="text-brand-600 dark:text-brand-400" />
                  <h3 className="font-extrabold text-sm text-slate-800 dark:text-dark-100">
                    {t('weather.advisory_title') || 'Field Spraying Conditions'}
                  </h3>
                </div>

                <div className="mt-4 space-y-3">
                  <div className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                    isSuitableForSpray(weatherData)
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/40'
                      : 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/40'
                  }`}>
                    <div className={`w-3 h-3 rounded-full shrink-0 ${isSuitableForSpray(weatherData) ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    <span className="text-xs font-bold">
                      {isSuitableForSpray(weatherData) 
                        ? (t('weather.suitable_for_spray') || 'Favorable for pesticide/fertilizer spraying')
                        : (t('weather.unsuitable_spray') || 'Unfavorable for spraying (high wind or rain risk)')}
                    </span>
                  </div>

                  {weatherData.aiAdvice && (
                    <div className="p-3.5 bg-slate-50 dark:bg-dark-850 rounded-2xl border border-slate-200/60 dark:border-dark-750 text-xs text-slate-700 dark:text-dark-200 leading-relaxed font-medium">
                      <p className="font-bold text-[10px] uppercase text-brand-700 dark:text-brand-400 mb-1">
                        Agronomic Advisory
                      </p>
                      {weatherData.aiAdvice}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-dark-800 flex items-center justify-between text-[11px] text-slate-400 font-medium">
                <span>
                  {weatherData.fetchedAt && !Number.isNaN(new Date(weatherData.fetchedAt).getTime())
                    ? t('weather.updated_at', 'Updated: {{time}}', {
                        time: new Date(weatherData.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                      })
                    : t('weather.update_time_unavailable', 'Update time unavailable')}
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{weatherData.freshness}</span>
              </div>
            </div>
          </div>

          {/* 7-Day Forecast Section */}
          <div className="bg-white dark:bg-dark-900 border border-slate-200/80 dark:border-dark-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Calendar size={18} className="text-brand-600 dark:text-brand-400" />
                <h3 className="font-extrabold text-base text-slate-800 dark:text-dark-100">
                  {t('weather.forecast_7day') || '7-Day Agronomic Forecast'}
                </h3>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-dark-400">
                Coordinates: {activeLocation.latitude.toFixed(3)}, {activeLocation.longitude.toFixed(3)} ({activeLocation.source.toUpperCase()})
              </span>
            </div>

            {weatherData.forecast && weatherData.forecast.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {weatherData.forecast.map((dayItem: any, idx: number) => (
                  <div 
                    key={idx}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-dark-850 border border-slate-200/60 dark:border-dark-750 flex flex-col items-center justify-between text-center space-y-2 hover:border-brand-300 transition-colors"
                  >
                    <span className="text-xs font-bold text-slate-700 dark:text-dark-200">
                      {idx === 0 ? t('common.today', 'Today') : dayItem.day}
                    </span>
                    <div className="py-1">
                      {getWeatherIcon(dayItem.condition)}
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-dark-400 capitalize truncate w-full">
                      {t(`weather.${(dayItem.condition || '').toLowerCase()}`, dayItem.condition || '')}
                    </span>
                    <div className="text-xs font-extrabold text-slate-800 dark:text-dark-100 pt-1 border-t border-slate-200 dark:border-dark-700 w-full">
                      <span>{dayItem.tempMax}°</span>
                      <span className="text-slate-400 text-[10px] font-normal ml-1">/ {dayItem.tempMin}°</span>
                    </div>
                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                      ☔ {dayItem.rainProb}%
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-4">
                Weekly forecast projection temporarily unavailable.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Manual Location Picker Modal */}
      {showLocationModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Select Weather Location"
        >
          <div className="bg-white dark:bg-dark-900 border border-slate-200 dark:border-dark-800 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-dark-800 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-base text-slate-800 dark:text-dark-100 flex items-center gap-2">
                  <MapPin size={18} className="text-brand-600" />
                  <span>Select Farm or District Location</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-dark-400 mt-0.5">
                  Search any Indian village, city, or district for localized weather.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLocationModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-dark-200"
                aria-label="Close location selector"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <button
                type="button"
                onClick={async () => {
                  setShowLocationModal(false);
                  await handleDetectGps(false);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 hover:bg-emerald-100 transition-colors"
              >
                <Navigation size={15} />
                <span>Detect My Current GPS Location</span>
              </button>

              <form onSubmit={handleSearchLocation} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Enter district, city, or town (e.g. Anand, Surat, Ludhiana)"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-dark-700 bg-slate-50 dark:bg-dark-850 text-xs font-medium text-slate-800 dark:text-dark-100"
                />
                <button
                  type="submit"
                  disabled={searchingLocation}
                  className="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {searchingLocation ? '...' : 'Search'}
                </button>
              </form>

              {searchError && (
                <p className="text-xs text-rose-600 font-semibold">{searchError}</p>
              )}

              <div className="max-h-60 overflow-y-auto space-y-2">
                {suggestions.length > 0 ? (
                  suggestions.map((sug, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onClick={async () => {
                        const label = formatLocationLabel({
                          village: sug.village,
                          city: sug.city,
                          district: sug.district,
                          state: sug.state,
                          country: sug.country || 'IN',
                          latitude: Number(sug.lat),
                          longitude: Number(sug.lon)
                        });
                        await applyAndSaveLocation({
                          latitude: Number(sug.lat),
                          longitude: Number(sug.lon),
                          address: label,
                          village: sug.village || '',
                          city: sug.city || '',
                          district: sug.district || sug.city || '',
                          state: sug.state || '',
                          country: sug.country || 'IN',
                          source: 'manual'
                        });
                        setLocationNotice(null);
                        setShowLocationModal(false);
                      }}
                      className="w-full text-left p-3 rounded-xl border border-slate-100 dark:border-dark-800 hover:border-brand-400 hover:bg-brand-50/40 dark:hover:bg-brand-950/20 flex items-center justify-between transition-colors"
                    >
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-dark-100">
                          {sug.city || sug.village || sug.district || sug.display_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-dark-400">
                          {[sug.district, sug.state, sug.country || 'IN'].filter(Boolean).join(', ')}
                        </p>
                      </div>
                      <Check size={14} className="text-brand-600 opacity-70" />
                    </button>
                  ))
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Major Indian Agricultural Centers
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {QUICK_AGRICULTURAL_CENTERS.map((center) => (
                        <button
                          type="button"
                          key={`${center.city}-${center.state}`}
                          onClick={async () => {
                            await applyAndSaveLocation({
                              latitude: center.lat,
                              longitude: center.lon,
                              address: `${center.district}, ${center.state}, IN`,
                              city: center.city,
                              district: center.district,
                              state: center.state,
                              country: 'IN',
                              source: 'manual'
                            });
                            setLocationNotice(null);
                            setShowLocationModal(false);
                          }}
                          className="p-2.5 text-left rounded-xl border border-slate-200 dark:border-dark-700 hover:border-brand-500 bg-slate-50 dark:bg-dark-850 text-xs font-bold text-slate-700 dark:text-dark-200 transition-colors"
                        >
                          {center.city}
                          <span className="block text-[10px] font-normal text-slate-500">
                            {center.state}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Weather;
