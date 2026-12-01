import dotenv from 'dotenv';
dotenv.config();

import dns from 'dns';
try {
  dns.setServers(['1.1.1.1', '8.8.8.8']);
} catch {}

import express from 'express';
import http from 'http';
import mongoose from 'mongoose';
process.env.NODE_ENV = 'test';
import app from '../app';
import { connectDB } from '../config/db';
import { User } from '../models/User';
import { DeviceToken } from '../models/DeviceToken';

async function testRequest(
  server: http.Server,
  port: number,
  path: string,
  method: string,
  body?: any,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const postData = body ? JSON.stringify(body) : '';
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(data || '{}') });
          } catch {
            resolve({ status: res.statusCode || 0, body: data });
          }
        });
      }
    );
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function runMobileLoginVerification() {
  console.log('================================================================');
  console.log('  THE KHEDUT — MOBILE NUMBER LOGIN VERIFICATION SUITE           ');
  console.log('================================================================\n');

  let passCount = 0;
  let testCount = 0;

  // Ensure remote or local DB connection
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run mobile login verification.');
  }

  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  const testServer = http.createServer(app);
  await new Promise<void>((resolve) => testServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (testServer.address() as any).port;

  const ts = Date.now();
  const testPhone = '98765' + String(ts).slice(-5); // 10-digit Indian mobile
  const testEmail = `farmer_mobile_${ts}@test.internal`;
  const testPassword = 'SecureFarmerPassword@123';

  let createdUserId: string | null = null;
  let authToken: string | null = null;
  let testPhone3: string = '';
  let mobileOnlyPhone: string = '';

  try {
    // --------------------------------------------------------------------------
    // SETUP: Create a test farmer account with both email and phone
    // --------------------------------------------------------------------------
    console.log('[SETUP] Creating test farmer account with email and mobile number...');
    const regRes = await testRequest(testServer, port, '/api/auth/register', 'POST', {
      name: 'Ramesh Patel',
      email: testEmail,
      phone: testPhone,
      password: testPassword,
      role: 'farmer',
      settings: { language: 'gu', theme: 'light' },
    });

    if (regRes.status !== 201 || !regRes.body.success) {
      throw new Error(`Setup Failed: Unable to create test farmer: ${JSON.stringify(regRes.body)}`);
    }
    createdUserId = regRes.body.user.id;
    console.log(`  ✓ Test farmer created: ID=${createdUserId}, Phone=${testPhone}, Email=${testEmail}\n`);

    // --------------------------------------------------------------------------
    // TEST 1: Login with 10-digit mobile number and correct password
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 1] Testing login with plain 10-digit mobile number...');
    const login1 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: testPhone,
      password: testPassword,
    });

    if (login1.status !== 200 || !login1.body.success || !login1.body.token) {
      throw new Error(`Test 1 Failed: Expected 200 with JWT token, got: ${JSON.stringify(login1.body)}`);
    }
    authToken = login1.body.token;
    if (login1.body.user.phone !== testPhone || login1.body.user.name !== 'Ramesh Patel') {
      throw new Error(`Test 1 Failed: User payload mismatch: ${JSON.stringify(login1.body.user)}`);
    }
    console.log('  ✓ Test 1 Passed: 10-digit mobile number login succeeded with JWT and correct profile.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 2: Login with +91 prefixed mobile number (+9198765XXXXX)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 2] Testing login with +91 prefixed mobile number...');
    const login2 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: `+91${testPhone}`,
      password: testPassword,
    });

    if (login2.status !== 200 || !login2.body.success || !login2.body.token) {
      throw new Error(`Test 2 Failed: Expected 200 for +91 prefix, got: ${JSON.stringify(login2.body)}`);
    }
    console.log('  ✓ Test 2 Passed: +91 prefixed mobile number matched and authenticated successfully.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 3: Login with formatted phone number (+91 98765 XXXXX)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 3] Testing login with spaced/formatted mobile number...');
    const formattedPhone = `+91 ${testPhone.slice(0, 5)} ${testPhone.slice(5)}`;
    const login3 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      mobile: formattedPhone,
      password: testPassword,
    });

    if (login3.status !== 200 || !login3.body.success || !login3.body.token) {
      throw new Error(`Test 3 Failed: Expected 200 for spaced phone, got: ${JSON.stringify(login3.body)}`);
    }
    console.log('  ✓ Test 3 Passed: Formatted/spaced mobile number normalized and authenticated.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 4: Existing farmer account email login fallback (backward compatibility)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 4] Testing backward compatibility email login for existing accounts...');
    const login4 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      email: testEmail,
      password: testPassword,
    });

    if (login4.status !== 200 || !login4.body.success || !login4.body.token) {
      throw new Error(`Test 4 Failed: Expected 200 for email login fallback, got: ${JSON.stringify(login4.body)}`);
    }
    console.log('  ✓ Test 4 Passed: Email login backward compatibility preserved for existing accounts.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 5: Login with incorrect password
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 5] Testing login with incorrect password...');
    const login5 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: testPhone,
      password: 'WrongPassword123!',
    });

    if (login5.status !== 401 || login5.body.success !== false) {
      throw new Error(`Test 5 Failed: Expected 401 for bad password, got: ${login5.status}`);
    }
    console.log(`  ✓ Test 5 Passed: Incorrect password safely rejected with 401: "${login5.body.message}".`);
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 6: Login with unregistered mobile number
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 6] Testing login with unregistered mobile number...');
    const login6 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: '9990001112',
      password: testPassword,
    });

    if (login6.status !== 401 || login6.body.success !== false) {
      throw new Error(`Test 6 Failed: Expected 401 for non-existent mobile, got: ${login6.status}`);
    }
    console.log(`  ✓ Test 6 Passed: Unregistered mobile number safely rejected with 401.`);
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 7: Login with missing credentials (empty payload)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 7] Testing login validation with empty body...');
    const login7 = await testRequest(testServer, port, '/api/auth/login', 'POST', {});

    if (login7.status !== 400 || login7.body.success !== false) {
      throw new Error(`Test 7 Failed: Expected 400 for empty body, got: ${login7.status}`);
    }
    console.log(`  ✓ Test 7 Passed: Missing credentials caught by validator with 400.`);
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 8: Session validation (GET /api/auth/me) with token from mobile login
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 8] Verifying JWT session handling (GET /api/auth/me)...');
    const meRes = await testRequest(testServer, port, '/api/auth/me', 'GET', null, {
      Authorization: `Bearer ${authToken}`,
    });

    if (meRes.status !== 200 || !meRes.body.success || meRes.body.user.phone !== testPhone) {
      throw new Error(`Test 8 Failed: Session verification failed: ${JSON.stringify(meRes.body)}`);
    }
    console.log('  ✓ Test 8 Passed: JWT authentication and session state validated cleanly.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 9: Push notification device token registration after mobile login
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 9] Verifying Firebase push notification token registration with mobile session...');
    const testDeviceToken = `fcm_device_token_${ts}`;
    const pushRegRes = await testRequest(
      testServer,
      port,
      '/api/notifications/devices/register',
      'POST',
      {
        token: testDeviceToken,
        platform: 'android',
        deviceId: `android_device_${ts}`,
      },
      {
        Authorization: `Bearer ${authToken}`,
      }
    );

    if (pushRegRes.status !== 200 || !pushRegRes.body.success) {
      throw new Error(`Test 9 Failed: Device registration failed: ${JSON.stringify(pushRegRes.body)}`);
    }

    // Verify token exists in database and is linked to the farmer
    const savedToken = await DeviceToken.findOne({ token: testDeviceToken });
    if (!savedToken || savedToken.user.toString() !== createdUserId) {
      throw new Error('Test 9 Failed: Device token was not properly saved or linked to farmer!');
    }
    console.log('  ✓ Test 9 Passed: Push notification device token linked to farmer account after mobile login.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 10: Device token unregistration
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 10] Verifying device token unregistration...');
    const pushUnregRes = await testRequest(
      testServer,
      port,
      '/api/notifications/devices/unregister',
      'POST',
      {
        token: testDeviceToken,
      },
      {
        Authorization: `Bearer ${authToken}`,
      }
    );

    if (pushUnregRes.status !== 200 || !pushUnregRes.body.success) {
      throw new Error(`Test 10 Failed: Device unregistration failed: ${JSON.stringify(pushUnregRes.body)}`);
    }
    console.log('  ✓ Test 10 Passed: Device token successfully unregistered.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 11: Duplicate Registration Prevention & Legacy Multi-Account Resolution
    // (Ensures new registrations reject duplicate phones while legacy duplicates authenticate)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 11] Testing duplicate phone registration prevention and legacy multi-account resolution...');
    const testEmail2 = `farmer_mobile_2_${ts}@test.internal`;
    const testPassword2 = 'SecondAccountPassword@456';
    let createdUserId2: string | null = null;

    // 11a. Verify new registration with already-registered phone is rejected
    const dupRegRes = await testRequest(testServer, port, '/api/auth/register', 'POST', {
      name: 'Ramesh Patel (Attempted Duplicate)',
      email: testEmail2,
      phone: testPhone,
      password: testPassword2,
      role: 'farmer',
    });

    if (dupRegRes.status !== 400 || !dupRegRes.body.message?.includes('already registered')) {
      throw new Error(`Test 11a Failed: Expected 400 for duplicate mobile registration, got: ${JSON.stringify(dupRegRes.body)}`);
    }

    // 11b. Create second legacy account directly in DB (simulates existing legacy multi-accounts)
    const legacyUser2 = await User.create({
      name: 'Ramesh Patel (Legacy Duplicate)',
      email: testEmail2,
      phone: testPhone,
      password: testPassword2,
      role: 'farmer',
      plan: 'free',
      subscriptionStatus: 'trialing',
      subscriptionType: 'trial',
      trialStartDate: new Date(),
      trialEndDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      subscriptionExpiry: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });
    createdUserId2 = legacyUser2._id.toString();

    // Login using testPhone + testPassword (should authenticate Account 1)
    const loginAccount1 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: testPhone,
      password: testPassword,
    });
    if (!loginAccount1.body.success || loginAccount1.body.user.id !== createdUserId) {
      throw new Error(`Test 11 Failed: Expected Account 1 authentication, got: ${JSON.stringify(loginAccount1.body)}`);
    }

    // Login using testPhone + testPassword2 (should authenticate Account 2)
    const loginAccount2 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: testPhone,
      password: testPassword2,
    });
    if (!loginAccount2.body.success || loginAccount2.body.user.id !== createdUserId2) {
      throw new Error(`Test 11 Failed: Expected Account 2 authentication, got: ${JSON.stringify(loginAccount2.body)}`);
    }
    console.log('  ✓ Test 11 Passed: Duplicate mobile registration prevented (400), and legacy accounts sharing the phone authenticated correctly.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 12: Account with phone stored as +91... in DB logging in with plain 10 digits
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 12] Testing account stored with +91 logging in with plain 10 digits...');
    testPhone3 = '97777' + String(ts).slice(-5);
    const testEmail3 = `farmer_plus91_${ts}@test.internal`;
    const testPassword3 = 'Plus91Password@789';
    let createdUserId3: string | null = null;

    // Force DB record with +91 prefix directly
    const userPlus91 = await User.create({
      name: 'Farmer Plus91',
      email: testEmail3,
      password: testPassword3,
      phone: `+91${testPhone3}`,
      role: 'farmer',
      plan: 'free',
      subscriptionStatus: 'trialing',
      subscriptionType: 'trial',
      trialStartDate: new Date(),
      trialEndDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      subscriptionExpiry: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });
    createdUserId3 = userPlus91._id.toString();

    // Login with plain 10 digits
    const loginPlus91 = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: testPhone3,
      password: testPassword3,
    });
    if (!loginPlus91.body.success || loginPlus91.body.user.id !== createdUserId3) {
      throw new Error(`Test 12 Failed: Expected login for user stored with +91, got: ${JSON.stringify(loginPlus91.body)}`);
    }
    console.log('  ✓ Test 12 Passed: Account stored with +91 in DB logged in with plain 10 digits successfully.');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 13: Register new farmer using ONLY mobile number and password (NO email)
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 13] Testing farmer registration with ONLY mobile number and password (no email)...');
    mobileOnlyPhone = '96666' + String(ts).slice(-5);
    const mobileOnlyPassword = 'MobileOnlyPass@2026';

    const mobileOnlyReg = await testRequest(testServer, port, '/api/auth/register', 'POST', {
      name: 'Suresh Patel (Mobile Only)',
      phone: mobileOnlyPhone,
      password: mobileOnlyPassword,
      role: 'farmer',
    });

    if (mobileOnlyReg.status !== 201 || !mobileOnlyReg.body.success || !mobileOnlyReg.body.token) {
      throw new Error(`Test 13 Failed: Mobile-only registration failed: ${JSON.stringify(mobileOnlyReg.body)}`);
    }
    const mobileOnlyUserId = mobileOnlyReg.body.user.id;

    // Verify login with this mobile-only account
    const mobileOnlyLogin = await testRequest(testServer, port, '/api/auth/login', 'POST', {
      phone: mobileOnlyPhone,
      password: mobileOnlyPassword,
    });

    if (mobileOnlyLogin.status !== 200 || !mobileOnlyLogin.body.success || mobileOnlyLogin.body.user.id !== mobileOnlyUserId) {
      throw new Error(`Test 13 Failed: Login with mobile-only account failed: ${JSON.stringify(mobileOnlyLogin.body)}`);
    }
    console.log('  ✓ Test 13 Passed: Successfully registered and logged in with ONLY mobile number and password (no email).');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 14: Duplicate mobile-only registration rejection
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 14] Testing duplicate rejection for mobile-only registration...');
    const dupMobileOnlyReg = await testRequest(testServer, port, '/api/auth/register', 'POST', {
      name: 'Duplicate Suresh',
      phone: mobileOnlyPhone,
      password: 'AnotherPassword@123',
      role: 'farmer',
    });

    if (dupMobileOnlyReg.status !== 400 || !dupMobileOnlyReg.body.message?.includes('already registered')) {
      throw new Error(`Test 14 Failed: Expected 400 duplicate mobile error, got: ${JSON.stringify(dupMobileOnlyReg.body)}`);
    }
    console.log('  ✓ Test 14 Passed: Duplicate registration with same mobile number rejected (400).');
    passCount++;

    // --------------------------------------------------------------------------
    // TEST 15: Registration without mobile number or email rejection
    // --------------------------------------------------------------------------
    testCount++;
    console.log('[TEST 15] Testing registration without mobile number or email...');
    const missingContactReg = await testRequest(testServer, port, '/api/auth/register', 'POST', {
      name: 'No Contact User',
      password: 'SomePassword@123',
      role: 'farmer',
    });

    if (missingContactReg.status !== 400) {
      throw new Error(`Test 15 Failed: Expected 400 for missing contact identifier, got: ${missingContactReg.status}`);
    }
    console.log('  ✓ Test 15 Passed: Registration without mobile number rejected with 400.');
    passCount++;

    console.log('\n================================================================');
    console.log(`  ALL MOBILE LOGIN TESTS PASSED: ${passCount}/${testCount} (100%)`);
    console.log('================================================================\n');
  } finally {
    // --------------------------------------------------------------------------
    // CLEANUP: Purge test records from MongoDB
    // --------------------------------------------------------------------------
    console.log('[CLEANUP] Cleaning up test records from database...');
    try {
      await User.deleteMany({
        $or: [
          { email: { $in: [testEmail, `farmer_mobile_2_${ts}@test.internal`, `farmer_plus91_${ts}@test.internal`] } },
          { phone: { $in: [testPhone, testPhone3, '96666' + String(ts).slice(-5)] } }
        ]
      });
      await DeviceToken.deleteMany({ token: new RegExp(`fcm_device_token_${ts}`) });
      console.log('  ✓ Temporary test users and device tokens purged cleanly.');
    } catch (cleanupErr) {
      console.warn('  ⚠️ Cleanup warning:', cleanupErr);
    }
    testServer.close();
    await mongoose.disconnect();
  }
}

runMobileLoginVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal Verification Error:', err);
    process.exit(1);
  });
