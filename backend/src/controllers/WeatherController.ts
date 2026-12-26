import { Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { WeatherService } from '../services/WeatherService';
import { WeatherHistory } from '../models/WeatherHistory';
import axios from 'axios';

export class WeatherController {
  /**
   * Fetches weather telemetry and translates alerts and agricultural advices
   */
  static async getWeather(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { lat, lon } = req.query;
      const lang = req.query.lang || req.user?.settings?.language || 'en';

      if (!lat || !lon) {
        return res.status(400).json({ success: false, message: 'Latitude and Longitude query parameters are required.' });
      }

      const numLat = Number(lat);
      const numLon = Number(lon);

      if (isNaN(numLat) || isNaN(numLon) || numLat < -90 || numLat > 90 || numLon < -180 || numLon > 180) {
        return res.status(400).json({ success: false, message: 'Latitude must be between -90 and 90 and Longitude between -180 and 180.' });
      }

      const weather = await WeatherService.getWeatherData(
        numLat,
        numLon,
        lang as string
      );

      // Asynchronously log weather history without blocking the HTTP response
      WeatherHistory.create({
        latitude: numLat,
        longitude: numLon,
        temp: weather.current?.temp || 0,
        humidity: weather.current?.humidity || 0,
        description: weather.current?.description || ''
      }).catch((logErr) => {
        console.warn('[Weather Log Warning] Failed to log query:', logErr);
      });

      return res.json({
        success: true,
        weather,
      });
    } catch (error) {
      next(error);
    }
  }

  static async reverseGeocode(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { lat, lon } = req.query;
      if (!lat || !lon) {
        return res.status(400).json({ success: false, message: 'Latitude and Longitude are required.' });
      }

      const numLat = Number(lat);
      const numLon = Number(lon);

      if (isNaN(numLat) || isNaN(numLon) || numLat < -90 || numLat > 90 || numLon < -180 || numLon > 180) {
        return res.status(400).json({ success: false, message: 'Invalid latitude or longitude coordinate values.' });
      }

      const apiKey = process.env.OPENWEATHER_API_KEY;
      if (apiKey) {
        try {
          const url = `http://api.openweathermap.org/geo/1.0/reverse?lat=${numLat}&lon=${numLon}&limit=1&appid=${apiKey}`;
          const geoRes = await axios.get(url, { timeout: 6000 });
          if (geoRes.data && geoRes.data.length > 0) {
            const { name, state, country } = geoRes.data[0];
            // Try quick Nominatim lookup in parallel-safe fallback to preserve district/village detail
            let district = '';
            let village = '';
            try {
              const nomRes = await axios.get(
                `https://nominatim.openstreetmap.org/reverse?lat=${numLat}&lon=${numLon}&format=json&accept-language=en`,
                { headers: { 'User-Agent': 'The-Khedut-Platform/1.0' }, timeout: 4000 }
              );
              const addr = nomRes.data?.address || {};
              district = addr.county || addr.state_district || '';
              village = addr.village || addr.suburb || addr.hamlet || '';
            } catch {
              // Keep OpenWeather locality if Nominatim is unavailable
            }
            const displayParts = [village || name, district, state, country].filter(Boolean);
            return res.json({
              success: true,
              village,
              city: name || '',
              district,
              state: state || '',
              postcode: '',
              country: country || 'IN',
              displayName: Array.from(new Set(displayParts)).join(', ')
            });
          }
        } catch (apiErr) {
          console.warn('[Weather Controller] OpenWeather reverse geocode error:', apiErr);
        }
      }

      // Fallback to Nominatim
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?lat=${numLat}&lon=${numLon}&format=json&accept-language=en`;
        const geoRes = await axios.get(url, {
          headers: { 'User-Agent': 'The-Khedut-Platform/1.0' },
          timeout: 6000
        });
        if (geoRes.data) {
          const address = geoRes.data.address || {};
          const city = address.city || address.town || address.municipality || '';
          const village = address.village || address.suburb || address.hamlet || '';
          const district = address.county || address.state_district || '';
          const state = address.state || '';
          const postcode = address.postcode || '';
          const country = address.country_code?.toUpperCase() || 'IN';
          const displayParts = [village || city || district, district, state, country].filter(Boolean);
          return res.json({
            success: true,
            village,
            city,
            district,
            state,
            postcode,
            country,
            displayName: Array.from(new Set(displayParts)).join(', ')
          });
        }
      } catch (nomErr) {
        console.warn('[Weather Controller] Nominatim reverse geocode error:', nomErr);
      }

      return res.json({
        success: true,
        village: '',
        city: '',
        district: '',
        state: '',
        postcode: '',
        country: 'IN',
        displayName: `${numLat.toFixed(3)}, ${numLon.toFixed(3)}`,
        fallbackAddress: true
      });
    } catch (error) {
      next(error);
    }
  }

  static async geocode(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { query } = req.query;
      if (!query) {
        return res.status(400).json({ success: false, message: 'Query parameter is required.' });
      }

      const apiKey = process.env.OPENWEATHER_API_KEY;
      if (apiKey) {
        try {
          const url = `http://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(query as string)},IN&limit=5&appid=${apiKey}`;
          const geoRes = await axios.get(url, { timeout: 6000 });
          if (geoRes.data && geoRes.data.length > 0) {
            const suggestions = geoRes.data.map((item: any) => ({
              display_name: `${item.name}, ${item.state || ''}, ${item.country}`,
              village: '',
              city: item.name,
              district: item.name,
              state: item.state || '',
              postcode: '',
              country: item.country,
              lat: item.lat,
              lon: item.lon
            }));
            return res.json({ success: true, suggestions });
          }
        } catch (apiErr) {
          console.warn('[Weather Controller] OpenWeather geocode error:', apiErr);
        }
      }

      // Fallback to Nominatim
      try {
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query as string)}&format=json&limit=5&countrycodes=in&accept-language=en&addressdetails=1`;
        const geoRes = await axios.get(url, {
          headers: { 'User-Agent': 'The-Khedut-Platform/1.0' },
          timeout: 6000
        });
        if (geoRes.data && geoRes.data.length > 0) {
          const suggestions = geoRes.data.map((item: any) => {
            const address = item.address || {};
            const city = address.city || address.town || address.municipality || '';
            const village = address.village || address.suburb || address.hamlet || '';
            const district = address.county || address.state_district || '';
            const state = address.state || '';
            const postcode = address.postcode || '';
            return {
              display_name: item.display_name,
              village,
              city,
              district,
              state,
              postcode,
              country: address.country_code?.toUpperCase() || 'IN',
              lat: Number(item.lat),
              lon: Number(item.lon)
            };
          });
          return res.json({ success: true, suggestions });
        }
      } catch (nomErr) {
        console.warn('[Weather Controller] Nominatim geocode error:', nomErr);
      }

      // Default static suggestions list for Indian farming regions
      const localSuggestions = [
        { city: 'Ahmedabad', district: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lon: 72.5714 },
        { city: 'Surat', district: 'Surat', state: 'Gujarat', lat: 21.1702, lon: 72.8311 },
        { city: 'Vadodara', district: 'Vadodara', state: 'Gujarat', lat: 22.3072, lon: 73.1812 },
        { city: 'Anand', district: 'Anand', state: 'Gujarat', lat: 22.5645, lon: 72.9289 },
        { city: 'Junagadh', district: 'Junagadh', state: 'Gujarat', lat: 21.5222, lon: 70.4579 },
        { city: 'Karnal', district: 'Karnal', state: 'Haryana', lat: 29.6857, lon: 76.9905 },
        { city: 'Rajkot', district: 'Rajkot', state: 'Gujarat', lat: 22.3039, lon: 70.8022 },
        { city: 'Nagpur', district: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lon: 79.0882 },
        { city: 'Pune', district: 'Pune', state: 'Maharashtra', lat: 18.5204, lon: 73.8567 },
        { city: 'Ludhiana', district: 'Ludhiana', state: 'Punjab', lat: 30.9010, lon: 75.8573 },
        { city: 'Bathinda', district: 'Bathinda', state: 'Punjab', lat: 30.2110, lon: 74.9455 },
        { city: 'Indore', district: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lon: 75.8577 },
        { city: 'Bhopal', district: 'Bhopal', state: 'Madhya Pradesh', lat: 23.2599, lon: 77.4126 },
        { city: 'Nashik', district: 'Nashik', state: 'Maharashtra', lat: 19.9975, lon: 73.7898 },
        { city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lon: 75.7873 },
        { city: 'Lucknow', district: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lon: 80.9462 },
        { city: 'Patna', district: 'Patna', state: 'Bihar', lat: 25.5941, lon: 85.1376 },
        { city: 'Guntur', district: 'Guntur', state: 'Andhra Pradesh', lat: 16.3067, lon: 80.4365 },
        { city: 'Coimbatore', district: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lon: 76.9558 }
      ];

      const filtered = localSuggestions.filter(item =>
        item.city.toLowerCase().includes((query as string).toLowerCase()) ||
        item.district.toLowerCase().includes((query as string).toLowerCase()) ||
        item.state.toLowerCase().includes((query as string).toLowerCase())
      );

      return res.json({
        success: true,
        suggestions: filtered.map(item => ({
          display_name: `${item.city}, ${item.state}, IN`,
          village: '',
          city: item.city,
          district: item.district,
          state: item.state,
          postcode: '',
          country: 'IN',
          lat: item.lat,
          lon: item.lon
        }))
      });
    } catch (error) {
      next(error);
    }
  }
}
