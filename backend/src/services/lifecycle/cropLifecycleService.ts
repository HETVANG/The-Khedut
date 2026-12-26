import { Types } from 'mongoose';
import { CropCycle } from '../../models/CropCycle';
import { FarmActivity } from '../../models/FarmActivity';
import { Farm } from '../../models/Farm';
import { GrowthStageEngine } from './growthStageEngine';
import { CopilotContextService } from '../CopilotContextService';
import { MarketIntelligenceService } from '../market/marketIntelligenceService';
import { DiseaseHistory } from '../../models/DiseaseHistory';

export function serializeCropCycle(cycle: any, farm?: any) {
  if (!cycle) return null;
  const plain = typeof cycle.toObject === 'function' ? cycle.toObject() : { ...cycle };
  const fieldName = plain.field || plain.fieldName || 'Main Field';
  const areaAcres = plain.area ?? plain.areaAcres ?? 1;
  const currentStage = plain.currentGrowthStage || plain.currentStage || 'VEGETATIVE';
  const irrigationMethod = plain.irrigationMethod || farm?.waterSource || '';
  const actualYieldKg = plain.harvestYield?.quantity ?? plain.actualYieldKg;
  return {
    ...plain,
    fieldName,
    field: fieldName,
    areaAcres,
    area: areaAcres,
    currentStage,
    currentGrowthStage: currentStage,
    irrigationMethod,
    sowingDate: plain.plantingDate,
    actualYieldKg,
    targetYieldKg: plain.targetYieldKg,
  };
}

export function serializeFarmActivity(act: any) {
  if (!act) return null;
  const plain = typeof act.toObject === 'function' ? act.toObject() : { ...act };
  return {
    ...plain,
    activityType: plain.type || plain.activityType || 'note',
    quantity: plain.metadata?.quantity ?? plain.quantity,
    unit: plain.metadata?.unit ?? plain.unit,
    cost: plain.metadata?.cost ?? plain.cost,
  };
}

export interface CropCycleIntelligence {
  cycle: any;
  growthStageInfo: {
    stage: string;
    label: string;
    daysSincePlanting: number;
    progressPct: number;
  };
  weather: any;
  predictiveRisks: any[];
  irrigationStatus: any;
  diseaseDiagnosis: any;
  marketIntelligence: any;
  recentActivities: any[];
  tasks: any[];
}

export class CropLifecycleService {
  /**
   * Create a new Crop Cycle
   */
  static async createCropCycle(
    userId: string,
    payload: {
      farmId: string;
      field?: string;
      cropName: string;
      variety?: string;
      plantingDate: Date | string;
      expectedHarvestDate?: Date | string;
      area?: number;
      areaUnit?: string;
      irrigationMethod?: string;
      seedSource?: string;
      targetYieldKg?: number;
      notes?: string;
    }
  ) {
    const plantingDate = new Date(payload.plantingDate);
    const expectedHarvestDate = payload.expectedHarvestDate 
      ? new Date(payload.expectedHarvestDate) 
      : GrowthStageEngine.estimateExpectedHarvestDate(payload.cropName, plantingDate);

    const stageEst = GrowthStageEngine.estimateGrowthStage(payload.cropName, plantingDate);

    const cycle = await CropCycle.create({
      user: userId,
      farm: payload.farmId,
      field: payload.field || 'Field A',
      cropName: payload.cropName,
      variety: payload.variety || 'Standard',
      plantingDate,
      expectedHarvestDate,
      currentGrowthStage: stageEst.stage,
      isStageManuallySet: false,
      status: 'ACTIVE',
      area: payload.area || 1,
      areaUnit: payload.areaUnit || 'acres',
      irrigationMethod: payload.irrigationMethod || '',
      seedSource: payload.seedSource,
      targetYieldKg: payload.targetYieldKg,
      notes: payload.notes
    });

    // Automatically log initial planting activity
    await FarmActivity.create({
      user: userId,
      farm: payload.farmId,
      cropCycle: cycle._id,
      type: 'planting',
      date: plantingDate,
      title: `Planted ${payload.cropName} (${payload.variety || 'Standard'})`,
      description: `Crop cycle initialized on ${payload.field || 'Field A'}. Expected harvest on ${expectedHarvestDate.toLocaleDateString()}.`,
      metadata: { area: payload.area, seedSource: payload.seedSource }
    });

    // Update farm currentCrops array strictly for the owning user's farm
    try {
      await Farm.findOneAndUpdate(
        { _id: payload.farmId, user: userId },
        { $addToSet: { currentCrops: payload.cropName } }
      );
    } catch (farmErr) {
      console.warn('[CropLifecycleService] Update farm currentCrops warn:', farmErr);
    }

    return serializeCropCycle(cycle);
  }

