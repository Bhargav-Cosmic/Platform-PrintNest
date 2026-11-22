-- ==============================================================================
-- PrintNest Cloud SaaS — Supabase PostgreSQL RLS Policies Migration
-- Migration: 002_row_level_security.sql
-- Description: Multi-tenant data isolation, Row-Level Security (RLS) on all
--              exposed tables, and role-based access policies.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- ------------------------------------------------------------------------------
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE printers ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_pairings ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploaded_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- HELPER FUNCTIONS FOR RLS EVALUATION
-- ------------------------------------------------------------------------------
-- Function to retrieve authenticated shop_id from JWT claims or headers
CREATE OR REPLACE FUNCTION current_shop_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'shop_id', ''),
    NULLIF(current_setting('request.jwt.claim.shop_id', true), '')
  );
$$;

-- Function to check if caller is the backend service role or platform super admin
CREATE OR REPLACE FUNCTION is_service_or_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT (
    COALESCE(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role'
    OR COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR auth.role() = 'service_role'
  );
$$;

-- Function to check current customer phone or id
CREATE OR REPLACE FUNCTION current_customer_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    auth.uid()::text,
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'customer_id', '')
  );
$$;

-- ------------------------------------------------------------------------------
-- 2. SHOPS POLICIES
-- ------------------------------------------------------------------------------
-- Service role has unrestricted access
DROP POLICY IF EXISTS shops_service_role_all ON shops;
CREATE POLICY shops_service_role_all ON shops
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Public can view active shops (for storefront & checkout)
DROP POLICY IF EXISTS shops_public_select ON shops;
CREATE POLICY shops_public_select ON shops
  FOR SELECT
  TO anon, authenticated
  USING (status = 'active');

-- Shop admin can only view and update their own shop record
DROP POLICY IF EXISTS shops_admin_select ON shops;
CREATE POLICY shops_admin_select ON shops
  FOR SELECT
  TO authenticated
  USING (id = current_shop_id() OR is_service_or_admin());

DROP POLICY IF EXISTS shops_admin_update ON shops;
CREATE POLICY shops_admin_update ON shops
  FOR UPDATE
  TO authenticated
  USING (id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 3. SHOP ADMINS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS shop_admins_service_role_all ON shop_admins;
CREATE POLICY shop_admins_service_role_all ON shop_admins
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Shop admin can only view and update admins in their own shop
DROP POLICY IF EXISTS shop_admins_tenant_isolation ON shop_admins;
CREATE POLICY shop_admins_tenant_isolation ON shop_admins
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 4. CUSTOMERS & SESSIONS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS customers_service_role_all ON customers;
CREATE POLICY customers_service_role_all ON customers
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS customers_self_read ON customers;
CREATE POLICY customers_self_read ON customers
  FOR SELECT
  TO authenticated
  USING (id = current_customer_id() OR is_service_or_admin());

DROP POLICY IF EXISTS customers_self_update ON customers;
CREATE POLICY customers_self_update ON customers
  FOR UPDATE
  TO authenticated
  USING (id = current_customer_id() OR is_service_or_admin())
  WITH CHECK (id = current_customer_id() OR is_service_or_admin());

-- Customer Sessions
DROP POLICY IF EXISTS customer_sessions_service_role_all ON customer_sessions;
CREATE POLICY customer_sessions_service_role_all ON customer_sessions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS customer_sessions_self ON customer_sessions;
CREATE POLICY customer_sessions_self ON customer_sessions
  FOR ALL
  TO authenticated
  USING (customer_id = current_customer_id() OR is_service_or_admin())
  WITH CHECK (customer_id = current_customer_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 5. ORDERS & ORDER ITEMS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_service_role_all ON orders;
CREATE POLICY orders_service_role_all ON orders
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Anonymous / authenticated customers can insert new orders for active shops
DROP POLICY IF EXISTS orders_customer_insert ON orders;
CREATE POLICY orders_customer_insert ON orders
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM shops WHERE shops.id = orders.shop_id AND shops.status = 'active')
    OR is_service_or_admin()
  );

-- Shop admin can only view and manage orders belonging to their shop
DROP POLICY IF EXISTS orders_shop_isolation_select ON orders;
CREATE POLICY orders_shop_isolation_select ON orders
  FOR SELECT
  TO authenticated
  USING (shop_id = current_shop_id() OR customer_id = current_customer_id() OR is_service_or_admin());

DROP POLICY IF EXISTS orders_shop_isolation_update ON orders;
CREATE POLICY orders_shop_isolation_update ON orders
  FOR UPDATE
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- Order Items
DROP POLICY IF EXISTS order_items_service_role_all ON order_items;
CREATE POLICY order_items_service_role_all ON order_items
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS order_items_shop_isolation ON order_items;
CREATE POLICY order_items_shop_isolation ON order_items
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 6. PRODUCTS (Stationery Catalog) POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS products_service_role_all ON products;
CREATE POLICY products_service_role_all ON products
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Public can view active products
DROP POLICY IF EXISTS products_public_select ON products;
CREATE POLICY products_public_select ON products
  FOR SELECT
  TO anon, authenticated
  USING (is_available = TRUE AND status = 'active');

-- Shop admin manages their shop's products only
DROP POLICY IF EXISTS products_shop_admin_all ON products;
CREATE POLICY products_shop_admin_all ON products
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 7. PRINTERS & AGENT PAIRINGS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS printers_service_role_all ON printers;
CREATE POLICY printers_service_role_all ON printers
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS printers_shop_admin_all ON printers;
CREATE POLICY printers_shop_admin_all ON printers
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- Agent Pairings
DROP POLICY IF EXISTS agent_pairings_service_role_all ON agent_pairings;
CREATE POLICY agent_pairings_service_role_all ON agent_pairings
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS agent_pairings_shop_admin_all ON agent_pairings;
CREATE POLICY agent_pairings_shop_admin_all ON agent_pairings
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 8. UPLOADED FILES POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS uploaded_files_service_role_all ON uploaded_files;
CREATE POLICY uploaded_files_service_role_all ON uploaded_files
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Shop admin can only see metadata for files belonging to their shop
DROP POLICY IF EXISTS uploaded_files_shop_isolation ON uploaded_files;
CREATE POLICY uploaded_files_shop_isolation ON uploaded_files
  FOR SELECT
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 9. SUBSCRIPTIONS & COMMISSIONS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS subscriptions_service_role_all ON subscriptions;
CREATE POLICY subscriptions_service_role_all ON subscriptions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS subscriptions_shop_admin_select ON subscriptions;
CREATE POLICY subscriptions_shop_admin_select ON subscriptions
  FOR SELECT
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin());

-- ------------------------------------------------------------------------------
-- 10. AUDIT LOGS & PLATFORM SETTINGS POLICIES
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_service_role_all ON audit_logs;
CREATE POLICY audit_logs_service_role_all ON audit_logs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS audit_logs_shop_admin_select ON audit_logs;
CREATE POLICY audit_logs_shop_admin_select ON audit_logs
  FOR SELECT
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin());

-- Platform Settings: Read allowed for public branding/options, write restricted to service role
DROP POLICY IF EXISTS platform_settings_public_select ON platform_settings;
CREATE POLICY platform_settings_public_select ON platform_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS platform_settings_service_role_all ON platform_settings;
CREATE POLICY platform_settings_service_role_all ON platform_settings
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
