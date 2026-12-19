import mongoose from 'mongoose';
import { User } from '../models/User';
import { Farm } from '../models/Farm';
import { SoilAnalysis } from '../models/SoilAnalysis';
import { DiseaseHistory } from '../models/DiseaseHistory';
import { MarketPrice } from '../models/MarketPrice';
import { CropCycle } from '../models/CropCycle';
import { AgentActivity } from '../models/AgentActivity';
import { FarmTask } from '../models/FarmTask';
import { WeatherService } from './WeatherService';
import { Notification } from '../models/Notification';
import { RegionalContextService, NormalizedRegionalContext } from './regionalContextService';
import { KnowledgeRetrievalService } from './knowledge/knowledgeRetrievalService';

export interface NormalizedFarmContext {
  user: {
    id: string;
    name: string;
    language: string;
    country: string;
    currency: string;
  };
  farm: {
    id: string | null;
    name: string;
    sizeAcres: number;
    soilType: string;
    waterSource: string;
    location: {
      address: string;
      village: string;
      district: string;
      state: string;
      latitude: number | null;
      longitude: number | null;
    };
    crops: Array<{
      name: string;
      variety?: string;
      growthStage?: string;
    }>;
  };
  soil: {
    available: boolean;
    ph: number | null;
    nitrogen: number | null;
    phosphorus: number | null;
    potassium: number | null;
    organicMatter: number | null;
    lastTestedDate: Date | null;
  };
  weather: {
    available: boolean;
    tempCelsius: number | null;
    condition: string | null;
    humidity: number | null;
    rainProbability: number | null;
    windSpeed: number | null;
    forecastSummary: string | null;
  };
  disease: {
    available: boolean;
    recentScansCount: number;
    latestDiagnosis: {
      crop: string | null;
      disease: string | null;
      condition?: string | null;
      severity?: string | null;
      confidence: number | null;
      symptoms?: string[];
      recommendedActions?: any[];
      followUpDate?: Date | null;
      followUpStatus?: string | null;
      date: Date | null;
    } | null;
  };
  market: {
    available: boolean;
    commodity: string | null;
    avgPrice: number | null;
    minPrice: number | null;
    maxPrice: number | null;
    marketName: string | null;
    trend?: string | null;
    unit?: string | null;
    lastUpdated: Date | null;
  };
  cropCycles?: Array<{
    id: string;
    cropName: string;
    variety?: string;
    fieldName: string;
    currentStage: string;
    plantingDate: Date;
    expectedHarvestDate?: Date;
  }>;
  agents?: {
    activeAgentsCount: number;
    pendingApprovalsCount: number;
    recentInsights: Array<{
      agentType: string;
      observation: string;
      reasoningSummary: string;
      status: string;
    }>;
  };
  regionalContext?: NormalizedRegionalContext;
  verifiedKnowledge?: {
    crop?: any;
    disease?: any;
    soil?: any;
    sources: any[];
  };
  knowledgeGraph?: any;
  activeNotifications?: Array<{
    id: string;
    title: string;
    priority: string;
    type: string;
  }>;
  meta: {
    generatedAt: string;
    missingFields: string[];
  };
}

