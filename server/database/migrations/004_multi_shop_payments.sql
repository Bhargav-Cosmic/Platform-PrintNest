-- ==============================================================================
-- PrintNest Cloud SaaS — Multi-Shop Payment System Schema Migration
-- Migration: 004_multi_shop_payments.sql
-- Description: Multi-tenant Razorpay configs, payment transactions, webhooks,
--              refunds, provider connections, audit logs, and RLS isolation.
-- ==============================================================================

-- 1. SHOP PAYMENT CONFIGS (Encrypted per-shop, separate Test & Live keys)
CREATE TABLE IF NOT EXISTS shop_payment_configs (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
    active_mode VARCHAR(16) NOT NULL DEFAULT 'test',
    test_key_id VARCHAR(128),
    test_key_secret_enc TEXT,
    test_webhook_secret_enc TEXT,
    test_connection_status VARCHAR(32) NOT NULL DEFAULT 'not_configured',
    test_webhook_status VARCHAR(32) NOT NULL DEFAULT 'not_configured',
    live_key_id VARCHAR(128),
    live_key_secret_enc TEXT,
    live_webhook_secret_enc TEXT,
    live_connection_status VARCHAR(32) NOT NULL DEFAULT 'not_configured',
    live_webhook_status VARCHAR(32) NOT NULL DEFAULT 'not_configured',
    pay_online_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    pay_at_counter_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    connected_account_label VARCHAR(255),
    last_error TEXT,
    last_tested_at TIMESTAMPTZ,
    last_webhook_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shop_payment_provider UNIQUE (shop_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_shop_payment_configs_shop_id ON shop_payment_configs(shop_id);

-- 2. PAYMENT PROVIDER CONNECTIONS (Method A Partner OAuth vs Method B Direct API Keys)
CREATE TABLE IF NOT EXISTS payment_provider_connections (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
    connection_method VARCHAR(32) NOT NULL DEFAULT 'api_keys',
    mode VARCHAR(16) NOT NULL DEFAULT 'test',
    status VARCHAR(48) NOT NULL DEFAULT 'not_configured',
    external_account_id VARCHAR(128),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_provider_conn_shop_method UNIQUE (shop_id, provider, connection_method)
);

CREATE INDEX IF NOT EXISTS idx_payment_provider_conn_shop_id ON payment_provider_connections(shop_id);

-- 3. PAYMENT TRANSACTIONS (Authoritative order payments & accrued commission ledger)
CREATE TABLE IF NOT EXISTS payment_transactions (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
    provider_order_id VARCHAR(128),
    provider_payment_id VARCHAR(128),
    amount_paise BIGINT NOT NULL,
    amount_inr NUMERIC(12, 2) NOT NULL,
    currency VARCHAR(16) NOT NULL DEFAULT 'INR',
    status VARCHAR(32) NOT NULL DEFAULT 'created',
    mode VARCHAR(16) NOT NULL DEFAULT 'test',
    payment_method_detail VARCHAR(64),
    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
    platform_commission_rate NUMERIC(5, 3) NOT NULL DEFAULT 0.000,
    platform_commission_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    shop_net_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    failure_reason TEXT,
    captured_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_provider_order ON payment_transactions(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_tx_provider_payment ON payment_transactions(provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_tx_shop_created ON payment_transactions(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_tx_order_id ON payment_transactions(order_id);

-- 4. PAYMENT WEBHOOK EVENTS (Idempotency & HMAC verification trail)
CREATE TABLE IF NOT EXISTS payment_webhook_events (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) REFERENCES shops(id) ON DELETE SET NULL,
    provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
    event_id VARCHAR(191) NOT NULL,
    event_type VARCHAR(128) NOT NULL,
    provider_order_id VARCHAR(128),
    provider_payment_id VARCHAR(128),
    mode VARCHAR(16),
    signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
    processed BOOLEAN NOT NULL DEFAULT FALSE,
    processing_result VARCHAR(128),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ,
    CONSTRAINT uq_webhook_provider_event UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_shop_id ON payment_webhook_events(shop_id, received_at DESC);

-- 5. PAYMENT REFUNDS
CREATE TABLE IF NOT EXISTS payment_refunds (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    transaction_id VARCHAR(64) REFERENCES payment_transactions(id) ON DELETE SET NULL,
    order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
    provider_refund_id VARCHAR(128),
    provider_payment_id VARCHAR(128),
    amount_paise BIGINT NOT NULL,
    amount_inr NUMERIC(12, 2) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'created',
    mode VARCHAR(16) NOT NULL DEFAULT 'test',
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_refund_provider_id ON payment_refunds(provider, provider_refund_id) WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payment_refunds_shop_id ON payment_refunds(shop_id, created_at DESC);

-- 6. PAYMENT AUDIT LOGS (Never stores API secrets or webhook secrets)
CREATE TABLE IF NOT EXISTS payment_audit_logs (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) REFERENCES shops(id) ON DELETE SET NULL,
    actor_type VARCHAR(32) NOT NULL,
    actor_id VARCHAR(64),
    action VARCHAR(128) NOT NULL,
    provider VARCHAR(32) DEFAULT 'razorpay',
    mode VARCHAR(16),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_audit_shop_id ON payment_audit_logs(shop_id, created_at DESC);

-- 7. ROW-LEVEL SECURITY (Tenant Isolation)
ALTER TABLE shop_payment_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_provider_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_payment_configs_service ON shop_payment_configs;
CREATE POLICY shop_payment_configs_service ON shop_payment_configs FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS shop_payment_configs_tenant ON shop_payment_configs;
CREATE POLICY shop_payment_configs_tenant ON shop_payment_configs FOR ALL TO authenticated USING (shop_id = current_shop_id() OR is_service_or_admin()) WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

DROP POLICY IF EXISTS payment_provider_conn_service ON payment_provider_connections;
CREATE POLICY payment_provider_conn_service ON payment_provider_connections FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS payment_provider_conn_tenant ON payment_provider_connections;
CREATE POLICY payment_provider_conn_tenant ON payment_provider_connections FOR ALL TO authenticated USING (shop_id = current_shop_id() OR is_service_or_admin()) WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

DROP POLICY IF EXISTS payment_transactions_service ON payment_transactions;
CREATE POLICY payment_transactions_service ON payment_transactions FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS payment_transactions_tenant ON payment_transactions;
CREATE POLICY payment_transactions_tenant ON payment_transactions FOR ALL TO authenticated USING (shop_id = current_shop_id() OR is_service_or_admin()) WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

DROP POLICY IF EXISTS payment_webhook_events_service ON payment_webhook_events;
CREATE POLICY payment_webhook_events_service ON payment_webhook_events FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS payment_refunds_service ON payment_refunds;
CREATE POLICY payment_refunds_service ON payment_refunds FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS payment_refunds_tenant ON payment_refunds;
CREATE POLICY payment_refunds_tenant ON payment_refunds FOR ALL TO authenticated USING (shop_id = current_shop_id() OR is_service_or_admin()) WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

DROP POLICY IF EXISTS payment_audit_logs_service ON payment_audit_logs;
CREATE POLICY payment_audit_logs_service ON payment_audit_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS payment_audit_logs_tenant ON payment_audit_logs;
CREATE POLICY payment_audit_logs_tenant ON payment_audit_logs FOR ALL TO authenticated USING (shop_id = current_shop_id() OR is_service_or_admin()) WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());
