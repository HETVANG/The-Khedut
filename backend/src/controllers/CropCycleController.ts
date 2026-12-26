import { Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { AuthRequest } from '../middleware/auth';
import { CropLifecycleService } from '../services/lifecycle/cropLifecycleService';
import { Farm } from '../models/Farm';

export class CropCycleController {
  /**
   * Create new Crop Cycle
   */
  static async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const {
        farmId,
        field,
        fieldName,
        cropName,
        variety,
        plantingDate,
        expectedHarvestDate,
        area,
        areaAcres,
        areaUnit,
        irrigationMethod,
        waterSource,
        seedSource,
        targetYieldKg,
        notes
      } = req.body;
      if (!cropName || !plantingDate) {
        return res.status(400).json({ success: false, message: 'Crop name and planting date are required.' });
      }

      let targetFarmId = farmId;
      if (targetFarmId) {
        if (!Types.ObjectId.isValid(String(targetFarmId))) {
          return res.status(400).json({ success: false, message: 'Invalid farm identifier.' });
        }
        const ownedFarm = await Farm.findOne({ _id: targetFarmId, user: req.user._id }).lean();
        if (!ownedFarm) {
          return res.status(403).json({ success: false, message: 'Access denied for the specified farm.' });
        }
        targetFarmId = ownedFarm._id.toString();
      } else {
        let existingFarm = await Farm.findOne({ user: req.user._id });
        if (!existingFarm) {
          existingFarm = await Farm.create({
            user: req.user._id,
            name: 'Main Farm',
            size: Number(areaAcres || area) || 2.5,
            soilType: 'Alluvial',
            waterSource: irrigationMethod || waterSource || 'Borewell'
          });
        }
        targetFarmId = existingFarm._id.toString();
      }

      const cycle = await CropLifecycleService.createCropCycle(req.user._id.toString(), {
        farmId: targetFarmId,
        field: field || fieldName || 'Main Field',
        cropName,
        variety,
        plantingDate,
        expectedHarvestDate,
        area: Number(area || areaAcres) || 1,
        areaUnit,
        irrigationMethod: irrigationMethod || waterSource || '',
        seedSource,
        targetYieldKg: targetYieldKg ? Number(targetYieldKg) : undefined,
        notes
      });

      return res.status(201).json({ success: true, cycle, data: cycle });
    } catch (error: any) {
      console.error('[CropCycleController.create] Error:', error);
      return res.status(400).json({ success: false, message: error.message || 'Failed to create crop cycle' });
    }
  }

  /**
   * Get user's Crop Cycles list
   */
  static async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const farmId = req.query.farmId as string | undefined;
      const status = req.query.status as string | undefined;

      const cycles = await CropLifecycleService.getUserCropCycles(req.user._id.toString(), farmId, status);
      return res.json({ success: true, cycles, data: cycles });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get complete Crop Cycle Intelligence (weather, risk, irrigation, disease, market, timeline)
   */
  static async getIntelligence(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const cycleId = req.params.id;
      const intelligence = await CropLifecycleService.getCropCycleIntelligence(req.user._id.toString(), cycleId);
      const normalizedIntel = {
        ...intelligence,
        cropCycle: intelligence.cycle,
        growthStage: intelligence.growthStageInfo,
        marketPrices: intelligence.marketIntelligence
      };
      return res.json({
        success: true,
        ...normalizedIntel,
        data: normalizedIntel,
        intelligence: normalizedIntel
      });
    } catch (error: any) {
      return res.status(404).json({ success: false, message: error.message });
    }
  }

  /**
   * Update Crop Cycle / Growth Stage
   */
  static async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const cycleId = req.params.id;
      const updated = await CropLifecycleService.updateCropCycle(req.user._id.toString(), cycleId, req.body);
      return res.json({ success: true, cycle: updated });
    } catch (error: any) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  /**
   * Log Farm Activity on a Crop Cycle
   */
  static async logActivity(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const cycleId = req.params.id;
      if (!Types.ObjectId.isValid(cycleId)) {
        return res.status(400).json({ success: false, message: 'Invalid crop cycle identifier.' });
      }
      const { type, activityType, title, description, date, metadata, quantity, unit, cost } = req.body;
      const rawType = (type || activityType || '').toString().trim();
      if (!rawType || !title) {
        return res.status(400).json({ success: false, message: 'Activity type and title are required.' });
      }

      const activityTypeMap: Record<string, string> = {
        PLANTING: 'planting',
        IRRIGATION: 'irrigation',
        FERTILIZER: 'fertilizer',
        PESTICIDE: 'pesticide',
        DISEASE_SCAN: 'disease_scan',
        SOIL_TEST: 'soil_test',
        WEATHER_EVENT: 'weather_event',
        INSPECTION: 'crop_inspection',
        CROP_INSPECTION: 'crop_inspection',
        HARVEST: 'harvesting',
        HARVESTING: 'harvesting',
        NOTE: 'note',
        OTHER: 'other'
      };
      const normalizedType = activityTypeMap[rawType.toUpperCase()] || rawType.toLowerCase();
      const mergedMetadata = {
        ...(metadata && typeof metadata === 'object' ? metadata : {}),
        ...(quantity !== undefined && quantity !== '' ? { quantity: Number(quantity) } : {}),
        ...(unit ? { unit } : {}),
        ...(cost !== undefined && cost !== '' ? { cost: Number(cost) } : {})
      };

      const activity = await CropLifecycleService.logActivity(req.user._id.toString(), cycleId, {
        type: normalizedType,
        title,
        description,
        date,
        metadata: mergedMetadata
      });

      return res.status(201).json({ success: true, activity });
    } catch (error: any) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  /**
   * Record Harvest event
   */
  static async recordHarvest(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const cycleId = req.params.id;
      if (!Types.ObjectId.isValid(cycleId)) {
        return res.status(400).json({ success: false, message: 'Invalid crop cycle identifier.' });
      }
      const {
        quantity,
        actualYieldKg,
        unit,
        grade,
        qualityGrade,
        sellingMarket,
        buyerName,
        notes,
        completeCycle,
        harvestDate
      } = req.body;
      const numericQuantity = Number(quantity ?? actualYieldKg);
      if (Number.isNaN(numericQuantity) || (quantity === undefined && actualYieldKg === undefined)) {
        return res.status(400).json({ success: false, message: 'Harvest quantity is required.' });
      }

      const updated = await CropLifecycleService.recordHarvest(req.user._id.toString(), cycleId, {
        harvestDate,
        quantity: numericQuantity,
        unit,
        grade: grade || qualityGrade,
        sellingMarket: sellingMarket || buyerName,
        notes,
        completeCycle: Boolean(completeCycle)
      });

      return res.json({ success: true, cycle: updated });
    } catch (error: any) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  /**
   * Complete Crop Cycle
   */
  static async complete(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) return res.status(401).json({ success: false, message: 'Authentication required' });

      const cycleId = req.params.id;
      if (!Types.ObjectId.isValid(cycleId)) {
        return res.status(400).json({ success: false, message: 'Invalid crop cycle identifier.' });
      }
      const updated = await CropLifecycleService.completeCropCycle(req.user._id.toString(), cycleId);
      return res.json({ success: true, cycle: updated });
    } catch (error: any) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }
}
