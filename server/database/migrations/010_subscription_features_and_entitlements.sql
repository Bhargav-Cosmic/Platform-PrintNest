-- Forward-only migration: configurable subscription plans, feature catalog,
-- plan-feature entitlement matrix, and yearly/custom billing period support.
-- Preserves all existing subscription_plans, shop_subscriptions, and usage data.

ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS price_yearly NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price_yearly >= 0),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS plan_type VARCHAR(24) NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS visibility VARCHAR(24) NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS max_agents INTEGER CHECK (max_agents IS NULL OR max_agents >= 0),
  ADD COLUMN IF NOT EXISTS popular BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE subscription_plans
SET price_yearly = ROUND(price_monthly * 10, 2),
    max_agents = COALESCE(max_agents, 2)
WHERE price_yearly = 0 AND price_monthly > 0;

ALTER TABLE shop_subscriptions
  ADD COLUMN IF NOT EXISTS billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS subscription_features (
  id VARCHAR(64) PRIMARY KEY,
  feature_key VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  usage_limit_key VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_features (
  id VARCHAR(64) PRIMARY KEY,
  plan_id VARCHAR(64) NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
  feature_id VARCHAR(64) NOT NULL REFERENCES subscription_features(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT plan_features_unique UNIQUE (plan_id, feature_id)
);

CREATE INDEX IF NOT EXISTS idx_plan_features_plan_id ON plan_features (plan_id);
CREATE INDEX IF NOT EXISTS idx_plan_features_feature_id ON plan_features (feature_id);
CREATE INDEX IF NOT EXISTS idx_subscription_plans_visibility ON subscription_plans (is_active, visibility);

INSERT INTO subscription_plans (
  id, name, description, price_monthly, price_yearly, currency, plan_type, visibility,
  max_orders, max_printers, max_agents, features
)
VALUES (
  'sub_free',
  'Free',
  'Basic walk-in & counter order management for small shops getting started.',
  0,
  0,
  'INR',
  'free',
  'public',
  50,
  1,
  1,
  jsonb_build_object('allowedAgentTypes', '["A"]'::jsonb, 'commissionRate', 0.1)
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO subscription_features (id, feature_key, display_name, description, default_enabled, usage_limit_key)
VALUES
  ('feat_order_mgmt', 'order_management', 'Customer Order Management', 'Receive, queue, and track customer print orders.', TRUE, 'max_orders'),
  ('feat_online_pay', 'online_payments', 'Online Payments', 'Accept Razorpay online payments from customers.', TRUE, NULL),
  ('feat_cash_counter', 'cash_at_counter', 'Cash at Counter', 'Accept pay-at-counter orders and collect cash in Admin.', TRUE, NULL),
  ('feat_print_agent', 'print_agent', 'Print Agent Access', 'Connect Windows Print Agent for automated printing.', TRUE, 'max_agents'),
  ('feat_multi_printer', 'multiple_printers', 'Multiple Printers', 'Activate multiple printers and Xerox machines simultaneously.', FALSE, 'max_printers'),
  ('feat_printer_mgmt', 'printer_management', 'Printer Management', 'Configure printer roles, trays, and test prints.', TRUE, NULL),
  ('feat_auto_printing', 'auto_printing', 'Automatic Printing', 'Dispatch paid orders automatically to connected agents.', TRUE, NULL),
  ('feat_whatsapp', 'whatsapp_integration', 'WhatsApp Integration', 'Configure shop WhatsApp support & order updates.', FALSE, NULL),
  ('feat_shop_products', 'shop_products', 'Shop Products & Stationery', 'Sell stationery and binding products alongside prints.', FALSE, NULL),
  ('feat_sales_analytics', 'sales_analytics', 'Sales Analytics', 'View revenue, order volume, and conversion metrics.', FALSE, NULL),
  ('feat_adv_reports', 'advanced_reports', 'Advanced Reports', 'Daily closing reconciliation and exportable reports.', FALSE, NULL),
  ('feat_order_history', 'order_history', 'Order History', 'Full searchable archive of past shop orders.', TRUE, NULL),
  ('feat_branding', 'custom_branding', 'Custom Branding', 'Custom shop logo, tagline, and QR counter flyer.', FALSE, NULL),
  ('feat_storage', 'storage_limits', 'Storage Allowance', 'Document storage quota for active print files.', TRUE, 'storage_allowance_bytes'),
  ('feat_team', 'team_members', 'Team Members', 'Additional staff accounts for shop operations.', FALSE, 'max_staff_accounts'),
  ('feat_adv_print', 'advanced_print_settings', 'Advanced Print Settings', 'N-up layouts, duplex, custom page ranges, and tray routing.', TRUE, NULL)
ON CONFLICT (feature_key) DO NOTHING;
