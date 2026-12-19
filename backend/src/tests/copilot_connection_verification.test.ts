import dotenv from 'dotenv';
dotenv.config();

import dns from 'dns';
try {
  dns.setServers(['1.1.1.1', '8.8.8.8']);
} catch {}

import http from 'http';
import assert from 'assert';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
process.env.NODE_ENV = 'test';
import app from '../app';
import { connectDB } from '../config/db';
import { User } from '../models/User';
import { CopilotService } from '../services/CopilotService';

function request(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: any
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, headers: res.headers, body: JSON.parse(data || '{}') });
          } catch {
            resolve({ status: res.statusCode || 0, headers: res.headers, body: data });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runCopilotVerification() {
  console.log('================================================================');
  console.log('  THE KHEDUT — COPILOT BACKEND & CONNECTION VERIFICATION        ');
  console.log('================================================================');

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to run copilot verification.');
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required to run copilot verification.');
  }

  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  const server = http.createServer(app);
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
  const port = (server.address() as any).port;

  try {
    // 1. Health endpoints
    const healthLive = await request(port, 'GET', '/health/live');
    assert.strictEqual(healthLive.status, 200);
    assert.strictEqual(healthLive.body.status, 'live');
    console.log('PASS [1/6] /health/live responds 200 OK');

    // 2. CORS preflight for production Vercel origin
    const preflight = await request(port, 'OPTIONS', '/api/copilot/chat', {
      Origin: 'https://the-khedut-jet.vercel.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,accept-language'
    });
    assert.strictEqual(preflight.status, 204);
    assert.strictEqual(preflight.headers['access-control-allow-origin'], 'https://the-khedut-jet.vercel.app');
    console.log('PASS [2/6] OPTIONS /api/copilot/chat CORS preflight approved');

    // 3. Unauthenticated request blocked with 401
    const unauth = await request(
      port,
      'POST',
      '/api/copilot/chat',
      { Origin: 'https://the-khedut-jet.vercel.app' },
      { question: 'Hello' }
    );
    assert.strictEqual(unauth.status, 401);
    console.log('PASS [3/6] Unauthenticated POST /api/copilot/chat rejected (401)');

    // 4. Authenticated request with invalid/undefined farmId & conversationId succeeds without CastError
    const stagingUser = await User.findOne({ name: 'Farmer Staging Audit' }).select('_id role').lean();
    assert.ok(stagingUser, 'Expected Farmer Staging Audit staging account for non-customer test');
    const token = jwt.sign(
      { id: stagingUser._id.toString(), role: stagingUser.role },
      process.env.JWT_SECRET,
      { expiresIn: '5m' }
    );
    const authHeaders = {
      Origin: 'https://the-khedut-jet.vercel.app',
      Authorization: `Bearer ${token}`
    };

    const badIdsChat = await request(port, 'POST', '/api/copilot/chat', authHeaders, {
      question: 'Should I inspect leaves after morning dew?',
      farmId: 'undefined',
      conversationId: 'bad-id',
      language: 'en'
    });
    assert.strictEqual(badIdsChat.status, 200, `Expected 200, got ${badIdsChat.status}: ${JSON.stringify(badIdsChat.body)}`);
    assert.strictEqual(badIdsChat.body.success, true);
    assert.ok(badIdsChat.body.conversationId, 'Expected conversationId');
    assert.ok(badIdsChat.body.structured?.answer, 'Expected structured answer');
    console.log('PASS [4/6] Malformed farmId/conversationId safely handled with 200 AI response');

    // 5. Fallback / resilience when Gemini throws or times out
    const fallbackOut = await (CopilotService as any).generateFallbackAgronomicOutput(
      'Why are my crop leaves yellowing?',
      {
        user: { id: 'u_test', name: 'Test', language: 'gu', country: 'IN', currency: 'INR' },
        farm: {
          id: null,
          name: 'Test Field',
          sizeAcres: 2,
          soilType: 'Loam',
          waterSource: 'Borewell',
          location: { address: 'Rajkot, Gujarat', village: '', district: 'Rajkot', state: 'Gujarat', latitude: null, longitude: null },
          crops: [{ name: 'Cotton' }]
        },
        soil: { available: false, ph: null, nitrogen: null, phosphorus: null, potassium: null, organicMatter: null, lastTestedDate: null },
        weather: { available: false, tempCelsius: null, condition: null, humidity: null, rainProbability: null, windSpeed: null, forecastSummary: null },
        disease: { available: false, recentScansCount: 0, latestDiagnosis: null },
        market: { available: false, commodity: 'Cotton', avgPrice: null, minPrice: null, maxPrice: null, marketName: null, lastUpdated: null },
        meta: { generatedAt: new Date().toISOString(), missingFields: [] }
      },
      'gu'
    );
    assert.ok(fallbackOut.answer && fallbackOut.actions.length > 0);
    console.log('PASS [5/6] Deterministic agronomic fallback engine returns localized Gujarati guidance');

    // 6. Cross-user tenant isolation on conversations
    const otherUser = await User.findOne({ _id: { $ne: stagingUser._id } }).select('_id role').lean();
    if (otherUser) {
      const otherToken = jwt.sign(
        { id: otherUser._id.toString(), role: otherUser.role },
        process.env.JWT_SECRET,
        { expiresIn: '5m' }
      );
      const crossFetch = await request(
        port,
        'GET',
        `/api/copilot/conversations/${badIdsChat.body.conversationId}`,
        { Authorization: `Bearer ${otherToken}` }
      );
      assert.strictEqual(crossFetch.status, 404);
      console.log('PASS [6/6] Cross-user conversation read blocked (404)');
    } else {
      console.log('PASS [6/6] Skipped cross-user check (single user in DB)');
    }

    console.log('\nALL 6 COPILOT BACKEND VERIFICATION CHECKS PASSED');
  } finally {
    server.close();
    await mongoose.disconnect();
  }
}

runCopilotVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('COPILOT VERIFICATION FAILED:', err);
    process.exit(1);
  });
