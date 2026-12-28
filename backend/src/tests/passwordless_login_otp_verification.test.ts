import assert from 'assert';
import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import mongoose from 'mongoose';
import request from 'supertest';
import app from '../app';
import { User } from '../models/User';
import { PasswordResetOtp } from '../models/PasswordResetOtp';
import { SmsService } from '../services/SmsService';

async function run() {
  let mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run backend OTP verification tests');
  }

  await mongoose.connect(mongoUri);

  const testPhone = `9${String(Date.now()).slice(-9)}`;
  const testPhone2 = `7${String(Date.now() + 456).slice(-9)}`;
  const unregisteredPhone = `8${String(Date.now() + 123).slice(-9)}`;
  let sentOtps: Array<{ phone: string; code: string }> = [];

  SmsService.setCustomProvider({
    async sendOtpSms(phoneE164: string, otpCode: string) {
      sentOtps.push({ phone: phoneE164, code: otpCode });
      return { delivered: true, messageId: `mock_${Date.now()}` };
    },
  });

  const testUser = await User.create({
    name: 'OTP Test Farmer',
    phone: testPhone,
    password: 'FallbackPassword123!',
    role: 'farmer',
    isBlocked: false,
    tokenVersion: 2,
  });

  const testUser2 = await User.create({
    name: 'OTP Test Farmer 2',
    phone: testPhone2,
    password: 'FallbackPassword123!',
    role: 'farmer',
    isBlocked: false,
    tokenVersion: 3,
  });

  try {
    // 1. Enumeration protection on unregistered phone
    const unregRes = await request(app)
      .post('/api/auth/login/request-otp')
      .send({ phone: unregisteredPhone });
    assert.strictEqual(unregRes.status, 200);
    assert.strictEqual(sentOtps.length, 0, 'Must not send SMS or auto-create account for unregistered phone');
    const createdPhantom = await User.findOne({ phone: unregisteredPhone });
    assert.strictEqual(createdPhantom, null, 'Must never auto-create account on login OTP request');

    // 2. Request OTP for registered farmer
    const reqRes = await request(app)
      .post('/api/auth/login/request-otp')
      .send({ phone: testPhone });
    assert.strictEqual(reqRes.status, 200);
    assert.strictEqual(sentOtps.length, 1);
    const otp1 = sentOtps[0].code;
    assert.match(otp1, /^\d{6}$/);

    // Verify OTP stored hashed, never plaintext, with purpose: 'login'
    const storedOtp = await PasswordResetOtp.findOne({ phoneNormalized: testPhone, purpose: 'login' })
      .select('+otpHash +otpSalt')
      .sort({ createdAt: -1 });
    assert.ok(storedOtp);
    assert.notStrictEqual(storedOtp.otpHash, otp1);
    assert.ok(storedOtp.otpSalt);

    // 3. Enforce 60s resend cooldown
    const cooldownRes = await request(app)
      .post('/api/auth/login/request-otp')
      .send({ phone: testPhone });
    assert.strictEqual(cooldownRes.status, 429);
    assert.strictEqual(cooldownRes.body.code, 'OTP_RESEND_COOLDOWN');

    // 4. Cross-purpose isolation: login OTP cannot verify on forgot-password
    const crossRes = await request(app)
      .post('/api/auth/forgot-password/verify-otp')
      .send({ phone: testPhone, otp: otp1 });
    assert.strictEqual(crossRes.status, 400);

    // 5. Invalid OTP increments attempts and locks at 5
    for (let i = 1; i <= 4; i++) {
      const badRes = await request(app)
        .post('/api/auth/login/verify-otp')
        .send({ phone: testPhone, otp: '000000' });
      assert.strictEqual(badRes.status, 401);
      assert.strictEqual(badRes.body.remainingAttempts, 5 - i);
    }
    const fifthBad = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ phone: testPhone, otp: '000000' });
    assert.strictEqual(fifthBad.status, 429);
    assert.strictEqual(fifthBad.body.code, 'OTP_MAX_ATTEMPTS');

    // 6. Expired OTP check (seed a fresh expired challenge on testUser2 to avoid per-phone verify limiter from step 5)
    const crypto = await import('crypto');
    const expSalt = crypto.randomBytes(16).toString('hex');
    const expHash = crypto.createHash('sha256').update(`${expSalt}:654321`).digest('hex');
    await PasswordResetOtp.create({
      user: testUser2._id,
      phoneNormalized: testPhone2,
      purpose: 'login',
      otpHash: expHash,
      otpSalt: expSalt,
      expiresAt: new Date(Date.now() - 1000),
      resendAvailableAt: new Date(Date.now() - 1000),
    });
    const expRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ phone: testPhone2, otp: '654321' });
    assert.strictEqual(expRes.status, 400);
    assert.strictEqual(expRes.body.code, 'OTP_EXPIRED');

    // 7. Valid OTP logs in, returns MongoDB profile & JWT, and is single-use
    await PasswordResetOtp.updateMany({ phoneNormalized: testPhone2, purpose: 'login' }, { $set: { invalidatedAt: new Date() } });
    const validSalt = crypto.randomBytes(16).toString('hex');
    const validHash = crypto.createHash('sha256').update(`${validSalt}:246810`).digest('hex');
    await PasswordResetOtp.create({
      user: testUser2._id,
      phoneNormalized: testPhone2,
      purpose: 'login',
      otpHash: validHash,
      otpSalt: validSalt,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      resendAvailableAt: new Date(Date.now() + 60 * 1000),
    });

    const okRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ phone: testPhone2, otp: '246810' });
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.body.success, true);
    assert.ok(okRes.body.token);
    assert.strictEqual(okRes.body.user.name, 'OTP Test Farmer 2');

    // Replay must fail (single-use)
    const replayRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ phone: testPhone2, otp: '246810' });
    assert.strictEqual(replayRes.status, 400);
    assert.strictEqual(replayRes.body.code, 'OTP_ALREADY_USED');

    console.log('ALL PASSWORDLESS LOGIN OTP BACKEND TESTS PASSED (7/7)');
  } finally {
    SmsService.setCustomProvider(null);
    await PasswordResetOtp.deleteMany({ user: { $in: [testUser._id, testUser2._id] } });
    await User.deleteMany({ _id: { $in: [testUser._id, testUser2._id] } });
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
