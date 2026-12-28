import { Fast2SmsProvider } from '../services/Fast2SmsProvider';

export interface EnvVariableSpec {
  name: string;
  category: 'REQUIRED' | 'OPTIONAL' | 'FEATURE_SPECIFIC';
  description: string;
  isSecret: boolean;
}

export interface EnvValidationReport {
  timestamp: string;
  environment: string;
  isValid: boolean;
  missingRequired: string[];
  variables: Record<string, {
    category: string;
    configured: boolean;
    maskedValue: string;
    description: string;
  }>;
}

export const ENV_SPECS: EnvVariableSpec[] = [
  // Required core system variables
  { name: 'MONGODB_URI', category: 'REQUIRED', description: 'MongoDB connection string', isSecret: true },
  { name: 'JWT_SECRET', category: 'REQUIRED', description: 'JSON Web Token signing secret', isSecret: true },

  // Optional server variables
  { name: 'PORT', category: 'OPTIONAL', description: 'API Server HTTP port (default 5000)', isSecret: false },
  { name: 'NODE_ENV', category: 'OPTIONAL', description: 'Node environment (development/production/test)', isSecret: false },
  { name: 'CLIENT_URL', category: 'OPTIONAL', description: 'Frontend URL for CORS origins', isSecret: false },
  { name: 'FRONTEND_URL', category: 'OPTIONAL', description: 'Primary frontend URL for CORS and password reset links', isSecret: false },
  { name: 'APP_URL', category: 'OPTIONAL', description: 'Public web app URL override', isSecret: false },
  { name: 'ALLOWED_ORIGINS', category: 'OPTIONAL', description: 'Comma-separated additional allowed CORS origins', isSecret: false },

  // Feature-Specific External Providers
  { name: 'GEMINI_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Google Gemini AI API Key', isSecret: true },
  { name: 'GEMINI_MODEL', category: 'OPTIONAL', description: 'Gemini model ID (default gemini-3.1-flash-lite)', isSecret: false },
  { name: 'OPENWEATHER_API_KEY', category: 'FEATURE_SPECIFIC', description: 'OpenWeather API Key for live weather', isSecret: true },
  { name: 'CLOUDINARY_CLOUD_NAME', category: 'FEATURE_SPECIFIC', description: 'Cloudinary Cloud Name for media uploads', isSecret: false },
  { name: 'CLOUDINARY_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Cloudinary API Key', isSecret: true },
  { name: 'CLOUDINARY_API_SECRET', category: 'FEATURE_SPECIFIC', description: 'Cloudinary API Secret', isSecret: true },
  { name: 'SMTP_HOST', category: 'FEATURE_SPECIFIC', description: 'SMTP server hostname for support email delivery', isSecret: false },
  { name: 'SMTP_PORT', category: 'OPTIONAL', description: 'SMTP server port (default 587; 465 for TLS)', isSecret: false },
  { name: 'SMTP_USER', category: 'FEATURE_SPECIFIC', description: 'SMTP authentication username', isSecret: true },
  { name: 'SMTP_PASS', category: 'FEATURE_SPECIFIC', description: 'SMTP authentication password / app password', isSecret: true },
  { name: 'SMTP_FROM', category: 'OPTIONAL', description: 'SMTP sender email address', isSecret: false },
  { name: 'RESEND_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Resend HTTP email API key (alternative to SMTP)', isSecret: true },
  { name: 'RESEND_FROM_EMAIL', category: 'OPTIONAL', description: 'Verified Resend sender header', isSecret: false },
  { name: 'SUPPORT_TO_EMAIL', category: 'OPTIONAL', description: 'Support destination inbox (default thekhedut.support01@gmail.com)', isSecret: false },
  { name: 'SMS_PROVIDER', category: 'OPTIONAL', description: 'OTP SMS gateway selector (fast2sms or twilio)', isSecret: false },
  { name: 'FAST2SMS_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Fast2SMS Authorization API key for mobile OTP SMS', isSecret: true },
  { name: 'FAST2SMS_ENTITY_ID', category: 'FEATURE_SPECIFIC', description: 'Fast2SMS TRAI DLT Principal Entity ID', isSecret: false },
  { name: 'FAST2SMS_SENDER_ID', category: 'FEATURE_SPECIFIC', description: 'Fast2SMS approved DLT 6-character Sender ID', isSecret: false },
  { name: 'FAST2SMS_TEMPLATE_ID', category: 'FEATURE_SPECIFIC', description: 'Fast2SMS approved DLT Content Template ID', isSecret: false },
  { name: 'FAST2SMS_MESSAGE_TEMPLATE', category: 'OPTIONAL', description: 'Approved DLT OTP message text containing {otp} placeholder', isSecret: false },
  { name: 'TWILIO_ACCOUNT_SID', category: 'FEATURE_SPECIFIC', description: 'Twilio Account SID (alternative OTP SMS gateway)', isSecret: true },
  { name: 'TWILIO_AUTH_TOKEN', category: 'FEATURE_SPECIFIC', description: 'Twilio Auth Token for OTP SMS', isSecret: true },
  { name: 'TWILIO_FROM_NUMBER', category: 'FEATURE_SPECIFIC', description: 'Twilio sender E.164 phone number', isSecret: false },
  { name: 'GOOGLE_APPLICATION_CREDENTIALS', category: 'FEATURE_SPECIFIC', description: 'Firebase Admin / GCP service account JSON file path', isSecret: true },
  { name: 'FIREBASE_SERVICE_ACCOUNT_KEY', category: 'FEATURE_SPECIFIC', description: 'Firebase Admin service account JSON string or file path', isSecret: true },
  { name: 'FIREBASE_PROJECT_ID', category: 'FEATURE_SPECIFIC', description: 'Firebase project ID (the-khedut-809ac)', isSecret: false },
  { name: 'FIREBASE_CLIENT_EMAIL', category: 'FEATURE_SPECIFIC', description: 'Firebase Admin service account client email', isSecret: true },
  { name: 'FIREBASE_PRIVATE_KEY', category: 'FEATURE_SPECIFIC', description: 'Firebase Admin service account private key', isSecret: true },
  { name: 'RAZORPAY_KEY_ID', category: 'FEATURE_SPECIFIC', description: 'Razorpay Public Key ID', isSecret: false },
  { name: 'RAZORPAY_KEY_SECRET', category: 'FEATURE_SPECIFIC', description: 'Razorpay Key Secret', isSecret: true },
  { name: 'RAZORPAY_WEBHOOK_SECRET', category: 'FEATURE_SPECIFIC', description: 'Razorpay Webhook Signature Secret', isSecret: true },
  { name: 'MANDI_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Data.gov.in Mandi API Key', isSecret: true },
  { name: 'MANDI_API_URL', category: 'OPTIONAL', description: 'Custom Mandi API endpoint URL', isSecret: false },
  { name: 'GOOGLE_MAPS_API_KEY', category: 'FEATURE_SPECIFIC', description: 'Google Maps API Key', isSecret: true }
];

