import { Schema, model, Document, Types } from 'mongoose';

export interface IPasswordResetOtp extends Document {
  user: Types.ObjectId;
  phoneNormalized: string;
  purpose: 'password_reset' | 'login';
  otpHash: string;
  otpSalt: string;
  expiresAt: Date;
  resendAvailableAt: Date;
  attemptCount: number;
  maxAttempts: number;
  verifiedAt?: Date;
  resetSessionHash?: string;
  resetSessionExpiresAt?: Date;
  consumedAt?: Date;
  invalidatedAt?: Date;
  requestIp?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetOtpSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    phoneNormalized: { type: String, required: true, index: true, trim: true },
    purpose: { type: String, enum: ['password_reset', 'login'], default: 'password_reset', index: true },
    otpHash: { type: String, required: true, select: false },
    otpSalt: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true, index: true },
    resendAvailableAt: { type: Date, required: true },
    attemptCount: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    verifiedAt: { type: Date },
    resetSessionHash: { type: String, select: false },
    resetSessionExpiresAt: { type: Date },
    consumedAt: { type: Date },
    invalidatedAt: { type: Date },
    requestIp: { type: String }
  },
  { timestamps: true }
);

// Automatically purge expired OTP audit docs after 24 hours via MongoDB TTL
PasswordResetOtpSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
PasswordResetOtpSchema.index({ phoneNormalized: 1, createdAt: -1 });

export const PasswordResetOtp = model<IPasswordResetOtp>('PasswordResetOtp', PasswordResetOtpSchema);
