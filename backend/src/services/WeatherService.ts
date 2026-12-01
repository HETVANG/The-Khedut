import axios from 'axios';
import mongoose from 'mongoose';
import { Weather } from '../models/Weather';

const openWeatherApiKey = process.env.OPENWEATHER_API_KEY;

export interface WeatherData {
  current: {
    temp: number;
    humidity: number;
    windSpeed: number;
    rainProb: number;
    aqi: number;
    condition: string;
    description: string;
  };
  forecast: Array<{
    day: string;
    tempMin: number;
    tempMax: number;
    condition: string;
    rainProb: number;
  }>;
  alerts: Array<{
    type: 'heatwave' | 'frost' | 'storm' | 'rain' | 'wind' | 'none';
    severity: 'info' | 'warning' | 'critical';
    message: string;
  }>;
  aiAdvice: string;
  source: string;
  observedAt: string;
  fetchedAt: string;
  freshness: 'LIVE' | 'CACHED' | 'FALLBACK' | 'UNAVAILABLE';
}

const weatherAdvisories: Record<string, {
  criticalHeat: string;
  criticalFrost: string;
  warningStorm: string;
  warningRain: string;
  infoNone: string;
  adviceRain: string;
  adviceHeat: string;
  adviceOptimal: string;
  weatherReport: string;
}> = {
  en: {
    criticalHeat: 'Severe Heatwave Warning! Maintain high irrigation rates, protect crops using shade netting where possible.',
    criticalFrost: 'Ground Frost Hazard! Ground temperature is critically low. Implement light watering or mulching to insulate roots.',
    warningStorm: 'High Wind speed! Provide stakes for tall crops like sugarcane and avoid spraying liquid pesticides.',
    warningRain: 'Heavy rain probability detected! Clear drainage paths in fields immediately to prevent crop waterlogging.',
    infoNone: 'No severe weather alerts. Ideal conditions for standard field operations.',
    adviceRain: 'Rainfall is expected. Postpone irrigation activities to save water. Hold off on pesticide sprays as rain will wash it away.',
    adviceHeat: 'Temperatures are high today. Schedule irrigation early in the morning. Inspect crops for moisture stress signs.',
    adviceOptimal: 'Weather conditions are stable and favorable. Ideal time for applying nitrogen fertilizer, sowing seeds, or manual weeding.',
    weatherReport: 'Weather conditions clear'
  },
  hi: {
    criticalHeat: 'गंभीर लू की चेतावनी! सिंचाई की दर उच्च रखें, जहां संभव हो छायादार जाली का उपयोग करके फसलों की रक्षा करें।',
    criticalFrost: 'पाला पड़ने का खतरा! जमीनी तापमान गंभीर रूप से कम है। जड़ों को बचाने के लिए हल्की सिंचाई या मल्चिंग करें।',
    warningStorm: 'तेज हवा की गति! गन्ना जैसी लंबी फसलों को सहारा दें और तरल कीटनाशकों के छिड़काव से बचें।',
    warningRain: 'भारी बारिश की संभावना! जलभराव से बचने के लिए खेतों में जल निकासी के रास्ते तुरंत साफ करें।',
    infoNone: 'कोई गंभीर मौसम चेतावनी नहीं। सामान्य कृषि कार्यों के लिए आदर्श परिस्थितियां।',
    adviceRain: 'बारिश होने की उम्मीद है। पानी बचाने के लिए सिंचाई कार्य स्थगित करें। कीटनाशकों का छिड़काव रोकें क्योंकि बारिश इसे धो देगी।',
    adviceHeat: 'आज तापमान अधिक है। सुबह जल्दी सिंचाई की योजना बनाएं। फसलों में नमी के तनाव के संकेतों की जांच करें।',
    adviceOptimal: 'मौसम की स्थिति स्थिर और अनुकूल है। नाइट्रोजन उर्वरक डालने, बीज बोने या निराई-गुड़ाई करने का आदर्श समय।',
    weatherReport: 'मौसम साफ रहेगा'
  },
  gu: {
    criticalHeat: 'અતિશય ગરમીની ચેતવણી! પિયતનું પ્રમાણ વધારો, શક્ય હોય ત્યાં શેડ નેટનો ઉપયોગ કરીને પાકનું રક્ષણ કરો.',
    criticalFrost: 'ઝાકળ અને ઠંડીનો ખતરો! જમીનનું તાપમાન ખૂબ નીચું છે. મૂળને બચાવવા માટે હળવું પિયત આપો અથવા મલ્ચિંગ કરો.',
    warningStorm: 'પવનની તીવ્ર ઝડપ! શેરડી જેવા ઊંચા પાકને ટેકો આપો અને પ્રવાહી જંતુનાશકોનો છંટકાવ ટાળો.',
    warningRain: 'ભારે વરસાદની ચેતવણી! ખેતરમાં પાણી ભરાઈ ન જાય તે માટે નિકાસની જગ્યાઓ તાત્કાલિક સાફ કરો.',
    infoNone: 'હવામાનની કોઈ ગંભીર ચેતવણી નથી. ખેતી કાર્યો માટે અનુકૂળ હવામાન.',
    adviceRain: 'વરસાદની સંભાવના છે. પિયત આપવાનું બંધ રાખો. જંતુનાશક દવા ન છાંટવી કારણ કે વરસાદથી ધોવાઈ જશે.',
    adviceHeat: 'આજે તાપમાન ઊંચું છે. સવારે વહેલા પિયત આપવાનું આયોજન કરો. પાકમાં ભેજની અછત તપાસો.',
    adviceOptimal: 'હવામાન અનુકૂળ અને સ્થિર છે. ખાતર આપવા, વાવણી કરવા અથવા નીંદણ કરવા માટે ઉત્તમ સમય.',
    weatherReport: 'હવામાન ચોખ્ખું રહેશે'
  }
};

