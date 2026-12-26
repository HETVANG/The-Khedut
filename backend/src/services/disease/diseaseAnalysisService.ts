import { GeminiService } from '../GeminiService';

export interface ImageValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
  width?: number;
  height?: number;
  format?: 'jpeg' | 'png' | 'webp' | 'heic';
}

export interface DiseaseAnalysisResult {
  crop?: string;
  suitableForDiagnosis?: boolean;
  condition: 'HEALTHY' | 'POSSIBLE_DISEASE' | 'POSSIBLE_PEST_DAMAGE' | 'NUTRIENT_RELATED_SYMPTOMS' | 'ENVIRONMENTAL_STRESS' | 'UNCERTAIN' | 'INSUFFICIENT_IMAGE_QUALITY';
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
  pesticideDetails?: {
    localName: string;
    englishName: string;
    brands: string[];
    dosage: string;
    mixingMethod: string;
    precautions: string;
    waitingPeriod: string;
  };
  preventiveTips: string[];
  limitations: string;
  chemicalSafetyNotice: string;
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20)
  };
}

function parseJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 9 <= buffer.length) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7)
      };
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const blockLen = buffer.readUInt16BE(offset + 2);
    if (blockLen < 2) break;
    offset += 2 + blockLen;
  }
  return null;
}

function parseWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 30) return null;
  const chunkHeader = buffer.toString('ascii', 12, 16);
  if (chunkHeader === 'VP8X' && buffer.length >= 30) {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunkHeader === 'VP8L' && buffer.length >= 25) {
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunkHeader === 'VP8 ' && buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff
    };
  }
  return null;
}

