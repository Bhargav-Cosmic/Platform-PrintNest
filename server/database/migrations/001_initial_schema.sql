-- ==============================================================================
-- PrintNest Cloud SaaS — Supabase PostgreSQL Schema Migration
-- Migration: 001_initial_schema.sql
-- Description: Core tables, foreign keys, constraints, and indexes.
-- ==============================================================================

-- Enable UUID extension if needed
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. SHOPS (Multi-tenant Print Shop Registry)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shops (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(128) UNIQUE NOT NULL,
    owner_name VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    phone VARCHAR(64),
    address TEXT,
    city VARCHAR(128),
    state VARCHAR(128),
    pincode VARCHAR(32),
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    pricing_version INT NOT NULL DEFAULT 1,
    subscription_plan VARCHAR(64) NOT NULL DEFAULT 'Growth',
    subscription_status VARCHAR(32) NOT NULL DEFAULT 'trial',
    trial_days_left INT NOT NULL DEFAULT 30,
    agent_token VARCHAR(255) UNIQUE,
    agent_status JSONB NOT NULL DEFAULT '{}'::jsonb,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing JSONB NOT NULL DEFAULT '{}'::jsonb,
    services JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shops_slug ON shops(slug);
CREATE INDEX IF NOT EXISTS idx_shops_agent_token ON shops(agent_token);
CREATE INDEX IF NOT EXISTS idx_shops_status ON shops(status);

-- ------------------------------------------------------------------------------
-- 2. SHOP ADMINS / ACCOUNTS (Shop Owner & Staff Credentials)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shop_admins (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    username VARCHAR(128) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(64) NOT NULL DEFAULT 'admin',
    permissions JSONB NOT NULL DEFAULT '["all"]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shop_admin_username UNIQUE (shop_id, username)
);

CREATE INDEX IF NOT EXISTS idx_shop_admins_shop_id ON shop_admins(shop_id);

-- ------------------------------------------------------------------------------
-- 3. CUSTOMERS (Customer Identity Directory)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(64) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE,
    password_hash VARCHAR(255),
    avatar_url TEXT,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);

-- ------------------------------------------------------------------------------
-- 4. CUSTOMER SESSIONS (Short-Lived Customer Tokens)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_sessions (
    id VARCHAR(64) PRIMARY KEY,
    customer_id VARCHAR(64) NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    token VARCHAR(255) UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_sessions_token ON customer_sessions(token);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_expires_at ON customer_sessions(expires_at);

-- ------------------------------------------------------------------------------
-- 5. ORDERS (Print & Stationery Orders)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR(64) PRIMARY KEY,
    order_number VARCHAR(64),
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    customer_id VARCHAR(64) REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(64),
    customer_email VARCHAR(255),
    type VARCHAR(32) NOT NULL DEFAULT 'print',
    status VARCHAR(32) NOT NULL DEFAULT 'queued',
    payment JSONB NOT NULL DEFAULT '{}'::jsonb,
    files JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    pickup_code VARCHAR(32),
    notes TEXT,
    file_expired BOOLEAN NOT NULL DEFAULT FALSE,
    print_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing_version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_shop_status ON orders(shop_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);

-- ------------------------------------------------------------------------------
-- 6. ORDER ITEMS (Per-File / Item Breakdown)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_items (
    id VARCHAR(64) PRIMARY KEY,
    order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    stored_name VARCHAR(255) NOT NULL,
    page_count INT NOT NULL DEFAULT 1,
    copies INT NOT NULL DEFAULT 1,
    color_mode VARCHAR(32) NOT NULL DEFAULT 'bw',
    sides VARCHAR(32) NOT NULL DEFAULT 'single',
    paper_size VARCHAR(32) NOT NULL DEFAULT 'A4',
    paper_type VARCHAR(64) NOT NULL DEFAULT 'plain',
    finishing JSONB NOT NULL DEFAULT '[]'::jsonb,
    line_total NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_shop_id ON order_items(shop_id);

-- ------------------------------------------------------------------------------
-- 7. PRODUCTS (Stationery & Xerox Consumables Catalog)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category VARCHAR(128) NOT NULL DEFAULT 'stationery',
    price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    stock INT NOT NULL DEFAULT 0,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(32) NOT NULL DEFAULT 'active',
    image_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_shop_status ON products(shop_id, status);

-- ------------------------------------------------------------------------------
-- 8. PRINTERS (Hardware Inventory Discovered by Windows Agent)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS printers (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    manufacturer VARCHAR(128),
    classification VARCHAR(64) NOT NULL DEFAULT 'physical',
    connection VARCHAR(64) NOT NULL DEFAULT 'usb',
    is_online BOOLEAN NOT NULL DEFAULT FALSE,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    supports_color BOOLEAN NOT NULL DEFAULT FALSE,
    supports_duplex BOOLEAN NOT NULL DEFAULT FALSE,
    status_text VARCHAR(128) NOT NULL DEFAULT 'Ready',
    capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
    supported_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_seen TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_shop_printer_name UNIQUE (shop_id, name)
);

CREATE INDEX IF NOT EXISTS idx_printers_shop_id ON printers(shop_id);

-- ------------------------------------------------------------------------------
-- 9. AGENT PAIRINGS (One-Time 6-Digit Pairing Protocol)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_pairings (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    code VARCHAR(16) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    is_consumed BOOLEAN NOT NULL DEFAULT FALSE,
    agent_token VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_pairings_lookup ON agent_pairings(code, is_consumed, expires_at);
CREATE INDEX IF NOT EXISTS idx_agent_pairings_shop_id ON agent_pairings(shop_id);

-- ------------------------------------------------------------------------------
-- 10. UPLOADED FILES (Document Storage Tracking & Security Grants)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS uploaded_files (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    order_id VARCHAR(64) REFERENCES orders(id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    stored_name VARCHAR(255) UNIQUE NOT NULL,
    storage_key VARCHAR(255) NOT NULL,
    storage_bucket VARCHAR(128) NOT NULL DEFAULT 'printnest-print-files',
    mime_type VARCHAR(128) NOT NULL DEFAULT 'application/pdf',
    file_size BIGINT NOT NULL DEFAULT 0,
    page_count INT NOT NULL DEFAULT 1,
    checksum_sha256 VARCHAR(128),
    is_quarantined BOOLEAN NOT NULL DEFAULT FALSE,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_uploaded_files_stored_name ON uploaded_files(stored_name);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_shop_id ON uploaded_files(shop_id);
CREATE INDEX IF NOT EXISTS idx_uploaded_files_cleanup ON uploaded_files(expires_at, is_deleted);

-- ------------------------------------------------------------------------------
-- 11. SUBSCRIPTIONS & COMMISSIONS (Platform Monetization)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscriptions (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    plan_name VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'trial',
    trial_ends_at TIMESTAMPTZ,
    current_period_ends_at TIMESTAMPTZ,
    commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_shop_id ON subscriptions(shop_id);

-- ------------------------------------------------------------------------------
-- 12. AUDIT LOGS & PLATFORM SETTINGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id VARCHAR(64) PRIMARY KEY,
    shop_id VARCHAR(64) REFERENCES shops(id) ON DELETE SET NULL,
    actor_type VARCHAR(64) NOT NULL,
    actor_id VARCHAR(64),
    action VARCHAR(128) NOT NULL,
    target_type VARCHAR(64),
    target_id VARCHAR(64),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_shop_id ON audit_logs(shop_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS platform_settings (
    key VARCHAR(128) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
