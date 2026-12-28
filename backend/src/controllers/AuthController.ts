import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { PasswordResetOtp } from '../models/PasswordResetOtp';
import { LoginHistory } from '../models/LoginHistory';
import { AuthRequest } from '../middleware/auth';
import { ReferralService } from '../services/growth/referralService';
import { SmsService } from '../services/SmsService';

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const RESET_SESSION_EXPIRY_MS = 5 * 60 * 1000;

// Keyed by SHA-256 of normalized phone so unregistered & registered numbers share identical cooldown behavior
const otpCooldownTracker = new Map<string, number>();

const normalizeIndianMobileInput = (raw: unknown): string | null => {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  const tenDigits = digits.length >= 10 ? digits.slice(-10) : digits;
  return INDIAN_MOBILE_REGEX.test(tenDigits) ? tenDigits : null;
};

const findActiveUserByMobile = async (tenDigits: string) => {
  const variants = Array.from(
    new Set([tenDigits, `+91${tenDigits}`, `+91 ${tenDigits}`, `0${tenDigits}`, `91${tenDigits}`])
  );
  let users = await User.find({ phone: { $in: variants } }).sort({ lastLogin: -1, updatedAt: -1, createdAt: -1 });
  if (!users || users.length === 0) {
    users = await User.find({ phone: new RegExp(`${tenDigits}$`) }).sort({
      lastLogin: -1,
      updatedAt: -1,
      createdAt: -1
    });
  }
  return users.find(u => !u.isBlocked && !u.deletionRequested) || null;
};

const parseUserAgent = (userAgentStr: string = '') => {
  const ua = userAgentStr.toLowerCase();
  let browser = 'Unknown Browser';
  let device = 'Desktop';

  if (ua.includes('firefox')) browser = 'Firefox';
  else if (ua.includes('chrome') && !ua.includes('chromium')) browser = 'Chrome';
  else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';
  else if (ua.includes('edge')) browser = 'Edge';
  else if (ua.includes('opr') || ua.includes('opera')) browser = 'Opera';

  if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone') || ua.includes('ipad')) {
    device = 'Mobile';
  } else if (ua.includes('tablet') || ua.includes('ipad') || ua.includes('playbook')) {
    device = 'Tablet';
  }

  return { browser, device };
};

const generateToken = (userId: string, tokenVersion: number = 0): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('FATAL SECURITY ERROR: JWT_SECRET environment variable is missing.');
  }
  return jwt.sign(
    { id: userId, tokenVersion },
    secret,
    { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as any, algorithm: 'HS256' }
  );
};

const mapUserPayload = (user: any) => {
  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    settings: user.settings,
    farmLocation: user.farmLocation,
    plan: user.plan || 'free',
    subscriptionStatus: user.subscriptionStatus || 'trialing',
    subscriptionType: user.subscriptionType || 'trial',
    paymentProvider: user.paymentProvider || 'none',
    trialStartDate: user.trialStartDate,
    trialEndDate: user.trialEndDate,
    subscriptionExpiry: user.subscriptionExpiry,
    scansUsedToday: user.scansUsedToday || 0,
    chatMessagesToday: user.chatMessagesToday || 0
  };
};

export class AuthController {
  static async register(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, email, password, confirmPassword, phone, mobile, settings, farmLocation, expertProfile, referralCode } = req.body;
      const normalizedEmail = email && typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : undefined;
      const safeRole = (req.body.role === 'farmer' || req.body.role === 'expert') ? req.body.role : 'user';

