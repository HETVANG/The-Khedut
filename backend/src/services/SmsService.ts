import axios from 'axios';
import { Fast2SmsProvider } from './Fast2SmsProvider';

export interface SmsDeliveryResult {
  delivered: boolean;
  provider: 'fast2sms' | 'twilio' | 'custom' | 'none';
  recipientMasked: string;
  messageId?: string;
  errorCode?: 'NOT_CONFIGURED' | 'PROVIDER_FAILED';
  message: string;
}

export interface SmsProviderLike {
  sendOtpSms(
    phoneE164: string,
    otpCode: string,
    expiryMinutes: number
  ): Promise<{ delivered: boolean; messageId?: string; message?: string }>;
}

export interface SmsConfigurationStatus {
  configured: boolean;
  provider: 'fast2sms' | 'twilio' | 'custom' | 'none';
  recommendedProvider: string;
  missingDetails: string;
}

export function maskIndianPhone(tenDigits: string): string {
  const digits = String(tenDigits || '').replace(/\D/g, '').slice(-10);
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export class SmsService {
  private static customProvider: SmsProviderLike | null = null;

  /**
   * Allows automated verification suites to plug in an isolated mock SMS transport
   * without dispatching real SMS messages or billing credits.
   */
  static setCustomProvider(provider: SmsProviderLike | null): void {
    this.customProvider = provider;
  }

  static getConfigurationStatus(): SmsConfigurationStatus {
    if (this.customProvider) {
      return {
        configured: true,
        provider: 'custom',
        recommendedProvider: 'Fast2SMS (India DLT OTP SMS) or Twilio',
        missingDetails: ''
      };
    }

    const preferred = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
    const fast2smsState = Fast2SmsProvider.getConfigState();
    const hasTwilio = Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim()
    );

    if ((preferred === 'fast2sms' && fast2smsState.configured) || (!preferred && fast2smsState.configured)) {
      return {
        configured: true,
        provider: 'fast2sms',
        recommendedProvider: 'Fast2SMS (India DLT OTP SMS) or Twilio',
        missingDetails: ''
      };
    }

    if ((preferred === 'twilio' && hasTwilio) || (!preferred && hasTwilio)) {
      return {
        configured: true,
        provider: 'twilio',
        recommendedProvider: 'Fast2SMS (India DLT OTP SMS) or Twilio',
        missingDetails: ''
      };
    }

    const missingDetails = fast2smsState.hasApiKey && !fast2smsState.hasDltCredentials
      ? `FAST2SMS_API_KEY is present, but approved DLT credentials are required before sending OTP SMS (${fast2smsState.missingVars.join(', ')}).`
      : 'Missing SMS provider credentials. Configure Fast2SMS DLT (FAST2SMS_API_KEY, FAST2SMS_ENTITY_ID, FAST2SMS_SENDER_ID, FAST2SMS_TEMPLATE_ID) or Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER).';

    return {
      configured: false,
      provider: 'none',
      recommendedProvider: 'Fast2SMS (recommended for India +91 DLT OTP SMS) or Twilio',
      missingDetails
    };
  }

  static hasConfiguredSmsProvider(): boolean {
    return this.getConfigurationStatus().configured;
  }

  /**
   * Dispatches a single-use OTP SMS via the verified SMS provider.
   * Never simulates delivery and never logs raw OTP values.
   */
  static async sendOtpSms(
    tenDigitPhone: string,
    otpCode: string,
    expiryMinutes: number = 5
  ): Promise<SmsDeliveryResult> {
    const cleanTenDigits = String(tenDigitPhone || '').replace(/\D/g, '').slice(-10);
    const phoneE164 = `+91${cleanTenDigits}`;
    const masked = maskIndianPhone(cleanTenDigits);
    const status = this.getConfigurationStatus();

    if (!status.configured) {
      return {
        delivered: false,
        provider: 'none',
        recipientMasked: masked,
        errorCode: 'NOT_CONFIGURED',
        message: `SMS OTP provider is not configured on the server (${status.missingDetails}).`
      };
    }

    if (this.customProvider) {
      try {
        const res = await this.customProvider.sendOtpSms(phoneE164, otpCode, expiryMinutes);
        if (!res?.delivered) {
          return {
            delivered: false,
            provider: 'custom',
            recipientMasked: masked,
            errorCode: 'PROVIDER_FAILED',
            message: res?.message || 'SMS provider rejected the OTP message.'
          };
        }
        return {
          delivered: true,
          provider: 'custom',
          recipientMasked: masked,
          messageId: res.messageId || 'accepted',
          message: `OTP dispatched to mobile number ending in ${masked}.`
        };
      } catch (err: any) {
        console.error('[SmsService] Custom SMS provider error:', err?.message || 'Delivery failed');
        return {
          delivered: false,
          provider: 'custom',
          recipientMasked: masked,
          errorCode: 'PROVIDER_FAILED',
          message: 'Unable to deliver OTP SMS right now. Please try again shortly.'
        };
      }
    }

    if (status.provider === 'fast2sms') {
      const result = await Fast2SmsProvider.sendOtpSms(cleanTenDigits, otpCode, expiryMinutes);
      return {
        delivered: result.delivered,
        provider: 'fast2sms',
        recipientMasked: masked,
        ...(result.messageId ? { messageId: result.messageId } : {}),
        ...(result.errorCode && result.errorCode !== 'INVALID_MOBILE'
          ? { errorCode: result.errorCode }
          : result.errorCode === 'INVALID_MOBILE'
            ? { errorCode: 'PROVIDER_FAILED' as const }
            : {}),
        message: result.message
      };
    }

    if (status.provider === 'twilio') {
      const accountSid = process.env.TWILIO_ACCOUNT_SID!.trim();
      const authToken = process.env.TWILIO_AUTH_TOKEN!.trim();
      const fromNumber = process.env.TWILIO_FROM_NUMBER!.trim();
      try {
        const bodyParams = new URLSearchParams({
          To: phoneE164,
          From: fromNumber,
          Body: `Your The Khedut verification OTP is ${otpCode}. It expires in ${expiryMinutes} minutes. Do not share this code.`
        });
        const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
        const res = await axios.post(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
          bodyParams.toString(),
          {
            headers: {
              Authorization: `Basic ${basicAuth}`,
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            timeout: 8000
          }
        );

        if (res.data?.sid) {
          return {
            delivered: true,
            provider: 'twilio',
            recipientMasked: masked,
            messageId: res.data.sid,
            message: `OTP dispatched to mobile number ending in ${masked}.`
          };
        }

        return {
          delivered: false,
          provider: 'twilio',
          recipientMasked: masked,
          errorCode: 'PROVIDER_FAILED',
          message: 'Twilio did not return a message SID for OTP SMS.'
        };
      } catch (err: any) {
        console.error('[SmsService] Twilio delivery error:', err?.message || 'Unknown error');
        return {
          delivered: false,
          provider: 'twilio',
          recipientMasked: masked,
          errorCode: 'PROVIDER_FAILED',
          message: 'SMS gateway delivery failed temporarily. Please try again later.'
        };
      }
    }

    return {
      delivered: false,
      provider: 'none',
      recipientMasked: masked,
      errorCode: 'NOT_CONFIGURED',
      message: `SMS OTP provider is not configured (${status.missingDetails}).`
    };
  }
}
