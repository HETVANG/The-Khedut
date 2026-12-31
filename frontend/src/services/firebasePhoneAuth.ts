import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
  type Auth,
} from 'firebase/auth';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface FirebaseOtpChallengeResult {
  success: true;
  maskedPhone: string;
  cooldownSeconds: number;
  message: string;
}

let activeConfirmationResult: ConfirmationResult | null = null;
let activeRecaptchaVerifier: RecaptchaVerifier | null = null;

export function getFirebaseWebConfig(): FirebaseWebConfig {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID || '').trim();
  const storageBucket = (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim();
  const messagingSenderId = (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim();

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
  };
}

export function isFirebaseWebConfigured(): boolean {
  const cfg = getFirebaseWebConfig();
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

function getFirebaseWebApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const cfg = getFirebaseWebConfig();
  return initializeApp(cfg);
}

function getFirebaseWebAuth(): Auth {
  return getAuth(getFirebaseWebApp());
}

export function resetFirebasePhoneSession(): void {
  activeConfirmationResult = null;
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore cleanup errors if DOM node already unmounted
    }
    activeRecaptchaVerifier = null;
  }
}

function mapFirebaseWebError(err: any, fallbackMessage: string): Error & { code?: string; userMessage?: string } {
  const code = String(err?.code || '');
  let message = fallbackMessage;

  switch (code) {
    case 'FIREBASE_WEB_NOT_CONFIGURED':
      message = 'Firebase configuration is missing for web OTP login. Please sign in with your password.';
      break;
    case 'auth/invalid-phone-number':
      message = 'Please enter a valid 10-digit Indian mobile number.';
      break;
    case 'auth/invalid-verification-code':
      message = 'Invalid verification code. Please check the 6-digit OTP and try again.';
      break;
    case 'auth/code-expired':
    case 'auth/session-expired':
      message = 'OTP expired. Please request a new verification code.';
      break;
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      message = 'Too many requests. Please wait a moment before requesting another OTP, or use password login.';
      break;
    case 'auth/network-request-failed':
      message = 'Network unavailable. Please check your internet connection and try again.';
      break;
    case 'auth/unauthorized-domain':
      message = 'This domain is not authorized for Firebase OTP login. Please contact support or use password login.';
      break;
    case 'auth/captcha-check-failed':
    case 'auth/missing-client-identifier':
      message = 'OTP request failed during reCAPTCHA verification. Please refresh and try again, or use password login.';
      break;
    default:
      if (typeof err?.message === 'string' && err.message.trim()) {
        message = err.message;
      }
      break;
  }

  return Object.assign(new Error(message), { code, userMessage: message });
}

export async function requestFirebaseWebPhoneOtp(
  tenDigitPhone: string,
  recaptchaContainerId = 'firebase-recaptcha-container'
): Promise<FirebaseOtpChallengeResult> {
  if (!isFirebaseWebConfigured()) {
    throw mapFirebaseWebError(
      { code: 'FIREBASE_WEB_NOT_CONFIGURED' },
      'Firebase configuration is missing for web OTP login. Please sign in with your password.'
    );
  }

  const normalized = tenDigitPhone.replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(normalized)) {
    throw mapFirebaseWebError(
      { code: 'auth/invalid-phone-number' },
      'Please enter a valid 10-digit Indian mobile number.'
    );
  }

  try {
    resetFirebasePhoneSession();
    const auth = getFirebaseWebAuth();
    activeRecaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
    });

    activeConfirmationResult = await signInWithPhoneNumber(
      auth,
      `+91${normalized}`,
      activeRecaptchaVerifier
    );

    return {
      success: true,
      maskedPhone: `******${normalized.slice(-4)}`,
      cooldownSeconds: 60,
      message: 'A 6-digit verification OTP has been sent via Firebase SMS.',
    };
  } catch (err: any) {
    resetFirebasePhoneSession();
    throw mapFirebaseWebError(err, 'OTP request failed. Please try again or sign in with your password.');
  }
}

export async function verifyFirebaseWebPhoneOtp(otpCode: string): Promise<string> {
  if (!activeConfirmationResult) {
    throw mapFirebaseWebError(
      { code: 'auth/session-expired' },
      'OTP expired. Please request a new verification code.'
    );
  }

  try {
    const credential = await activeConfirmationResult.confirm(otpCode);
    const idToken = await credential.user.getIdToken(true);
    if (!idToken) {
      throw new Error('Unable to retrieve Firebase verification token.');
    }

    const auth = getFirebaseWebAuth();
    await signOut(auth).catch(() => {});
    resetFirebasePhoneSession();
    return idToken;
  } catch (err: any) {
    throw mapFirebaseWebError(err, 'Invalid or expired OTP code.');
  }
}
