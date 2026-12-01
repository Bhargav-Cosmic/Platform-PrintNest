-- Product image galleries and legacy product metadata used by the shop catalogue.
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS sku VARCHAR(64);

UPDATE products
SET images = CASE
  WHEN image_url IS NOT NULL AND image_url <> '' THEN jsonb_build_array(image_url)
  ELSE '[]'::jsonb
END
WHERE (images IS NULL OR images = '[]'::jsonb)
  AND image_url IS NOT NULL
  AND image_url <> '';
