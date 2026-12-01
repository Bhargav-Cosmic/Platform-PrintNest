ALTER TABLE subscription_events
  ALTER COLUMN event_key TYPE VARCHAR(255);

CREATE OR REPLACE FUNCTION activate_subscription_from_payment(
  p_shop_id VARCHAR,
  p_plan_name VARCHAR,
  p_provider VARCHAR,
  p_provider_order_id VARCHAR,
  p_provider_payment_id VARCHAR,
  p_amount_paise BIGINT,
  p_currency VARCHAR,
  p_paid_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment subscription_payments%ROWTYPE;
  v_subscription_id VARCHAR(64);
  v_subscription_status VARCHAR(32);
  v_current_period_ends_at TIMESTAMPTZ;
  v_period_started_at TIMESTAMPTZ;
  v_plan_name VARCHAR(64);
  v_duration_days INTEGER;
BEGIN
  IF p_provider <> 'razorpay' OR p_amount_paise <= 0 OR p_currency <> 'INR' THEN
    RAISE EXCEPTION 'invalid subscription payment input';
  END IF;

  SELECT payment.* INTO v_payment
  FROM subscription_payments payment
  WHERE payment.provider_order_id = p_provider_order_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_payment.shop_id <> p_shop_id
     OR v_payment.provider <> p_provider
     OR v_payment.amount_paise <> p_amount_paise
     OR v_payment.currency <> p_currency THEN
    RAISE EXCEPTION 'subscription payment does not match stored checkout';
  END IF;

  SELECT id, status, current_period_ends_at
    INTO v_subscription_id, v_subscription_status, v_current_period_ends_at
  FROM shop_subscriptions
  WHERE id = v_payment.subscription_id AND shop_id = p_shop_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop subscription does not match stored checkout';
  END IF;

  SELECT name, duration_days INTO v_plan_name, v_duration_days
  FROM subscription_plans
  WHERE id = v_payment.plan_id
  FOR SHARE;
  IF NOT FOUND OR v_plan_name <> p_plan_name THEN
    RAISE EXCEPTION 'subscription plan does not match stored checkout';
  END IF;

  v_period_started_at := CASE
    WHEN v_subscription_status = 'ACTIVE'
      AND v_current_period_ends_at > p_paid_at
    THEN v_current_period_ends_at
    ELSE p_paid_at
  END;

  IF EXISTS (
    SELECT 1
    FROM subscription_payments other_payment
    WHERE other_payment.provider_payment_id = p_provider_payment_id
      AND other_payment.provider_order_id <> p_provider_order_id
  ) THEN
    RAISE EXCEPTION 'provider payment is already associated with another checkout';
  END IF;

  IF v_payment.status = 'captured' THEN
    IF v_payment.provider_payment_id <> p_provider_payment_id THEN
      RAISE EXCEPTION 'checkout was captured by a different payment';
    END IF;
    RETURN jsonb_build_object('alreadyProcessed', TRUE);
  END IF;

  UPDATE subscription_payments
  SET provider_payment_id = p_provider_payment_id,
      status = 'captured',
      signature_verified = TRUE,
      updated_at = p_paid_at
  WHERE id = v_payment.id;

  UPDATE shop_subscriptions
  SET plan_id = v_payment.plan_id,
      status = 'ACTIVE',
      current_period_started_at = v_period_started_at,
      current_period_ends_at = v_period_started_at + make_interval(days => v_duration_days),
      updated_at = p_paid_at
  WHERE id = v_subscription_id;

  UPDATE shops
  SET subscription_plan = p_plan_name,
      subscription_status = 'active',
      trial_days_left = 0,
      updated_at = p_paid_at
  WHERE id = p_shop_id;

  RETURN jsonb_build_object('alreadyProcessed', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION process_subscription_webhook_event(
  p_event_id VARCHAR,
  p_event_type VARCHAR,
  p_payment_status VARCHAR,
  p_shop_id VARCHAR,
  p_plan_name VARCHAR,
  p_provider VARCHAR,
  p_provider_order_id VARCHAR,
  p_provider_payment_id VARCHAR,
  p_amount_paise BIGINT,
  p_currency VARCHAR,
  p_received_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment subscription_payments%ROWTYPE;
  v_subscription_id VARCHAR(64);
  v_subscription_status VARCHAR(32);
  v_current_period_ends_at TIMESTAMPTZ;
  v_period_started_at TIMESTAMPTZ;
  v_plan_name VARCHAR(64);
  v_duration_days INTEGER;
  v_inserted INTEGER;
  v_existing_event subscription_events%ROWTYPE;
BEGIN
  IF p_event_id IS NULL OR LENGTH(p_event_id) = 0
     OR p_provider <> 'razorpay'
     OR p_currency <> 'INR'
     OR p_amount_paise <= 0
     OR NOT (
       (p_event_type = 'payment.captured' AND p_payment_status = 'captured')
       OR (p_event_type = 'payment.failed' AND p_payment_status = 'failed')
     ) THEN
    RAISE EXCEPTION 'invalid subscription webhook event';
  END IF;

  SELECT payment.* INTO v_payment
  FROM subscription_payments payment
  WHERE payment.provider_order_id = p_provider_order_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_payment.shop_id <> p_shop_id
     OR v_payment.provider <> p_provider
     OR v_payment.amount_paise <> p_amount_paise
     OR v_payment.currency <> p_currency THEN
    RAISE EXCEPTION 'subscription webhook does not match stored checkout';
  END IF;

  SELECT id, status, current_period_ends_at
    INTO v_subscription_id, v_subscription_status, v_current_period_ends_at
  FROM shop_subscriptions
  WHERE id = v_payment.subscription_id AND shop_id = p_shop_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop subscription does not match stored checkout';
  END IF;

  SELECT name, duration_days INTO v_plan_name, v_duration_days
  FROM subscription_plans
  WHERE id = v_payment.plan_id
  FOR SHARE;
  IF NOT FOUND OR v_plan_name <> p_plan_name THEN
    RAISE EXCEPTION 'subscription plan does not match stored checkout';
  END IF;

  v_period_started_at := CASE
    WHEN v_subscription_status = 'ACTIVE'
      AND v_current_period_ends_at > p_received_at
    THEN v_current_period_ends_at
    ELSE p_received_at
  END;

  IF EXISTS (
    SELECT 1
    FROM subscription_payments other_payment
    WHERE other_payment.provider_payment_id = p_provider_payment_id
      AND other_payment.provider_order_id <> p_provider_order_id
  ) THEN
    RAISE EXCEPTION 'provider payment is already associated with another checkout';
  END IF;

  IF v_payment.status = 'captured'
     AND v_payment.provider_payment_id IS DISTINCT FROM p_provider_payment_id THEN
    RAISE EXCEPTION 'checkout was captured by a different payment';
  END IF;

  INSERT INTO subscription_events (id, shop_id, event_key, event_type, payload, created_at)
  VALUES (
    gen_random_uuid()::TEXT,
    p_shop_id,
    p_event_id,
    p_event_type,
    jsonb_build_object(
      'provider_order_id', p_provider_order_id,
      'provider_payment_id', p_provider_payment_id,
      'amount_paise', p_amount_paise,
      'currency', p_currency
    ),
    p_received_at
  )
  ON CONFLICT (event_key) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    SELECT * INTO v_existing_event
    FROM subscription_events
    WHERE event_key = p_event_id
    FOR UPDATE;
    IF NOT FOUND
       OR v_existing_event.shop_id <> p_shop_id
       OR v_existing_event.event_type <> p_event_type
       OR v_existing_event.payload->>'provider_order_id' <> p_provider_order_id
       OR v_existing_event.payload->>'provider_payment_id' <> p_provider_payment_id
       OR v_existing_event.payload->>'amount_paise' <> p_amount_paise::TEXT
       OR v_existing_event.payload->>'currency' <> p_currency THEN
      RAISE EXCEPTION 'webhook event ID is associated with different payment details';
    END IF;
    RETURN jsonb_build_object('alreadyProcessed', TRUE);
  END IF;

  IF p_payment_status = 'captured' THEN
    IF v_payment.status = 'captured' THEN
      IF v_payment.provider_payment_id <> p_provider_payment_id THEN
        RAISE EXCEPTION 'checkout was captured by a different payment';
      END IF;
      UPDATE subscription_payments
      SET webhook_verified = TRUE, updated_at = p_received_at
      WHERE id = v_payment.id;
      RETURN jsonb_build_object('alreadyProcessed', TRUE);
    END IF;

    UPDATE subscription_payments
    SET provider_payment_id = p_provider_payment_id,
        status = 'captured',
        webhook_verified = TRUE,
        updated_at = p_received_at
    WHERE id = v_payment.id;

    UPDATE shop_subscriptions
    SET plan_id = v_payment.plan_id,
        status = 'ACTIVE',
        current_period_started_at = v_period_started_at,
        current_period_ends_at = v_period_started_at + make_interval(days => v_duration_days),
        updated_at = p_received_at
    WHERE id = v_subscription_id;

    UPDATE shops
    SET subscription_plan = p_plan_name,
        subscription_status = 'active',
        trial_days_left = 0,
        updated_at = p_received_at
    WHERE id = p_shop_id;
  ELSIF v_payment.status <> 'captured' THEN
    UPDATE subscription_payments
    SET provider_payment_id = p_provider_payment_id,
        status = 'failed',
        webhook_verified = TRUE,
        updated_at = p_received_at
    WHERE id = v_payment.id;
  ELSE
    UPDATE subscription_payments
    SET webhook_verified = TRUE, updated_at = p_received_at
    WHERE id = v_payment.id;
  END IF;

  RETURN jsonb_build_object('alreadyProcessed', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION upsert_subscription_plan(p_plan JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row subscription_plans%ROWTYPE;
  v_id VARCHAR(64);
  v_name VARCHAR(64);
BEGIN
  v_id := NULLIF(p_plan->>'id', '');
  v_name := NULLIF(BTRIM(p_plan->>'name'), '');
  IF v_name IS NULL
     OR (p_plan->>'price_monthly') IS NULL
     OR (p_plan->>'duration_days') IS NULL THEN
    RAISE EXCEPTION 'invalid subscription plan';
  END IF;

  INSERT INTO subscription_plans (
    id, name, price_monthly, duration_days, trial_days, max_print_pages,
    max_orders, max_printers, max_staff_accounts, storage_allowance_bytes,
    allowed_agent_methods, features, services_enabled, is_active, updated_at
  )
  VALUES (
    COALESCE(v_id, 'sub_' || gen_random_uuid()::TEXT),
    v_name,
    (p_plan->>'price_monthly')::NUMERIC(10, 2),
    (p_plan->>'duration_days')::INTEGER,
    COALESCE((p_plan->>'trial_days')::INTEGER, 3),
    NULLIF(p_plan->>'max_print_pages', 'null')::BIGINT,
    NULLIF(p_plan->>'max_orders', 'null')::INTEGER,
    NULLIF(p_plan->>'max_printers', 'null')::INTEGER,
    NULLIF(p_plan->>'max_staff_accounts', 'null')::INTEGER,
    NULLIF(p_plan->>'storage_allowance_bytes', 'null')::BIGINT,
    COALESCE(p_plan->'allowed_agent_methods', '[]'::jsonb),
    COALESCE(p_plan->'features', '{}'::jsonb),
    COALESCE((p_plan->>'services_enabled')::BOOLEAN, TRUE),
    COALESCE((p_plan->>'is_active')::BOOLEAN, TRUE),
    COALESCE((p_plan->>'updated_at')::TIMESTAMPTZ, NOW())
  )
  ON CONFLICT (name) DO UPDATE SET
    price_monthly = EXCLUDED.price_monthly,
    duration_days = EXCLUDED.duration_days,
    trial_days = EXCLUDED.trial_days,
    max_print_pages = EXCLUDED.max_print_pages,
    max_orders = EXCLUDED.max_orders,
    max_printers = EXCLUDED.max_printers,
    max_staff_accounts = EXCLUDED.max_staff_accounts,
    storage_allowance_bytes = EXCLUDED.storage_allowance_bytes,
    allowed_agent_methods = EXCLUDED.allowed_agent_methods,
    features = EXCLUDED.features,
    services_enabled = EXCLUDED.services_enabled,
    is_active = EXCLUDED.is_active,
    updated_at = EXCLUDED.updated_at
  RETURNING * INTO v_row;

  RETURN TO_JSONB(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION set_shop_subscription_plan(
  p_shop_id VARCHAR,
  p_plan_name VARCHAR,
  p_status VARCHAR,
  p_actor_id VARCHAR,
  p_reason TEXT,
  p_updated_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_shop_id VARCHAR(64);
  v_plan subscription_plans%ROWTYPE;
  v_subscription shop_subscriptions%ROWTYPE;
  v_previous_plan_name VARCHAR(64);
  v_previous_status VARCHAR(32);
  v_period_ends_at TIMESTAMPTZ;
BEGIN
  IF p_shop_id IS NULL OR LENGTH(p_shop_id) = 0
     OR p_plan_name IS NULL OR LENGTH(p_plan_name) = 0
     OR p_status IS DISTINCT FROM 'ACTIVE'
     OR p_actor_id IS NULL OR LENGTH(p_actor_id) = 0
     OR p_reason IS NULL OR LENGTH(BTRIM(p_reason)) = 0
     OR p_updated_at IS NULL THEN
    RAISE EXCEPTION 'invalid subscription plan override';
  END IF;

  SELECT id INTO v_shop_id
  FROM shops
  WHERE id = p_shop_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop not found';
  END IF;

  SELECT * INTO v_plan
  FROM subscription_plans
  WHERE name = p_plan_name
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription plan not found';
  END IF;

  SELECT * INTO v_subscription
  FROM shop_subscriptions
  WHERE shop_id = p_shop_id
  FOR UPDATE;
  IF FOUND THEN
    v_previous_status := v_subscription.status;
    SELECT name INTO v_previous_plan_name
    FROM subscription_plans
    WHERE id = v_subscription.plan_id;
  END IF;
  v_period_ends_at := p_updated_at + make_interval(days => v_plan.duration_days);

  IF v_subscription.id IS NULL THEN
    INSERT INTO shop_subscriptions (
      id, shop_id, plan_id, status, current_period_started_at,
      current_period_ends_at, updated_by, created_at, updated_at
    )
    VALUES (
      'sub_' || gen_random_uuid()::TEXT, p_shop_id, v_plan.id, p_status,
      p_updated_at, v_period_ends_at, p_actor_id, p_updated_at, p_updated_at
    )
    RETURNING * INTO v_subscription;
  ELSE
    UPDATE shop_subscriptions
    SET plan_id = v_plan.id,
        status = p_status,
        current_period_started_at = p_updated_at,
        current_period_ends_at = v_period_ends_at,
        updated_by = p_actor_id,
        updated_at = p_updated_at
    WHERE shop_id = p_shop_id
    RETURNING * INTO v_subscription;
  END IF;

  UPDATE shops
  SET subscription_plan = p_plan_name,
      subscription_status = 'active',
      trial_days_left = 0,
      updated_at = p_updated_at
  WHERE id = p_shop_id;

  INSERT INTO subscription_audit_logs (
    id, shop_id, actor_type, actor_id, action, reason, details, created_at
  )
  VALUES (
    gen_random_uuid()::TEXT, p_shop_id, 'platform_admin', p_actor_id,
    'PLAN_OVERRIDE', BTRIM(p_reason),
    jsonb_build_object(
      'previousPlanName', v_previous_plan_name,
      'previousStatus', v_previous_status,
      'planName', p_plan_name,
      'status', p_status
    ),
    p_updated_at
  );

  RETURN jsonb_build_object(
    'shopId', v_subscription.shop_id,
    'planName', p_plan_name,
    'status', v_subscription.status,
    'trialStartedAt', v_subscription.trial_started_at,
    'trialEndsAt', v_subscription.trial_ends_at,
    'periodStartedAt', v_subscription.current_period_started_at,
    'periodEndsAt', v_subscription.current_period_ends_at,
    'createdAt', v_subscription.created_at,
    'updatedAt', v_subscription.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION activate_subscription_from_payment(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION process_subscription_webhook_event(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION upsert_subscription_plan(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION set_shop_subscription_plan(VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION activate_subscription_from_payment(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION process_subscription_webhook_event(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION upsert_subscription_plan(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION set_shop_subscription_plan(VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, TIMESTAMPTZ) TO service_role;
