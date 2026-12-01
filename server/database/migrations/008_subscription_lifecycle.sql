ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;

UPDATE shops
SET trial_started_at = COALESCE(trial_started_at, created_at, NOW()),
    trial_ends_at = COALESCE(trial_ends_at, COALESCE(created_at, NOW()) + INTERVAL '72 hours')
WHERE trial_started_at IS NULL OR trial_ends_at IS NULL;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(64) NOT NULL UNIQUE,
  price_monthly NUMERIC(10, 2) NOT NULL CHECK (price_monthly >= 0),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days > 0),
  trial_days INTEGER NOT NULL DEFAULT 3 CHECK (trial_days >= 0),
  max_print_pages BIGINT CHECK (max_print_pages IS NULL OR max_print_pages >= 0),
  max_orders INTEGER CHECK (max_orders IS NULL OR max_orders >= 0),
  max_printers INTEGER CHECK (max_printers IS NULL OR max_printers >= 0),
  max_staff_accounts INTEGER CHECK (max_staff_accounts IS NULL OR max_staff_accounts >= 0),
  storage_allowance_bytes BIGINT CHECK (storage_allowance_bytes IS NULL OR storage_allowance_bytes >= 0),
  allowed_agent_methods JSONB NOT NULL DEFAULT '["agent:register","agent:heartbeat","agent:logs","agent:diagnostics_report","agent:update_status","agent:job_update","agent:query_printers","agent:set_printers","agent:set_default_printer","agent:run_diagnostics","agent:restart","agent:check_updates","agent:apply_update"]'::jsonb,
  features JSONB NOT NULL DEFAULT '{}'::jsonb,
  services_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscription_plans_methods_array CHECK (jsonb_typeof(allowed_agent_methods) = 'array')
);

