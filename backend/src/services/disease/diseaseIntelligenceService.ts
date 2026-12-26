import { DiseaseAnalysisService, DiseaseAnalysisResult } from './diseaseAnalysisService';
import { DiseaseRiskEngine, EnvironmentalRiskResult } from './diseaseRiskEngine';
import { DiseaseSeverityService } from './diseaseSeverityService';
import { DiseaseRecommendationService, ActionPlanItem } from './diseaseRecommendationService';
import { CloudinaryService } from '../CloudinaryService';
import { DiseaseHistory } from '../../models/DiseaseHistory';
import { Notification } from '../../models/Notification';
import { User } from '../../models/User';
import { Farm } from '../../models/Farm';
import { Types } from 'mongoose';

export const DISEASE_SCAN_RETENTION_DAYS = 7;

export function getSevenDayRetentionCutoff(referenceDate: Date = new Date()): Date {
  return new Date(referenceDate.getTime() - DISEASE_SCAN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

export interface ComprehensiveDiseaseAssessment {
  id?: string;
  historySaved?: boolean;
  suitableForDiagnosis?: boolean;
  imageUri: string;
  crop: string;
  variety?: string;
  growthStage?: string;
  condition: string;
  diseaseName: string;
  localName: string;
  scientificName: string;
  confidence: 'low' | 'moderate' | 'high';
  confidenceScore: number;
  severity: 'low' | 'moderate' | 'high' | 'uncertain';
  visualObservations: string[];
  farmerObservations?: string;
  symptoms: string[];
  evidence: Array<{ label: string; value: string }>;
  possibleCauses: string[];
  organicTreatment: string[];
  chemicalTreatment: string[];
  pesticideDetails?: any;
  preventiveTips: string[];
  recommendedActions: ActionPlanItem[];
  environmentalContext: EnvironmentalRiskResult;
  limitations: string;
  chemicalSafetyNotice: string;
  followUpDate?: Date;
  followUpStatus?: string;
  progressionNote?: string;
  analyzedAt: Date;
}

export class DiseaseIntelligenceService {
  /**
   * Complete Advanced Disease Intelligence Pipeline:
   * Image Validation → Cloudinary Upload → Gemini Analysis → Env Context → Severity → Action Plan → Persistence → Alerts
   */
  static async processLeafScan(
    imageBuffer: Buffer,
    mimeType: string,
    context: {
      userId?: string;
      farmId?: string;
      crop?: string;
      variety?: string;
      growthStage?: string;
      farmerNotes?: string;
      language?: string;
    }
  ): Promise<ComprehensiveDiseaseAssessment> {
    // 1. Validate Image & Farm ownership (tenant isolation)
    const validation = DiseaseAnalysisService.validateImageBuffer(imageBuffer, mimeType);
    if (!validation.valid) {
      throw new Error(validation.message || 'Invalid image file.');
    }

    if (context.farmId) {
      if (!Types.ObjectId.isValid(context.farmId)) {
        throw new Error('Invalid farm identifier.');
      }
      if (context.userId) {
        const ownedFarm = await Farm.findOne({ _id: context.farmId, user: context.userId }).lean();
        if (!ownedFarm) {
          throw new Error('Access denied for the specified farm.');
        }
      }
    }

    // 2. AI Multimodal Disease Analysis FIRST (never store rejected/unsuitable assets in Cloudinary/disk)
    const analysis: DiseaseAnalysisResult = await DiseaseAnalysisService.analyzeLeafImage(
      imageBuffer,
      mimeType,
      {
        crop: context.crop,
        variety: context.variety,
        growthStage: context.growthStage,
        farmerNotes: context.farmerNotes,
        language: context.language || 'en'
      }
    );

    const isSuitable =
      analysis.suitableForDiagnosis !== false &&
      analysis.condition !== 'INSUFFICIENT_IMAGE_QUALITY';

    // 4. Environmental Risk Context Integration (Step 17 + Step 18)
    const envContext: EnvironmentalRiskResult = await DiseaseRiskEngine.evaluateEnvironmentalContext(
      context.userId,
      context.farmId
    );

    // 5. Severity Assessment
    const severity = isSuitable ? DiseaseSeverityService.assessSeverity(analysis, envContext) : 'uncertain';

    // 6. Action Plan Generation
    const recommendedActions = isSuitable
      ? DiseaseRecommendationService.generateActionPlan(analysis, severity, envContext, context.language || 'en')
      : [
          {
            actionType: 'FOLLOW_UP' as const,
            title: 'Retake Clear Single-Leaf Photo',
            details: analysis.limitations
          }
        ];

    // 7. Progression comparison with previous valid scan within 7-day window
    let previousScanId: string | undefined;
    let progressionNote: string | undefined;

    if (context.userId && context.crop && isSuitable) {
      try {
        const lastScan = await DiseaseHistory.findOne({
          user: context.userId,
          crop: context.crop,
          createdAt: { $gte: getSevenDayRetentionCutoff() }
        }).sort({ createdAt: -1 });

        if (lastScan) {
          previousScanId = lastScan._id.toString();
          if (lastScan.diseaseName === analysis.diseaseName) {
            progressionNote = `Recurring symptom: ${analysis.diseaseName} was previously observed on this crop on ${new Date(lastScan.createdAt).toLocaleDateString()}.`;
          } else {
            progressionNote = `New observation: Previous scan on ${new Date(lastScan.createdAt).toLocaleDateString()} indicated "${lastScan.diseaseName}".`;
          }
        }
      } catch (histErr) {
        console.warn('[DiseaseIntelligenceService] Progression history check error:', histErr);
      }
    }

    // Default follow-up date calculation
    const followUpDays = severity === 'high' ? 2 : severity === 'moderate' ? 5 : 7;
    const defaultFollowUpDate = isSuitable ? new Date(Date.now() + followUpDays * 24 * 60 * 60 * 1000) : undefined;

    // 8. Upload image & persist ONLY genuine diagnosable scans (never save or orphan rejected/offline scans)
    let imageUri = '';
    let imagePublicId = '';
    let recordId: string | undefined;
    let historySaved = false;
    const shouldPersist = Boolean(
      context.userId &&
      isSuitable &&
      !(analysis.condition === 'UNCERTAIN' && analysis.confidenceScore === 0)
    );

    if (shouldPersist && context.userId) {
      try {
        const savedAsset = await CloudinaryService.uploadScanImage(imageBuffer, mimeType);
        imageUri = savedAsset.url;
        imagePublicId = savedAsset.publicId;
      } catch (uploadErr) {
        console.warn('[DiseaseIntelligenceService] Image upload warn:', uploadErr);
      }

      try {
        await User.findByIdAndUpdate(context.userId, { $inc: { scansUsedToday: 1 } });

        const expiresAt = new Date(Date.now() + DISEASE_SCAN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
        const historyDoc = await DiseaseHistory.create({
          user: context.userId,
          farm: context.farmId || undefined,
          crop: analysis.crop || context.crop,
          variety: context.variety,
          growthStage: context.growthStage,
          diseaseName: analysis.diseaseName,
          localName: analysis.localName,
          scientificName: analysis.scientificName,
          condition: analysis.condition,
          confidence: analysis.confidence,
          confidenceScore: analysis.confidenceScore,
          severity,
          imageUri,
          imagePublicId,
          visualObservations: analysis.visualObservations,
          farmerObservations: analysis.farmerObservations || context.farmerNotes,
          suitableForDiagnosis: true,
          symptoms: analysis.symptoms,
          evidence: analysis.evidence,
          possibleCauses: analysis.possibleCauses,
          causes: analysis.possibleCauses,
          organicTreatment: analysis.organicTreatment,
          chemicalTreatment: analysis.chemicalTreatment,
          preventiveTips: analysis.preventiveTips,
          recommendedActions,
          pesticideDetails: analysis.pesticideDetails,
          environmentalContext: {
            temperature: envContext.temperature,
            humidity: envContext.humidity,
            rainProb: envContext.rainProb,
            soilMoisture: envContext.soilMoisture,
            favorabilityNote: envContext.favorabilityNote
          },
          limitations: analysis.limitations,
          chemicalSafetyNotice: analysis.chemicalSafetyNotice,
          followUpDate: defaultFollowUpDate,
          followUpStatus: 'scheduled',
          previousScan: previousScanId || undefined,
          progressionNote,
          farmerNotes: context.farmerNotes,
          language: context.language || 'en',
          expiresAt
        });

        recordId = historyDoc._id.toString();
        historySaved = true;

        // 9. Generate Notification Alert if High / Moderate severity
        if (severity === 'high' || severity === 'moderate') {
          await Notification.create({
            user: context.userId,
            title: `Disease Alert: ${analysis.diseaseName} (${severity.toUpperCase()})`,
            message: `Scan detected ${analysis.diseaseName} on ${analysis.crop || 'crop'}. Immediate field inspection recommended.`,
            type: 'disease',
            isRead: false
          });
        }
      } catch (dbErr) {
        console.error('[DiseaseIntelligenceService] Database save error:', dbErr);
        historySaved = false;
        if (imageUri || imagePublicId) {
          await CloudinaryService.deleteImageAsset(imageUri, imagePublicId);
          imageUri = '';
        }
      }
    }

    return {
      id: recordId,
      historySaved,
      suitableForDiagnosis: isSuitable,
      imageUri,
      crop: analysis.crop || context.crop || 'Crop Leaf',
      variety: context.variety,
      growthStage: context.growthStage,
      condition: analysis.condition,
      diseaseName: analysis.diseaseName,
      localName: analysis.localName,
      scientificName: analysis.scientificName,
      confidence: analysis.confidence,
      confidenceScore: analysis.confidenceScore,
      severity,
      visualObservations: analysis.visualObservations,
      farmerObservations: analysis.farmerObservations || context.farmerNotes,
      symptoms: analysis.symptoms,
      evidence: analysis.evidence,
      possibleCauses: analysis.possibleCauses,
      organicTreatment: analysis.organicTreatment,
      chemicalTreatment: analysis.chemicalTreatment,
      pesticideDetails: analysis.pesticideDetails,
      preventiveTips: analysis.preventiveTips,
      recommendedActions,
      environmentalContext: envContext,
      limitations: analysis.limitations,
      chemicalSafetyNotice: analysis.chemicalSafetyNotice,
      followUpDate: defaultFollowUpDate,
      followUpStatus: isSuitable ? 'scheduled' : 'none',
      progressionNote,
      analyzedAt: new Date()
    };
  }

  /**
   * Deletes expired (>7 days old) scan records and their associated images safely
   */
  static async cleanupExpiredScans(referenceDate: Date = new Date()): Promise<{
    deletedRecords: number;
    cleanedImages: number;
    warnings: string[];
  }> {
    const cutoff = getSevenDayRetentionCutoff(referenceDate);
    const warnings: string[] = [];
    let cleanedImages = 0;

    const expiredDocs = await DiseaseHistory.find({
      $or: [
        { expiresAt: { $lte: referenceDate } },
        { createdAt: { $lt: cutoff } }
      ]
    })
      .select('_id imageUri imagePublicId')
      .lean();

    for (const doc of expiredDocs) {
      if (doc.imageUri || doc.imagePublicId) {
        const res = await CloudinaryService.deleteImageAsset(doc.imageUri ?? undefined, doc.imagePublicId ?? undefined);
        if (res.deleted) {
          cleanedImages++;
        } else if (res.warning) {
          warnings.push(`Scan ${doc._id}: ${res.warning}`);
        }
      }
    }

    if (expiredDocs.length > 0) {
      const ids = expiredDocs.map((d: any) => d._id);
      await DiseaseHistory.deleteMany({ _id: { $in: ids } });
    }

    return {
      deletedRecords: expiredDocs.length,
      cleanedImages,
      warnings
    };
  }

  /**
   * Schedule or update follow-up for a scan
   */
  static async scheduleFollowUp(
    userId: string,
    scanId: string,
    days: number,
    notes?: string
  ) {
    if (!Types.ObjectId.isValid(scanId)) {
      throw new Error('Invalid scan history identifier.');
    }
    const followUpDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const updated = await DiseaseHistory.findOneAndUpdate(
      { _id: scanId, user: userId },
      {
        followUpDate,
        followUpStatus: 'scheduled',
        followUpNotes: notes || `Follow-up scheduled for ${days} days`
      },
      { new: true }
    );
    if (!updated) {
      throw new Error('Scan record not found or access denied.');
    }
    return updated;
  }
}
