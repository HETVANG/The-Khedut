import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';

const createJsonLimitHandler = (tierName: string, userMessage: string) => {
  return (req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests on ${tierName} endpoint. Please try again later.`,
      userMessage,
      retryAfterSeconds: Math.ceil((res.getHeader('Retry-After') as number) || 60),
      timestamp: new Date().toISOString()
    });
  };
};

const resolveClientKey = (req: Request): string => {
  const user = (req as any).user;
  if (user && (user._id || user.id)) {
    return `user_${user._id || user.id}`;
  }
  return req.ip || (req.headers['x-forwarded-for'] as string) || 'unknown_client';
};

/**
 * 1. General API Rate Limiter
 * 200 requests per 15-minute window per IP
 */
export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createJsonLimitHandler(
    'General API',
    'Too many requests received from your network. Please wait a few minutes before trying again.'
  )
});

/**
 * 2. Authentication Rate Limiter
 * 10 requests per 15-minute window per IP (brute-force defense)
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createJsonLimitHandler(
    'Authentication',
    'Too many sign-in or registration attempts. Please wait 15 minutes before trying again.'
  )
});

/**
 * 3. AI Diagnostics & Vision Operations Rate Limiter
 * 15 requests per 15-minute window per user/IP (prevents token abuse)
 */
export const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: resolveClientKey,
  handler: createJsonLimitHandler(
    'AI Diagnostics',
    'AI analysis quota reached for this window. Please wait a few minutes before submitting another scan or query.'
  )
});

/**
 * 4. Report Generation & Download Rate Limiter
 * 20 requests per 15-minute window per user/IP (PDF rendering resource protection)
 */
export const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: resolveClientKey,
  handler: createJsonLimitHandler(
    'Reports',
    'Report download frequency exceeded. Please wait a moment before downloading additional reports.'
  )
});

/**
 * 5. Payment & Order Verification Rate Limiter
 * 20 requests per 15-minute window per user/IP
 */
export const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: resolveClientKey,
  handler: createJsonLimitHandler(
    'Payment Checkout',
    'Payment request rate limit exceeded. Please wait before retrying your transaction.'
  )
});

const extractNormalizedPhoneKey = (req: Request): string | null => {
  const raw = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  const tenDigits = digits.length >= 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(tenDigits) ? `otp_phone_${tenDigits}` : null;
};

/**
 * 6. Mobile OTP & Password Reset Rate Limiters (Per-IP AND Per-Mobile-Number)
 */
export const createPasswordResetLimiter = (prodMax: number = 10, forceExactMax: boolean = false) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: () => (!forceExactMax && process.env.NODE_ENV === 'test' ? 1000 : prodMax),
    standardHeaders: true,
    legacyHeaders: false,
    handler: createJsonLimitHandler(
      'Mobile OTP / Password Reset',
      'Too many OTP or password reset requests from your network. Please wait 15 minutes before trying again.'
    )
  });

export const createOtpPhoneLimiter = (prodMax: number = 5, forceExactMax: boolean = false) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: () => (!forceExactMax && process.env.NODE_ENV === 'test' ? 1000 : prodMax),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => extractNormalizedPhoneKey(req) === null,
    keyGenerator: (req) => extractNormalizedPhoneKey(req) || 'invalid_phone',
    handler: createJsonLimitHandler(
      'Mobile OTP Phone Quota',
      'Too many OTP attempts for this mobile number. Please wait 15 minutes before trying again.'
    )
  });

export const forgotPasswordIpLimiter = createPasswordResetLimiter(10);
export const forgotPasswordPhoneLimiter = createOtpPhoneLimiter(5);
export const otpVerifyIpLimiter = createPasswordResetLimiter(15);
export const otpVerifyPhoneLimiter = createOtpPhoneLimiter(8);
export const resetPasswordIpLimiter = createPasswordResetLimiter(10);
export const resetPasswordPhoneLimiter = createOtpPhoneLimiter(5);

/**
 * 6. Support Contact Form Rate Limiter
 * 5 submissions per 15-minute window per IP (anti-spam protection)
 */
export const supportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 100 : 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: createJsonLimitHandler(
    'Support Contact',
    'Too many support messages submitted from this connection. Please wait 15 minutes or email us directly.'
  )
});
