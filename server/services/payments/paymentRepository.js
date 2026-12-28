import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomBytes } from 'crypto';
import { store } from '../../data/store.js';
import { dbClient } from '../../database/dbClient.js';
import { encryptPaymentSecret, decryptPaymentSecret, maskSecretPreview } from '../paymentCrypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PAYMENTS_JSON_PATH = path.join(__dirname, '../../data/payments.json');

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
}

function emptyDbState() {
  return {
    configs: [],
    connections: [],
    transactions: [],
    webhook_events: [],
    refunds: [],
    audit_logs: []
  };
}

function loadLocalPaymentsDb() {
  try {
    if (fs.existsSync(PAYMENTS_JSON_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PAYMENTS_JSON_PATH, 'utf8'));
      return { ...emptyDbState(), ...(parsed || {}) };
    }
  } catch (_) {}
  return emptyDbState();
}

function persistLocalPaymentsDb(state) {
  if (isPostgresActive()) return;
  try {
    fs.mkdirSync(path.dirname(PAYMENTS_JSON_PATH), { recursive: true });
    const tmp = `${PAYMENTS_JSON_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, PAYMENTS_JSON_PATH);
  } catch (err) {
    console.warn('[PaymentRepo] Failed to write local payments.json:', err.message);
  }
}

function isPostgresActive() {
  const mode = (process.env.DATABASE_MODE || 'local').toLowerCase().trim();
  return (mode === 'postgres' || mode === 'supabase') && Boolean(dbClient?.pool);
}

function computeCommissionRate(shop) {
  const planName = shop?.subscription_plan || 'Starter';
  const plan = (store.subscriptions || []).find(p => p.name === planName);
  const raw = String(plan?.commission || '0').replace('%', '').trim();
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function isModeReadyForOnlinePayments(config, mode = null) {
  if (!config) return false;
  const targetMode = mode || config.active_mode || 'test';
  if (targetMode === 'live') {
    const hasKeys = Boolean(config.live_key_id && config.live_key_secret_enc && config.live_webhook_secret_enc);
    return hasKeys && config.live_connection_status === 'connected';
  }
  const hasKeys = Boolean(config.test_key_id && config.test_key_secret_enc);
  return hasKeys && config.test_connection_status === 'connected';
}

export function sanitizePaymentConfigForAdmin(config, webhookBaseUrl = '') {
  if (!config) return null;
  const mode = config.active_mode === 'live' ? 'live' : 'test';
  const activeConnected = isModeReadyForOnlinePayments(config, mode);
  const effectivePayOnline = Boolean(config.pay_online_enabled && activeConnected);
  const cleanWebhookBase = String(webhookBaseUrl || '').replace(/\/+$/, '');
  const webhookUrl = cleanWebhookBase
    ? `${cleanWebhookBase}/api/webhooks/razorpay/${config.shop_id}`
    : `/api/webhooks/razorpay/${config.shop_id}`;

  return {
    id: config.id,
    shop_id: config.shop_id,
    provider: config.provider || 'razorpay',
    active_mode: mode,
    webhook_url: webhookUrl,
    pay_online_enabled: effectivePayOnline,
    pay_online_requested: Boolean(config.pay_online_enabled),
    pay_at_counter_enabled: config.pay_at_counter_enabled !== false,
    connected: activeConnected,
    test: {
      key_id: config.test_key_id || '',
      key_id_masked: config.test_key_id ? maskSecretPreview(config.test_key_id) : '',
      has_key_secret: Boolean(config.test_key_secret_enc),
      has_webhook_secret: Boolean(config.test_webhook_secret_enc),
      connection_status: config.test_connection_status || 'not_configured',
      webhook_status: config.test_webhook_status || (config.test_webhook_secret_enc ? 'configured' : 'not_configured')
    },
    live: {
      key_id: config.live_key_id || '',
      key_id_masked: config.live_key_id ? maskSecretPreview(config.live_key_id) : '',
      has_key_secret: Boolean(config.live_key_secret_enc),
      has_webhook_secret: Boolean(config.live_webhook_secret_enc),
      connection_status: config.live_connection_status || 'not_configured',
      webhook_status: config.live_webhook_status || (config.live_webhook_secret_enc ? 'configured' : 'not_configured')
    },
    connected_account_label: config.connected_account_label || null,
    last_error: config.last_error || null,
    last_tested_at: config.last_tested_at || null,
    last_webhook_at: config.last_webhook_at || null,
    updated_at: config.updated_at || null
  };
}

export function getShopPublicPaymentSummary(shopId) {
  const cfg = paymentRepository.getConfigSync(shopId);
  const shop = store.getShopById(shopId);
  const mode = cfg?.active_mode === 'live' ? 'live' : 'test';
  const gatewayConnected = isModeReadyForOnlinePayments(cfg, mode);
  const onlineAllowed = Boolean(cfg?.pay_online_enabled && gatewayConnected);
  const counterAllowed = cfg ? cfg.pay_at_counter_enabled !== false : (shop?.settings?.accept_cash_at_counter !== false);
  const activeKeyId = gatewayConnected
    ? (mode === 'live' ? cfg.live_key_id : cfg.test_key_id)
    : null;

  return {
    provider: gatewayConnected ? 'razorpay' : null,
    mode,
    gateway_connected: gatewayConnected,
    pay_online_enabled: onlineAllowed,
    pay_at_counter_enabled: counterAllowed,
    razorpay_key_id: onlineAllowed ? activeKeyId : null,
    supported_online_methods: onlineAllowed ? ['upi', 'card', 'netbanking', 'wallet'] : []
  };
}

class MultiShopPaymentRepository {
  constructor() {
    this.state = loadLocalPaymentsDb();
    this._generatedWebhookSecrets = new Map();
  }

  reloadFromDisk() {
    this.state = loadLocalPaymentsDb();
  }

  consumeGeneratedWebhookSecret(shopId, mode = 'live') {
    const key = `${shopId}:${mode}`;
    const secret = this._generatedWebhookSecrets.get(key);
    if (secret) this._generatedWebhookSecrets.delete(key);
    return secret || null;
  }

  async initFromDatabase() {
    if (!isPostgresActive()) return;
    const toIso = (val) => (val instanceof Date ? val.toISOString() : val || null);
    try {
      const regCheck = await dbClient.query("SELECT to_regclass('public.shop_payment_configs') AS tbl");
      if (!regCheck.rows[0]?.tbl) {
        const migrationPath = path.join(__dirname, '../../database/migrations/004_multi_shop_payments.sql');
        if (fs.existsSync(migrationPath)) {
          const sql = fs.readFileSync(migrationPath, 'utf8');
          await dbClient.query(sql);
          console.log('[PaymentRepo] Applied 004_multi_shop_payments.sql automatically.');
        }
      }

      const [cfgRes, txRes, whkRes, refRes, audRes] = await Promise.all([
        dbClient.query('SELECT * FROM shop_payment_configs'),
        dbClient.query('SELECT * FROM payment_transactions ORDER BY created_at DESC LIMIT 1000'),
        dbClient.query('SELECT * FROM payment_webhook_events ORDER BY received_at DESC LIMIT 500'),
        dbClient.query('SELECT * FROM payment_refunds ORDER BY created_at DESC LIMIT 500'),
        dbClient.query('SELECT * FROM payment_audit_logs ORDER BY created_at DESC LIMIT 500')
      ]);

      this.state.configs = cfgRes.rows.map(r => ({
        ...r,
        last_tested_at: toIso(r.last_tested_at),
        last_webhook_at: toIso(r.last_webhook_at),
        created_at: toIso(r.created_at),
        updated_at: toIso(r.updated_at)
      }));
      this.state.transactions = txRes.rows.map(r => ({
        ...r,
        amount_paise: Number(r.amount_paise || 0),
        amount_inr: Number(r.amount_inr || 0),
        platform_commission_rate: Number(r.platform_commission_rate || 0),
        platform_commission_amount: Number(r.platform_commission_amount || 0),
        shop_net_amount: Number(r.shop_net_amount || 0),
        captured_at: toIso(r.captured_at),
        created_at: toIso(r.created_at),
        updated_at: toIso(r.updated_at)
      }));
      this.state.webhook_events = whkRes.rows.map(r => ({
        ...r,
        received_at: toIso(r.received_at),
        processed_at: toIso(r.processed_at)
      }));
      this.state.refunds = refRes.rows.map(r => ({
        ...r,
        amount_paise: Number(r.amount_paise || 0),
        amount_inr: Number(r.amount_inr || 0),
        created_at: toIso(r.created_at),
        updated_at: toIso(r.updated_at)
      }));
      this.state.audit_logs = audRes.rows.map(r => ({
        ...r,
        created_at: toIso(r.created_at)
      }));

      persistLocalPaymentsDb(this.state);
      console.log(`[PaymentRepo] Synced from PostgreSQL: ${this.state.configs.length} payment config(s), ${this.state.transactions.length} tx(s).`);
    } catch (err) {
      console.warn('[PaymentRepo] Could not sync payment state from PostgreSQL:', err.message);
    }
  }

  getConfigSync(shopId, provider = 'razorpay') {
    return this.state.configs.find(c => c.shop_id === shopId && c.provider === provider) || null;
  }

  async getOrInitConfig(shopId, provider = 'razorpay') {
    let existing = this.getConfigSync(shopId, provider);
    if (!existing && isPostgresActive()) {
      try {
        const res = await dbClient.query(
          'SELECT * FROM shop_payment_configs WHERE shop_id = $1 AND provider = $2 LIMIT 1',
          [shopId, provider]
        );
        if (res.rows[0]) {
          existing = res.rows[0];
          this.state.configs.push(existing);
          persistLocalPaymentsDb(this.state);
        }
      } catch (_) {}
    }
    if (existing) return existing;

    const shop = store.getShopById(shopId);
    const created = {
      id: genId('spcfg'),
      shop_id: shopId,
      provider,
      active_mode: 'test',
      test_key_id: null,
      test_key_secret_enc: null,
      test_webhook_secret_enc: null,
      test_connection_status: 'not_configured',
      test_webhook_status: 'not_configured',
      live_key_id: null,
      live_key_secret_enc: null,
      live_webhook_secret_enc: null,
      live_connection_status: 'not_configured',
      live_webhook_status: 'not_configured',
      pay_online_enabled: false,
      pay_at_counter_enabled: shop?.settings?.accept_cash_at_counter !== false,
      connected_account_label: null,
      last_error: null,
      last_tested_at: null,
      last_webhook_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    this.state.configs.push(created);
    persistLocalPaymentsDb(this.state);
    await this._syncConfigPostgres(created);
    return created;
  }

  async _syncConfigPostgres(cfg) {
    if (!isPostgresActive()) return;
    try {
      await dbClient.query(
        `INSERT INTO shop_payment_configs (
          id, shop_id, provider, active_mode,
          test_key_id, test_key_secret_enc, test_webhook_secret_enc, test_connection_status, test_webhook_status,
          live_key_id, live_key_secret_enc, live_webhook_secret_enc, live_connection_status, live_webhook_status,
          pay_online_enabled, pay_at_counter_enabled, connected_account_label, last_error, last_tested_at, last_webhook_at,
          created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        ON CONFLICT (shop_id, provider) DO UPDATE SET
          active_mode = EXCLUDED.active_mode,
          test_key_id = EXCLUDED.test_key_id,
          test_key_secret_enc = EXCLUDED.test_key_secret_enc,
          test_webhook_secret_enc = EXCLUDED.test_webhook_secret_enc,
          test_connection_status = EXCLUDED.test_connection_status,
          test_webhook_status = EXCLUDED.test_webhook_status,
          live_key_id = EXCLUDED.live_key_id,
          live_key_secret_enc = EXCLUDED.live_key_secret_enc,
          live_webhook_secret_enc = EXCLUDED.live_webhook_secret_enc,
          live_connection_status = EXCLUDED.live_connection_status,
          live_webhook_status = EXCLUDED.live_webhook_status,
          pay_online_enabled = EXCLUDED.pay_online_enabled,
          pay_at_counter_enabled = EXCLUDED.pay_at_counter_enabled,
          connected_account_label = EXCLUDED.connected_account_label,
          last_error = EXCLUDED.last_error,
          last_tested_at = EXCLUDED.last_tested_at,
          last_webhook_at = EXCLUDED.last_webhook_at,
          updated_at = EXCLUDED.updated_at`,
        [
          cfg.id, cfg.shop_id, cfg.provider, cfg.active_mode,
          cfg.test_key_id, cfg.test_key_secret_enc, cfg.test_webhook_secret_enc, cfg.test_connection_status, cfg.test_webhook_status,
          cfg.live_key_id, cfg.live_key_secret_enc, cfg.live_webhook_secret_enc, cfg.live_connection_status, cfg.live_webhook_status,
          cfg.pay_online_enabled, cfg.pay_at_counter_enabled, cfg.connected_account_label, cfg.last_error, cfg.last_tested_at, cfg.last_webhook_at,
          cfg.created_at, cfg.updated_at
        ]
      );
    } catch (err) {
      console.warn('[PaymentRepo] Postgres config sync warning:', err.message);
    }
  }

  getDecryptedCredentials(shopId, mode = null, provider = 'razorpay') {
    const cfg = this.getConfigSync(shopId, provider);
    if (!cfg) return null;
    const targetMode = mode || cfg.active_mode || 'test';
    const keyId = targetMode === 'live' ? cfg.live_key_id : cfg.test_key_id;
    const keySecretEnc = targetMode === 'live' ? cfg.live_key_secret_enc : cfg.test_key_secret_enc;
    const webhookSecretEnc = targetMode === 'live' ? cfg.live_webhook_secret_enc : cfg.test_webhook_secret_enc;
    return {
      mode: targetMode,
      keyId: keyId || null,
      keySecret: decryptPaymentSecret(keySecretEnc),
      webhookSecret: decryptPaymentSecret(webhookSecretEnc),
      connectionStatus: targetMode === 'live' ? cfg.live_connection_status : cfg.test_connection_status
    };
  }

  async saveConfig(shopId, {
    active_mode,
    mode,
    key_id,
    key_secret,
    webhook_secret,
    pay_online_enabled,
    pay_at_counter_enabled,
    connection_status,
    webhook_status,
    connected_account_label,
    last_error,
    last_tested_at
  } = {}) {
    const cfg = await this.getOrInitConfig(shopId, 'razorpay');
    const targetMode = (mode || active_mode || cfg.active_mode || 'test') === 'live' ? 'live' : 'test';
    if (active_mode === 'test' || active_mode === 'live') {
      cfg.active_mode = active_mode;
    }

    if (targetMode === 'test') {
      const credsChanged = (key_id !== undefined && String(key_id || '').trim() !== (cfg.test_key_id || ''))
        || (key_secret !== undefined && String(key_secret).trim() !== '');
      if (key_id !== undefined) cfg.test_key_id = String(key_id || '').trim() || null;
      if (key_secret !== undefined && String(key_secret).trim() !== '') {
        cfg.test_key_secret_enc = encryptPaymentSecret(String(key_secret).trim());
      }
      if (cfg.test_key_id && cfg.test_key_secret_enc && !cfg.test_webhook_secret_enc) {
        const generatedWebhookSecret = randomBytes(32).toString('base64url');
        cfg.test_webhook_secret_enc = encryptPaymentSecret(generatedWebhookSecret);
        cfg.test_webhook_status = 'configured';
        this._generatedWebhookSecrets.set(`${shopId}:test`, generatedWebhookSecret);
      }
      if (webhook_secret !== undefined && String(webhook_secret).trim() !== '') {
        cfg.test_webhook_secret_enc = encryptPaymentSecret(String(webhook_secret).trim());
        if (!webhook_status) cfg.test_webhook_status = 'configured';
        this._generatedWebhookSecrets.delete(`${shopId}:test`);
      }
      if (connection_status) cfg.test_connection_status = connection_status;
      else if (credsChanged) cfg.test_connection_status = (cfg.test_key_id && cfg.test_key_secret_enc) ? 'not_tested' : 'not_configured';
      if (webhook_status) cfg.test_webhook_status = webhook_status;
    } else {
      const credsChanged = (key_id !== undefined && String(key_id || '').trim() !== (cfg.live_key_id || ''))
        || (key_secret !== undefined && String(key_secret).trim() !== '');
      if (key_id !== undefined) cfg.live_key_id = String(key_id || '').trim() || null;
      if (key_secret !== undefined && String(key_secret).trim() !== '') {
        cfg.live_key_secret_enc = encryptPaymentSecret(String(key_secret).trim());
      }
      if (cfg.live_key_id && cfg.live_key_secret_enc && !cfg.live_webhook_secret_enc) {
        const generatedWebhookSecret = randomBytes(32).toString('base64url');
        cfg.live_webhook_secret_enc = encryptPaymentSecret(generatedWebhookSecret);
        cfg.live_webhook_status = 'configured';
        this._generatedWebhookSecrets.set(`${shopId}:live`, generatedWebhookSecret);
      }
      if (webhook_secret !== undefined && String(webhook_secret).trim() !== '') {
        cfg.live_webhook_secret_enc = encryptPaymentSecret(String(webhook_secret).trim());
        if (!webhook_status) cfg.live_webhook_status = 'configured';
        this._generatedWebhookSecrets.delete(`${shopId}:live`);
      }
      if (connection_status) cfg.live_connection_status = connection_status;
      else if (credsChanged) cfg.live_connection_status = (cfg.live_key_id && cfg.live_key_secret_enc) ? 'not_tested' : 'not_configured';
      if (webhook_status) cfg.live_webhook_status = webhook_status;
    }

    if (typeof pay_at_counter_enabled === 'boolean') {
      cfg.pay_at_counter_enabled = pay_at_counter_enabled;
    }

    const modeConnected = isModeReadyForOnlinePayments(cfg, cfg.active_mode);
    if (typeof pay_online_enabled === 'boolean') {
      cfg.pay_online_enabled = pay_online_enabled && modeConnected;
    } else if (!modeConnected) {
      cfg.pay_online_enabled = false;
    }

    if (connected_account_label !== undefined) cfg.connected_account_label = connected_account_label;
    if (last_error !== undefined) cfg.last_error = last_error;
    if (last_tested_at !== undefined) cfg.last_tested_at = last_tested_at;
    cfg.updated_at = new Date().toISOString();

    persistLocalPaymentsDb(this.state);
    await this._syncConfigPostgres(cfg);
    await this._upsertConnection(shopId, cfg.active_mode, modeConnected ? 'connected' : 'not_configured', key_id || (cfg.active_mode === 'live' ? cfg.live_key_id : cfg.test_key_id));

    // Mirror boolean payment toggles onto shop.settings so existing shop endpoints stay consistent
    const shop = store.getShopById(shopId);
    if (shop) {
      store.updateShop(shopId, {
        settings: {
          ...(shop.settings || {}),
          accept_online_payments: Boolean(cfg.pay_online_enabled && modeConnected),
          accept_cash_at_counter: cfg.pay_at_counter_enabled !== false
        }
      });
    }

    return cfg;
  }

  async _upsertConnection(shopId, mode, status, externalAccountId = null) {
    let conn = this.state.connections.find(c => c.shop_id === shopId && c.provider === 'razorpay' && c.connection_method === 'api_keys');
    const now = new Date().toISOString();
    if (!conn) {
      conn = {
        id: genId('pconn'),
        shop_id: shopId,
        provider: 'razorpay',
        connection_method: 'api_keys',
        mode,
        status,
        external_account_id: externalAccountId,
        metadata: {},
        created_at: now,
        updated_at: now
      };
      this.state.connections.push(conn);
    } else {
      conn.mode = mode;
      conn.status = status;
      if (externalAccountId !== undefined) conn.external_account_id = externalAccountId;
      conn.updated_at = now;
    }
    persistLocalPaymentsDb(this.state);
    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `INSERT INTO payment_provider_connections (id, shop_id, provider, connection_method, mode, status, external_account_id, metadata, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (shop_id, provider, connection_method) DO UPDATE SET
             mode = EXCLUDED.mode, status = EXCLUDED.status, external_account_id = EXCLUDED.external_account_id, updated_at = EXCLUDED.updated_at`,
          [conn.id, conn.shop_id, conn.provider, conn.connection_method, conn.mode, conn.status, conn.external_account_id, JSON.stringify(conn.metadata || {}), conn.created_at, conn.updated_at]
        );
      } catch (_) {}
    }
    return conn;
  }

  async disconnect(shopId, mode = null) {
    const cfg = await this.getOrInitConfig(shopId, 'razorpay');
    const targetMode = mode || cfg.active_mode || 'test';
    if (targetMode === 'live') {
      cfg.live_key_id = null;
      cfg.live_key_secret_enc = null;
      cfg.live_webhook_secret_enc = null;
      cfg.live_connection_status = 'disconnected';
      cfg.live_webhook_status = 'not_configured';
    } else {
      cfg.test_key_id = null;
      cfg.test_key_secret_enc = null;
      cfg.test_webhook_secret_enc = null;
      cfg.test_connection_status = 'disconnected';
      cfg.test_webhook_status = 'not_configured';
    }
    cfg.pay_online_enabled = false;
    cfg.last_error = null;
    cfg.updated_at = new Date().toISOString();
    persistLocalPaymentsDb(this.state);
    await this._syncConfigPostgres(cfg);
    await this._upsertConnection(shopId, targetMode, 'disconnected', null);
    const shop = store.getShopById(shopId);
    if (shop) {
      store.updateShop(shopId, {
        settings: {
          ...(shop.settings || {}),
          accept_online_payments: false
        }
      });
    }
    return cfg;
  }

  async markWebhookVerified(shopId, mode) {
    const cfg = await this.getOrInitConfig(shopId, 'razorpay');
    if (mode === 'live') cfg.live_webhook_status = 'verified';
    else cfg.test_webhook_status = 'verified';
    cfg.last_webhook_at = new Date().toISOString();
    cfg.updated_at = new Date().toISOString();
    persistLocalPaymentsDb(this.state);
    await this._syncConfigPostgres(cfg);
    return cfg;
  }

  async recordTransaction(tx) {
    const shop = store.getShopById(tx.shop_id);
    const rate = computeCommissionRate(shop);
    const amountInr = Number(Number(tx.amount_inr || (tx.amount_paise / 100)).toFixed(2));
    const commissionAmt = Number(((amountInr * rate) / 100).toFixed(2));
    const now = new Date().toISOString();

    const record = {
      id: tx.id || genId('ptx'),
      shop_id: tx.shop_id,
      order_id: tx.order_id,
      provider: tx.provider || 'razorpay',
      provider_order_id: tx.provider_order_id || null,
      provider_payment_id: tx.provider_payment_id || null,
      amount_paise: Math.round(Number(tx.amount_paise || Math.round(amountInr * 100))),
      amount_inr: amountInr,
      currency: tx.currency || 'INR',
      status: tx.status || 'created',
      mode: tx.mode || 'test',
      payment_method_detail: tx.payment_method_detail || null,
      signature_verified: Boolean(tx.signature_verified),
      webhook_verified: Boolean(tx.webhook_verified),
      platform_commission_rate: rate,
      platform_commission_amount: commissionAmt,
      shop_net_amount: Number(Math.max(0, amountInr - commissionAmt).toFixed(2)),
      failure_reason: tx.failure_reason || null,
      captured_at: tx.captured_at || null,
      created_at: now,
      updated_at: now
    };
    this.state.transactions.unshift(record);
    persistLocalPaymentsDb(this.state);

    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `INSERT INTO payment_transactions (
            id, shop_id, order_id, provider, provider_order_id, provider_payment_id,
            amount_paise, amount_inr, currency, status, mode, payment_method_detail,
            signature_verified, webhook_verified, platform_commission_rate,
            platform_commission_amount, shop_net_amount, failure_reason, captured_at, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
          ON CONFLICT (id) DO NOTHING`,
          [
            record.id, record.shop_id, record.order_id, record.provider, record.provider_order_id, record.provider_payment_id,
            record.amount_paise, record.amount_inr, record.currency, record.status, record.mode, record.payment_method_detail,
            record.signature_verified, record.webhook_verified, record.platform_commission_rate,
            record.platform_commission_amount, record.shop_net_amount, record.failure_reason, record.captured_at, record.created_at, record.updated_at
          ]
        );
      } catch (err) {
        console.warn('[PaymentRepo] Postgres tx insert warning:', err.message);
      }
    }
    return record;
  }

  findTransactionByProviderOrderId(providerOrderId) {
    return this.state.transactions.find(t => t.provider_order_id === providerOrderId) || null;
  }

  findTransactionByProviderPaymentId(providerPaymentId) {
    return this.state.transactions.find(t => t.provider_payment_id === providerPaymentId) || null;
  }

  findTransactionByOrderId(orderId) {
    return this.state.transactions.find(t => t.order_id === orderId) || null;
  }

  findTransactionById(id) {
    return this.state.transactions.find(t => t.id === id) || null;
  }

  async updateTransaction(id, updates = {}) {
    const idx = this.state.transactions.findIndex(t => t.id === id);
    if (idx === -1) return null;
    const updated = {
      ...this.state.transactions[idx],
      ...updates,
      updated_at: new Date().toISOString()
    };
    this.state.transactions[idx] = updated;
    persistLocalPaymentsDb(this.state);

    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `UPDATE payment_transactions SET
            provider_payment_id = $1, status = $2, payment_method_detail = $3,
            signature_verified = $4, webhook_verified = $5, failure_reason = $6,
            captured_at = $7, updated_at = $8
           WHERE id = $9`,
          [
            updated.provider_payment_id, updated.status, updated.payment_method_detail,
            updated.signature_verified, updated.webhook_verified, updated.failure_reason,
            updated.captured_at, updated.updated_at, updated.id
          ]
        );
      } catch (_) {}
    }
    return updated;
  }

  hasWebhookEvent(provider, eventId) {
    return this.state.webhook_events.find(e => e.provider === provider && e.event_id === eventId) || null;
  }

  async recordWebhookEvent(evt) {
    const existing = this.hasWebhookEvent(evt.provider || 'razorpay', evt.event_id);
    if (existing) return { duplicate: true, event: existing };
    const record = {
      id: genId('whk'),
      shop_id: evt.shop_id || null,
      provider: evt.provider || 'razorpay',
      event_id: evt.event_id,
      event_type: evt.event_type,
      provider_order_id: evt.provider_order_id || null,
      provider_payment_id: evt.provider_payment_id || null,
      mode: evt.mode || null,
      signature_valid: Boolean(evt.signature_valid),
      processed: Boolean(evt.processed),
      processing_result: evt.processing_result || null,
      payload: evt.payload || {},
      received_at: new Date().toISOString(),
      processed_at: evt.processed ? new Date().toISOString() : null
    };
    this.state.webhook_events.unshift(record);
    if (this.state.webhook_events.length > 500) this.state.webhook_events.length = 500;
    persistLocalPaymentsDb(this.state);

    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `INSERT INTO payment_webhook_events (id, shop_id, provider, event_id, event_type, provider_order_id, provider_payment_id, mode, signature_valid, processed, processing_result, payload, received_at, processed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (provider, event_id) DO NOTHING`,
          [record.id, record.shop_id, record.provider, record.event_id, record.event_type, record.provider_order_id, record.provider_payment_id, record.mode, record.signature_valid, record.processed, record.processing_result, JSON.stringify(record.payload), record.received_at, record.processed_at]
        );
      } catch (_) {}
    }
    return { duplicate: false, event: record };
  }

  async recordRefund(refund) {
    const now = new Date().toISOString();
    const record = {
      id: genId('ref'),
      shop_id: refund.shop_id,
      transaction_id: refund.transaction_id || null,
      order_id: refund.order_id,
      provider: refund.provider || 'razorpay',
      provider_refund_id: refund.provider_refund_id || null,
      provider_payment_id: refund.provider_payment_id || null,
      amount_paise: Math.round(Number(refund.amount_paise || 0)),
      amount_inr: Number((Number(refund.amount_paise || 0) / 100).toFixed(2)),
      status: refund.status || 'processed',
      mode: refund.mode || 'test',
      reason: refund.reason || '',
      created_at: now,
      updated_at: now
    };
    this.state.refunds.unshift(record);
    persistLocalPaymentsDb(this.state);
    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `INSERT INTO payment_refunds (
            id, shop_id, transaction_id, order_id, provider, provider_refund_id,
            provider_payment_id, amount_paise, amount_inr, status, mode, reason, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
          ON CONFLICT (id) DO NOTHING`,
          [
            record.id, record.shop_id, record.transaction_id, record.order_id, record.provider,
            record.provider_refund_id, record.provider_payment_id, record.amount_paise, record.amount_inr,
            record.status, record.mode, record.reason, record.created_at, record.updated_at
          ]
        );
      } catch (err) {
        console.warn('[PaymentRepo] Postgres refund insert warning:', err.message);
      }
    }
    return record;
  }

  async writeAuditLog({ shop_id = null, actor_type = 'system', actor_id = null, action, provider = 'razorpay', mode = null, details = {}, ip_address = null }) {
    // Strip any accidental secret fields defensively
    const safeDetails = { ...(details || {}) };
    delete safeDetails.key_secret;
    delete safeDetails.keySecret;
    delete safeDetails.webhook_secret;
    delete safeDetails.webhookSecret;

    const record = {
      id: genId('paud'),
      shop_id,
      actor_type,
      actor_id,
      action,
      provider,
      mode,
      details: safeDetails,
      ip_address,
      created_at: new Date().toISOString()
    };
    this.state.audit_logs.unshift(record);
    if (this.state.audit_logs.length > 500) this.state.audit_logs.length = 500;
    persistLocalPaymentsDb(this.state);
    if (isPostgresActive()) {
      try {
        await dbClient.query(
          `INSERT INTO payment_audit_logs (
            id, shop_id, actor_type, actor_id, action, provider, mode, details, ip_address, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT (id) DO NOTHING`,
          [
            record.id, record.shop_id, record.actor_type, record.actor_id, record.action,
            record.provider, record.mode, JSON.stringify(record.details), record.ip_address, record.created_at
          ]
        );
      } catch (_) {}
    }
    return record;
  }

  getShopTransactions(shopId) {
    return this.state.transactions.filter(t => t.shop_id === shopId);
  }

  getShopRefunds(shopId) {
    return this.state.refunds.filter(r => r.shop_id === shopId);
  }

  getShopAuditLogs(shopId) {
    return this.state.audit_logs.filter(a => a.shop_id === shopId);
  }

  getAllTransactions() {
    return this.state.transactions;
  }

  getAllRefunds() {
    return this.state.refunds;
  }

  getAllAuditLogs() {
    return this.state.audit_logs;
  }

  getAllConfigs() {
    return this.state.configs;
  }
}

export const paymentRepository = new MultiShopPaymentRepository();
