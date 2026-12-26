import { Request, Response } from 'express';
import {
  isValidSupportEmail,
  OFFICIAL_SUPPORT_EMAIL,
  sanitizeSupportField,
  sanitizeSupportMessage,
  SupportService
} from '../services/SupportService';

export class SupportController {
  static async submitContact(req: Request, res: Response) {
    try {
      const { name, email, subject, category, message, website, honeypot } = req.body || {};

      const cleanName = sanitizeSupportField(name, 120);
      const cleanEmail = sanitizeSupportField(email, 160).toLowerCase();
      const cleanMessage = sanitizeSupportMessage(message, 4000);

      if (!cleanName || cleanName.length < 2) {
        return res.status(400).json({
          success: false,
          delivered: false,
          message: 'Please provide your full name (at least 2 characters).'
        });
      }

      if (!cleanEmail || !isValidSupportEmail(cleanEmail)) {
        return res.status(400).json({
          success: false,
          delivered: false,
          message: 'Please enter a valid reply email address.'
        });
      }

      if (!cleanMessage || cleanMessage.length < 10) {
        return res.status(400).json({
          success: false,
          delivered: false,
          message: 'Please describe your question or issue (at least 10 characters).'
        });
      }

      const result = await SupportService.sendSupportInquiry({
        name: cleanName,
        email: cleanEmail,
        subject,
        category,
        message: cleanMessage,
        honeypot: website || honeypot || ''
      });

      if (result.errorCode === 'SPAM_BLOCKED') {
        return res.status(400).json({
          success: false,
          delivered: false,
          code: result.errorCode,
          message: result.message
        });
      }

      if (!result.delivered) {
        const statusCode = result.errorCode === 'NOT_CONFIGURED' ? 503 : 502;
        return res.status(statusCode).json({
          success: false,
          delivered: false,
          code: result.errorCode,
          recipient: OFFICIAL_SUPPORT_EMAIL,
          message: result.message
        });
      }

      return res.status(200).json({
        success: true,
        delivered: true,
        recipient: result.recipient,
        messageId: result.messageId,
        message: result.message
      });
    } catch (error) {
      console.error('[SupportController] Unexpected contact error:', error);
      return res.status(500).json({
        success: false,
        delivered: false,
        recipient: OFFICIAL_SUPPORT_EMAIL,
        message: 'Unexpected server error while sending inquiry.'
      });
    }
  }
}
