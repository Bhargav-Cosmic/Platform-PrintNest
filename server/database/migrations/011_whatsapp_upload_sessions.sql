-- Forward-only migration: Centralized multi-shop WhatsApp upload sessions & files,
-- plus updated Growth / Professional plan pricing to cover WhatsApp upload infrastructure.

CREATE TABLE IF NOT EXISTS whatsapp_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token VARCHAR(64) NOT NULL UNIQUE,
  customer_phone VARCHAR(32) NOT NULL,
  shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  shop_slug VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_sessions_phone_status
  ON whatsapp_sessions (customer_phone, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_sessions_token
  ON whatsapp_sessions (session_token);

CREATE TABLE IF NOT EXISTS whatsapp_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token VARCHAR(64) NOT NULL REFERENCES whatsapp_sessions(session_token) ON DELETE CASCADE,
  shop_id VARCHAR(64) NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  wa_message_id VARCHAR(128) UNIQUE,
  stored_name VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(128) NOT NULL DEFAULT 'application/pdf',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  pages INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_uploads_session
  ON whatsapp_uploads (session_token, created_at ASC);

-- Update Growth & Professional pricing to reflect centralized WhatsApp Upload support
UPDATE subscription_plans
SET price_monthly = 349,
    updated_at = NOW()
WHERE name = 'Growth' AND price_monthly < 349;

UPDATE subscription_plans
SET price_monthly = 599,
    updated_at = NOW()
WHERE name = 'Professional' AND price_monthly < 599;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'subscription_plans' AND column_name = 'price_yearly'
  ) THEN
    UPDATE subscription_plans SET price_yearly = 3490, updated_at = NOW() WHERE name = 'Growth' AND price_yearly < 3490;
    UPDATE subscription_plans SET price_yearly = 5990, updated_at = NOW() WHERE name = 'Professional' AND price_yearly < 5990;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_name = 'subscription_features'
  ) THEN
    UPDATE subscription_features
    SET display_name = 'WhatsApp Document Upload',
        description = 'Centralized WhatsApp document upload with instant redirect back to your shop.'
    WHERE feature_key = 'whatsapp_integration';
  END IF;
END $$;
