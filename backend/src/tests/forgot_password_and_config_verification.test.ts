import assert from 'assert';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app';
import { User } from '../models/User';
import { PasswordResetOtp } from '../models/PasswordResetOtp';
import { SmsService } from '../services/SmsService';
import { FCMService, OFFICIAL_FIREBASE_PROJECT_ID } from '../services/fcmService';
import { EnvValidator } from '../config/envValidator';
import { createOtpPhoneLimiter, createPasswordResetLimiter } from '../middleware/rateLimiters';

dotenv.config();
process.env.NODE_ENV = 'test';

async function runMobileOtpForgotPasswordAndConfigSuite() {
  console.log('================================================================');
  console.log('  THE KHEDUT — MOBILE OTP PASSWORD RECOVERY & CONFIG SUITE      ');
  console.log('================================================================\n');

  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run forgot_password_and_config_verification.');
  }

  try {
    const dns = require('dns');
    dns.setServers(['1.1.1.1', '8.8.8.8']);
  } catch {}

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });

  const rndSuffix = Math.floor(100000 + Math.random() * 899999);
  const testPhone = `9876${rndSuffix}`;
  const unregisteredPhone = `9875${Math.floor(100000 + Math.random() * 899999)}`;
  const initialPassword = 'OldPassword123!';
  const newPassword = 'NewFarmerPass99!';

  let createdUserId: string | null = null;
  const sentSms: Array<{ to: string; otp: string; expiryMinutes: number }> = [];

  try {
    // 1. Firebase & EnvValidator checks
    const fcmStatus = FCMService.getConfigurationStatus();
    assert.strictEqual(fcmStatus.expectedProjectId, OFFICIAL_FIREBASE_PROJECT_ID);
    assert.strictEqual(fcmStatus.expectedProjectId, 'the-khedut-809ac');
    const envReport = EnvValidator.validateEnvironment();
    assert(envReport.variables.FAST2SMS_API_KEY, 'FAST2SMS_API_KEY spec must exist');
    assert(envReport.variables.FAST2SMS_ENTITY_ID, 'FAST2SMS_ENTITY_ID spec must exist');
    assert(envReport.variables.FAST2SMS_SENDER_ID, 'FAST2SMS_SENDER_ID spec must exist');
    assert(envReport.variables.FAST2SMS_TEMPLATE_ID, 'FAST2SMS_TEMPLATE_ID spec must exist');
    assert(envReport.variables.TWILIO_AUTH_TOKEN, 'TWILIO_AUTH_TOKEN spec must exist');
    if (envReport.variables.FAST2SMS_API_KEY.configured) {
      assert.strictEqual(envReport.variables.FAST2SMS_API_KEY.maskedValue, '[CONFIGURED]');
    }
    console.log('✓ [1] Firebase project ID (the-khedut-809ac) & SMS/Env secret masking verified.');

    // 2. Register mobile-only user (confirmPassword mismatch guard + clean registration)
    const mismatchReg = await request(app).post('/api/auth/register').send({
      name: 'OTP Recovery Test Farmer',
      phone: testPhone,
      password: initialPassword,
      confirmPassword: 'WrongConfirm123!',
      role: 'farmer',
    });
    assert.strictEqual(mismatchReg.status, 400);
    assert.strictEqual(mismatchReg.body.code, 'PASSWORD_MISMATCH');

    const okReg = await request(app).post('/api/auth/register').send({
      name: 'OTP Recovery Test Farmer',
      phone: testPhone,
      password: initialPassword,
      confirmPassword: initialPassword,
      role: 'farmer',
    });
    assert.strictEqual(okReg.status, 201);
    createdUserId = okReg.body.user.id;
    const preResetJwt = okReg.body.token;
    assert(preResetJwt, 'Expected JWT on registration');

    // Verify pre-reset JWT works on /api/auth/me
    const meBefore = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${preResetJwt}`);
    assert.strictEqual(meBefore.status, 200);
    console.log('✓ [2] Mobile-only registration with confirmPassword validation & JWT session verified.');

    // 3. Unconfigured SMS provider -> honest 503 SMS_NOT_CONFIGURED (never simulates SMS)
    const origSmsEnv = [
      process.env.FAST2SMS_API_KEY,
      process.env.FAST2SMS_ENTITY_ID,
      process.env.FAST2SMS_SENDER_ID,
      process.env.FAST2SMS_TEMPLATE_ID,
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN,
      process.env.TWILIO_FROM_NUMBER,
    ];
    SmsService.setCustomProvider(null);
    delete process.env.FAST2SMS_API_KEY;
    delete process.env.FAST2SMS_ENTITY_ID;
    delete process.env.FAST2SMS_SENDER_ID;
    delete process.env.FAST2SMS_TEMPLATE_ID;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;

    try {
      const noSmsRes = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ phone: testPhone });
      assert.strictEqual(noSmsRes.status, 503, 'Missing SMS credentials must return 503');
      assert.strictEqual(noSmsRes.body.code, 'SMS_NOT_CONFIGURED');

      // Also verify API key alone without DLT IDs returns 503 SMS_NOT_CONFIGURED
      process.env.FAST2SMS_API_KEY = 'test-only-key-without-dlt';
      const partialFast2SmsRes = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ phone: testPhone });
      assert.strictEqual(partialFast2SmsRes.status, 503, 'Fast2SMS without DLT credentials must return 503');
      assert.strictEqual(partialFast2SmsRes.body.code, 'SMS_NOT_CONFIGURED');
    } finally {
      if (origSmsEnv[0]) process.env.FAST2SMS_API_KEY = origSmsEnv[0];
      else delete process.env.FAST2SMS_API_KEY;
      if (origSmsEnv[1]) process.env.FAST2SMS_ENTITY_ID = origSmsEnv[1];
      if (origSmsEnv[2]) process.env.FAST2SMS_SENDER_ID = origSmsEnv[2];
      if (origSmsEnv[3]) process.env.FAST2SMS_TEMPLATE_ID = origSmsEnv[3];
      if (origSmsEnv[4]) process.env.TWILIO_ACCOUNT_SID = origSmsEnv[4];
      if (origSmsEnv[5]) process.env.TWILIO_AUTH_TOKEN = origSmsEnv[5];
      if (origSmsEnv[6]) process.env.TWILIO_FROM_NUMBER = origSmsEnv[6];
    }
    console.log('✓ [3] Missing SMS credentials returns honest 503 without simulating SMS delivery.');

    // 4. SMS delivery failure -> 502 OTP_DELIVERY_FAILED & rolls back challenge
    SmsService.setCustomProvider({
      async sendOtpSms() {
        throw new Error('Simulated SMS gateway timeout');
      },
    });
    const failedSmsRes = await request(app)
      .post('/api/auth/forgot-password/request-otp')
      .send({ phone: testPhone });
    assert.strictEqual(failedSmsRes.status, 502);
    assert.strictEqual(failedSmsRes.body.code, 'PROVIDER_FAILED');
    const leftoverAfterFail = await PasswordResetOtp.countDocuments({ phoneNormalized: testPhone });
    assert.strictEqual(leftoverAfterFail, 0, 'Failed SMS delivery must remove unused OTP challenge');
    console.log('✓ [4] SMS delivery failure returns 502 and leaves zero usable OTP challenges.');

    // 5. Capture SMS via custom provider (never sends real SMS)
    SmsService.setCustomProvider({
      async sendOtpSms(phoneE164, otpCode, expiryMinutes) {
        sentSms.push({ to: phoneE164, otp: otpCode, expiryMinutes });
        return { delivered: true, messageId: `mock_sms_${sentSms.length}` };
      },
    });

    // 6. Anti-enumeration: unregistered vs registered mobile numbers return identical neutral 200
    const unregRes = await request(app)
      .post('/api/auth/forgot-password/request-otp')
      .send({ phone: unregisteredPhone });
    assert.strictEqual(unregRes.status, 200);
    assert.strictEqual(sentSms.length, 0, 'Unregistered mobile must not emit SMS');

    const regRes = await request(app)
      .post('/api/auth/forgot-password/request-otp')
      .send({ phone: `+91 ${testPhone}` });
    assert.strictEqual(regRes.status, 200);
    assert.strictEqual(regRes.body.message, unregRes.body.message, 'Responses must match identically');
    assert.strictEqual(sentSms.length, 1);
    assert.strictEqual(sentSms[0].to, `+91${testPhone}`);
    assert.strictEqual(sentSms[0].expiryMinutes, 5);
    assert(/^\d{6}$/.test(sentSms[0].otp), 'OTP must be 6 numeric digits');
    console.log('✓ [5] Registered vs unregistered phones return identical neutral 200 (anti-enumeration).');

    // 7. Resend cooldown check (60s server-side)
    const cooldownHit = await request(app)
      .post('/api/auth/forgot-password/request-otp')
      .send({ phone: testPhone });
    assert.strictEqual(cooldownHit.status, 429);
    assert.strictEqual(cooldownHit.body.code, 'OTP_RESEND_COOLDOWN');
    assert(cooldownHit.body.retryAfterSeconds > 0);
    console.log('✓ [6] Server-side resend cooldown enforces HTTP 429 OTP_RESEND_COOLDOWN.');

    // 8. Verify ONLY salted hash stored (never plaintext OTP) + 5-min expiry
    const otp1 = sentSms[0].otp;
    const challenge1: any = await PasswordResetOtp.findOne({ phoneNormalized: testPhone })
      .sort({ createdAt: -1 })
      .select('+otpHash +otpSalt');
    assert(challenge1);
    assert.notStrictEqual(challenge1.otpHash, otp1);
    const computedHash = crypto
      .createHash('sha256')
      .update(`${challenge1.otpSalt}:${otp1}`)
      .digest('hex');
    assert.strictEqual(challenge1.otpHash, computedHash);
    const otpTtl = challenge1.expiresAt.getTime() - Date.now();
    assert(otpTtl > 4 * 60 * 1000 && otpTtl <= 5 * 60 * 1000 + 5000, 'OTP TTL must be 5 minutes');
    console.log('✓ [7] Cryptographic 6-digit OTP stored exclusively as salted SHA-256 hash with 5-min expiry.');

    // 9. Incorrect OTP & brute-force attempt limit lockout (5 wrong attempts -> 429 OTP_MAX_ATTEMPTS)
    for (let attempt = 1; attempt <= 5; attempt++) {
      const wrongOtp = otp1 === '000000' ? '111111' : '000000';
      const badVerify = await request(app)
        .post('/api/auth/forgot-password/verify-otp')
        .send({ phone: testPhone, otp: wrongOtp });
      if (attempt < 5) {
        assert.strictEqual(badVerify.status, 400);
        assert.strictEqual(badVerify.body.code, 'INVALID_OTP');
        assert.strictEqual(badVerify.body.remainingAttempts, 5 - attempt);
      } else {
        assert.strictEqual(badVerify.status, 429, '5th incorrect OTP must lock challenge with 429');
        assert.strictEqual(badVerify.body.code, 'OTP_MAX_ATTEMPTS');
      }
    }
    console.log('✓ [8] Incorrect OTP tracking and 5-attempt brute-force lockout verified.');

    // 10. OTP expiration check (create fresh challenge cleanly and backdate expiresAt)
    await PasswordResetOtp.deleteMany({ phoneNormalized: testPhone });
    const expiredSalt = crypto.randomBytes(16).toString('hex');
    const expiredOtp = '482910';
    await PasswordResetOtp.create({
      user: createdUserId!,
      phoneNormalized: testPhone,
      otpSalt: expiredSalt,
      otpHash: crypto.createHash('sha256').update(`${expiredSalt}:${expiredOtp}`).digest('hex'),
      expiresAt: new Date(Date.now() - 10 * 1000),
      resendAvailableAt: new Date(Date.now() - 60 * 1000),
      attemptCount: 0,
      maxAttempts: 5,
    });
    const expiredVerify = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ phone: testPhone, otp: expiredOtp });
    assert.strictEqual(expiredVerify.status, 400);
    assert.strictEqual(expiredVerify.body.code, 'OTP_EXPIRED');
    console.log('✓ [9] Expired OTP rejected cleanly with HTTP 400 OTP_EXPIRED.');

    // 11. Fresh valid OTP -> verify -> single-use check -> reset password -> invalidate old JWT -> login new/old password
    const freshSalt = crypto.randomBytes(16).toString('hex');
    const freshOtp = '739264';
    await PasswordResetOtp.create({
      user: createdUserId!,
      phoneNormalized: testPhone,
      otpSalt: freshSalt,
      otpHash: crypto.createHash('sha256').update(`${freshSalt}:${freshOtp}`).digest('hex'),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      resendAvailableAt: new Date(Date.now() + 60 * 1000),
      attemptCount: 0,
      maxAttempts: 5,
    });

    const verifyOk = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ phone: testPhone, otp: freshOtp });
    assert.strictEqual(verifyOk.status, 200);
    assert.strictEqual(verifyOk.body.verified, true);
    const resetToken = verifyOk.body.resetToken;
    assert(resetToken && resetToken.length >= 64);

    // Reusing same OTP for verify-otp again -> rejected as single-use
    const reuseOtpRes = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ phone: testPhone, otp: freshOtp });
    assert.strictEqual(reuseOtpRes.status, 400);
    assert.strictEqual(reuseOtpRes.body.code, 'OTP_ALREADY_USED');

    // Reset with mismatched confirmation password -> 400
    const badResetMismatch = await request(app)
      .post('/api/auth/forgot-password/reset-password')
      .send({ phone: testPhone, resetToken, password: newPassword, confirmPassword: 'Mismatch99!' });
    assert.strictEqual(badResetMismatch.status, 400);
    assert.strictEqual(badResetMismatch.body.code, 'PASSWORD_MISMATCH');

    // Reset cleanly
    const resetOk = await request(app)
      .post('/api/auth/forgot-password/reset-password')
      .send({ phone: testPhone, resetToken, password: newPassword, confirmPassword: newPassword });
    assert.strictEqual(resetOk.status, 200);
    assert.strictEqual(resetOk.body.success, true);

    // Reusing resetToken -> must fail
    const replayReset = await request(app)
      .post('/api/auth/forgot-password/reset-password')
      .send({ phone: testPhone, resetToken, password: 'AnotherPass99!', confirmPassword: 'AnotherPass99!' });
    assert.strictEqual(replayReset.status, 400);
    assert.strictEqual(replayReset.body.code, 'INVALID_RESET_SESSION');

    // Pre-reset JWT invalidated via tokenVersion bump
    const staleJwtCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${preResetJwt}`);
    assert.strictEqual(staleJwtCheck.status, 401, 'Old JWT must be rejected after password reset');

    // Old password rejected, new password accepted
    const oldPwdLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: testPhone, password: initialPassword });
    assert.strictEqual(oldPwdLogin.status, 401);

    const newPwdLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: testPhone, password: newPassword });
    assert.strictEqual(newPwdLogin.status, 200);
    assert(newPwdLogin.body.token, 'New login must issue fresh valid JWT');
    console.log('✓ [10] Single-use OTP verify, password reset, session invalidation, and new/old password login verified.');

    // 12. Per-IP & per-mobile-number rate limiter verification
    const rlApp = express();
    rlApp.use(express.json());
    rlApp.use('/ip-limited', createPasswordResetLimiter(3, true), (_req, res) => res.json({ ok: true }));
    rlApp.use('/phone-limited', createOtpPhoneLimiter(2, true), (_req, res) => res.json({ ok: true }));

    for (let i = 0; i < 3; i++) {
      assert.strictEqual((await request(rlApp).post('/ip-limited')).status, 200);
    }
    assert.strictEqual((await request(rlApp).post('/ip-limited')).status, 429);

    for (let i = 0; i < 2; i++) {
      assert.strictEqual((await request(rlApp).post('/phone-limited').send({ phone: '9876543210' })).status, 200);
    }
    assert.strictEqual((await request(rlApp).post('/phone-limited').send({ phone: '+91 9876543210' })).status, 429);
    // Different phone number still permitted on phone limiter
    assert.strictEqual((await request(rlApp).post('/phone-limited').send({ phone: '9876543211' })).status, 200);
    console.log('✓ [11] Per-IP and per-mobile-number OTP rate limiters verified cleanly.');

    console.log('\n================================================================');
    console.log('  MOBILE OTP PASSWORD RECOVERY SUITE: ALL 11/11 CHECKS PASSED   ');
    console.log('================================================================');
  } finally {
    SmsService.setCustomProvider(null);
    await PasswordResetOtp.deleteMany({ phoneNormalized: testPhone }).catch(() => {});
    if (createdUserId) {
      await User.deleteOne({ _id: createdUserId }).catch(() => {});
    }
    await mongoose.disconnect().catch(() => {});
  }
}

runMobileOtpForgotPasswordAndConfigSuite().catch((err) => {
  console.error('MOBILE OTP SUITE FAILED:', err);
  process.exit(1);
});