export class WeatherService {
  private static getAdvisoryToken(language: string) {
    const code = (language || 'en').toLowerCase().slice(0, 2);
    return weatherAdvisories[code] || weatherAdvisories.en;
  }

  private static mapWmoWeatherCode(code: number): { condition: string; description: string } {
    if (code === 0) return { condition: 'Clear', description: 'Clear sky' };
    if (code === 1 || code === 2) return { condition: 'Clouds', description: 'Partly cloudy' };
    if (code === 3) return { condition: 'Clouds', description: 'Overcast' };
    if (code === 45 || code === 48) return { condition: 'Fog', description: 'Fog / Mist' };
    if (code >= 51 && code <= 55) return { condition: 'Rain', description: 'Light drizzle' };
    if (code >= 61 && code <= 65) return { condition: 'Rain', description: 'Rain showers' };
    if (code >= 80 && code <= 82) return { condition: 'Rain', description: 'Heavy rain showers' };
    if (code >= 95) return { condition: 'Thunderstorm', description: 'Thunderstorm' };
    return { condition: code > 0 ? 'Clouds' : 'Clear', description: code > 0 ? 'Cloudy' : 'Clear sky' };
  }

  private static validateNumeric(value: any, min: number, max: number, fallback: number): number {
    if (typeof value === 'number' && !Number.isNaN(value) && value >= min && value <= max) {
      return value;
    }
    const parsed = Number(value);
    if (!Number.isNaN(parsed) && parsed >= min && parsed <= max) {
      return parsed;
    }
    return fallback;
  }

