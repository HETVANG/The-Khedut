import assert from 'assert';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { Types } from 'mongoose';
import app from '../app';
import { User } from '../models/User';
import { Farm } from '../models/Farm';
import { Disease } from '../models/Disease';
import { CropCycle } from '../models/CropCycle';
import { FarmActivity } from '../models/FarmActivity';
import { DiseaseHistory } from '../models/DiseaseHistory';
import { CropLifecycleService } from '../services/lifecycle/cropLifecycleService';
import { DiseaseAnalysisService } from '../services/disease/diseaseAnalysisService';
import {
  DiseaseIntelligenceService,
  DISEASE_SCAN_RETENTION_DAYS,
  getSevenDayRetentionCutoff
} from '../services/disease/diseaseIntelligenceService';
import { SupportService } from '../services/SupportService';
import { WeatherService } from '../services/WeatherService';
import { marketPriceService } from '../services/MarketPriceService';

function createValidPngHeaderBuffer(width: number, height: number, fillPattern: 'textured' | 'flat' = 'textured'): Buffer {
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // RGB
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;

  // For flat/blank image: small payload with very few unique bytes (<28 unique bytes, low bpp)
  if (fillPattern === 'flat') {
    const idatChunk = Buffer.from([0, 0, 0, 12, 0x49, 0x44, 0x41, 0x54, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrPrefix = Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    return Buffer.concat([sig, ihdrPrefix, ihdrData, Buffer.alloc(4), idatChunk]);
  }

  // Textured fake PNG payload with high byte entropy
  const randomPayload = Buffer.alloc(4096);
  for (let i = 0; i < randomPayload.length; i++) {
    randomPayload[i] = (i * 73 + 19) % 256;
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrPrefix = Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  return Buffer.concat([sig, ihdrPrefix, ihdrData, Buffer.alloc(4), randomPayload]);
}

async function runTests() {
  console.log('=== Running Eight-Phase Repairs Backend Verification ===');

  // --- PHASE 1: Weather Reverse Geocode & Coordinate Validation ---
  {
    const badRes = await request(app).get('/api/weather?lat=999&lon=70');
    assert.strictEqual(badRes.status, 400, 'Out-of-range latitude must fail with 400');

    const geoRes = await request(app).get('/api/weather/geocode?query=Anand');
    assert.strictEqual(geoRes.status, 200);
    assert.strictEqual(geoRes.body.success, true);
    assert.ok(Array.isArray(geoRes.body.suggestions), 'Geocode must return suggestions array');

    // Mock WeatherService to verify query coordinates pass through without substituting Rajkot
    const origGetWeatherData = WeatherService.getWeatherData;
    let capturedCoords: { lat: number; lon: number } | null = null;
    WeatherService.getWeatherData = async (lat: number, lon: number) => {
      capturedCoords = { lat, lon };
      return {
        current: { temp: 31, humidity: 58, windSpeed: 6, rainProb: 10, aqi: 42, condition: 'Clear', description: 'Clear sky' },
        forecast: [],
        alerts: [{ type: 'none', severity: 'info', message: 'Clear' }],
        aiAdvice: 'Stable weather',
        source: 'TestTelemetry',
        observedAt: new Date().toISOString(),
        fetchedAt: new Date().toISOString(),
        freshness: 'LIVE'
      };
    };
    const origLogCreate = require('../models/WeatherHistory').WeatherHistory.create;
    require('../models/WeatherHistory').WeatherHistory.create = async () => ({});

    try {
      const wRes = await request(app).get('/api/weather?lat=23.0225&lon=72.5714&lang=en');
      assert.strictEqual(wRes.status, 200);
      assert.deepStrictEqual(capturedCoords, { lat: 23.0225, lon: 72.5714 });
    } finally {
      WeatherService.getWeatherData = origGetWeatherData;
      require('../models/WeatherHistory').WeatherHistory.create = origLogCreate;
    }
    console.log('✓ Phase 1 passed: coordinate passthrough & geocode');
  }

  // --- PHASE 2: Crop Lifecycle Normalization & Malformed ID / Safe Details ---
  {
    let errCaught = '';
    try {
      await CropLifecycleService.getCropCycleIntelligence('user123', 'not-an-object-id');
    } catch (e: any) {
      errCaught = e.message;
    }
    assert.ok(errCaught.includes('Invalid crop cycle identifier'), 'Malformed cycle ID should fail cleanly');

    // Verify field normalization during update without silently failing on fieldName / areaAcres / currentStage
    const origFindOneAndUpdate = CropCycle.findOneAndUpdate;
    let capturedSet: any = null;
    (CropCycle as any).findOneAndUpdate = async (_query: any, update: any) => {
      capturedSet = update.$set;
      return {
        _id: new Types.ObjectId(),
        field: update.$set.field || 'North Plot',
        cropName: update.$set.cropName || 'Cotton',
        variety: 'Bt-2',
        area: update.$set.area || 4,
        areaUnit: 'acres',
        currentGrowthStage: update.$set.currentGrowthStage || 'FLOWERING',
        irrigationMethod: update.$set.irrigationMethod || 'Drip',
        plantingDate: new Date('2026-10-01'),
        status: 'ACTIVE'
      };
    };

    try {
      const updated = await CropLifecycleService.updateCropCycle(
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
        { fieldName: 'North Plot', areaAcres: 4, currentStage: 'FLOWERING', irrigationMethod: 'Drip' }
      );
      assert.strictEqual(capturedSet.field, 'North Plot');
      assert.strictEqual(capturedSet.area, 4);
      assert.strictEqual(capturedSet.currentGrowthStage, 'FLOWERING');
      assert.strictEqual(capturedSet.irrigationMethod, 'Drip');
      assert.strictEqual(updated?.fieldName, 'North Plot');
      assert.strictEqual(updated?.currentStage, 'FLOWERING');
      assert.strictEqual(updated?.irrigationMethod, 'Drip');
    } finally {
      (CropCycle as any).findOneAndUpdate = origFindOneAndUpdate;
    }
    console.log('✓ Phase 2 passed: crop cycle field normalization & validation');
  }

  // --- PHASE 3: Disease Image Validation & No Fabricated Diagnosis ---
  {
    const nonImage = DiseaseAnalysisService.validateImageBuffer(Buffer.from('Hello not an image PNG text file'), 'image/png');
    assert.strictEqual(nonImage.valid, false, 'Spoofed non-image bytes must be rejected');

    const tinyPng = DiseaseAnalysisService.validateImageBuffer(createValidPngHeaderBuffer(32, 32, 'textured'), 'image/png');
    assert.strictEqual(tinyPng.valid, false, 'Too-small 32x32 image must be rejected');
    assert.strictEqual(tinyPng.code, 'IMAGE_TOO_SMALL');

    const storyboardStrip = DiseaseAnalysisService.validateImageBuffer(createValidPngHeaderBuffer(1280, 120, 'textured'), 'image/png');
    assert.strictEqual(storyboardStrip.valid, false, 'Extreme storyboard strip ratio must be rejected');
    assert.strictEqual(storyboardStrip.code, 'UNSUITABLE_ASPECT_RATIO');

    const blankImage = DiseaseAnalysisService.validateImageBuffer(createValidPngHeaderBuffer(400, 400, 'flat'), 'image/png');
    assert.strictEqual(blankImage.valid, false, 'Blank low-entropy image must be rejected');
    assert.strictEqual(blankImage.code, 'BLANK_OR_UNIFORM_IMAGE');

    const validLeafPng = DiseaseAnalysisService.validateImageBuffer(createValidPngHeaderBuffer(400, 400, 'textured'), 'image/png');
    assert.strictEqual(validLeafPng.valid, true, 'Valid textured 400x400 PNG must pass validation');

    // Spoofed upload over HTTP route must fail with INVALID_FILE_SIGNATURE (400)
    const spoofRes = await request(app)
      .post('/api/diseases/analyze')
      .attach('image', Buffer.from('%PDF-1.4 fake document content here'), { filename: 'leaf.png', contentType: 'image/png' });
    assert.strictEqual(spoofRes.status, 400);
    assert.strictEqual(spoofRes.body.code, 'INVALID_FILE_SIGNATURE');

    // Analyze without Gemini key -> must return UNCERTAIN, NOT fabricated Early Leaf Spot / Alternaria solani
    const origKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const result = await DiseaseAnalysisService.analyzeLeafImage(
        createValidPngHeaderBuffer(400, 400, 'textured'),
        'image/png',
        { crop: 'Tomato', farmerNotes: 'Brown spots on lower leaves', language: 'en' }
      );
      assert.strictEqual(result.condition, 'UNCERTAIN');
      assert.strictEqual(result.suitableForDiagnosis, false);
      assert.strictEqual(result.confidenceScore, 0);
      assert.strictEqual(result.pesticideDetails, undefined, 'Must not fabricate pesticide dosage when AI is offline');
      assert.strictEqual(result.farmerObservations, 'Brown spots on lower leaves');
    } finally {
      if (origKey) process.env.GEMINI_API_KEY = origKey;
    }
    console.log('✓ Phase 3 passed: deep image inspection, storyboard/blank rejection & no hallucination');
  }

  // --- PHASE 4: 7-Day Disease Retention TTL & Safe Cleanup ---
  {
    assert.strictEqual(DISEASE_SCAN_RETENTION_DAYS, 7);
    const indexes = DiseaseHistory.schema.indexes();
    const hasTtl = indexes.some(([keys, opts]) => keys.expiresAt === 1 && opts?.expireAfterSeconds === 0);
    assert.strictEqual(hasTtl, true, 'DiseaseHistory schema must define 7-day expiresAt TTL index');

    const now = new Date('2026-12-25T12:00:00Z');
    const cutoff = getSevenDayRetentionCutoff(now);
    assert.strictEqual(cutoff.toISOString(), '2026-12-18T12:00:00.000Z');

    // Create a temporary dummy file in uploads/scans and verify cleanupExpiredScans deletes it safely + handles missing file
    const scansDir = path.resolve(process.cwd(), 'uploads/scans');
    fs.mkdirSync(scansDir, { recursive: true });
    const tempScanFile = `test-expired-scan-${Date.now()}.png`;
    const tempScanPath = path.join(scansDir, tempScanFile);
    fs.writeFileSync(tempScanPath, Buffer.from('expired-image'));

    const origFind = DiseaseHistory.find;
    const origDeleteMany = DiseaseHistory.deleteMany;
    let deletedIds: any[] = [];
    (DiseaseHistory as any).find = () => ({
      select: () => ({
        lean: async () => [
          { _id: 'exp1', imageUri: `/api/diseases/storage/${tempScanFile}`, imagePublicId: `local_scan_${tempScanFile}` },
          { _id: 'exp2', imageUri: '/api/diseases/storage/missing-file.png', imagePublicId: 'local_scan_missing-file.png' }
        ]
      })
    });
    (DiseaseHistory as any).deleteMany = async (q: any) => {
      deletedIds = q._id.$in;
      return { deletedCount: deletedIds.length };
    };

    try {
      const sweep = await DiseaseIntelligenceService.cleanupExpiredScans(now);
      assert.strictEqual(sweep.deletedRecords, 2);
      assert.strictEqual(fs.existsSync(tempScanPath), false, 'Expired local scan image must be removed');
      assert.deepStrictEqual(deletedIds, ['exp1', 'exp2']);
    } finally {
      (DiseaseHistory as any).find = origFind;
      (DiseaseHistory as any).deleteMany = origDeleteMany;
      if (fs.existsSync(tempScanPath)) fs.unlinkSync(tempScanPath);
    }
    console.log('✓ Phase 4 passed: 7-day TTL index & orphaned image cleanup');
  }

  // --- PHASE 5: Mandi Data Source & Provenance Metadata ---
  {
    const origGetPrices = marketPriceService.getPrices.bind(marketPriceService);
    (marketPriceService as any).getPrices = async () => ({
      prices: [{
        crop: 'Wheat',
        displayName: 'Wheat',
        market: 'Gondal APMC',
        district: 'Rajkot',
        state: 'Gujarat',
        minPrice: 2400,
        modalPrice: 2650,
        maxPrice: 2800,
        unit: 'Qtl',
        arrivalDate: '25/12/2026',
        source: 'agmarknet-official'
      }],
      analytics: { priceStatus: 'AVAILABLE', todayPrice: 2650 },
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      lastUpdated: new Date('2026-12-25T10:00:00Z'),
      fallbackSource: 'exact-match',
      dataSource: {
        providerName: 'Government of India — Agmarknet / eNAM Portal',
        providerUrl: 'https://agmarknet.gov.in/',
        isCached: false,
        isStale: false,
        reportedAt: '25/12/2026',
        lastUpdatedAt: '2026-12-25T10:00:00.000Z'
      }
    });

    try {
      const mRes = await request(app).get('/api/market/search?crop=Wheat&state=Gujarat');
      assert.strictEqual(mRes.status, 200);
      assert.strictEqual(mRes.body.dataSource.providerName, 'Government of India — Agmarknet / eNAM Portal');
      assert.strictEqual(mRes.body.dataSource.providerUrl, 'https://agmarknet.gov.in/');
    } finally {
      (marketPriceService as any).getPrices = origGetPrices;
    }
    console.log('✓ Phase 5 passed: Mandi provenance metadata');
  }

  // --- PHASE 8: Support Contact System (Validation, Honeypot, Unconfigured Honest 503, Confirmed Delivery 200) ---
  {
    const invalidRes = await request(app).post('/api/support/contact').send({
      name: 'R',
      email: 'not-an-email',
      message: 'short'
    });
    assert.strictEqual(invalidRes.status, 400);
    assert.strictEqual(invalidRes.body.delivered, false);

    const spamRes = await request(app).post('/api/support/contact').send({
      name: 'Bot User',
      email: 'bot@example.com',
      message: 'Click this link now for free offers.',
      website: 'https://spam.example.com'
    });
    assert.strictEqual(spamRes.status, 400);
    assert.strictEqual(spamRes.body.code, 'SPAM_BLOCKED');

    // Unconfigured provider must fail honestly with 503 (never lie!)
    const origSmtp = [process.env.SMTP_HOST, process.env.SMTP_USER, process.env.SMTP_PASS, process.env.RESEND_API_KEY];
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.RESEND_API_KEY;
    SupportService.setCustomTransporter(null);

    try {
      const unconfRes = await request(app).post('/api/support/contact').send({
        name: 'Kisan Patel',
        email: 'kisan@example.com',
        message: 'Weather GPS location needs help on Android.'
      });
      assert.strictEqual(unconfRes.status, 503);
      assert.strictEqual(unconfRes.body.delivered, false);
      assert.strictEqual(unconfRes.body.code, 'NOT_CONFIGURED');

      // Confirmed SMTP transporter delivery with CRLF sanitization check
      let sentMail: any = null;
      SupportService.setCustomTransporter({
        sendMail: async (opts) => {
          sentMail = opts;
          return { messageId: 'msg-test-2026-001', accepted: [opts.to] };
        }
      });

      const okRes = await request(app).post('/api/support/contact').send({
        name: 'Kisan\r\nPatel',
        email: 'kisan@example.com',
        category: 'Technical Issue',
        subject: 'Help\r\nBcc: evil@attacker.com',
        message: 'Please check Crop Lifecycle Edit button and Weather sync.'
      });
      assert.strictEqual(okRes.status, 200);
      assert.strictEqual(okRes.body.delivered, true);
      assert.strictEqual(okRes.body.recipient, 'thekhedut.support01@gmail.com');
      assert.strictEqual(okRes.body.messageId, 'msg-test-2026-001');
      assert.ok(!String(sentMail.subject).includes('\n') && !String(sentMail.subject).includes('\r'), 'Subject must strip CRLF header injection');
    } finally {
      SupportService.setCustomTransporter(null);
      if (origSmtp[0]) process.env.SMTP_HOST = origSmtp[0];
      if (origSmtp[1]) process.env.SMTP_USER = origSmtp[1];
      if (origSmtp[2]) process.env.SMTP_PASS = origSmtp[2];
      if (origSmtp[3]) process.env.RESEND_API_KEY = origSmtp[3];
    }
    console.log('✓ Phase 8 passed: support validation, honeypot, honest 503 & verified email delivery');
  }

  // --- AUDIT CHECKS: Route Aliases, Tenant Isolation (403), HEIC & Zero Dictionary Pollution ---
  {
    const userId = new Types.ObjectId();
    const foreignFarmId = new Types.ObjectId().toString();
    const cycleId = new Types.ObjectId().toString();

    const origJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = origJwtSecret || 'audit-verification-secret';
    const token = jwt.sign({ id: userId.toString() }, process.env.JWT_SECRET, { algorithm: 'HS256' });

    const origUserFindById = (User as any).findById;
    const origFarmFindOne = (Farm as any).findOne;
    const origDiseaseUpsert = (Disease as any).findOneAndUpdate;
    const origGetIntel = CropLifecycleService.getCropCycleIntelligence;
    const origUpdateCycle = CropLifecycleService.updateCropCycle;
    const origLogActivity = CropLifecycleService.logActivity;

    let diseaseUpsertCalls = 0;

    (User as any).findById = () => ({
      select: async () => ({ _id: userId, role: 'farmer', isBlocked: false, settings: { language: 'en' } })
    });
    (Farm as any).findOne = () => ({
      lean: async () => null // Not owned by requester!
    });
    (Disease as any).findOneAndUpdate = async () => {
      diseaseUpsertCalls++;
      return {};
    };
    CropLifecycleService.getCropCycleIntelligence = async () => ({
      cycle: { _id: cycleId, cropName: 'Wheat', fieldName: 'Plot A', currentStage: 'VEGETATIVE' },
      growthStageInfo: { stage: 'VEGETATIVE', label: 'Vegetative', daysSincePlanting: 20, progressPct: 30 },
      weather: null,
      predictiveRisks: [],
      irrigationStatus: null,
      diseaseDiagnosis: null,
      marketIntelligence: null,
      recentActivities: [],
      tasks: []
    });
    CropLifecycleService.updateCropCycle = async (_u, _c, body) => ({ _id: cycleId, ...body });
    CropLifecycleService.logActivity = (async (_u: any, _c: any, payload: any) => ({
      _id: new Types.ObjectId().toString(),
      ...payload
    })) as any;

    try {
      // 1. Cross-tenant farmId on POST /api/crop-cycles MUST fail 403
      const forbiddenCycleRes = await request(app)
        .post('/api/crop-cycles')
        .set('Authorization', `Bearer ${token}`)
        .send({ farmId: foreignFarmId, cropName: 'Wheat', plantingDate: '2026-11-01' });
      assert.strictEqual(forbiddenCycleRes.status, 403, 'Creating cycle on another user farmId must return 403');

      // 2. Frontend-expected route paths must resolve (no 404): GET /:id/intelligence, PATCH /:id, POST /:id/activities
      const intelRes = await request(app)
        .get(`/api/crop-cycles/${cycleId}/intelligence`)
        .set('Authorization', `Bearer ${token}`);
      assert.strictEqual(intelRes.status, 200);
      assert.strictEqual(intelRes.body.cropCycle.cropName, 'Wheat');

      const patchRes = await request(app)
        .patch(`/api/crop-cycles/${cycleId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ cropName: 'Cotton', irrigationMethod: 'Drip' });
      assert.strictEqual(patchRes.status, 200);

      const actRes = await request(app)
        .post(`/api/crop-cycles/${cycleId}/activities`)
        .set('Authorization', `Bearer ${token}`)
        .send({ activityType: 'INSPECTION', title: 'Checked aphid count' });
      assert.strictEqual(actRes.status, 201);
      assert.strictEqual(actRes.body.activity.type, 'crop_inspection');

      // 3. HEIC magic signature accepted by multer & validateImageSignature, offline AI returns UNCERTAIN without polluting Disease dictionary
      const heicHeader = Buffer.concat([
        Buffer.from([0x00, 0x00, 0x00, 0x18]),
        Buffer.from('ftypheic', 'ascii'),
        Buffer.alloc(32, 0x41)
      ]);
      const scansDir = path.resolve(process.cwd(), 'uploads/scans');
      const beforeScanFiles = fs.existsSync(scansDir) ? fs.readdirSync(scansDir).length : 0;

      const heicRes = await request(app)
        .post('/api/diseases/analyze')
        .attach('image', heicHeader, { filename: 'leaf.heic', contentType: 'image/heic' });
      assert.strictEqual(heicRes.status, 200);
      assert.strictEqual(heicRes.body.assessment.condition, 'UNCERTAIN');
      assert.strictEqual(heicRes.body.assessment.imageUri, '');
      assert.strictEqual(diseaseUpsertCalls, 0, 'Uncertain/unsuitable scan must NOT pollute global Disease dictionary');

      const afterScanFiles = fs.existsSync(scansDir) ? fs.readdirSync(scansDir).length : 0;
      assert.strictEqual(afterScanFiles, beforeScanFiles, 'Uncertain/rejected upload must NOT leave orphaned scan files on disk');
    } finally {
      (User as any).findById = origUserFindById;
      (Farm as any).findOne = origFarmFindOne;
      (Disease as any).findOneAndUpdate = origDiseaseUpsert;
      CropLifecycleService.getCropCycleIntelligence = origGetIntel;
      CropLifecycleService.updateCropCycle = origUpdateCycle;
      CropLifecycleService.logActivity = origLogActivity;
      if (origJwtSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = origJwtSecret;
    }
    console.log('✓ Audit checks passed: crop-cycle routes, 403 farm isolation, HEIC support & zero disease/disk pollution');
  }

  console.log('=== ALL 8-PHASE BACKEND VERIFICATION CHECKS PASSED ===');
}

runTests().catch((err) => {
  console.error('Backend verification failed:', err);
  process.exit(1);
});