      if (!password || typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'Password must be at least 6 characters long'
        });
      }

      if (confirmPassword !== undefined && confirmPassword !== password) {
        return res.status(400).json({
          success: false,
          code: 'PASSWORD_MISMATCH',
          message: 'Password and confirmation password do not match'
        });
      }

      // Consistent 10-digit phone normalization for storage
      let normalizedPhone: string | undefined = undefined;
      const rawPhoneInput = phone || mobile;
      if (rawPhoneInput) {
        const rawPhone = String(rawPhoneInput).trim();
        const digits = rawPhone.replace(/\D/g, '');
        normalizedPhone = digits.length >= 10 ? digits.slice(-10) : (digits || undefined);
      }

      // Check for already-registered email only if email was provided
      if (normalizedEmail) {
        try {
          const userExists = await User.findOne({ email: normalizedEmail });
          if (userExists) {
            return res.status(400).json({ success: false, message: 'Email already registered' });
          }
        } catch (findErr: any) {
          if (findErr?.name === 'CastError') {
            console.warn('[AuthController.register] Email duplicate lookup cast failure:', findErr?.message);
          } else {
            throw findErr;
          }
        }
      }

      // Check for already-registered mobile number to prevent silent duplicate accounts
      if (normalizedPhone) {
        try {
          const phoneVariants = [
            normalizedPhone,
            `+91${normalizedPhone}`,
            `+91 ${normalizedPhone}`,
            `0${normalizedPhone}`,
            `91${normalizedPhone}`,
          ];
          const phoneExists = await User.findOne({
            $or: [
              { phone: { $in: phoneVariants } },
              { phone: new RegExp(`${normalizedPhone}$`) }
            ]
          });
          if (phoneExists) {
            return res.status(400).json({
              success: false,
              message: 'Mobile number is already registered. Please sign in with your mobile number and password.'
            });
          }
        } catch (findErr: any) {
          if (findErr?.name === 'CastError') {
            console.warn('[AuthController.register] Phone duplicate lookup cast failure:', findErr?.message);
          } else {
            throw findErr;
          }
        }
      }

      let user;
      try {
        user = await User.create({
          name: name ? String(name).trim() : 'User',
          email: normalizedEmail,
          password,
          phone: normalizedPhone,
          role: safeRole,
          expertProfile: safeRole === 'expert' ? expertProfile : undefined,
          settings: settings || { language: 'en', theme: 'light' },
          farmLocation,
          marketingConsent: Boolean(req.body.marketingConsent),
          marketingConsentTimestamp: req.body.marketingConsent ? new Date() : undefined,
          plan: 'free',
          subscriptionStatus: 'trialing',
          subscriptionType: 'trial',
          trialStartDate: new Date(),
          trialEndDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
          subscriptionExpiry: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
        });
      } catch (createErr: any) {
        if (createErr?.name === 'CastError') {
          console.error('[AuthController.register] User creation cast error:', createErr);
          return res.status(400).json({
            success: false,
            message: 'Invalid registration details provided. Please check your mobile number and inputs.'
          });
        }
        throw createErr;
      }

      // Generate unique referral code for the new user immediately
      try {
        await ReferralService.getOrCreateReferralCode(user._id.toString());
      } catch (refErr) {
        console.warn('[AuthController] Failed to generate referral code for new user:', refErr);
      }

      // Attribute referral signup if referralCode provided
      if (referralCode && typeof referralCode === 'string') {
        try {
          await ReferralService.attributeSignup({
            newUserId: user._id.toString(),
            referralCode: referralCode.trim()
          });
        } catch (attrErr) {
          console.warn('[AuthController] Failed to attribute referral signup:', attrErr);
        }
      }

      user.lastLogin = new Date();
      await user.save();

      const userAgent = req.headers['user-agent'] || '';
      const { browser, device } = parseUserAgent(userAgent);
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';

      await LoginHistory.create({
        userId: user._id,
        loginTime: user.lastLogin,
        browser,
        device,
        ipAddress
      });

      const token = generateToken(user._id.toString(), user.tokenVersion ?? 0);

      return res.status(201).json({
        success: true,
        token,
        user: mapUserPayload(user),
      });
    } catch (error) {
      next(error);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, phone, mobile, phoneNumber, password, portal } = req.body;
      const isAdminPortal = portal === 'admin';
      const rawIdentifier = (isAdminPortal ? (email || '') : (phone || mobile || phoneNumber || email || '')).toString().trim();

      if (!rawIdentifier || !password) {
        return res.status(400).json({
          success: false,
          message: isAdminPortal
            ? 'Administrator email and password are required'
            : 'Mobile number and password are required'
        });
      }

      if (isAdminPortal && !rawIdentifier.includes('@')) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid administrator email address'
        });
      }

      let authenticatedUser: any = null;

      try {
        if (rawIdentifier.includes('@')) {
          // 1. Direct Email Authentication for backward compatibility
          const normalizedEmail = rawIdentifier.toLowerCase();
          const candidate = await User.findOne({ email: normalizedEmail }).select('+password');
          if (candidate) {
            const isMatch = await (candidate as any).comparePassword(password);
            if (isMatch) {
              authenticatedUser = candidate;
            }
          }
        } else {
          // 2. Mobile Number Authentication: normalize digits
          const cleanDigits = rawIdentifier.replace(/\D/g, '');
          const tenDigits = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;

          if (!tenDigits) {
            return res.status(400).json({ success: false, message: 'Valid mobile number is required' });
          }

          // Build all plausible search variants stored in existing records
          const searchVariants = Array.from(new Set([
            rawIdentifier,
            cleanDigits,
            tenDigits,
            `+91${tenDigits}`,
            `+91 ${tenDigits}`,
            `0${tenDigits}`,
            `91${tenDigits}`,
          ])).filter(Boolean);

          // Retrieve candidate accounts matching the phone number (primary indexed lookup)
          let candidateUsers = await User.find({ phone: { $in: searchVariants } })
            .select('+password')
            .sort({ lastLogin: -1, updatedAt: -1, createdAt: -1 });

          // Fallback lookup if no indexed match found (catches custom delimiters/formatting in legacy records)
          if (!candidateUsers || candidateUsers.length === 0) {
            candidateUsers = await User.find({ phone: new RegExp(`${tenDigits}$`) })
              .select('+password')
              .sort({ lastLogin: -1, updatedAt: -1, createdAt: -1 });
          }

          // Fallback: If no candidate found by phone, check if identifier matches an email directly
          if (!candidateUsers || candidateUsers.length === 0) {
            const emailCandidate = await User.findOne({ email: rawIdentifier.toLowerCase() }).select('+password');
            if (emailCandidate) {
              candidateUsers = [emailCandidate];
            }
          }

          // Verify password against candidate accounts (handles multi-account farmers)
          for (const candidate of candidateUsers) {
            try {
              const isMatch = await (candidate as any).comparePassword(password);
              if (isMatch) {
                authenticatedUser = candidate;
                break;
              }
            } catch (pwdErr) {
              console.warn(`[AuthController.login] Password comparison failed for candidate ${candidate._id}:`, pwdErr);
            }
          }
        }
      } catch (findErr: any) {
        // Distinguish client query CastErrors from database connection/server failures
        if (findErr?.name === 'CastError') {
          console.warn('[AuthController.login] Query identifier cast failure:', findErr?.message);
          authenticatedUser = null;
        } else {
          // Report database connectivity or server infrastructure errors
          console.error('[AuthController.login] Database query error during authentication:', findErr);
          return next(findErr);
        }
      }

      if (!authenticatedUser) {
        return res.status(401).json({
          success: false,
          message: isAdminPortal ? 'Invalid administrator email or password' : 'Invalid mobile number or password'
        });
      }

      const user = authenticatedUser;

      if (user.isBlocked) {
        return res.status(403).json({ success: false, message: 'Account is blocked. Please contact support.' });
      }

      if (isAdminPortal && user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Administrator privileges are required for this portal.'
        });
      }

      const loginTimestamp = new Date();

      // Parallelize lastLogin update and audit history without blocking on full Mongoose validation cycle
      const updatePromise = User.updateOne({ _id: user._id }, { $set: { lastLogin: loginTimestamp } });

      const userAgent = req.headers['user-agent'] || '';
      const { browser, device } = parseUserAgent(userAgent);
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';

      const historyPromise = LoginHistory.create({
        userId: user._id,
        loginTime: loginTimestamp,
        browser,
        device,
        ipAddress
      }).catch(err => console.error('[LoginHistory Warning] Non-critical audit log error:', err));

      await Promise.all([updatePromise, historyPromise]);

      const token = generateToken(user._id.toString(), user.tokenVersion ?? 0);

      return res.json({
        success: true,
        token,
        user: mapUserPayload(user),
      });
    } catch (error) {
      next(error);
    }
  }

  static async getCurrentUser(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Not authenticated' });
      }

      return res.json({
        success: true,
        user: mapUserPayload(req.user),
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateSettings(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Not authenticated' });
      }

      const { language, theme, farmLocation } = req.body;

      // Live Mode
      const user: any = await User.findById(req.user._id);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      if (language) user.settings.language = language;
      if (theme) user.settings.theme = theme;
      if (farmLocation) user.farmLocation = farmLocation;

      await user.save();

      return res.json({
        success: true,
        user: mapUserPayload(user),
      });
    } catch (error) {
      next(error);
    }
  }

  static async requestDataDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, phone, reason } = req.body;
      let targetUser = null;

      const authUser = (req as AuthRequest).user;
      if (authUser) {
        targetUser = await User.findById(authUser._id);
      } else if (email || phone) {
        const query: any = {};
        if (email) query.email = String(email).trim().toLowerCase();
        if (phone) query.phone = String(phone).trim();
        targetUser = await User.findOne(query);
      } else {
        return res.status(400).json({
          success: false,
          message: 'Please provide registered email or phone number to submit deletion request.'
        });
      }

      if (!targetUser) {
        return res.json({
          success: true,
          message: 'If an account matches your details, your data deletion request has been registered and will be processed within 30 days.'
        });
      }

      targetUser.deletionRequested = true;
      targetUser.deletionRequestedAt = new Date();
      targetUser.deletionReason = reason ? String(reason).slice(0, 500) : 'User requested account closure';
      targetUser.deletionScheduledFor = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
      targetUser.isBlocked = true;
      await targetUser.save();

      return res.json({
        success: true,
        message: 'Your account deletion request has been registered. Account access has been deactivated, and all diagnostic, chat, and agronomic personal data will be completely purged within 30 days in accordance with the DPDP Act 2023 and Google Play Store policies. Statutory tax records will be retained for 7 years as mandated by Indian GST law.',
        scheduledDate: targetUser.deletionScheduledFor
      });
    } catch (error) {
      next(error);
    }
  }

  static async unsubscribe(req: Request, res: Response, next: NextFunction) {
    try {
      const { emailOrPhone, channels } = req.body;
      if (!emailOrPhone) {
        return res.status(400).json({ success: false, message: 'Email or phone number is required.' });
      }

      const cleanInput = String(emailOrPhone).trim().toLowerCase();
      const user = await User.findOne({
        $or: [{ email: cleanInput }, { phone: cleanInput }]
      });

      if (user) {
        user.marketingConsent = false;
        user.unsubscribedAt = new Date();
        user.unsubscribePreferences = {
          marketingEmails: channels?.marketingEmails ?? true,
          promotionalWhatsapp: channels?.promotionalWhatsapp ?? true,
          promotionalPush: channels?.promotionalPush ?? true
        };
        await user.save();
      }

      return res.json({
        success: true,
        message: 'You have been successfully unsubscribed from promotional marketing communications. Essential transactional notifications (such as OTPs, security alerts, and payment receipts) will remain active to safeguard your account.'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/auth/forgot-password/request-otp
   * Mobile-only OTP password recovery: prevents enumeration, stores salted SHA-256 OTP hash (5-min expiry, 60s cooldown).
   */
  static async requestPasswordResetOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPhone = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
      const tenDigits = normalizeIndianMobileInput(rawPhone);
      if (!tenDigits) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_MOBILE',
          message: 'Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).'
        });
      }

      const smsStatus = SmsService.getConfigurationStatus();
      if (!smsStatus.configured) {
        return res.status(503).json({
          success: false,
          code: 'SMS_NOT_CONFIGURED',
          message: `SMS OTP service is not configured on the server (${smsStatus.missingDetails}).`
        });
      }

      const phoneKeyHash = crypto.createHash('sha256').update(tenDigits).digest('hex');
      const now = Date.now();
      const cooldownUntil = otpCooldownTracker.get(phoneKeyHash) || 0;
      if (cooldownUntil > now) {
        const retryAfterSeconds = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
        return res.status(429).json({
          success: false,
          code: 'OTP_RESEND_COOLDOWN',
          retryAfterSeconds,
          message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`
        });
      }

      const neutralMessage =
        'If an account with that mobile number exists, a 6-digit verification OTP has been sent via SMS.';

      const user = await findActiveUserByMobile(tenDigits);
      if (!user) {
        // Record cooldown identically to registered numbers to prevent enumeration
        otpCooldownTracker.set(phoneKeyHash, now + OTP_RESEND_COOLDOWN_MS);
        crypto.randomInt(100000, 1000000);
        return res.status(200).json({
          success: true,
          message: neutralMessage,
          expiresInSeconds: 300,
          cooldownSeconds: 60
        });
      }

      // Check persisted resend cooldown as defense-in-depth across restarts
      const recentActiveOtp = await PasswordResetOtp.findOne({
        phoneNormalized: tenDigits,
        purpose: { $ne: 'login' },
        invalidatedAt: null,
        consumedAt: null,
        expiresAt: { $gt: new Date(now) }
      }).sort({ createdAt: -1 });

      if (recentActiveOtp && recentActiveOtp.resendAvailableAt.getTime() > now) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((recentActiveOtp.resendAvailableAt.getTime() - now) / 1000)
        );
        otpCooldownTracker.set(phoneKeyHash, recentActiveOtp.resendAvailableAt.getTime());
        return res.status(429).json({
          success: false,
          code: 'OTP_RESEND_COOLDOWN',
          retryAfterSeconds,
          message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`
        });
      }

      // Invalidate all older active reset challenges for this user/mobile
      await PasswordResetOtp.updateMany(
        {
          $or: [{ user: user._id }, { phoneNormalized: tenDigits }],
          purpose: { $ne: 'login' },
          invalidatedAt: null,
          consumedAt: null
        },
        { $set: { invalidatedAt: new Date() } }
      );

      const rawOtp = String(crypto.randomInt(100000, 1000000));
      const otpSalt = crypto.randomBytes(16).toString('hex');
      const otpHash = crypto.createHash('sha256').update(`${otpSalt}:${rawOtp}`).digest('hex');

      const challenge = await PasswordResetOtp.create({
        user: user._id,
        phoneNormalized: tenDigits,
        purpose: 'password_reset',
        otpHash,
        otpSalt,
        expiresAt: new Date(now + OTP_EXPIRY_MS),
        resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
        attemptCount: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        requestIp: req.ip || 'unknown'
      });

      const smsResult = await SmsService.sendOtpSms(tenDigits, rawOtp, 5);
      if (!smsResult.delivered) {
        await PasswordResetOtp.deleteOne({ _id: challenge._id });
        otpCooldownTracker.delete(phoneKeyHash);
        const statusCode = smsResult.errorCode === 'NOT_CONFIGURED' ? 503 : 502;
        return res.status(statusCode).json({
          success: false,
          code: smsResult.errorCode || 'OTP_DELIVERY_FAILED',
          message: smsResult.message || 'Unable to deliver OTP SMS right now.'
        });
      }

      otpCooldownTracker.set(phoneKeyHash, now + OTP_RESEND_COOLDOWN_MS);

      return res.status(200).json({
        success: true,
        message: neutralMessage,
        expiresInSeconds: 300,
        cooldownSeconds: 60
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/auth/forgot-password/verify-otp
   * Verifies 6-digit OTP via constant-time hash comparison; enforces 5-minute expiry, attempt limits, and single-use.
   */
  static async verifyPasswordResetOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPhone = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
      const tenDigits = normalizeIndianMobileInput(rawPhone);
      const rawOtp = String(req.body?.otp || '').trim();

      if (!tenDigits) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_MOBILE',
          message: 'Please enter a valid 10-digit Indian mobile number.'
        });
      }

      if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP_FORMAT',
          message: 'Please enter a valid 6-digit numeric OTP.'
        });
      }

      const challenge = await PasswordResetOtp.findOne({
        phoneNormalized: tenDigits,
        purpose: { $ne: 'login' },
        consumedAt: null,
        invalidatedAt: null
      })
        .sort({ createdAt: -1 })
        .select('+otpHash +otpSalt');

      if (!challenge) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OR_EXPIRED_OTP',
          message: 'Invalid or expired OTP. Please request a new OTP.'
        });
      }

      if (challenge.expiresAt.getTime() <= Date.now()) {
        challenge.invalidatedAt = new Date();
        await challenge.save();
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          message: 'This OTP has expired after 5 minutes. Please request a new OTP.'
        });
      }

      if (challenge.verifiedAt) {
        // Reject OTP replay cleanly while leaving the legitimate verified resetSession intact
        return res.status(400).json({
          success: false,
          code: 'OTP_ALREADY_USED',
          message: 'This OTP has already been used. Please request a new OTP.'
        });
      }

      if (challenge.attemptCount >= challenge.maxAttempts) {
        challenge.invalidatedAt = new Date();
        await challenge.save();
        return res.status(429).json({
          success: false,
          code: 'OTP_MAX_ATTEMPTS',
          message: 'Maximum OTP verification attempts exceeded. Please request a new OTP.'
        });
      }

      const candidateHashHex = crypto
        .createHash('sha256')
        .update(`${challenge.otpSalt}:${rawOtp}`)
        .digest('hex');

      const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
      const candidateBuf = Buffer.from(candidateHashHex, 'hex');
      const isValidOtp =
        expectedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(expectedBuf, candidateBuf);

      if (!isValidOtp) {
        challenge.attemptCount += 1;
        const exhausted = challenge.attemptCount >= challenge.maxAttempts;
        if (exhausted) {
          challenge.invalidatedAt = new Date();
        }
        await challenge.save();

        if (exhausted) {
          return res.status(429).json({
            success: false,
            code: 'OTP_MAX_ATTEMPTS',
            remainingAttempts: 0,
            message: 'Maximum OTP verification attempts exceeded. Please request a new OTP.'
          });
        }

        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP',
          remainingAttempts: challenge.maxAttempts - challenge.attemptCount,
          message: 'Incorrect OTP code. Please check the SMS and try again.'
        });
      }

      // OTP matched: mark OTP single-use verified & issue short-lived resetToken (stored hashed)
      const rawResetToken = crypto.randomBytes(32).toString('hex');
      const resetSessionHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');

      challenge.verifiedAt = new Date();
      challenge.resetSessionHash = resetSessionHash;
      challenge.resetSessionExpiresAt = new Date(Date.now() + RESET_SESSION_EXPIRY_MS);
      await challenge.save();

      return res.status(200).json({
        success: true,
        verified: true,
        resetToken: rawResetToken,
        expiresInSeconds: 300,
        message: 'OTP verified. Please set your new password.'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/auth/forgot-password/reset-password
   * Completes password reset using verified single-use OTP session, invalidates all old challenges & prior JWTs.
   */
  static async resetPasswordWithOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPhone = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
      const tenDigits = rawPhone ? normalizeIndianMobileInput(rawPhone) : null;
      const rawResetToken = String(req.body?.resetToken || '').trim();
      const newPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

      if (!rawResetToken || rawResetToken.length < 32) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_RESET_SESSION',
          message: 'OTP verification session is invalid or missing. Please verify your mobile OTP again.'
        });
      }

      if (!newPassword || newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return res.status(400).json({
          success: false,
          code: 'WEAK_PASSWORD',
          message: 'Password must be at least 8 characters long and include both a letter and a number.'
        });
      }

      if (confirmPassword !== undefined && confirmPassword !== newPassword) {
        return res.status(400).json({
          success: false,
          code: 'PASSWORD_MISMATCH',
          message: 'Password and confirmation password do not match.'
        });
      }

      const resetSessionHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
      const challengeQuery: Record<string, any> = {
        resetSessionHash,
        consumedAt: null,
        invalidatedAt: null
      };
      if (tenDigits) {
        challengeQuery.phoneNormalized = tenDigits;
      }

      const challenge = await PasswordResetOtp.findOne(challengeQuery).select('+resetSessionHash');
      if (!challenge || !challenge.verifiedAt || !challenge.resetSessionExpiresAt) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_RESET_SESSION',
          message: 'OTP verification session is invalid or has already been used.'
        });
      }

      if (challenge.resetSessionExpiresAt.getTime() <= Date.now()) {
        challenge.invalidatedAt = new Date();
        await challenge.save();
        return res.status(400).json({
          success: false,
          code: 'RESET_SESSION_EXPIRED',
          message: 'OTP verification session expired. Please request and verify a new OTP.'
        });
      }

      const user: any = await User.findById(challenge.user).select('+password');
      if (!user || user.isBlocked || user.deletionRequested) {
        return res.status(403).json({
          success: false,
          code: 'ACCOUNT_RESTRICTED',
          message: 'This account is not eligible for password reset. Please contact support.'
        });
      }

      // Hash new password via UserSchema pre('save') bcrypt hook and invalidate all prior JWTs
      user.password = newPassword;
      user.passwordChangedAt = new Date();
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();

      // Consume current challenge & invalidate ALL older reset challenges for this user/phone
      challenge.consumedAt = new Date();
      await challenge.save();
      await PasswordResetOtp.updateMany(
        {
          _id: { $ne: challenge._id },
          $or: [{ user: user._id }, { phoneNormalized: challenge.phoneNormalized }],
          consumedAt: null,
          invalidatedAt: null
        },
        { $set: { invalidatedAt: new Date() } }
      );

      return res.status(200).json({
        success: true,
        message: 'Your password has been reset successfully. Please sign in with your mobile number and new password.'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/auth/login/request-otp
   * Passwordless mobile OTP login: prevents enumeration, stores salted SHA-256 OTP hash (5-min expiry, 60s cooldown).
   */
  static async requestLoginOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPhone = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
      const tenDigits = normalizeIndianMobileInput(rawPhone);

      if (!tenDigits) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_MOBILE',
          message: 'Please enter a valid 10-digit Indian mobile number (e.g., 9876543210).'
        });
      }

      const smsStatus = SmsService.getConfigurationStatus();
      if (!smsStatus.configured) {
        return res.status(503).json({
          success: false,
          code: 'SMS_NOT_CONFIGURED',
          message: `SMS OTP service is not configured on the server (${smsStatus.missingDetails}).`
        });
      }

      const phoneKeyHash = `login:${crypto.createHash('sha256').update(tenDigits).digest('hex')}`;
      const now = Date.now();
      const cooldownUntil = otpCooldownTracker.get(phoneKeyHash) || 0;
      if (cooldownUntil > now) {
        const retryAfterSeconds = Math.ceil((cooldownUntil - now) / 1000);
        return res.status(429).json({
          success: false,
          code: 'OTP_RESEND_COOLDOWN',
          retryAfterSeconds,
          message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`
        });
      }

      const genericSuccessMessage =
        'If an account with that mobile number exists, a 6-digit login OTP has been sent via SMS.';

      const user = await findActiveUserByMobile(tenDigits);

      // Never auto-create accounts, never expose account existence, and keep admin portal password-only
      if (!user || user.isBlocked || user.role === 'admin') {
        otpCooldownTracker.set(phoneKeyHash, now + OTP_RESEND_COOLDOWN_MS);
        return res.status(200).json({
          success: true,
          message: genericSuccessMessage,
          maskedPhone: `******${tenDigits.slice(-4)}`,
          expiresInSeconds: 300,
          cooldownSeconds: 60
        });
      }

      const recentActiveOtp = await PasswordResetOtp.findOne({
        phoneNormalized: tenDigits,
        purpose: 'login',
        invalidatedAt: null,
        consumedAt: null,
        expiresAt: { $gt: new Date(now) }
      }).sort({ createdAt: -1 });

      if (recentActiveOtp && recentActiveOtp.resendAvailableAt.getTime() > now) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((recentActiveOtp.resendAvailableAt.getTime() - now) / 1000)
        );
        otpCooldownTracker.set(phoneKeyHash, recentActiveOtp.resendAvailableAt.getTime());
        return res.status(429).json({
          success: false,
          code: 'OTP_RESEND_COOLDOWN',
          retryAfterSeconds,
          message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`
        });
      }

      // Invalidate older active login OTPs for this user/phone
      await PasswordResetOtp.updateMany(
        {
          $or: [{ user: user._id }, { phoneNormalized: tenDigits }],
          purpose: 'login',
          invalidatedAt: null,
          consumedAt: null
        },
        { $set: { invalidatedAt: new Date() } }
      );

      const rawOtp = String(crypto.randomInt(100000, 1000000));
      const otpSalt = crypto.randomBytes(16).toString('hex');
      const otpHash = crypto.createHash('sha256').update(`${otpSalt}:${rawOtp}`).digest('hex');

      const challenge = await PasswordResetOtp.create({
        user: user._id,
        phoneNormalized: tenDigits,
        purpose: 'login',
        otpHash,
        otpSalt,
        expiresAt: new Date(now + OTP_EXPIRY_MS),
        resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
        attemptCount: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        requestIp: req.ip || 'unknown'
      });

      const smsResult = await SmsService.sendOtpSms(tenDigits, rawOtp, 5);
      if (!smsResult.delivered) {
        await PasswordResetOtp.deleteOne({ _id: challenge._id });
        otpCooldownTracker.delete(phoneKeyHash);
        return res.status(503).json({
          success: false,
          code: smsResult.errorCode || 'OTP_DELIVERY_FAILED',
          message: smsResult.message || 'Unable to deliver OTP SMS right now.'
        });
      }

      otpCooldownTracker.set(phoneKeyHash, now + OTP_RESEND_COOLDOWN_MS);

      return res.status(200).json({
        success: true,
        message: genericSuccessMessage,
        maskedPhone: `******${tenDigits.slice(-4)}`,
        expiresInSeconds: 300,
        cooldownSeconds: 60
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/auth/login/verify-otp
   * Verifies 6-digit login OTP via constant-time hash comparison and creates an authenticated JWT session.
   */
  static async verifyLoginOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const rawPhone = req.body?.phone ?? req.body?.mobile ?? req.body?.phoneNumber;
      const rawOtp = String(req.body?.otp || '').trim();
      const tenDigits = normalizeIndianMobileInput(rawPhone);

      if (!tenDigits) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_MOBILE',
          message: 'Please enter a valid 10-digit Indian mobile number.'
        });
      }

      if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP_FORMAT',
          message: 'Please enter a valid 6-digit numeric OTP.'
        });
      }

      const challenge = await PasswordResetOtp.findOne({
        phoneNormalized: tenDigits,
        purpose: 'login',
        invalidatedAt: null
      })
        .sort({ createdAt: -1 })
        .select('+otpHash +otpSalt');

      if (!challenge) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OR_EXPIRED_OTP',
          message: 'Invalid or expired OTP. Please request a new OTP.'
        });
      }

      const now = Date.now();
      if (challenge.expiresAt.getTime() < now) {
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          message: 'This OTP has expired after 5 minutes. Please request a new OTP.'
        });
      }

      if (challenge.consumedAt) {
        return res.status(400).json({
          success: false,
          code: 'OTP_ALREADY_USED',
          message: 'This OTP has already been used. Please request a new OTP.'
        });
      }

      if (challenge.attemptCount >= challenge.maxAttempts) {
        return res.status(429).json({
          success: false,
          code: 'OTP_MAX_ATTEMPTS',
          message: 'Maximum OTP verification attempts exceeded. Please request a new OTP.'
        });
      }

      const candidateHash = crypto
        .createHash('sha256')
        .update(`${challenge.otpSalt}:${rawOtp}`)
        .digest('hex');

      const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
      const actualBuf = Buffer.from(candidateHash, 'hex');
      const isValidOtp =
        expectedBuf.length === actualBuf.length &&
        crypto.timingSafeEqual(expectedBuf, actualBuf);

      if (!isValidOtp) {
        challenge.attemptCount += 1;
        await challenge.save();
        const remaining = Math.max(0, challenge.maxAttempts - challenge.attemptCount);
        if (remaining === 0) {
          return res.status(429).json({
            success: false,
            code: 'OTP_MAX_ATTEMPTS',
            remainingAttempts: 0,
            message: 'Maximum OTP verification attempts exceeded. Please request a new OTP.'
          });
        }
        return res.status(401).json({
          success: false,
          code: 'INVALID_OTP',
          remainingAttempts: remaining,
          message: 'Incorrect OTP code. Please check the SMS and try again.'
        });
      }

      const user = await User.findById(challenge.user);
      if (!user || user.isBlocked || user.role === 'admin') {
        return res.status(401).json({
          success: false,
          code: 'ACCOUNT_UNAVAILABLE',
          message: 'Unable to sign in with this mobile number.'
        });
      }

      // Single-use OTP consumption & invalidate older login challenges
      challenge.verifiedAt = new Date(now);
      challenge.consumedAt = new Date(now);
      await challenge.save();
      await PasswordResetOtp.updateMany(
        {
          _id: { $ne: challenge._id },
          $or: [{ user: user._id }, { phoneNormalized: tenDigits }],
          purpose: 'login',
          consumedAt: null,
          invalidatedAt: null
        },
        { $set: { invalidatedAt: new Date() } }
      );

      const loginTimestamp = new Date(now);
      const updatePromise = User.updateOne({ _id: user._id }, { $set: { lastLogin: loginTimestamp } });
      const userAgent = req.headers['user-agent'] || '';
      const { browser, device } = parseUserAgent(userAgent);
      const ipAddress = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
      const historyPromise = LoginHistory.create({
        userId: user._id,
        loginTime: loginTimestamp,
        browser,
        device,
        ipAddress
      }).catch(err => console.error('[LoginHistory Warning] Non-critical audit log error:', err));

      await Promise.all([updatePromise, historyPromise]);

      const token = generateToken(user._id.toString(), user.tokenVersion ?? 0);

      return res.status(200).json({
        success: true,
        token,
        user: mapUserPayload(user)
      });
    } catch (error) {
      next(error);
    }
  }
}
