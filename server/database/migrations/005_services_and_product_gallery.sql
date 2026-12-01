-- ==============================================================================
-- PrintNest Cloud SaaS — Service Requests & Product Multi-Image Gallery
-- Migration: 005_services_and_product_gallery.sql
-- Description: Adds multi-image gallery, original_price, and sku columns to
--              products, and creates shop-isolated service_requests table.
-- ==============================================================================

-- 1. PRODUCT MULTI-IMAGE & PRICING METADATA COLUMNS
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS sku VARCHAR(64);

-- Backfill existing single image_url into images JSONB array when empty
UPDATE products
SET images = CASE
  WHEN image_url IS NOT NULL AND image_url <> '' THEN jsonb_build_array(image_url)
  ELSE '[]'::jsonb
END
WHERE (images IS NULL OR images = '[]'::jsonb)
  AND image_url IS NOT NULL
  AND image_url <> '';

-- 2. SERVICE REQUESTS (Customer Assisted Document & Card Service Requests)
CREATE TABLE IF NOT EXISTS service_requests (
    id VARCHAR(64) PRIMARY KEY,
    request_number VARCHAR(64) NOT NULL,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    customer_id VARCHAR(64) REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(64) NOT NULL,
    customer_email VARCHAR(255),
    service_id VARCHAR(128) NOT NULL,
    service_name VARCHAR(255) NOT NULL,
    service_category VARCHAR(128) NOT NULL,
    template_key VARCHAR(64) NOT NULL DEFAULT 'general_service',
    price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    turnaround VARCHAR(128),
    payment_method VARCHAR(32) NOT NULL DEFAULT 'counter',
    payment_status VARCHAR(32) NOT NULL DEFAULT 'pay_at_counter',
    status VARCHAR(32) NOT NULL DEFAULT 'received',
    form_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    documents JSONB NOT NULL DEFAULT '[]'::jsonb,
    customer_note TEXT,
    internal_notes TEXT,
    customer_update TEXT,
    rejection_reason TEXT,
    status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    tracking_token VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_requests_shop_status ON service_requests(shop_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_requests_customer_id ON service_requests(customer_id);
CREATE INDEX IF NOT EXISTS idx_service_requests_customer_phone ON service_requests(customer_phone);
CREATE INDEX IF NOT EXISTS idx_service_requests_number ON service_requests(request_number);

-- 3. ROW-LEVEL SECURITY (Tenant Isolation)
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_requests_service ON service_requests;
CREATE POLICY service_requests_service ON service_requests FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_requests_tenant ON service_requests;
CREATE POLICY service_requests_tenant ON service_requests FOR ALL TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());