export class DiseaseAnalysisService {
  /**
   * Deep validation of uploaded image buffer: magic bytes, pixel dimensions, storyboard ratio, and blank/entropy check
   */
  static validateImageBuffer(buffer?: Buffer, mimeType?: string): ImageValidationResult {
    if (!buffer || buffer.length === 0) {
      return { valid: false, code: 'EMPTY_FILE', message: 'Please upload a clear image of the affected plant leaf.' };
    }

    const maxBytes = 10 * 1024 * 1024;
    if (buffer.length > maxBytes) {
      return { valid: false, code: 'FILE_TOO_LARGE', message: 'Image file size exceeds the 10MB limit. Please upload a smaller image.' };
    }

    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/jpg'];
    if (mimeType && !allowedMimeTypes.includes(mimeType.toLowerCase())) {
      return {
        valid: false,
        code: 'UNSUPPORTED_MIME',
        message: 'Unsupported image format. Please upload a JPG, PNG, WEBP, or HEIC image.'
      };
    }

    if (buffer.length < 24) {
      return {
        valid: false,
        code: 'CORRUPTED_IMAGE',
        message: 'The uploaded image file appears corrupted or incomplete.'
      };
    }

    let format: ImageValidationResult['format'];
    let dims: { width: number; height: number } | null = null;

    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      format = 'jpeg';
      dims = parseJpegDimensions(buffer);
    } else if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      format = 'png';
      dims = parsePngDimensions(buffer);
    } else if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
      format = 'webp';
      dims = parseWebpDimensions(buffer);
    } else if (buffer.toString('ascii', 4, 8) === 'ftyp') {
      format = 'heic';
    } else {
      return {
        valid: false,
        code: 'INVALID_IMAGE_SIGNATURE',
        message: 'Uploaded file does not match a genuine JPEG, PNG, WebP, or HEIC image.'
      };
    }

    if (dims) {
      if (dims.width < 80 || dims.height < 80) {
        return {
          valid: false,
          code: 'IMAGE_TOO_SMALL',
          message: `Image resolution (${dims.width}x${dims.height}px) is too low for reliable leaf diagnosis. Please upload a clear photo at least 80x80 pixels.`,
          width: dims.width,
          height: dims.height,
          format
        };
      }

      const ratio = dims.width / dims.height;
      if (ratio > 3.2 || ratio < 0.31) {
        return {
          valid: false,
          code: 'UNSUITABLE_ASPECT_RATIO',
          message: 'This image has an extreme strip or storyboard aspect ratio and does not look like a standard plant photo. Please upload a single leaf close-up.',
          width: dims.width,
          height: dims.height,
          format
        };
      }

      const pixelCount = dims.width * dims.height;
      const bytesPerPixel = buffer.length / pixelCount;
      const sampleEnd = Math.min(buffer.length, 4096);
      const uniqueBytes = new Set(buffer.subarray(24, sampleEnd)).size;
      if (pixelCount >= 10000 && bytesPerPixel < 0.012 && uniqueBytes < 28) {
        return {
          valid: false,
          code: 'BLANK_OR_UNIFORM_IMAGE',
          message: 'The uploaded image appears blank or solid-colored with no visible plant detail. Please capture a clear photo of the crop leaf.',
          width: dims.width,
          height: dims.height,
          format
        };
      }
    }

    return { valid: true, width: dims?.width, height: dims?.height, format };
  }

  /**
   * Perform AI multimodal vision analysis via Gemini with crop/farm context
   */
  static async analyzeLeafImage(
    imageBuffer: Buffer,
    mimeType: string,
    context: {
      crop?: string;
      variety?: string;
      growthStage?: string;
      farmerNotes?: string;
      language?: string;
    }
  ): Promise<DiseaseAnalysisResult> {
    const lang = context.language || 'en';
    const knownCrop = context.crop ? `Farmer-selected Crop (secondary context only): ${context.crop}` : 'Crop: Not specified';
    const variety = context.variety ? `, Variety: ${context.variety}` : '';
    const stage = context.growthStage ? `, Growth Stage: ${context.growthStage}` : '';
    const notes = context.farmerNotes ? `, Farmer Observations (do NOT treat as visual proof): "${context.farmerNotes}"` : '';

    const contextHeader = `${knownCrop}${variety}${stage}${notes}`;

    try {
      const result = await GeminiService.diagnoseCropDiseaseWithContext(
        imageBuffer,
        mimeType,
        contextHeader,
        lang
      );

      return this.normalizeAnalysisResult(result, context.crop, context.farmerNotes);
    } catch (err) {
      console.warn('[DiseaseAnalysisService] Vision AI unavailable or failed:', err);
      return this.getUncertainUnavailableResult(context.crop, context.farmerNotes, lang);
    }
  }

  /**
   * Normalize and validate raw AI response without inventing diseases or pesticide dosages
   */
  private static normalizeAnalysisResult(raw: any, defaultCrop?: string, farmerNotes?: string): DiseaseAnalysisResult {
    const validConditions = [
      'HEALTHY',
      'POSSIBLE_DISEASE',
      'POSSIBLE_PEST_DAMAGE',
      'NUTRIENT_RELATED_SYMPTOMS',
      'ENVIRONMENTAL_STRESS',
      'UNCERTAIN',
      'INSUFFICIENT_IMAGE_QUALITY'
    ];

    let condition = (raw?.condition || '').toUpperCase();
    if (raw?.isPlantImage === false) {
      condition = 'INSUFFICIENT_IMAGE_QUALITY';
    } else if (raw?.suitableForDiagnosis === false && condition !== 'UNCERTAIN') {
      condition = 'INSUFFICIENT_IMAGE_QUALITY';
    }
    if (!validConditions.includes(condition)) {
      condition = 'UNCERTAIN';
    }

    const isUncertainOrInsufficient = condition === 'UNCERTAIN' || condition === 'INSUFFICIENT_IMAGE_QUALITY';
    const rawConf = (raw?.confidence || '').toLowerCase();
    let confidenceScore = typeof raw?.confidenceScore === 'number' ? raw.confidenceScore : isUncertainOrInsufficient ? 0.25 : 0.7;
    if (condition === 'INSUFFICIENT_IMAGE_QUALITY') {
      confidenceScore = Math.min(confidenceScore, 0.2);
    } else if (condition === 'UNCERTAIN') {
      confidenceScore = Math.min(confidenceScore, 0.45);
    }

    const confidence: 'low' | 'moderate' | 'high' = isUncertainOrInsufficient
      ? 'low'
      : rawConf === 'high' && confidenceScore > 0.85
      ? 'high'
      : rawConf === 'low' || confidenceScore < 0.6
      ? 'low'
      : 'moderate';

    const rawSev = (raw?.severity || '').toLowerCase();
    const severity: 'low' | 'moderate' | 'high' | 'uncertain' = isUncertainOrInsufficient
      ? 'uncertain'
      : rawSev === 'high'
      ? 'high'
      : rawSev === 'low'
      ? 'low'
      : rawSev === 'uncertain'
      ? 'uncertain'
      : 'moderate';

    const visualObservations = Array.isArray(raw?.visualObservations) && raw.visualObservations.length > 0
      ? raw.visualObservations
      : Array.isArray(raw?.symptoms) && raw.symptoms.length > 0
      ? raw.symptoms
      : [];

    return {
      crop: raw?.crop || defaultCrop || 'Unconfirmed Subject',
      suitableForDiagnosis: !isUncertainOrInsufficient,
      condition: condition as DiseaseAnalysisResult['condition'],
      diseaseName: raw?.name || raw?.diseaseName || (condition === 'INSUFFICIENT_IMAGE_QUALITY' ? 'Unsuitable or Unclear Image' : 'Uncertain Visual Findings'),
      localName: raw?.localName || raw?.name || (isUncertainOrInsufficient ? 'Unconfirmed' : 'Observed Condition'),
      scientificName: isUncertainOrInsufficient ? 'N/A' : (raw?.scientificName || 'N/A'),
      confidence,
      confidenceScore,
      severity,
      visualObservations,
      farmerObservations: raw?.farmerObservations || farmerNotes || undefined,
      symptoms: visualObservations.length > 0
        ? visualObservations
        : [isUncertainOrInsufficient ? 'Insufficient clear plant or leaf symptom evidence visible in the uploaded image.' : 'No specific lesions noted.'],
      evidence: Array.isArray(raw?.evidence) && raw.evidence.length > 0
        ? raw.evidence
        : [
            {
              label: 'Visual Image Evidence',
              value: visualObservations[0] || 'Insufficient plant detail observed directly from the uploaded image.'
            },
            ...(farmerNotes
              ? [{ label: 'Farmer Notes (Context Only)', value: farmerNotes }]
              : [])
          ],
      possibleCauses: isUncertainOrInsufficient ? [] : (Array.isArray(raw?.causes || raw?.possibleCauses) ? (raw.causes || raw.possibleCauses) : []),
      organicTreatment: isUncertainOrInsufficient ? [] : (Array.isArray(raw?.organicTreatment) ? raw.organicTreatment : []),
      chemicalTreatment: isUncertainOrInsufficient ? [] : (Array.isArray(raw?.chemicalTreatment) ? raw.chemicalTreatment : []),
      pesticideDetails: !isUncertainOrInsufficient && condition !== 'HEALTHY' && raw?.pesticideDetails
        ? {
            localName: raw.pesticideDetails.localName || 'Registered Formulation',
            englishName: raw.pesticideDetails.englishName || 'Verify active ingredient with agronomist',
            brands: Array.isArray(raw.pesticideDetails.brands) ? raw.pesticideDetails.brands : [],
            dosage: raw.pesticideDetails.dosage || 'Follow official label dosage only — do not exceed labeled limits',
            mixingMethod: raw.pesticideDetails.mixingMethod || 'Follow registered product label',
            precautions: raw.pesticideDetails.precautions || 'Wear protective gloves and mask when applying',
            waitingPeriod: raw.pesticideDetails.waitingPeriod || 'Observe labeled pre-harvest interval'
          }
        : undefined,
      preventiveTips: Array.isArray(raw?.preventiveTips) ? raw.preventiveTips : [],
      limitations: raw?.limitations || 'AI vision provides preliminary decision support only. Always inspect the actual crop with a certified agronomist before chemical spraying.',
      chemicalSafetyNotice: 'IMPORTANT SAFETY NOTICE: No dosage is prescriptive unless confirmed by a certified agronomist and matching the registered pesticide label.'
    };
  }

  /**
   * Honest UNCERTAIN result when AI vision is offline/unconfigured — never fabricates a disease
   */
  private static getUncertainUnavailableResult(crop?: string, farmerNotes?: string, lang: string = 'en'): DiseaseAnalysisResult {
    const msgMap: Record<string, { title: string; limit: string; tip: string }> = {
      hi: {
        title: 'विज़न विश्लेषण अभी उपलब्ध नहीं है (अनिश्चित)',
        limit: 'लाइव एआई विज़न सेवा अभी उपलब्ध नहीं है। हम बिना फोटो प्रमाण के बीमारी या दवा की मात्रा का अनुमान नहीं लगाते।',
        tip: 'स्पष्ट दिन के उजाले में पत्ते की निकट से फोटो दोबारा अपलोड करें या स्थानीय कृषि विशेषज्ञ से सलाह लें।'
      },
      gu: {
        title: 'વિઝન વિશ્લેષણ હાલમાં ઉપલબ્ધ નથી (અનિશ્ચિત)',
        limit: 'લાઈવ એઆઈ વિઝન સેવા ઉપલબ્ધ ન હોવાથી ફોટો વિના ખોટા રોગ કે દવાની માત્રા બતાવવામાં આવતી નથી.',
        tip: 'કૃપા કરીને દિવસના પ્રકાશમાં પાંદડાનો સ્પષ્ટ ફોટો અપલોડ કરો અથવા કૃષિ નિષ્ણાતની સલાહ લો.'
      }
    };
    const localized = msgMap[lang] || {
      title: 'Vision Analysis Unavailable — Diagnosis Uncertain',
      limit: 'Live vision AI is currently unavailable or could not verify the uploaded image. No disease, symptoms, or pesticide dosages have been fabricated.',
      tip: 'Retake a sharp, well-lit close-up of a single affected plant leaf or consult a local agronomist.'
    };

    return {
      crop: crop || 'Unconfirmed Subject',
      suitableForDiagnosis: false,
      condition: 'UNCERTAIN',
      diseaseName: localized.title,
      localName: 'Uncertain',
      scientificName: 'N/A',
      confidence: 'low',
      confidenceScore: 0,
      severity: 'uncertain',
      visualObservations: [],
      farmerObservations: farmerNotes,
      symptoms: [localized.limit],
      evidence: [
        { label: 'Visual Image Evidence', value: 'Live vision analysis did not complete.' },
        ...(farmerNotes ? [{ label: 'Farmer Notes (Context Only)', value: farmerNotes }] : [])
      ],
      possibleCauses: [],
      organicTreatment: [],
      chemicalTreatment: [],
      pesticideDetails: undefined,
      preventiveTips: [localized.tip],
      limitations: localized.limit,
      chemicalSafetyNotice: 'No chemical recommendation or dosage is issued without verified visual diagnosis.'
    };
  }
}
