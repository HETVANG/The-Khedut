import { MarketPrice } from '../models/MarketPrice';
import { MarketPriceHistory } from '../models/MarketPriceHistory';
import type { MarketQueryOptions } from '../interfaces/market';
import { buildMarketFilter, getPaginationMeta, normalizeMarketRecord } from '../utils/marketUtils';
import { normalizeState } from '../utils/geoNormalization';
import { marketSyncService } from './MarketSyncService';

class MarketPriceService {
  private queryCache = new Map<string, { data: any; expiresAt: number }>();
  private readonly cacheTtlMs = 5 * 60 * 1000; // 5 minutes TTL

  public clearCache(): void {
    this.queryCache.clear();
    console.info('[Market Price Service] Cache cleared.');
  }

  private getCached<T>(key: string): T | null {
    const cached = this.queryCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    if (cached) {
      this.queryCache.delete(key);
    }
    return null;
  }

  private setCache<T>(key: string, data: T): void {
    this.queryCache.set(key, {
      data,
      expiresAt: Date.now() + this.cacheTtlMs
    });
  }

  public async getPrices(query: MarketQueryOptions = {}) {
    const rawState = typeof query.state === 'string' ? query.state.trim() : '';
    const canonicalState = normalizeState(rawState);
    const allowNational = query.allowNationalFallback === true;

    const cacheKey = `prices:${(query.crop || 'Wheat').trim().toLowerCase()}:${canonicalState.toLowerCase()}:${(query.district || '').trim().toLowerCase()}:${query.page || 1}:${query.limit || 20}:${query.date || ''}:${allowNational ? 'nat' : 'loc'}`;
    const cachedResult = this.getCached<any>(cacheKey);
    if (cachedResult) {
      const ds = cachedResult.dataSource;
      const refTimestamp = ds?.lastUpdatedAt || cachedResult.lastUpdated;
      const ageHours = refTimestamp ? (Date.now() - new Date(refTimestamp).getTime()) / (1000 * 60 * 60) : null;
      return {
        ...cachedResult,
        dataSource: ds
          ? {
              ...ds,
              isCached: true,
              servedFrom: 'memory_cache',
              cachedAt: new Date().toISOString(),
              isStale: ageHours === null ? (cachedResult.prices?.length === 0) : ageHours > 24,
              ageHours: ageHours !== null ? Math.round(ageHours * 10) / 10 : null
            }
          : undefined
      };
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    let filter = buildMarketFilter(query);

    // If no state could be resolved and national fallback is NOT explicitly permitted,
    // prevent silent national leakage by matching nothing
    if (!filter.state && !allowNational) {
      console.info('[Market Price Service] No valid state provided and allowNationalFallback is false. Preventing silent national query.');
      const emptyResult = {
        prices: [],
        analytics: this.buildAnalytics([], null),
        pagination: getPaginationMeta(page, limit, 0),
        lastUpdated: null,
        fallbackSource: 'no-state-restricted'
      };
      this.setCache(cacheKey, emptyResult);
      return emptyResult;
    }

    let fallbackSource = 'exact-match';
    let total = await MarketPrice.countDocuments(filter);
    
    // Diagnostic Fallback Engine
    if (total === 0) {
      // Level 2: latest-local (Drop date restriction, keep crop & location filters)
      if (filter.date) {
        console.info('[Market Price Service Fallback] Level 1 (exact-match) returned 0 records. Attempting Level 2 (latest-local) by dropping date constraint...');
        delete filter.date;
        total = await MarketPrice.countDocuments(filter);
        if (total > 0) {
          fallbackSource = 'latest-local';
        }
      }

      // Level 3: latest-state (Drop location filters, keep crop & state only)
      if (total === 0 && filter.state) {
        console.info('[Market Price Service Fallback] Level 2 (latest-local) returned 0 records. Attempting Level 3 (latest-state) by keeping crop & state only...');
        delete filter.$or;
        delete filter.district;
        delete filter.market;
        total = await MarketPrice.countDocuments(filter);
        if (total > 0) {
          fallbackSource = 'latest-state';
        }
      }

      // Level 4: latest-country (Drop state filter, keep crop only) - STRICTLY ONLY IF EXPLICITLY ALLOWED
      if (total === 0 && allowNational) {
        console.info('[Market Price Service Fallback] Level 3 (latest-state) returned 0 records. Attempting Level 4 (latest-country) as explicitly requested...');
        delete filter.state;
        total = await MarketPrice.countDocuments(filter);
        if (total > 0) {
          fallbackSource = 'latest-country';
        }
      }
    }

    const [prices, latestHistory] = await Promise.all([
      MarketPrice.find(filter).sort({ date: -1, lastUpdated: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MarketPriceHistory.find(filter).sort({ date: -1 }).limit(1).lean()
    ]);

    console.info(`[Market Price Query Completed] Fallback Level: ${fallbackSource} | Filter: ${JSON.stringify(filter)} | Count: ${total}`);

    const { resolveCropToDisplayName } = require('../config/commodities');
    const { calculateFreshness } = require('../utils/geoNormalization');
    const enrichedPrices = prices.map((p: any) => {
      const freshness = calculateFreshness(p.arrivalDate || p.date || p.lastUpdated);
      return {
        ...p,
        displayName: resolveCropToDisplayName(p.crop),
        arrivalDate: freshness.formattedDate,
        freshness
      };
    });

    const analytics = this.buildAnalytics(prices, latestHistory[0]);
    const lastUpdated = await MarketPrice.findOne(filter).sort({ lastUpdated: -1 }).lean();
    const lastUpdatedAt = lastUpdated?.lastUpdated ? new Date(lastUpdated.lastUpdated).toISOString() : null;
    const primary = enrichedPrices[0] || null;
    const reportedDateRaw = primary?.date || primary?.lastUpdated || lastUpdated?.lastUpdated || null;
    const ageHours = reportedDateRaw ? (Date.now() - new Date(reportedDateRaw).getTime()) / (1000 * 60 * 60) : null;
    const isStale = ageHours === null ? enrichedPrices.length === 0 : ageHours > 24;

    const result = {
      prices: enrichedPrices,
      analytics,
      pagination: getPaginationMeta(page, limit, total),
      lastUpdated: lastUpdated?.lastUpdated || null,
      fallbackSource,
      dataSource: {
        providerName: 'Government of India — Agmarknet / eNAM Portal',
        providerUrl: 'https://agmarknet.gov.in/',
        sourceType: primary?.source === 'manual' ? 'manual_entry' : 'official_agmarknet_sync',
        isOfficialSource: primary?.source !== 'manual',
        isCached: false,
        servedFrom: 'mongodb_synced_store',
        isStale,
        ageHours: ageHours !== null ? Math.round(ageHours * 10) / 10 : null,
        reportedAt: primary?.arrivalDate || (reportedDateRaw ? new Date(reportedDateRaw).toISOString() : null),
        lastUpdatedAt,
        fallbackScope: fallbackSource,
        primaryRecord: primary
          ? {
              commodity: primary.displayName || primary.crop,
              state: primary.state,
              district: primary.district,
              mandi: primary.market || primary.mandiName,
              modalPrice: primary.modalPrice ?? primary.avgPrice ?? null,
              minPrice: primary.minPrice ?? null,
              maxPrice: primary.maxPrice ?? null,
              unit: primary.unit || 'Qtl'
            }
          : null
      }
    };

    this.setCache(cacheKey, result);
    return result;
  }

  public async getSyncStats() {
    const { MarketSyncMetadata } = require('../models/MarketSyncMetadata');
    const latest = await MarketSyncMetadata.findOne({}).sort({ createdAt: -1 }).lean();
    if (!latest) {
      return {
        lastSyncTime: null,
        activeSource: 'N/A',
        status: 'N/A',
        totalProcessed: 0,
        successfulImports: 0,
        totalImported: 0,
        executionTimeSeconds: 0,
        apiHealth: 'N/A',
        noDataCommodities: [],
        apiErrors: []
      };
    }
    return {
      lastSyncTime: latest.lastSyncTime,
      activeSource: latest.activeSource,
      status: latest.status,
      totalProcessed: latest.totalProcessed,
      successfulImports: latest.successfulImports,
      totalImported: latest.totalImported,
      executionTimeSeconds: latest.executionTimeSeconds,
      apiHealth: latest.apiErrors && latest.apiErrors.length > 0 ? 'Degraded' : 'Healthy',
      noDataCommodities: latest.noDataCommodities || [],
      apiErrors: latest.apiErrors || []
    };
  }

  public async getHistory(query: MarketQueryOptions = {}) {
    const cacheKey = `history:${JSON.stringify(query)}`;
    const cachedResult = this.getCached<any>(cacheKey);
    if (cachedResult) {
      return cachedResult;
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(60, Math.max(1, Number(query.limit) || 30));
    
    // Always build the filter without the date filter for historical trends
    const queryCopy = { ...query };
    delete queryCopy.date;
    const filter = buildMarketFilter(queryCopy);

    const [total, history] = await Promise.all([
      MarketPriceHistory.countDocuments(filter),
      MarketPriceHistory.find(filter).sort({ date: -1 }).skip((page - 1) * limit).limit(limit).lean()
    ]);

    console.info(`[Market History Query] Filter: ${JSON.stringify(filter)} | Matched count: ${total}`);

    const result = {
      history: history.map((item) => ({
        date: item.date.toISOString().split('T')[0],
        avgPrice: item.avgPrice,
        minPrice: item.minPrice,
        maxPrice: item.maxPrice,
        crop: item.crop,
        market: item.market,
        district: item.district,
        state: item.state
      })),
      pagination: getPaginationMeta(page, limit, total)
    };

    this.setCache(cacheKey, result);
    return result;
  }

  public async getTrending(query: MarketQueryOptions = {}) {
    const cacheKey = `trending:${JSON.stringify(query)}`;
    const cachedResult = this.getCached<any>(cacheKey);
    if (cachedResult) {
      return cachedResult;
    }

    const filter = buildMarketFilter(query);
    const prices = await MarketPrice.aggregate([
      { $match: filter },
      { $sort: { date: -1, modalPrice: -1 } },
      {
        $group: {
          _id: '$crop',
          doc: { $first: '$$ROOT' }
        }
      },
      { $replaceRoot: { newRoot: '$doc' } },
      { $sort: { modalPrice: -1 } },
      { $limit: 4 }
    ]);
    
    this.setCache(cacheKey, prices);
    return prices;
  }

  public async getNearby(query: MarketQueryOptions = {}) {
    const { MarketComparisonService } = require('./market/marketComparisonService');
    const result = await MarketComparisonService.compareMarkets(query.crop || 'Wheat', {
      state: query.state,
      district: query.district,
      limit: query.limit || 8,
      lat: query.lat,
      lon: query.lon,
      allowNationalFallback: query.allowNationalFallback
    });
    return result.comparisons;
  }

  public async getLastUpdate() {
    const latest = await MarketPrice.findOne({}).sort({ lastUpdated: -1 }).lean();
    return {
      lastUpdated: latest?.lastUpdated || null,
      source: latest?.source || null
    };
  }

  public async syncFromApi() {
    return marketSyncService.syncLatestPrices();
  }

  public async insertManualRecord(payload: Record<string, unknown>) {
    const normalized = normalizeMarketRecord(payload as any, new Date());
    const filter = {
      state: normalized.state,
      district: normalized.district,
      market: normalized.market,
      crop: normalized.crop,
      unit: normalized.unit
    };

    const existing = await MarketPrice.findOne(filter).lean();
    const finalNormalized = { ...normalized };
    if (existing) {
      if (normalized.avgPrice === 0 && existing.avgPrice > 0) {
        finalNormalized.avgPrice = existing.avgPrice;
      }
      if (normalized.modalPrice === 0 && existing.modalPrice > 0) {
        finalNormalized.modalPrice = existing.modalPrice;
      }
      if (normalized.minPrice === 0 && existing.minPrice > 0) {
        finalNormalized.minPrice = existing.minPrice;
      }
      if (normalized.maxPrice === 0 && existing.maxPrice > 0) {
        finalNormalized.maxPrice = existing.maxPrice;
      }
      if (existing.isTrulyZero) {
        finalNormalized.isTrulyZero = true;
      }
    }

    const result = await MarketPrice.findOneAndUpdate(
      filter,
      { $set: { ...finalNormalized, lastUpdated: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const today = new Date();
    const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    
    await MarketPriceHistory.findOneAndUpdate(
      {
        crop: finalNormalized.crop,
        state: finalNormalized.state,
        district: finalNormalized.district,
        market: finalNormalized.market,
        date: { $gte: dayStart, $lt: dayEnd }
      },
      { $setOnInsert: { ...finalNormalized, date: today, lastUpdated: new Date() } },
      { upsert: true }
    );

    this.clearCache();
    return result;
  }

  private buildAnalytics(prices: any[], latestHistory?: any) {
    if (!prices.length) {
      return {
        priceStatus: 'PRICE_UNAVAILABLE',
        todayPrice: 0,
        yesterdayPrice: 0,
        difference: 0,
        percentageChange: 0,
        highestPrice: 0,
        lowestPrice: 0,
        averagePrice: 0,
        arrivalQuantity: 0,
        isTrulyZero: false,
        yesterdayIsTrulyZero: false
      };
    }

    const todayPrice = prices[0]?.avgPrice || prices[0]?.modalPrice || 0;
    const yesterdayPrice = latestHistory?.avgPrice || 0;
    const isTrulyZero = prices[0]?.isTrulyZero || false;
    const yesterdayIsTrulyZero = latestHistory?.isTrulyZero || false;
    const difference = todayPrice - yesterdayPrice;
    const percentageChange = yesterdayPrice > 0 ? (difference / yesterdayPrice) * 100 : 0;

    const highestPrice = prices.reduce((acc, item) => Math.max(acc, item.maxPrice || 0), 0);
    const lowestPrice = prices.reduce((acc, item) => Math.min(acc, item.minPrice || Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    const averagePrice = prices.reduce((acc, item) => acc + (item.avgPrice || item.modalPrice || 0), 0) / prices.length;
    const arrivalQuantity = prices.reduce((acc, item) => acc + (item.arrivalQuantity || 0), 0);

    return {
      priceStatus: 'AVAILABLE',
      todayPrice,
      yesterdayPrice,
      difference,
      percentageChange,
      highestPrice,
      lowestPrice: lowestPrice === Number.POSITIVE_INFINITY ? 0 : lowestPrice,
      averagePrice,
      arrivalQuantity,
      isTrulyZero,
      yesterdayIsTrulyZero
    };
  }
}

export const marketPriceService = new MarketPriceService();
