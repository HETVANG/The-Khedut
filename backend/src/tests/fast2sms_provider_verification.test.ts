import assert from 'assert';
import { Fast2SmsProvider, FAST2SMS_BULK_V2_ENDPOINT } from '../services/Fast2SmsProvider';
import { SmsService } from '../services/SmsService';

async function run() {
  const savedEnv = {
    SMS_PROVIDER: process.env.SMS_PROVIDER,
    FAST2SMS_API_KEY: process.env.FAST2SMS_API_KEY,
    FAST2SMS_ENTITY_ID: process.env.FAST2SMS_ENTITY_ID,
    FAST2SMS_SENDER_ID: process.env.FAST2SMS_SENDER_ID,
    FAST2SMS_TEMPLATE_ID: process.env.FAST2SMS_TEMPLATE_ID,
    FAST2SMS_MESSAGE_TEMPLATE: process.env.FAST2SMS_MESSAGE_TEMPLATE,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
  };

  try {
    SmsService.setCustomProvider(null);
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;

    // 1. API key alone (without DLT credentials) must NOT be treated as configured
    process.env.SMS_PROVIDER = 'fast2sms';
    process.env.FAST2SMS_API_KEY = 'dummy_test_api_key_only';
    delete process.env.FAST2SMS_ENTITY_ID;
    delete process.env.FAST2SMS_SENDER_ID;
    delete process.env.FAST2SMS_TEMPLATE_ID;

    let status = SmsService.getConfigurationStatus();
    assert.strictEqual(status.configured, false);
    assert.strictEqual(status.provider, 'none');
    assert.match(status.missingDetails, /FAST2SMS_ENTITY_ID/);

    let httpCalled = false;
    Fast2SmsProvider.setHttpPostForTesting(async () => {
      httpCalled = true;
      return { status: 200, data: { return: true, request_id: 'SHOULD_NOT_RUN' } };
    });

    const notReadyRes = await SmsService.sendOtpSms('9876543210', '123456', 5);
    assert.strictEqual(notReadyRes.delivered, false);
    assert.strictEqual(notReadyRes.errorCode, 'NOT_CONFIGURED');
    assert.strictEqual(httpCalled, false, 'Must never call Fast2SMS API without DLT credentials');

    // 1b. Placeholder DLT values (e.g. your_dlt_entity_id) must also be treated as NOT_CONFIGURED
    process.env.FAST2SMS_ENTITY_ID = 'your_dlt_entity_id';
    process.env.FAST2SMS_SENDER_ID = 'KHEDUT';
    process.env.FAST2SMS_TEMPLATE_ID = 'your_dlt_content_template_id';
    const placeholderStatus = SmsService.getConfigurationStatus();
    assert.strictEqual(placeholderStatus.configured, false);
    assert.strictEqual(placeholderStatus.provider, 'none');

    // 2. Full DLT configuration -> sends documented bulkV2 dlt_manual request
    process.env.FAST2SMS_ENTITY_ID = '110100001234';
    process.env.FAST2SMS_SENDER_ID = 'KHEDUT';
    process.env.FAST2SMS_TEMPLATE_ID = '1107160000000000001';
    process.env.FAST2SMS_MESSAGE_TEMPLATE = 'Your The Khedut OTP is {otp}. Valid for {expiry} mins.';

    status = SmsService.getConfigurationStatus();
    assert.strictEqual(status.configured, true);
    assert.strictEqual(status.provider, 'fast2sms');

    let capturedUrl = '';
    let capturedBody: Record<string, unknown> = {};
    let capturedHeaders: Record<string, string> = {};
    let capturedTimeout = 0;

    Fast2SmsProvider.setHttpPostForTesting(async (url, data, config) => {
      capturedUrl = url;
      capturedBody = data;
      capturedHeaders = config.headers;
      capturedTimeout = config.timeout;
      return {
        status: 200,
        data: {
          return: true,
          request_id: 'F2S_REQ_12345',
          message: ['SMS sent successfully.'],
        },
      };
    });

    const okRes = await SmsService.sendOtpSms('+91 98765-43210', '654321', 5);
    assert.strictEqual(okRes.delivered, true);
    assert.strictEqual(okRes.provider, 'fast2sms');
    assert.strictEqual(okRes.messageId, 'F2S_REQ_12345');
    assert.strictEqual(okRes.recipientMasked, '******3210');
    assert.strictEqual(capturedUrl, FAST2SMS_BULK_V2_ENDPOINT);
    assert.strictEqual(capturedHeaders.authorization, 'dummy_test_api_key_only');
    assert.strictEqual(capturedHeaders['Content-Type'], 'application/json');
    assert.strictEqual(capturedTimeout, 8000);
    assert.strictEqual(capturedBody.route, 'dlt_manual');
    assert.strictEqual(capturedBody.sender_id, 'KHEDUT');
    assert.strictEqual(capturedBody.entity_id, '110100001234');
    assert.strictEqual(capturedBody.template_id, '1107160000000000001');
    assert.strictEqual(capturedBody.numbers, '9876543210');
    assert.strictEqual(capturedBody.message, 'Your The Khedut OTP is 654321. Valid for 5 mins.');

    // 3. Invalid Indian mobile number rejected locally
    httpCalled = false;
    Fast2SmsProvider.setHttpPostForTesting(async () => {
      httpCalled = true;
      return { status: 200, data: {} };
    });
    const badPhoneRes = await Fast2SmsProvider.sendOtpSms('12345', '654321', 5);
    assert.strictEqual(badPhoneRes.delivered, false);
    assert.strictEqual(badPhoneRes.errorCode, 'INVALID_MOBILE');
    assert.strictEqual(httpCalled, false);

    // 4. HTTP 200 with return: false (e.g. low wallet balance / DLT rejection)
    Fast2SmsProvider.setHttpPostForTesting(async () => ({
      status: 200,
      data: { return: false, status_code: 412, message: 'Invalid DLT template' },
    }));
    const rejectedRes = await SmsService.sendOtpSms('9876543210', '654321', 5);
    assert.strictEqual(rejectedRes.delivered, false);
    assert.strictEqual(rejectedRes.errorCode, 'PROVIDER_FAILED');

    // 5. Timeout (ECONNABORTED)
    Fast2SmsProvider.setHttpPostForTesting(async () => {
      const err: any = new Error('timeout of 8000ms exceeded');
      err.code = 'ECONNABORTED';
      throw err;
    });
    const timeoutRes = await SmsService.sendOtpSms('9876543210', '654321', 5);
    assert.strictEqual(timeoutRes.delivered, false);
    assert.strictEqual(timeoutRes.errorCode, 'PROVIDER_FAILED');
    assert.match(timeoutRes.message, /timed out/i);

    // 6. HTTP 401 / invalid response must never leak API key or OTP
    Fast2SmsProvider.setHttpPostForTesting(async () => {
      const err: any = new Error('Request failed with status code 401');
      err.response = { status: 401, data: { return: false, message: 'Invalid Auth' } };
      throw err;
    });
    const authErrRes = await SmsService.sendOtpSms('9876543210', '654321', 5);
    assert.strictEqual(authErrRes.delivered, false);
    assert.strictEqual(authErrRes.errorCode, 'PROVIDER_FAILED');
    assert.ok(!authErrRes.message.includes('dummy_test_api_key_only'));
    assert.ok(!authErrRes.message.includes('654321'));

    console.log('ALL FAST2SMS PROVIDER UNIT TESTS PASSED (6/6)');
  } finally {
    Fast2SmsProvider.setHttpPostForTesting(null);
    SmsService.setCustomProvider(null);
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

run().catch((err) => {
  console.error('FAST2SMS TEST FAILED:', err);
  process.exit(1);
});
