import crypto from 'crypto';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

export function buildBasicAuthHeader(keyId, keySecret) {
  return `Basic ${Buffer.from(`${String(keyId)}:${String(keySecret)}`, 'utf8').toString('base64')}`;
}

export function validateRazorpayKeyFormat(keyId, mode = 'test') {
  const clean = String(keyId || '').trim();
  if (!clean) return { valid: false, error: 'Razorpay Key ID is required.' };
  if (mode === 'test' && !/^rzp_test_[A-Za-z0-9]{6,}$/.test(clean)) {
    return { valid: false, error: 'Test Mode requires a valid Razorpay Test Key ID starting with rzp_test_.' };
  }
  if (mode === 'live' && !/^rzp_live_[A-Za-z0-9]{6,}$/.test(clean)) {
    return { valid: false, error: 'Live Mode requires a valid Razorpay Live Key ID starting with rzp_live_.' };
  }
  return { valid: true, keyId: clean };
}

export function verifyRazorpayCheckoutSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }, keySecret) {
  const cleanOrderId = String(razorpay_order_id || '').trim();
  const cleanPaymentId = String(razorpay_payment_id || '').trim();
  const cleanSig = String(razorpay_signature || '').trim();
  const cleanSecret = String(keySecret || '').trim();
  if (!cleanOrderId || !cleanPaymentId || !cleanSig || !cleanSecret) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', cleanSecret)
    .update(`${cleanOrderId}|${cleanPaymentId}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const suppliedBuf = Buffer.from(cleanSig, 'utf8');
  if (expectedBuf.length !== suppliedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, suppliedBuf);
}

export function verifyRazorpayWebhookSignature(rawBodyBuffer, receivedSignature, webhookSecret) {
  if (!rawBodyBuffer || !receivedSignature || !webhookSecret) {
    return false;
  }
  const buf = Buffer.isBuffer(rawBodyBuffer) ? rawBodyBuffer : Buffer.from(String(rawBodyBuffer), 'utf8');
  const expected = crypto
    .createHmac('sha256', String(webhookSecret))
    .update(buf)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const suppliedBuf = Buffer.from(String(receivedSignature).trim(), 'utf8');
  if (expectedBuf.length !== suppliedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, suppliedBuf);
}

export function getPartnerOnboardingStatus() {
  const hasClientId = Boolean((process.env.RAZORPAY_PARTNER_CLIENT_ID || '').trim());
  const hasClientSecret = Boolean((process.env.RAZORPAY_PARTNER_CLIENT_SECRET || '').trim());
  const hasRedirect = Boolean((process.env.RAZORPAY_PARTNER_REDIRECT_URI || '').trim());
  const available = hasClientId && hasClientSecret && hasRedirect;
  return {
    available,
    status: available ? 'ready' : 'partner_onboarding_required',
    message: available
      ? 'Razorpay Partner OAuth is configured.'
      : 'Partner onboarding access required. Official Razorpay Partner approval credentials are not configured on this platform; please use Direct Merchant API Keys below.'
  };
}

export class RazorpayProvider {
  constructor({ fetchImpl = fetch, apiBase = RAZORPAY_API_BASE } = {}) {
    this.provider = 'razorpay';
    this.fetchImpl = fetchImpl;
    this.apiBase = apiBase;
  }

  async _request(method, endpoint, { keyId, keySecret, body = null } = {}) {
    if (!keyId || !keySecret) {
      const err = new Error('Razorpay API credentials are missing.');
      err.code = 'MISSING_CREDENTIALS';
      err.statusCode = 400;
      throw err;
    }
    const headers = {
      Authorization: buildBasicAuthHeader(keyId, keySecret),
      'Content-Type': 'application/json'
    };
    const resp = await this.fetchImpl(`${this.apiBase}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
    if (!resp.ok) {
      const desc = json?.error?.description || json?.message || `Razorpay API returned HTTP ${resp.status}`;
      const err = new Error(desc);
      err.statusCode = resp.status;
      err.code = json?.error?.code || (resp.status === 401 ? 'BAD_REQUEST_ERROR' : 'RAZORPAY_API_ERROR');
      throw err;
    }
    return json;
  }

  async testConnection({ keyId, keySecret, mode = 'test' }) {
    const fmt = validateRazorpayKeyFormat(keyId, mode);
    if (!fmt.valid) {
      return {
        connected: false,
        status: 'invalid_credentials',
        message: fmt.error
      };
    }
    if (!keySecret) {
      return {
        connected: false,
        status: 'not_configured',
        message: 'Razorpay Key Secret is missing.'
      };
    }
    try {
      await this._request('GET', '/orders?count=1', { keyId: fmt.keyId, keySecret });
      return {
        connected: true,
        status: 'connected',
        message: `Connected cleanly to Razorpay (${mode.toUpperCase()} Mode).`
      };
    } catch (err) {
      if (err.statusCode === 401 || err.statusCode === 403) {
        if (mode === 'live' && /not activated|live|kyc/i.test(err.message || '')) {
          return {
            connected: false,
            status: 'live_mode_not_activated',
            message: `Live Mode Not Activated: ${err.message}`
          };
        }
        return {
          connected: false,
          status: 'invalid_credentials',
          message: `Invalid Credentials: ${err.message}`
        };
      }
      return {
        connected: false,
        status: 'connection_error',
        message: err.message || 'Could not reach Razorpay API.'
      };
    }
  }

  async createOrder({ keyId, keySecret, amountPaise, currency = 'INR', receipt, notes = {} }) {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new Error('Order amount in paise must be a positive integer.');
    }
    return this._request('POST', '/orders', {
      keyId,
      keySecret,
      body: {
        amount: amountPaise,
        currency,
        receipt: String(receipt).slice(0, 40),
        payment_capture: 1,
        notes
      }
    });
  }

  async fetchPayment({ keyId, keySecret, paymentId }) {
    return this._request('GET', `/payments/${encodeURIComponent(paymentId)}`, { keyId, keySecret });
  }

  async createRefund({ keyId, keySecret, paymentId, amountPaise = null, notes = {} }) {
    const body = { notes };
    if (Number.isInteger(amountPaise) && amountPaise > 0) body.amount = amountPaise;
    return this._request('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, {
      keyId,
      keySecret,
      body
    });
  }
}

export const defaultRazorpayProvider = new RazorpayProvider();
