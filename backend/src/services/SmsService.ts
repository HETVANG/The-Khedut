import axios from 'axios';

export interface SmsDeliveryResult {
  delivered: boolean;
  provider: 'msg91' | 'twilio' | 'custom' | 'none';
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
  provider: 'msg91' | 'twilio' | 'custom' | 'none';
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
        recommendedProvider: 'MSG91 (DLT India) or Twilio',
        missingDetails: ''
      };
    }

    const preferred = (process.env.SMS_PROVIDER || '').trim().toLowerCase();
    const hasMsg91 = Boolean(
      process.env.MSG91_AUTH_KEY?.trim() &&
      (process.env.MSG91_OTP_TEMPLATE_ID?.trim() || process.env.MSG91_TEMPLATE_ID?.trim())
    );
    const hasTwilio = Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim()
    );

    if ((preferred === 'msg91' && hasMsg91) || (!preferred && hasMsg91)) {
      return {
        configured: true,
        provider: 'msg91',
        recommendedProvider: 'MSG91 (DLT India) or Twilio',
        missingDetails: ''
      };
    }

    if ((preferred === 'twilio' && hasTwilio) || (!preferred && hasTwilio)) {
      return {
        configured: true,
        provider: 'twilio',
        recommendedProvider: 'MSG91 (DLT India) or Twilio',
        missingDetails: ''
      };
    }

    return {
      configured: false,
      provider: 'none',
      recommendedProvider: 'MSG91 (recommended for India +91 DLT OTP SMS) or Twilio',
      missingDetails:
        'Missing SMS provider credentials. Configure MSG91 (MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID) or Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER).'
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

    if (status.provider === 'msg91') {
      const authKey = process.env.MSG91_AUTH_KEY!.trim();
      const templateId = (process.env.MSG91_OTP_TEMPLATE_ID || process.env.MSG91_TEMPLATE_ID)!.trim();
      const senderId = process.env.MSG91_SENDER_ID?.trim();
      try {
        const res = await axios.post(
          'https://control.msg91.com/api/v5/otp',
          {
            template_id: templateId,
            mobile: `91${cleanTenDigits}`,
            otp: otpCode,
            otp_expiry: expiryMinutes,
            ...(senderId ? { sender: senderId } : {})
          },
          {
            headers: {
              authkey: authKey,
              'Content-Type': 'application/json'
            },
            timeout: 8000
          }
        );

        if (res.data?.type === 'success' || res.data?.request_id) {
          return {
            delivered: true,
            provider: 'msg91',
            recipientMasked: masked,
            messageId: res.data?.request_id || 'msg91_accepted',
            message: `OTP dispatched to mobile number ending in ${masked}.`
          };
        }

        return {
          delivered: false,
          provider: 'msg91',
          recipientMasked: masked,
          errorCode: 'PROVIDER_FAILED',
          message: 'MSG91 did not confirm OTP SMS acceptance.'
        };
      } catch (err: any) {
        console.error('[SmsService] MSG91 delivery error:', err?.message || 'Unknown error');
        return {
          delivered: false,
          provider: 'msg91',
          recipientMasked: masked,
          errorCode: 'PROVIDER_FAILED',
          message: 'SMS gateway delivery failed temporarily. Please try again later.'
        };
      }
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