  /**
   * Fetch complete Crop Cycle Intelligence aggregating Step 16-20 engines
   */
  static async getCropCycleIntelligence(
    userId: string,
    cycleId: string
  ): Promise<CropCycleIntelligence> {
    if (!Types.ObjectId.isValid(cycleId)) {
      throw new Error('Invalid crop cycle identifier.');
    }

    const rawCycle = await CropCycle.findOne({ _id: cycleId, user: userId }).lean();
    if (!rawCycle) {
      throw new Error('Crop cycle record not found or access denied.');
    }

    let farm: any = null;
    if (rawCycle.farm) {
      try {
        farm = await Farm.findById(rawCycle.farm).lean();
      } catch {
        farm = null;
      }
    }

    const cycle = serializeCropCycle(rawCycle, farm);
    const estimated = GrowthStageEngine.estimateGrowthStage(cycle.cropName, cycle.plantingDate);
    const plantingDateObj = new Date(cycle.plantingDate);
    const plantingMs = plantingDateObj.getTime();
    const expectedHarvestDate = cycle.expectedHarvestDate || GrowthStageEngine.estimateExpectedHarvestDate(cycle.cropName, plantingDateObj);
    const daysSincePlanting = Math.max(0, Math.floor((Date.now() - plantingMs) / (1000 * 60 * 60 * 24)));
    const daysRemainingToHarvest = Math.max(
      0,
      Math.ceil((new Date(expectedHarvestDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    );

    // Growth Stage Info
    const stageInfo = cycle.isStageManuallySet
      ? {
          stage: cycle.currentGrowthStage,
          estimatedStage: cycle.currentGrowthStage,
          label: cycle.currentGrowthStage.replace(/_/g, ' '),
          daysSincePlanting,
          progressPct: estimated.progressPct,
          progressPercentage: estimated.progressPct,
          daysRemainingToHarvest,
          expectedHarvestDate,
        }
      : {
          ...estimated,
          estimatedStage: estimated.stage,
          progressPercentage: estimated.progressPct,
          daysRemainingToHarvest,
          expectedHarvestDate,
        };

    // Fetch Context via CopilotContextService safely so persisted crop details never fail on external telemetry errors
    let ctx: any = {};
    try {
      ctx = await CopilotContextService.getFarmContext(userId, cycle.farm?.toString());
    } catch (ctxErr) {
      console.warn('[CropLifecycleService] Farm context fetch warn:', ctxErr);
      ctx = {};
    }

    // Fetch Market Intelligence via Step 20 Engine
    let marketIntel: any = null;
    try {
      marketIntel = await MarketIntelligenceService.getCommodityIntelligence(cycle.cropName, {
        userId,
        state: ctx.farm?.location?.state || farm?.state || undefined,
        district: ctx.farm?.location?.district || farm?.district || undefined
      });
    } catch (mErr) {
      console.warn('[CropLifecycleService] Market intelligence fetch warn:', mErr);
    }

    // Fetch Latest Disease Scan for this crop
    let latestDiseaseScan: any = null;
    try {
      latestDiseaseScan = await DiseaseHistory.findOne({
        user: userId,
        crop: new RegExp(`^${cycle.cropName}$`, 'i')
      }).sort({ createdAt: -1 }).lean();
    } catch (dErr) {
      console.warn('[CropLifecycleService] Disease scan fetch warn:', dErr);
    }

    // Fetch Recent Activities Log
    const rawActivities = await FarmActivity.find({ cropCycle: cycleId, user: userId })
      .sort({ date: -1 })
      .limit(20)
      .lean();
    const recentActivities = rawActivities.map(serializeFarmActivity);

    // Daily Action Tasks derived from real data
    const tasks: any[] = [];
    if (ctx.weather?.rainProbability && ctx.weather.rainProbability > 60) {
      tasks.push({
        title: 'Prepare for Rainfall',
        reason: `${ctx.weather.rainProbability}% rain forecast expected. Ensure field drainage channels are clear.`,
        category: 'weather_prep',
        priority: 'high'
      });
    }

    if (latestDiseaseScan && latestDiseaseScan.condition !== 'HEALTHY') {
      tasks.push({
        title: `Disease Re-check: ${latestDiseaseScan.diseaseName}`,
        reason: `Previous scan on ${new Date(latestDiseaseScan.createdAt).toLocaleDateString()} indicated ${latestDiseaseScan.diseaseName}. Inspect foliage for symptom spread.`,
        category: 'disease_check',
        priority: latestDiseaseScan.severity === 'high' ? 'high' : 'medium'
      });
    }

    tasks.push({
      title: 'Inspect Soil & Moisture',
      reason: 'Check root zone moisture before scheduled irrigation.',
      category: 'irrigation',
      priority: 'medium'
    });

    return {
      cycle,
      growthStageInfo: stageInfo,
      weather: ctx.weather || null,
      predictiveRisks: ctx.predictiveRisks || ctx.predictions?.signals || [],
      irrigationStatus: ctx.irrigation || (cycle.irrigationMethod ? { status: cycle.irrigationMethod, summary: `Configured irrigation: ${cycle.irrigationMethod}` } : null),
      diseaseDiagnosis: latestDiseaseScan,
      marketIntelligence: marketIntel,
      recentActivities,
      tasks
    };
  }

  /**
   * Log a new activity on a crop cycle
   */
  static async logActivity(
    userId: string,
    cycleId: string,
    payload: {
      type: string;
      title: string;
      description?: string;
      date?: Date | string;
      metadata?: any;
    }
  ) {
    const cycle = await CropCycle.findOne({ _id: cycleId, user: userId }).lean();
    if (!cycle) {
      throw new Error('Crop cycle record not found or access denied.');
    }

    const activity = await FarmActivity.create({
      user: userId,
      farm: cycle.farm,
      cropCycle: cycleId,
      type: payload.type as any,
      date: payload.date ? new Date(payload.date) : new Date(),
      title: payload.title,
      description: payload.description,
      metadata: payload.metadata
    });

    return activity;
  }

  /**
   * Record Harvest event and update crop cycle status
   */
  static async recordHarvest(
    userId: string,
    cycleId: string,
    payload: {
      harvestDate?: Date | string;
      quantity: number;
      unit?: string;
      grade?: string;
      sellingMarket?: string;
      notes?: string;
      completeCycle?: boolean;
    }
  ) {
    const harvestDate = payload.harvestDate ? new Date(payload.harvestDate) : new Date();

    const updated = await CropCycle.findOneAndUpdate(
      { _id: cycleId, user: userId },
      {
        status: payload.completeCycle ? 'COMPLETED' : 'HARVESTING',
        actualHarvestDate: harvestDate,
        currentGrowthStage: 'HARVEST',
        harvestYield: {
          quantity: payload.quantity,
          unit: payload.unit || 'kg',
          grade: payload.grade || 'Grade A',
          sellingMarket: payload.sellingMarket,
          notes: payload.notes
        }
      },
      { new: true }
    );

    if (!updated) {
      throw new Error('Crop cycle record not found or access denied.');
    }

    // Log harvest activity
    await FarmActivity.create({
      user: userId,
      farm: updated.farm,
      cropCycle: cycleId,
      type: 'harvesting',
      date: harvestDate,
      title: `Harvested ${payload.quantity} ${payload.unit || 'kg'} of ${updated.cropName}`,
      description: `Recorded harvest yield on field ${updated.field || 'Field A'}. Grade: ${payload.grade || 'Grade A'}. Market: ${payload.sellingMarket || 'Local Mandi'}.`,
      metadata: payload
    });

    return serializeCropCycle(updated);
  }

  /**
   * Mark Crop Cycle COMPLETED and preserve history
   */
  static async completeCropCycle(userId: string, cycleId: string) {
    const updated = await CropCycle.findOneAndUpdate(
      { _id: cycleId, user: userId },
      {
        status: 'COMPLETED',
        currentGrowthStage: 'POST_HARVEST',
        actualHarvestDate: new Date()
      },
      { new: true }
    );

    if (!updated) {
      throw new Error('Crop cycle record not found or access denied.');
    }

    await FarmActivity.create({
      user: userId,
      farm: updated.farm,
      cropCycle: cycleId,
      type: 'note',
      date: new Date(),
      title: `Completed Crop Cycle: ${updated.cropName}`,
      description: `Crop cultivation cycle completed successfully. Historical records preserved in crop knowledge base.`
    });

    return serializeCropCycle(updated);
  }

  /**
   * Update Crop Cycle details or manual growth stage
   */
  static async updateCropCycle(
    userId: string,
    cycleId: string,
    updates: any
  ) {
    if (!Types.ObjectId.isValid(cycleId)) {
      throw new Error('Invalid crop cycle identifier.');
    }

    const sanitized: any = {};
    if (updates.cropName !== undefined) sanitized.cropName = String(updates.cropName).trim();
    if (updates.variety !== undefined) sanitized.variety = String(updates.variety).trim();
    if (updates.field !== undefined || updates.fieldName !== undefined) {
      sanitized.field = String(updates.field ?? updates.fieldName).trim();
    }
    if (updates.area !== undefined || updates.areaAcres !== undefined) {
      const numericArea = Number(updates.area ?? updates.areaAcres);
      if (Number.isFinite(numericArea) && numericArea > 0) sanitized.area = numericArea;
    }
    if (updates.areaUnit !== undefined) sanitized.areaUnit = updates.areaUnit;
    if (updates.plantingDate) sanitized.plantingDate = new Date(updates.plantingDate);
    if (updates.expectedHarvestDate) sanitized.expectedHarvestDate = new Date(updates.expectedHarvestDate);
    if (updates.irrigationMethod !== undefined || updates.waterSource !== undefined) {
      sanitized.irrigationMethod = String(updates.irrigationMethod ?? updates.waterSource).trim();
    }
    if (updates.seedSource !== undefined) sanitized.seedSource = String(updates.seedSource).trim();
    if (updates.targetYieldKg !== undefined) {
      const numericTarget = Number(updates.targetYieldKg);
      if (Number.isFinite(numericTarget)) sanitized.targetYieldKg = numericTarget;
    }
    if (updates.notes !== undefined) sanitized.notes = String(updates.notes).trim();
    if (updates.status !== undefined) sanitized.status = updates.status;

    const stage = updates.currentGrowthStage || updates.currentStage;
    if (stage) {
      sanitized.currentGrowthStage = stage;
      sanitized.isStageManuallySet = true;
    }

    const updated = await CropCycle.findOneAndUpdate(
      { _id: cycleId, user: userId },
      { $set: sanitized },
      { new: true }
    );

    if (!updated) {
      throw new Error('Crop cycle record not found or access denied.');
    }

    return serializeCropCycle(updated);
  }

  /**
   * Get user's crop cycles list (active or historical)
   */
  static async getUserCropCycles(
    userId: string,
    farmId?: string,
    status?: string
  ) {
    const query: any = { user: userId };
    if (farmId) query.farm = farmId;
    if (status) query.status = status;

    const cycles = await CropCycle.find(query)
      .sort({ createdAt: -1 })
      .lean();

    const farmIds = Array.from(new Set(cycles.map((c: any) => c.farm?.toString()).filter(Boolean)));
    const farms = farmIds.length > 0 ? await Farm.find({ _id: { $in: farmIds } }).lean() : [];
    const farmMap = new Map(farms.map((f: any) => [f._id.toString(), f]));

    return cycles.map((c: any) => ({
      ...serializeCropCycle(c, c.farm ? farmMap.get(c.farm.toString()) : undefined),
      stageInfo: GrowthStageEngine.estimateGrowthStage(c.cropName, c.plantingDate)
    }));
  }
}
