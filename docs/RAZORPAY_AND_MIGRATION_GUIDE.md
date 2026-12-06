# PrintNest Razorpay & Subscription Migration Guide

## 1. Adding Platform Razorpay Credentials (Later)
When you are ready to enable live or test Razorpay subscription billing on Render or locally, set these environment variables on the backend only (never in `client/`):

```env
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=xxxxxxxxxxxxxxxxxxxx
RAZORPAY_MODE=test
PAYMENT_ENCRYPTION_KEY=<64-hex-chars-or-strong-32-byte-secret>
```

> **Note**: Platform subscription payments (`RAZORPAY_*`) are completely separate from per-shop customer Razorpay credentials, which each shop owner configures and encrypts under `shop_payment_configs`.

---

## 2. Production Database Safety & Migration `010`
Before applying `010_subscription_features_and_entitlements.sql` to production Supabase:

### Step A — Backup (pg_dump)
```bash
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-acl -f backup_before_010.sql
```

### Step B — Dry-Run & Apply (Approved Window Only)
```bash
DATABASE_MIGRATIONS_TARGET=production MIGRATIONS_ALLOW_REMOTE=true MIGRATIONS_ALLOW_PRODUCTION=true MIGRATIONS_DRY_RUN=true node server/database/applyMigrations.js
```

### Step C — Verification SQL
```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('subscription_plans', 'subscription_features', 'plan_features', 'shop_subscriptions', 'subscription_usage', 'subscription_payments', 'subscription_events', 'subscription_audit_logs');

SELECT id, name, plan_type, price_monthly, price_yearly, is_active FROM subscription_plans ORDER BY price_monthly;
SELECT COUNT(*) AS feature_count FROM subscription_features;
```

### Step D — Rollback SQL (If Needed)
```sql
DROP TABLE IF EXISTS plan_features;
DROP TABLE IF EXISTS subscription_features;
ALTER TABLE shop_subscriptions
  DROP COLUMN IF EXISTS billing_cycle,
  DROP COLUMN IF EXISTS cancel_at_period_end;
ALTER TABLE subscription_plans
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS price_yearly,
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS plan_type,
  DROP COLUMN IF EXISTS visibility,
  DROP COLUMN IF EXISTS max_agents,
  DROP COLUMN IF EXISTS popular;
```
