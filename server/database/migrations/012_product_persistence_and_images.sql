-- ==============================================================================
-- PrintNest Cloud SaaS — Durable Stationery Product & Image Persistence
-- Migration: 012_product_persistence_and_images.sql
-- Description: Stores product image blobs reliably in Supabase PostgreSQL as a
--              durable backing store alongside Supabase Storage (with WebP MIME
--              support), so uploaded product images never disappear across restarts.
-- ==============================================================================

-- 1. Persistent Product Images Table (survives container restarts & redeploys)
CREATE TABLE IF NOT EXISTS public.product_images (
    filename VARCHAR(255) PRIMARY KEY,
    shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    content_type VARCHAR(64) NOT NULL DEFAULT 'image/jpeg',
    size_bytes INT NOT NULL DEFAULT 0,
    image_data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_images_shop_id ON public.product_images(shop_id);

ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_images_service_role_all ON public.product_images;
CREATE POLICY product_images_service_role_all ON public.product_images
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS product_images_shop_admin_all ON public.product_images;
CREATE POLICY product_images_shop_admin_all ON public.product_images
  FOR ALL
  TO authenticated
  USING (shop_id = current_shop_id() OR is_service_or_admin())
  WITH CHECK (shop_id = current_shop_id() OR is_service_or_admin());

-- 2. Allow image/webp alongside image/jpeg and image/png in Supabase Storage bucket
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    UPDATE storage.buckets
    SET allowed_mime_types = ARRAY[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'image/jpeg',
      'image/png',
      'image/webp'
    ]
    WHERE id = 'printnest-print-files'
      AND NOT ('image/webp' = ANY(COALESCE(allowed_mime_types, ARRAY[]::text[])));
  END IF;
END $$;
