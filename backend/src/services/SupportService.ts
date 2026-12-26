import nodemailer from 'nodemailer';
import axios from 'axios';

export const OFFICIAL_SUPPORT_EMAIL = 'thekhedut.support01@gmail.com';

export interface SupportContactPayload {
  name: string;
  email: string;
  subject?: string;
  category?: string;
  message: string;
  honeypot?: string;
}

export interface SupportDeliveryResult {
  delivered: boolean;
  provider: 'smtp' | 'resend' | 'none';
  recipient: string;
  messageId?: string;
  errorCode?: 'NOT_CONFIGURED' | 'PROVIDER_FAILED' | 'SPAM_BLOCKED';
  message: string;
}

export interface MailTransporterLike {
  sendMail(options: {
    from: string;
    to: string;
    replyTo: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<{ messageId?: string; accepted?: string[] }>;
}

/**
 * Strips control characters, CRLF header injection attempts, and HTML tags from untrusted form fields
 */
export function sanitizeSupportField(value: unknown, maxLength: number = 500): string {
  return String(value ?? '')
    .replace(/[\r\n\0]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeSupportMessage(value: unknown, maxLength: number = 4000): string {
  return String(value ?? '')
    .replace(/\0/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function isValidSupportEmail(email: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email);
}

export interface TransactionalEmailOptions {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

export interface EmailConfigurationStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  missingDetails: string;
}

export class SupportService {
  private static customTransporter: MailTransporterLike | null = null;

  /**
   * Allows tests to inject an isolated mock transporter without touching real mailboxes
   */
  static setCustomTransporter(transporter: MailTransporterLike | null): void {
    this.customTransporter = transporter;
  }

  static getEmailConfigurationStatus(): EmailConfigurationStatus {
    if (this.customTransporter) {
      return { configured: true, provider: 'smtp', missingDetails: '' };
    }
    const hasSmtp = Boolean(
      process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
    );
    if (hasSmtp) {
      return { configured: true, provider: 'smtp', missingDetails: '' };
    }
    const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
    if (hasResend) {
      return { configured: true, provider: 'resend', missingDetails: '' };
    }
    return {
      configured: false,
      provider: 'none',
      missingDetails: 'Missing RESEND_API_KEY (with RESEND_FROM_EMAIL) or SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS).'
    };
  }

  static hasConfiguredEmailProvider(): boolean {
    return this.getEmailConfigurationStatus().configured;
  }

  /**
   * Shared transactional email sender via configured SMTP or Resend HTTP API
   */
  static async sendEmail(options: TransactionalEmailOptions): Promise<{
    delivered: boolean;
    provider: 'smtp' | 'resend' | 'none';
    recipient: string;
    messageId?: string;
    errorCode?: 'NOT_CONFIGURED' | 'PROVIDER_FAILED';
    message: string;
  }> {
    const recipient = options.to;
    const hasSmtp = Boolean(
      this.customTransporter ||
      (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim())
    );

    if (hasSmtp) {
      const port = Number(process.env.SMTP_PORT || 587);
      const validPort = Number.isFinite(port) && port > 0 && port <= 65535 ? port : 587;
      const transporter: MailTransporterLike =
        this.customTransporter ||
        nodemailer.createTransport({
          host: process.env.SMTP_HOST?.trim(),
          port: validPort,
          secure: validPort === 465,
          auth: {
            user: process.env.SMTP_USER?.trim(),
            pass: process.env.SMTP_PASS?.trim()
          },
          connectionTimeout: 8000,
          greetingTimeout: 8000
        });

      const fromAddress =
        process.env.SMTP_FROM?.trim() ||
        process.env.SMTP_USER?.trim() ||
        OFFICIAL_SUPPORT_EMAIL;

      try {
        const info = await transporter.sendMail({
          from: `"The Khedut" <${fromAddress}>`,
          to: recipient,
          replyTo: options.replyTo || fromAddress,
          subject: options.subject,
          text: options.text,
          html: options.html
        });

        const acceptedCount = Array.isArray(info?.accepted) ? info.accepted.length : 1;
        if (!info?.messageId && acceptedCount === 0) {
          return {
            delivered: false,
            provider: 'smtp',
            recipient,
            errorCode: 'PROVIDER_FAILED',
            message: 'Email server did not confirm acceptance of the message.'
          };
        }

        return {
          delivered: true,
          provider: 'smtp',
          recipient,
          messageId: info.messageId || 'accepted',
          message: `Email delivered to ${recipient}.`
        };
      } catch (smtpErr: any) {
        console.error('[EmailService] SMTP delivery error:', smtpErr?.message || 'Unknown error');
        return {
          delivered: false,
          provider: 'smtp',
          recipient,
          errorCode: 'PROVIDER_FAILED',
          message: 'Email server delivery failed temporarily. Please retry shortly.'
        };
      }
    }

    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    if (resendApiKey) {
      try {
        const res = await axios.post(
          'https://api.resend.com/emails',
          {
            from: process.env.RESEND_FROM_EMAIL?.trim() || 'The Khedut Support <onboarding@resend.dev>',
            to: [recipient],
            ...(options.replyTo ? { reply_to: options.replyTo } : {}),
            subject: options.subject,
            text: options.text,
            html: options.html
          },
          {
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json'
            },
            timeout: 8000
          }
        );

        if (res.data?.id) {
          return {
            delivered: true,
            provider: 'resend',
            recipient,
            messageId: res.data.id,
            message: `Email delivered to ${recipient}.`
          };
        }

        return {
          delivered: false,
          provider: 'resend',
          recipient,
          errorCode: 'PROVIDER_FAILED',
          message: 'Email provider did not return a delivery confirmation ID.'
        };
      } catch (resendErr: any) {
        console.error('[EmailService] Resend delivery error:', resendErr?.message || 'Unknown error');
        return {
          delivered: false,
          provider: 'resend',
          recipient,
          errorCode: 'PROVIDER_FAILED',
          message: 'Email provider could not deliver the message right now.'
        };
      }
    }

    return {
      delivered: false,
      provider: 'none',
      recipient,
      errorCode: 'NOT_CONFIGURED',
      message: 'Server email transport is not configured yet (missing RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS).'
    };
  }

  static async sendSupportInquiry(payload: SupportContactPayload): Promise<SupportDeliveryResult> {
    const recipient = process.env.SUPPORT_TO_EMAIL?.trim() || OFFICIAL_SUPPORT_EMAIL;

    // Honeypot check: reject automated spam silently without forwarding email
    if (payload.honeypot && payload.honeypot.trim().length > 0) {
      return {
        delivered: false,
        provider: 'none',
        recipient,
        errorCode: 'SPAM_BLOCKED',
        message: 'Inquiry rejected by spam protection.'
      };
    }

    const cleanName = sanitizeSupportField(payload.name, 120);
    const cleanEmail = sanitizeSupportField(payload.email, 160).toLowerCase();
    const cleanCategory = sanitizeSupportField(payload.category || 'General Support', 80);
    const cleanSubject = sanitizeSupportField(
      payload.subject || `[The Khedut Support] ${cleanCategory} from ${cleanName}`,
      180
    );
    const cleanMessage = sanitizeSupportMessage(payload.message, 4000);

    const textBody = [
      `New Support Inquiry — The Khedut`,
      `Category: ${cleanCategory}`,
      `From Name: ${cleanName}`,
      `Reply-To Email: ${cleanEmail}`,
      ``,
      `Message:`,
      cleanMessage
    ].join('\n');

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1f2937;">
        <h2 style="color: #166534;">The Khedut — Support Inquiry</h2>
        <p><strong>Category:</strong> ${cleanCategory}</p>
        <p><strong>From:</strong> ${cleanName} (${cleanEmail})</p>
        <hr style="border: 0; border-top: 1px solid #e5e7eb;" />
        <p style="white-space: pre-wrap;">${cleanMessage}</p>
      </div>
    `.trim();

    const result = await this.sendEmail({
      to: recipient,
      replyTo: cleanEmail,
      subject: cleanSubject,
      text: textBody,
      html: htmlBody
    });

    if (result.errorCode === 'NOT_CONFIGURED') {
      return {
        ...result,
        message: `Server email transport is not configured yet. Please send directly to ${recipient} using your email app.`
      };
    }

    return result;
  }
}
