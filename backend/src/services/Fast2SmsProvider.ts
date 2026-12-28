import axios from 'axios';
import { maskIndianPhone } from './SmsService';

export const FAST2SMS_BULK_V2_ENDPOINT = 'https://www.fast2sms.com/dev/bulkV2';
const DEFAULT_FAST2SMS_TEMPLATE =
  'Your The Khedut verification OTP is {otp}. It expires in {expiry} minutes. Do not share this code.';

export interface Fast2SmsConfig {
  apiKey: string;
  entityId: string;
  senderId: string;
  templateId: string;
  messageTemplate?: string;
}

export interface Fast2SmsSendResult {
  delivered: boolean;
  messageId?: string;
  errorCode?: 'NOT_CONFIGURED' | 'INVALID_MOBILE' | 'PROVIDER_FAILED';
  message: string;
}

export type Fast2SmsHttpPost = (
  url: string,
  data: Record<string, unknown>,
  config: { headers: Record<string, string>; timeout: number }
) => Promise<{ status: number; data: any }>;

let customHttpPost: Fast2SmsHttpPost | null = null;

export class Fast2SmsProvider {
  /**
   * Allows automated unit tests to mock HTTPS transport without sending real SMS.
   */
  static setHttpPostForTesting(fn: Fast2SmsHttpPost | null): void {
    customHttpPost = fn;
  }

  /**
   * Validates a 10-digit Indian mobile number (starts with 6-9).
   */
  static normalizeIndianMobile(rawPhone: string): string | null {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    const tenDigits = digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;

    if (!/^[6-9]\d{9}$/.test(tenDigits)) {
      return null;
    }
    return tenDigits;
  }

  private static isPlaceholderValue(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed) return true;
    return /^(your_|placeholder|changeme|example|replace_|<.*>$)/i.test(trimmed) || /xxxx/i.test(trimmed);
  }

  /**
   * Checks whether Fast2SMS API key and all required TRAI DLT credentials are configured.
   * API key alone (or placeholder DLT values) is NOT sufficient for compliant India DLT OTP delivery.
   */
  static getConfigState(): {
    hasApiKey: boolean;
    hasDltCredentials: boolean;
    configured: boolean;
    missingVars: string[];
    config: Fast2SmsConfig | null;
  } {
    const rawApiKey = process.env.FAST2SMS_API_KEY?.trim() || '';
    const rawEntityId = process.env.FAST2SMS_ENTITY_ID?.trim() || '';
    const rawSenderId = process.env.FAST2SMS_SENDER_ID?.trim() || '';
    const rawTemplateId = process.env.FAST2SMS_TEMPLATE_ID?.trim() || '';
    const messageTemplate = process.env.FAST2SMS_MESSAGE_TEMPLATE?.trim() || undefined;

    const apiKey = this.isPlaceholderValue(rawApiKey) ? '' : rawApiKey;
    const entityId = !this.isPlaceholderValue(rawEntityId) && /^\d{8,25}$/.test(rawEntityId) ? rawEntityId : '';
    const senderId = !this.isPlaceholderValue(rawSenderId) && /^[A-Za-z0-9]{3,11}$/.test(rawSenderId) ? rawSenderId : '';
    const templateId = !this.isPlaceholderValue(rawTemplateId) && /^\d{8,25}$/.test(rawTemplateId) ? rawTemplateId : '';

    const missingVars: string[] = [];
    if (!apiKey) missingVars.push('FAST2SMS_API_KEY');
    if (!entityId) missingVars.push('FAST2SMS_ENTITY_ID');
    if (!senderId) missingVars.push('FAST2SMS_SENDER_ID');
    if (!templateId) missingVars.push('FAST2SMS_TEMPLATE_ID');

    const hasApiKey = Boolean(apiKey);
    const hasDltCredentials = Boolean(entityId && senderId && templateId);
    const configured = hasApiKey && hasDltCredentials;

    return {
      hasApiKey,
      hasDltCredentials,
      configured,
      missingVars,
      config: configured
        ? { apiKey, entityId, senderId, templateId, messageTemplate }
        : null,
    };
  }

  static buildOtpMessage(otpCode: string, expiryMinutes: number, customTemplate?: string): string {
    const template = customTemplate && customTemplate.includes('{otp}')
      ? customTemplate
      : DEFAULT_FAST2SMS_TEMPLATE;
    return template
      .replace(/\{otp\}/g, otpCode)
      .replace(/\{expiry\}/g, String(expiryMinutes));
  }

  /**
   * Sends an OTP SMS via Fast2SMS DLT Manual route (https://www.fast2sms.com/dev/bulkV2).
   * Never falls back to Quick SMS, and never logs API keys, OTP codes, or full phone numbers.
   */
  static async sendOtpSms(
    rawPhone: string,
    otpCode: string,
    expiryMinutes: number = 5
  ): Promise<Fast2SmsSendResult> {
    const tenDigits = this.normalizeIndianMobile(rawPhone);
    if (!tenDigits) {
      return {
        delivered: false,
        errorCode: 'INVALID_MOBILE',
        message: 'Invalid Indian mobile number for OTP SMS delivery.',
      };
    }

    const state = this.getConfigState();
    if (!state.configured || !state.config) {
      return {
        delivered: false,
        errorCode: 'NOT_CONFIGURED',
        message: `Fast2SMS DLT OTP delivery is not ready. Missing: ${state.missingVars.join(', ')}.`,
      };
    }

    const masked = maskIndianPhone(tenDigits);
    const messageBody = this.buildOtpMessage(otpCode, expiryMinutes, state.config.messageTemplate);

    const payload = {
      route: 'dlt_manual',
      sender_id: state.config.senderId,
      entity_id: state.config.entityId,
      template_id: state.config.templateId,
      message: messageBody,
      numbers: tenDigits,
    };

    const httpPost: Fast2SmsHttpPost =
      customHttpPost ||
      ((url, data, config) => axios.post(url, data, config));

    try {
      const res = await httpPost(FAST2SMS_BULK_V2_ENDPOINT, payload, {
        headers: {
          authorization: state.config.apiKey,
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      });

      const data = res?.data;
      if (data && typeof data === 'object' && data.return === true && data.request_id) {
        return {
          delivered: true,
          messageId: String(data.request_id),
          message: `OTP dispatched to mobile number ending in ${masked}.`,
        };
      }

      const providerReason =
        typeof data?.message === 'string'
          ? data.message
          : Array.isArray(data?.message)
            ? data.message.join('; ')
            : 'Fast2SMS did not confirm OTP acceptance.';

      console.error(
        `[Fast2SmsProvider] Delivery rejected for ${masked} (status=${res?.status ?? 'unknown'}): ${providerReason}`
      );
      return {
        delivered: false,
        errorCode: 'PROVIDER_FAILED',
        message: 'SMS gateway did not accept the OTP message. Please try again later.',
      };
    } catch (err: any) {
      const isTimeout = err?.code === 'ECONNABORTED' || /timeout/i.test(String(err?.message || ''));
      const httpStatus = err?.response?.status;
      console.error(
        `[Fast2SmsProvider] ${isTimeout ? 'Timeout' : 'Request error'} for ${masked} (status=${httpStatus ?? 'network'})`
      );
      return {
        delivered: false,
        errorCode: 'PROVIDER_FAILED',
        message: isTimeout
          ? 'SMS gateway timed out. Please try again shortly.'
          : 'SMS gateway delivery failed temporarily. Please try again later.',
      };
    }
  }
}