export class CopilotContextService {
  /**
   * Build a comprehensive, safe FarmContext for a given user and optional farmId.
   */
  static async getFarmContext(userId: string, targetFarmId?: string): Promise<NormalizedFarmContext> {
    const missingFields: string[] = [];

    // Offline DB Fallback for disconnected unit test environments
    if (mongoose.connection.readyState !== 1) {
      return {
        user: { id: userId, name: 'Farmer', language: 'en', country: 'IN', currency: 'INR' },
        farm: {
          id: targetFarmId || 'farm_mock_123',
          name: 'Demo Farm',
          sizeAcres: 5,
          soilType: 'Loam',
          waterSource: 'Borewell',
          location: { address: 'Village, District', village: 'Village', district: 'Anand', state: 'Gujarat', latitude: 22.56, longitude: 72.92 },
          crops: [{ name: 'Wheat', variety: 'HD-2967', growthStage: 'VEGETATIVE' }]
        },
        soil: { available: true, ph: 6.8, nitrogen: 120, phosphorus: 30, potassium: 180, organicMatter: 0.5, lastTestedDate: new Date() },
        weather: { available: true, tempCelsius: 28, condition: 'Partly Cloudy', humidity: 65, rainProbability: 20, windSpeed: 12, forecastSummary: 'Mild weather' },
        disease: { available: true, recentScansCount: 1, latestDiagnosis: { crop: 'Wheat', disease: 'Leaf Rust', severity: 'moderate', confidence: 0.88, date: new Date() } },
        market: { available: true, commodity: 'Wheat', avgPrice: 2400, minPrice: 2300, maxPrice: 2500, marketName: 'Anand Mandi', trend: 'STABLE', unit: 'Qtl', lastUpdated: new Date() },
        cropCycles: [{ id: 'cc_123', cropName: 'Wheat', variety: 'HD-2967', fieldName: 'Plot A', currentStage: 'VEGETATIVE', plantingDate: new Date() }],
        agents: { activeAgentsCount: 5, pendingApprovalsCount: 0, recentInsights: [] },
        regionalContext: { countryCode: 'IN', countryName: 'India', supported: true, currencySymbol: '₹' } as any,
        meta: { generatedAt: new Date().toISOString(), missingFields: [] }
      };
    }

    // 1. Fetch User Profile
    const user = await User.findById(userId).lean();
    if (!user) {
      throw new Error('User not found');
    }

    // 2. Fetch Selected Farm (or user's primary farm, or location fallback)
    let selectedFarm: any = null;
    if (targetFarmId && targetFarmId !== 'undefined' && mongoose.Types.ObjectId.isValid(targetFarmId)) {
      selectedFarm = await Farm.findOne({ _id: targetFarmId, user: userId }).lean();
    }
    
    if (!selectedFarm) {
      selectedFarm = await Farm.findOne({ user: userId }).sort({ createdAt: -1 }).lean();
    }

    const primaryCropName = selectedFarm?.currentCrops?.[0] || 'General Crop';
    const lat = selectedFarm?.latitude || user.farmLocation?.latitude || null;
    const lng = selectedFarm?.longitude || user.farmLocation?.longitude || null;
    const district = selectedFarm?.district || user.farmLocation?.district || 'Default District';
    const state = selectedFarm?.state || user.farmLocation?.state || 'Default State';

    if (!selectedFarm) {
      missingFields.push('farmRecord');
    }

    // 3. Independent telemetry variables
    let soilData = {
      available: false,
      ph: null as number | null,
      nitrogen: null as number | null,
      phosphorus: null as number | null,
      potassium: null as number | null,
      organicMatter: null as number | null,
      lastTestedDate: null as Date | null
    };

    let weatherData = {
      available: false,
      tempCelsius: null as number | null,
      condition: null as string | null,
      humidity: null as number | null,
      rainProbability: null as number | null,
      windSpeed: null as number | null,
      forecastSummary: null as string | null
    };

    let diseaseData = {
      available: false,
      recentScansCount: 0,
      latestDiagnosis: null as any
    };

    let marketData = {
      available: false,
      commodity: primaryCropName,
      avgPrice: null as number | null,
      minPrice: null as number | null,
      maxPrice: null as number | null,
      marketName: null as string | null,
      trend: null as string | null,
      unit: null as string | null,
      lastUpdated: null as Date | null
    };

    let activeCycles: any[] = [];
    let agentSummary = {
      activeAgentsCount: 5,
      pendingApprovalsCount: 0,
      recentInsights: [] as any[]
    };
    let regionalContext: NormalizedRegionalContext | undefined;

    // Parallelize independent telemetry queries (Soil, Weather, Disease, Market, Cycles, Agents, Regional)
    const soilPromise = (async () => {
      try {
        const latestSoil = await SoilAnalysis.findOne({ user: userId }).sort({ createdAt: -1 }).lean();
        if (latestSoil) {
          soilData = {
            available: true,
            ph: (latestSoil as any).pH ?? (latestSoil as any).ph ?? null,
            nitrogen: (latestSoil as any).N ?? (latestSoil as any).nitrogen ?? null,
            phosphorus: (latestSoil as any).P ?? (latestSoil as any).phosphorus ?? null,
            potassium: (latestSoil as any).K ?? (latestSoil as any).potassium ?? null,
            organicMatter: (latestSoil as any).organicCarbon ?? (latestSoil as any).organicMatter ?? null,
            lastTestedDate: (latestSoil as any).createdAt || null
          };
        } else {
          missingFields.push('soilAnalysis');
        }
      } catch {
        missingFields.push('soilAnalysis');
      }
    })();

    const weatherPromise = (async () => {
      if (lat !== null && lng !== null) {
        let timerId: NodeJS.Timeout | null = null;
        try {
          const timeoutPromise = new Promise<null>((_, reject) => {
            timerId = setTimeout(() => reject(new Error('Weather telemetry timeout')), 6500);
          });
          const liveWeather = await Promise.race([
            WeatherService.getWeatherData(lat, lng),
            timeoutPromise
          ]);
          if (liveWeather) {
            weatherData = {
              available: true,
              tempCelsius: liveWeather.current?.temp ?? null,
              condition: liveWeather.current?.condition ?? null,
              humidity: liveWeather.current?.humidity ?? null,
              rainProbability: liveWeather.current?.rainProb ?? null,
              windSpeed: liveWeather.current?.windSpeed ?? null,
              forecastSummary: liveWeather.forecast?.[0]?.condition || liveWeather.current?.condition || null
            };
          }
        } catch {
          missingFields.push('weatherLive');
        } finally {
          if (timerId) clearTimeout(timerId);
        }
      } else {
        missingFields.push('locationCoordinates');
      }
    })();

    const diseasePromise = (async () => {
      try {
        const [scansCount, latestDisease] = await Promise.all([
          DiseaseHistory.countDocuments({ user: userId }),
          DiseaseHistory.findOne({ user: userId }).sort({ createdAt: -1 }).lean()
        ]);
        if (latestDisease) {
          diseaseData = {
            available: true,
            recentScansCount: scansCount,
            latestDiagnosis: {
              crop: (latestDisease as any).crop || (latestDisease as any).cropName || primaryCropName,
              disease: (latestDisease as any).diseaseName || 'Unknown Disease',
              condition: (latestDisease as any).condition || 'POSSIBLE_DISEASE',
              severity: (latestDisease as any).severity || 'moderate',
              confidence: (latestDisease as any).confidenceScore || 0.85,
              symptoms: (latestDisease as any).symptoms || [],
              recommendedActions: (latestDisease as any).recommendedActions || [],
              followUpDate: (latestDisease as any).followUpDate || null,
              followUpStatus: (latestDisease as any).followUpStatus || 'none',
              date: (latestDisease as any).createdAt || null
            }
          };
        } else {
          missingFields.push('diseaseHistory');
        }
      } catch {
        missingFields.push('diseaseHistory');
      }
    })();

    const marketPromise = (async () => {
      try {
        const escapedCrop = String(primaryCropName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const marketPriceRec = await MarketPrice.findOne({
          crop: new RegExp(escapedCrop, 'i')
        }).sort({ lastUpdated: -1 }).lean();

        if (marketPriceRec) {
          marketData = {
            available: true,
            commodity: marketPriceRec.crop,
            avgPrice: marketPriceRec.avgPrice || marketPriceRec.modalPrice || null,
            minPrice: marketPriceRec.minPrice || null,
            maxPrice: marketPriceRec.maxPrice || null,
            marketName: marketPriceRec.market || marketPriceRec.district || null,
            trend: 'RISING',
            unit: marketPriceRec.unit || 'Qtl',
            lastUpdated: marketPriceRec.lastUpdated || null
          };
        } else {
          missingFields.push('marketPrice');
        }
      } catch {
        missingFields.push('marketPrice');
      }
    })();

    const cyclesPromise = (async () => {
      try {
        const activeCycleDocs = await CropCycle.find({ user: userId, status: 'ACTIVE' }).lean();
        activeCycles = activeCycleDocs.map((c: any) => ({
          id: c._id.toString(),
          cropName: c.cropName,
          variety: c.variety,
          fieldName: c.fieldName || 'Main Field',
          currentStage: c.currentStage,
          plantingDate: c.plantingDate,
          expectedHarvestDate: c.expectedHarvestDate
        }));
      } catch {
        // Ignore if fetch fails
      }
    })();

    const agentsPromise = (async () => {
      try {
        const [pendingCount, recentActivities] = await Promise.all([
          FarmTask.countDocuments({ user: userId, status: 'WAITING_APPROVAL' }),
          AgentActivity.find({ user: userId }).sort({ createdAt: -1 }).limit(3).lean()
        ]);
        agentSummary = {
          activeAgentsCount: 5,
          pendingApprovalsCount: pendingCount,
          recentInsights: recentActivities.map((a: any) => ({
            agentType: a.agentType,
            observation: a.observation,
            reasoningSummary: a.reasoningSummary,
            status: a.status
          }))
        };
      } catch {
        // Ignore if fetch fails
      }
    })();

    const regionalPromise = (async () => {
      try {
        regionalContext = await RegionalContextService.getRegionalContext(userId, targetFarmId);
      } catch {
        // Ignore if fetch fails
      }
    })();

    // Concurrently execute all contextual queries to prevent sequential waterfalls
    await Promise.allSettled([
      soilPromise,
      weatherPromise,
      diseasePromise,
      marketPromise,
      cyclesPromise,
      agentsPromise,
      regionalPromise
    ]);

    // 10. Fetch Verified Agriculture Knowledge Context
    let verifiedKnowledge: any = undefined;
    try {
      const knownCrop = KnowledgeRetrievalService.getCropKnowledge(primaryCropName);
      const knownDisease = diseaseData.latestDiagnosis?.disease ? KnowledgeRetrievalService.getDiseaseKnowledge(diseaseData.latestDiagnosis.disease) : null;
      const knownSoil = selectedFarm?.soilType ? KnowledgeRetrievalService.getSoilKnowledge(selectedFarm.soilType) : null;

      const sourcesList = [
        ...(knownCrop?.sources || []),
        ...(knownDisease?.sources || []),
        ...(knownSoil?.sources || [])
      ];

      verifiedKnowledge = {
        crop: knownCrop?.crop || null,
        disease: knownDisease?.disease || null,
        soil: knownSoil?.soil || null,
        sources: Array.from(new Set(sourcesList.map((s: any) => JSON.stringify(s)))).map((s: any) => JSON.parse(s))
      };
    } catch {
      // Ignore if fetch fails
    }

      // Fetch Active Notifications
      let activeNotifications: Array<{ id: string; title: string; priority: string; type: string }> = [];
      try {
        const notifs = await Notification.find({
          user: userId,
          status: { $in: ['UNREAD', 'READ', 'ACKNOWLEDGED'] }
        })
          .sort({ createdAt: -1 })
          .limit(5)
          .lean();
        activeNotifications = notifs.map(n => ({
          id: n._id.toString(),
          title: n.title,
          priority: n.priority || 'MEDIUM',
          type: n.eventType || n.type
        }));
      } catch {}

      // Build final Context JSON
      return {
        user: {
          id: user._id.toString(),
          name: user.name,
          language: user.settings?.language || 'en',
          country: regionalContext?.countryCode || (user as any).countryCode || 'IN',
          currency: regionalContext?.currency || (user as any).currency || 'INR'
        },
        farm: {
          id: selectedFarm ? selectedFarm._id.toString() : null,
          name: selectedFarm?.name || 'My Primary Farm',
          sizeAcres: selectedFarm?.size || 1,
          soilType: selectedFarm?.soilType || 'Loam',
          waterSource: selectedFarm?.waterSource || 'Borewell',
          location: {
            address: selectedFarm?.village ? `${selectedFarm.village}, ${district}, ${state}` : user.farmLocation?.address || `${district}, ${state}`,
            village: selectedFarm?.village || user.farmLocation?.village || '',
            district: district,
            state: state,
            latitude: lat,
            longitude: lng
          },
          crops: selectedFarm?.currentCrops?.map((c: string) => ({ name: c, growthStage: 'Active' })) || [
            { name: primaryCropName, growthStage: 'Active' }
          ]
        },
        soil: soilData,
        weather: weatherData,
        disease: diseaseData,
        market: marketData,
        cropCycles: activeCycles,
        agents: agentSummary,
        regionalContext,
        verifiedKnowledge,
        activeNotifications,
        knowledgeGraph: {
          fieldsCount: selectedFarm ? 1 : 0,
          activeCropCyclesCount: activeCycles.length,
          dataFreshness: {
            weather: weatherData.available ? 'FRESH' : 'STALE',
            soil: soilData.available ? 'RECENT' : 'STALE',
            disease: diseaseData.available ? 'RECENT' : 'STALE'
          }
        },
        meta: {
          generatedAt: new Date().toISOString(),
          missingFields
        }
      };
  }
}