export class EnvValidator {
  private static maskSecret(value: string | undefined, isSecret: boolean): string {
    if (!value) return '[NOT_CONFIGURED]';
    if (!isSecret) return value;
    return '[CONFIGURED]';
  }

  public static validateEnvironment(): EnvValidationReport {
    const nodeEnv = process.env.NODE_ENV || 'development';
    const missingRequired: string[] = [];
    const variables: EnvValidationReport['variables'] = {};

    for (const spec of ENV_SPECS) {
      const val = process.env[spec.name];
      const isConfigured = Boolean(val && val.trim().length > 0);

      if (spec.category === 'REQUIRED' && !isConfigured) {
        missingRequired.push(spec.name);
      }

      variables[spec.name] = {
        category: spec.category,
        configured: isConfigured,
        maskedValue: this.maskSecret(val, spec.isSecret),
        description: spec.description
      };
    }

    const isValid = missingRequired.length === 0;

    return {
      timestamp: new Date().toISOString(),
      environment: nodeEnv,
      isValid,
      missingRequired,
      variables
    };
  }

  public static auditStartup(): EnvValidationReport {
    const report = this.validateEnvironment();
    console.info(`[EnvValidator] Executing startup environment validation (${report.environment})...`);
    
    if (!report.isValid) {
      console.error(`[EnvValidator CRITICAL] Missing REQUIRED environment variables: ${report.missingRequired.join(', ')}`);
      if (report.environment === 'production') {
        throw new Error(`Fatal Environment Error: Missing required variables [${report.missingRequired.join(', ')}] in production mode.`);
      }
    } else {
      console.info('[EnvValidator PASS] All REQUIRED environment variables are present.');
    }

    // Print non-sensitive summary
    console.info('[EnvValidator Audit Summary]:');
    for (const [key, details] of Object.entries(report.variables)) {
      console.info(`  - ${key} (${details.category}): ${details.maskedValue}`);
    }

    const hasEmailProvider =
      (report.variables.SMTP_HOST?.configured &&
        report.variables.SMTP_USER?.configured &&
        report.variables.SMTP_PASS?.configured) ||
      report.variables.RESEND_API_KEY?.configured;
    if (!hasEmailProvider) {
      console.warn('[EnvValidator NOTICE] Support email transport is NOT configured (set SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY). /api/support/contact will return HTTP 503 until configured.');
    }

    const hasSmsProvider =
      Fast2SmsProvider.getConfigState().configured ||
      Boolean(
        report.variables.TWILIO_ACCOUNT_SID?.configured &&
        report.variables.TWILIO_AUTH_TOKEN?.configured &&
        report.variables.TWILIO_FROM_NUMBER?.configured
      );
    if (!hasSmsProvider) {
      console.warn('[EnvValidator NOTICE] SMS OTP provider is NOT configured (set FAST2SMS_* DLT credentials or TWILIO_*). Mobile OTP login & Forgot Password OTP will return HTTP 503 until configured.');
    }

    return report;
  }
}