  static async getWeatherData(lat: number, lon: number, language: string = 'en'): Promise<WeatherData> {
    // Validate lat/lon
    const validLat = this.validateNumeric(lat, -90, 90, 20.5937);
    const validLon = this.validateNumeric(lon, -180, 180, 78.9629);

    // Round coordinates to 2 decimal places (~1.1 km grid resolution) for agricultural cluster caching
    const gridLat = Math.round(validLat * 100) / 100;
    const gridLon = Math.round(validLon * 100) / 100;

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const nowIso = new Date().toISOString();
    
    // 1. Query Cache if DB online (using regional cluster grid coordinates)
    if (mongoose.connection.readyState === 1) {
      try {
        const cached = await Weather.findOne({
          latitude: gridLat,
          longitude: gridLon,
          updatedAt: { $gte: oneHourAgo }
        });

        if (cached && cached.forecastData) {
          console.log(`[Weather Service] Cache Hit for grid coordinates (${gridLat}, ${gridLon})`);
          const cachedData = cached.forecastData as WeatherData;
          const cur = cachedData.current || { temp: 25, humidity: 50, windSpeed: 5, rainProb: 15, aqi: 45, condition: 'Clear', description: 'Clear sky' };
          const localizedAlerts = this.computeAlerts(cur.temp, cur.windSpeed, cur.humidity, cur.rainProb, language);
          const localizedAdvice = this.generateAiWeatherAdvice(cur.temp, cur.condition, localizedAlerts, language);
          return {
            ...cachedData,
            alerts: localizedAlerts,
            aiAdvice: localizedAdvice,
            freshness: 'CACHED',
            fetchedAt: nowIso
          };
        }
      } catch (dbError) {
        console.warn(`[Weather Cache Warning] Cache query notice: ${dbError}`);
      }
    }

    let weatherResult: WeatherData | null = null;

    // 2. OpenWeather API (If API key exists)
    if (openWeatherApiKey) {
      try {
        console.log(`[Weather Service] Live OpenWeather request for (${validLat}, ${validLon})`);
        const currentUrl = `https://api.openweathermap.org/data/2.5/weather?lat=${validLat}&lon=${validLon}&units=metric&appid=${openWeatherApiKey}`;
        const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?lat=${validLat}&lon=${validLon}&units=metric&appid=${openWeatherApiKey}`;

        const [currRes, foreRes] = await Promise.all([
          axios.get(currentUrl, { timeout: 8000 }),
          axios.get(forecastUrl, { timeout: 8000 })
        ]);

        const currData = currRes.data;
        const foreList = foreRes.data.list;

        const temp = this.validateNumeric(currData.main?.temp, -50, 60, 25);
        const humidity = this.validateNumeric(currData.main?.humidity, 0, 100, 50);
        const windSpeed = this.validateNumeric(currData.wind?.speed, 0, 150, 5);
        const rainProb = currData.rain ? 80 : 10;
        const condition = currData.weather?.[0]?.main || 'Clear';
        const description = currData.weather?.[0]?.description || 'Clear sky';

        const dailyForecast: WeatherData['forecast'] = [];
        const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        
        for (let i = 0; i < foreList.length; i += 8) {
          const item = foreList[i];
          const date = new Date(item.dt * 1000);
          dailyForecast.push({
            day: daysOfWeek[date.getDay()],
            tempMin: Math.round(this.validateNumeric(item.main?.temp_min, -50, 60, temp - 3)),
            tempMax: Math.round(this.validateNumeric(item.main?.temp_max, -50, 60, temp + 3)),
            condition: item.weather?.[0]?.main || 'Clear',
            rainProb: item.pop ? Math.round(item.pop * 100) : 15
          });
        }

        const alerts = this.computeAlerts(temp, windSpeed, humidity, rainProb, language);
        const aiAdvice = this.generateAiWeatherAdvice(temp, condition, alerts, language);

        weatherResult = {
          current: {
            temp: Math.round(temp),
            humidity: Math.round(humidity),
            windSpeed: Number(windSpeed.toFixed(1)),
            rainProb,
            aqi: 45,
            condition,
            description
          },
          forecast: dailyForecast.slice(0, 7),
          alerts,
          aiAdvice,
          source: 'OpenWeather Official Live API',
          observedAt: nowIso,
          fetchedAt: nowIso,
          freshness: 'LIVE'
        };
      } catch (error: any) {
        console.warn('[Weather Service] OpenWeather API call failed. Attempting Open-Meteo free telemetry fallback...', error.message);
      }
    }

    // 3. Open-Meteo Free Public API (Requires Zero API Key - Live Telemetry)
    if (!weatherResult) {
      try {
        console.log(`[Weather Service] Open-Meteo live request for (${validLat}, ${validLon})`);
        const openMeteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${validLat}&longitude=${validLon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto`;
        
        const response = await axios.get(openMeteoUrl, { timeout: 8000 });
        const current = response.data?.current || {};
        const daily = response.data?.daily || {};

        const temp = this.validateNumeric(current.temperature_2m, -50, 60, 25);
        const humidity = this.validateNumeric(current.relative_humidity_2m, 0, 100, 50);
        const windSpeed = this.validateNumeric(current.wind_speed_10m, 0, 150, 5);
        const code = current.weather_code || 0;
        const mapped = this.mapWmoWeatherCode(code);
        const condition = mapped.condition;
        const description = mapped.description;
        const rainProb = daily.precipitation_probability_max?.[0] || (condition === 'Rain' ? 80 : 15);

        const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const forecast: WeatherData['forecast'] = [];
        const times = daily.time || [];

        for (let i = 0; i < Math.min(times.length, 7); i++) {
          const dDate = new Date(times[i]);
          const codeDay = daily.weather_code?.[i] || 0;
          const mappedDay = this.mapWmoWeatherCode(codeDay);
          forecast.push({
            day: daysOfWeek[dDate.getDay()],
            tempMin: Math.round(this.validateNumeric(daily.temperature_2m_min?.[i], -50, 60, temp - 4)),
            tempMax: Math.round(this.validateNumeric(daily.temperature_2m_max?.[i], -50, 60, temp + 4)),
            condition: mappedDay.condition,
            rainProb: daily.precipitation_probability_max?.[i] || 15
          });
        }

        const alerts = this.computeAlerts(temp, windSpeed, humidity, rainProb, language);
        const aiAdvice = this.generateAiWeatherAdvice(temp, condition, alerts, language);

        weatherResult = {
          current: {
            temp: Math.round(temp),
            humidity: Math.round(humidity),
            windSpeed: Number(windSpeed.toFixed(1)),
            rainProb,
            aqi: 40,
            condition,
            description: `Live Open-Meteo ${description}`
          },
          forecast,
          alerts,
          aiAdvice,
          source: 'Open-Meteo Live Telemetry (Zero-Key Provider)',
          observedAt: nowIso,
          fetchedAt: nowIso,
          freshness: 'LIVE'
        };
      } catch (openMeteoError: any) {
        console.warn('[Weather Service] Open-Meteo request failed:', openMeteoError.message);
      }
    }

    // 4. Fallback / Offline engine if remote APIs fail
    if (!weatherResult) {
      if (process.env.NODE_ENV === 'production') {
        // Strict production requirement: distinguish unavailable state
        weatherResult = {
          current: {
            temp: 0,
            humidity: 0,
            windSpeed: 0,
            rainProb: 0,
            aqi: 0,
            condition: 'Unavailable',
            description: 'Weather data unavailable'
          },
          forecast: [],
          alerts: [{ type: 'none', severity: 'info', message: 'Weather telemetry currently unavailable.' }],
          aiAdvice: 'Weather data is temporarily unavailable from remote meteorological feeds.',
          source: 'System Offline Status',
          observedAt: nowIso,
          fetchedAt: nowIso,
          freshness: 'UNAVAILABLE'
        };
      } else {
        weatherResult = this.generateMockWeatherData(validLat, validLon, language);
      }
    }

    // Cache the result in MongoDB using grid coordinates so nearby farms share the cache
    if (mongoose.connection.readyState === 1) {
      try {
        await Weather.findOneAndUpdate(
          { latitude: gridLat, longitude: gridLon },
          { latitude: gridLat, longitude: gridLon, forecastData: weatherResult },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
      } catch (saveError) {
        console.warn('[Weather Cache Error] Failed to write weather cache:', saveError);
      }
    }

    return weatherResult;
  }

  private static computeAlerts(temp: number, windSpeed: number, humidity: number, rainProb: number, language: string): WeatherData['alerts'] {
    const alerts: WeatherData['alerts'] = [];
    const tokens = this.getAdvisoryToken(language);

    if (temp > 40) {
      alerts.push({ type: 'heatwave', severity: 'critical', message: tokens.criticalHeat });
    } else if (temp < 5) {
      alerts.push({ type: 'frost', severity: 'critical', message: tokens.criticalFrost });
    }

    if (windSpeed > 12) {
      alerts.push({ type: 'storm', severity: 'warning', message: tokens.warningStorm });
    }

    if (rainProb > 75) {
      alerts.push({ type: 'rain', severity: 'warning', message: tokens.warningRain });
    }

    if (alerts.length === 0) {
      alerts.push({ type: 'none', severity: 'info', message: tokens.infoNone });
    }

    return alerts;
  }

  private static generateMockWeatherData(lat: number, lon: number, language: string): WeatherData {
    const seed = Math.abs(Math.sin(lat) * Math.cos(lon));
    const baseTemp = 25 + Math.round(seed * 15);
    const humidity = 40 + Math.round(seed * 50);
    const windSpeed = 2 + Number((seed * 12).toFixed(1));
    const rainProb = Math.round(seed * 100);

    const condition = rainProb > 60 ? 'Rain' : rainProb > 30 ? 'Clouds' : 'Clear';
    const tokens = this.getAdvisoryToken(language);
    const description = tokens.weatherReport;

    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const today = new Date().getDay();
    const forecast: WeatherData['forecast'] = [];

    for (let i = 0; i < 7; i++) {
      const dayIndex = (today + i) % 7;
      const tMin = baseTemp - 5 - Math.round(Math.random() * 3);
      const tMax = baseTemp + 2 + Math.round(Math.random() * 4);
      forecast.push({
        day: daysOfWeek[dayIndex],
        tempMin: tMin,
        tempMax: tMax,
        condition: i === 0 ? condition : Math.random() > 0.5 ? 'Clear' : 'Clouds',
        rainProb: Math.max(0, Math.min(100, rainProb + Math.round((Math.random() - 0.5) * 30)))
      });
    }

    const alerts = this.computeAlerts(baseTemp, windSpeed, humidity, rainProb, language);
    const aiAdvice = this.generateAiWeatherAdvice(baseTemp, condition, alerts, language);
    const nowIso = new Date().toISOString();

    return {
      current: {
        temp: baseTemp,
        humidity,
        windSpeed,
        rainProb,
        aqi: Math.round(30 + seed * 80),
        condition,
        description
      },
      forecast,
      alerts,
      aiAdvice,
      source: 'The Khedut Fallback Weather Engine',
      observedAt: nowIso,
      fetchedAt: nowIso,
      freshness: 'FALLBACK'
    };
  }

  private static generateAiWeatherAdvice(temp: number, condition: string, alerts: WeatherData['alerts'], language: string): string {
    const tokens = this.getAdvisoryToken(language);
    const hasCritical = alerts.some(a => a.severity === 'critical');
    
    if (hasCritical) {
      const criticalAlert = alerts.find(a => a.severity === 'critical');
      return criticalAlert?.message || '';
    }

    if (condition === 'Rain') {
      return tokens.adviceRain;
    }

    if (temp > 35) {
      return tokens.adviceHeat;
    }

    return tokens.adviceOptimal;
  }
}