INSERT INTO subscription_plans (
  id, name, price_monthly, max_orders, max_printers, allowed_agent_methods, features
)
VALUES
  ('sub_1', 'Starter', 99, 300, 10, '["agent:register","agent:heartbeat","agent:logs","agent:diagnostics_report","agent:update_status","agent:job_update","agent:query_printers","agent:set_printers","agent:set_default_printer","agent:run_diagnostics","agent:restart","agent:check_updates","agent:apply_update"]'::jsonb, jsonb_build_object('allowedAgentTypes', '["A","B"]'::jsonb, 'commissionRate', 0.1)),
  ('sub_2', 'Growth', 249, 1500, 25, '["agent:register","agent:heartbeat","agent:logs","agent:diagnostics_report","agent:update_status","agent:job_update","agent:query_printers","agent:set_printers","agent:set_default_printer","agent:run_diagnostics","agent:restart","agent:check_updates","agent:apply_update"]'::jsonb, jsonb_build_object('allowedAgentTypes', '["A","B"]'::jsonb, 'commissionRate', 0.1)),
  ('sub_3', 'Professional', 499, 5000, 100, '["agent:register","agent:heartbeat","agent:logs","agent:diagnostics_report","agent:update_status","agent:job_update","agent:query_printers","agent:set_printers","agent:set_default_printer","agent:run_diagnostics","agent:restart","agent:check_updates","agent:apply_update"]'::jsonb, jsonb_build_object('allowedAgentTypes', '["A","B"]'::jsonb, 'commissionRate', 0)),
  ('sub_4', 'Business', 999, 999999, 999, '["agent:register","agent:heartbeat","agent:logs","agent:diagnostics_report","agent:update_status","agent:job_update","agent:query_printers","agent:set_printers","agent:set_default_printer","agent:run_diagnostics","agent:restart","agent:check_updates","agent:apply_update"]'::jsonb, jsonb_build_object('allowedAgentTypes', '["A","B"]'::jsonb, 'commissionRate', 0))
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS shop_subscriptions (
  id VARCHAR(64) PRIMARY KEY,
  shop_id VARCHAR(64) NOT NULL UNIQUE REFERENCES shops(id) ON DELETE CASCADE,
  plan_id VARCHAR(64) NOT NULL REFERENCES subscription_plans(id),
  status VARCHAR(32) NOT NULL CHECK (status IN ('TRIALING', 'ACTIVE', 'PAYMENT_PENDING', 'EXPIRED', 'SUSPENDED', 'CANCELLED')),
  trial_started_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  current_period_started_at TIMESTAMPTZ,
  current_period_ends_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  updated_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO shop_subscriptions (
  id, shop_id, plan_id, status, trial_started_at, trial_ends_at,
  current_period_started_at, current_period_ends_at, created_at, updated_at
)
SELECT
  'sub_' || gen_random_uuid()::TEXT,
  s.id,
  COALESCE(
    (SELECT p.id FROM subscription_plans p WHERE p.name = s.subscription_plan),
    'sub_1'
  ),
  CASE LOWER(COALESCE(s.subscription_status, 'trial'))
    WHEN 'trial' THEN CASE WHEN s.trial_ends_at <= NOW() THEN 'EXPIRED' ELSE 'TRIALING' END
    WHEN 'trialing' THEN CASE WHEN s.trial_ends_at <= NOW() THEN 'EXPIRED' ELSE 'TRIALING' END
    WHEN 'active' THEN 'ACTIVE'
    WHEN 'payment_pending' THEN 'PAYMENT_PENDING'
    WHEN 'suspended' THEN 'SUSPENDED'
    WHEN 'cancelled' THEN 'CANCELLED'
    ELSE 'EXPIRED'
  END,
  s.trial_started_at,
  s.trial_ends_at,
  CASE WHEN LOWER(COALESCE(s.subscription_status, '')) = 'active' THEN s.created_at END,
  CASE
    WHEN LOWER(COALESCE(s.subscription_status, '')) = 'active' THEN COALESCE(
      (SELECT old.current_period_ends_at FROM subscriptions old WHERE old.shop_id = s.id LIMIT 1),
      s.created_at + INTERVAL '30 days'
    )
  END,
  s.created_at,
  s.updated_at
FROM shops s
ON CONFLICT (shop_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_shop_subscriptions_status_end
  ON shop_subscriptions(status, current_period_ends_at);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id VARCHAR(64) PRIMARY KEY,
  shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  subscription_id VARCHAR(64) NOT NULL REFERENCES shop_subscriptions(id) ON DELETE RESTRICT,
  plan_id VARCHAR(64) NOT NULL REFERENCES subscription_plans(id),
  provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  provider_order_id VARCHAR(128) NOT NULL UNIQUE,
  provider_payment_id VARCHAR(128) UNIQUE,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status VARCHAR(32) NOT NULL CHECK (status IN ('created', 'pending', 'captured', 'failed', 'refunded')),
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  webhook_verified BOOLEAN NOT NULL DEFAULT FALSE,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_shop_created
  ON subscription_payments(shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS subscription_usage (
  id VARCHAR(64) PRIMARY KEY,
  shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  quota_type VARCHAR(32) NOT NULL CHECK (quota_type IN ('orders', 'print_pages', 'printers', 'storage_bytes')),
  scope_key VARCHAR(64) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  reference_id VARCHAR(128),
  quantity BIGINT NOT NULL CHECK (quantity > 0),
  status VARCHAR(16) NOT NULL CHECK (status IN ('reserved', 'completed', 'failed', 'released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_subscription_usage_idempotency UNIQUE (shop_id, quota_type, scope_key, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_subscription_usage_shop_scope_status
  ON subscription_usage(shop_id, quota_type, scope_key, status);
CREATE INDEX IF NOT EXISTS idx_subscription_usage_reference
  ON subscription_usage(shop_id, reference_id);

CREATE OR REPLACE FUNCTION reserve_subscription_quota(
  p_shop_id VARCHAR,
  p_quota_type VARCHAR,
  p_scope_key VARCHAR,
  p_quantity BIGINT,
  p_idempotency_key VARCHAR,
  p_reservation_id VARCHAR,
  p_limit BIGINT,
  p_eligible BOOLEAN,
  p_status VARCHAR,
  p_now TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing subscription_usage%ROWTYPE;
  v_used BIGINT;
  v_id VARCHAR(64);
BEGIN
  IF p_quantity <= 0 THEN
    RAISE EXCEPTION 'quota quantity must be positive';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_shop_id || ':' || p_quota_type || ':' || p_scope_key));

  SELECT * INTO v_existing
  FROM subscription_usage
  WHERE shop_id = p_shop_id
    AND quota_type = p_quota_type
    AND scope_key = p_scope_key
    AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.quantity <> p_quantity THEN
      RETURN jsonb_build_object('allowed', FALSE, 'reason', 'idempotency_conflict');
    END IF;
    IF v_existing.status = 'released' THEN
      RETURN jsonb_build_object('allowed', FALSE, 'reason', 'reservation_released');
    END IF;

    SELECT COALESCE(SUM(quantity), 0) INTO v_used
    FROM subscription_usage
    WHERE shop_id = p_shop_id
      AND quota_type = p_quota_type
      AND scope_key = p_scope_key
      AND status IN ('reserved', 'completed');

    RETURN jsonb_build_object(
      'allowed', TRUE,
      'reservationId', v_existing.reference_id,
      'shopId', v_existing.shop_id,
      'quotaType', v_existing.quota_type,
      'scopeKey', v_existing.scope_key,
      'idempotencyKey', v_existing.idempotency_key,
      'quantity', v_existing.quantity,
      'used', v_used,
      'limit', p_limit,
      'reservationStatus', UPPER(v_existing.status),
      'alreadyReserved', TRUE
    );
  END IF;

  IF NOT p_eligible THEN
    RETURN jsonb_build_object(
      'allowed', FALSE,
      'reason', 'subscription_inactive',
      'status', p_status
    );
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO v_used
  FROM subscription_usage
  WHERE shop_id = p_shop_id
    AND quota_type = p_quota_type
    AND scope_key = p_scope_key
    AND status IN ('reserved', 'completed');

  IF p_limit IS NOT NULL AND v_used + p_quantity > p_limit THEN
    RETURN jsonb_build_object(
      'allowed', FALSE,
      'reason', 'quota_exceeded',
      'used', v_used,
      'limit', p_limit
    );
  END IF;

  v_id := gen_random_uuid()::TEXT;
  INSERT INTO subscription_usage (
    id, shop_id, quota_type, scope_key, idempotency_key,
    reference_id, quantity, status, created_at, updated_at
  )
  VALUES (
    v_id, p_shop_id, p_quota_type, p_scope_key, p_idempotency_key,
    p_reservation_id, p_quantity, 'reserved', p_now, p_now
  );

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'reservationId', p_reservation_id,
    'shopId', p_shop_id,
    'quotaType', p_quota_type,
    'scopeKey', p_scope_key,
    'idempotencyKey', p_idempotency_key,
    'quantity', p_quantity,
    'used', v_used + p_quantity,
    'limit', p_limit,
    'reservationStatus', 'RESERVED'
  );
END;
$$;

CREATE OR REPLACE FUNCTION commit_subscription_quota(
  p_shop_id VARCHAR,
  p_reservation_id VARCHAR,
  p_now TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usage subscription_usage%ROWTYPE;
BEGIN
  SELECT * INTO v_usage
  FROM subscription_usage
  WHERE shop_id = p_shop_id
    AND reference_id = p_reservation_id
    AND status IN ('reserved', 'completed')
  ORDER BY created_at
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('committed', FALSE);
  END IF;
  IF v_usage.status = 'completed' THEN
    RETURN jsonb_build_object('committed', TRUE, 'alreadyCommitted', TRUE);
  END IF;

  UPDATE subscription_usage
  SET status = 'completed', updated_at = p_now
  WHERE id = v_usage.id;
  RETURN jsonb_build_object('committed', TRUE, 'alreadyCommitted', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION release_subscription_quota(
  p_shop_id VARCHAR,
  p_reservation_id VARCHAR,
  p_now TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usage_id VARCHAR(64);
BEGIN
  SELECT id INTO v_usage_id
  FROM subscription_usage
  WHERE shop_id = p_shop_id
    AND reference_id = p_reservation_id
    AND status = 'reserved'
  ORDER BY created_at
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('released', FALSE);
  END IF;

  UPDATE subscription_usage
  SET status = 'released', updated_at = p_now
  WHERE id = v_usage_id;
  RETURN jsonb_build_object('released', TRUE);
END;
$$;

REVOKE ALL ON FUNCTION reserve_subscription_quota(VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, VARCHAR, BIGINT, BOOLEAN, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION commit_subscription_quota(VARCHAR, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION release_subscription_quota(VARCHAR, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION reserve_subscription_quota(VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, VARCHAR, BIGINT, BOOLEAN, VARCHAR, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION commit_subscription_quota(VARCHAR, VARCHAR, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION release_subscription_quota(VARCHAR, VARCHAR, TIMESTAMPTZ) TO service_role;

CREATE TABLE IF NOT EXISTS subscription_events (
  id VARCHAR(64) PRIMARY KEY,
  shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  event_key VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_events_shop_created
  ON subscription_events(shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS subscription_audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  shop_id VARCHAR(64) REFERENCES shops(id) ON DELETE SET NULL,
  actor_type VARCHAR(32) NOT NULL,
  actor_id VARCHAR(128),
  action VARCHAR(64) NOT NULL,
  reason TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_audit_shop_created
  ON subscription_audit_logs(shop_id, created_at DESC);

ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_plans_service_role_all ON subscription_plans;
CREATE POLICY subscription_plans_service_role_all ON subscription_plans
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS subscription_plans_public_select ON subscription_plans;
CREATE POLICY subscription_plans_public_select ON subscription_plans
  FOR SELECT TO anon, authenticated USING (is_active = TRUE);

DROP POLICY IF EXISTS shop_subscriptions_service_role_all ON shop_subscriptions;
CREATE POLICY shop_subscriptions_service_role_all ON shop_subscriptions
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS shop_subscriptions_owner_select ON shop_subscriptions;
CREATE POLICY shop_subscriptions_owner_select ON shop_subscriptions
  FOR SELECT TO authenticated USING (shop_id = current_shop_id());

DROP POLICY IF EXISTS subscription_payments_service_role_all ON subscription_payments;
CREATE POLICY subscription_payments_service_role_all ON subscription_payments
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS subscription_payments_owner_select ON subscription_payments;
CREATE POLICY subscription_payments_owner_select ON subscription_payments
  FOR SELECT TO authenticated USING (shop_id = current_shop_id());

DROP POLICY IF EXISTS subscription_usage_service_role_all ON subscription_usage;
CREATE POLICY subscription_usage_service_role_all ON subscription_usage
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS subscription_usage_owner_select ON subscription_usage;
CREATE POLICY subscription_usage_owner_select ON subscription_usage
  FOR SELECT TO authenticated USING (shop_id = current_shop_id());

DROP POLICY IF EXISTS subscription_events_service_role_all ON subscription_events;
CREATE POLICY subscription_events_service_role_all ON subscription_events
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS subscription_audit_service_role_all ON subscription_audit_logs;
CREATE POLICY subscription_audit_service_role_all ON subscription_audit_logs
  FOR ALL TO service_role USING (true) WITH CHECK (true);
