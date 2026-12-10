-- 20-Year Normalized Relational Schema for Teena Collection (Supabase Postgres)
-- Safe to run idempotently after 001_teena_kv.sql, 002_lock_teena_kv_rls.sql, 003_security_hardening.sql

CREATE TABLE IF NOT EXISTS public.tc_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tc_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Teena Collection',
  category_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  mrp NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  sku TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  hsn_code TEXT NOT NULL DEFAULT '6204',
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 5,
  stock INTEGER NOT NULL DEFAULT 0,
  low_stock_at INTEGER NOT NULL DEFAULT 5,
  sales_channel TEXT NOT NULL DEFAULT 'OFFLINE_ONLY',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_products_sku ON public.tc_products (sku);
CREATE INDEX IF NOT EXISTS idx_tc_products_barcode ON public.tc_products (barcode);
CREATE INDEX IF NOT EXISTS idx_tc_products_active ON public.tc_products (is_active, category_id);

CREATE TABLE IF NOT EXISTS public.tc_product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES public.tc_products(id) ON DELETE CASCADE,
  size TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  sku TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0,
  price_override NUMERIC(12, 2),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_variants_product ON public.tc_product_variants (product_id);
CREATE INDEX IF NOT EXISTS idx_tc_variants_sku ON public.tc_product_variants (sku);
CREATE INDEX IF NOT EXISTS idx_tc_variants_barcode ON public.tc_product_variants (barcode);

CREATE TABLE IF NOT EXISTS public.tc_customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_spent NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_customers_phone ON public.tc_customers (phone);

CREATE TABLE IF NOT EXISTS public.tc_pos_sales (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  token_number INTEGER NOT NULL DEFAULT 0,
  customer_id TEXT,
  customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
  customer_phone TEXT NOT NULL DEFAULT '',
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  credit_applied NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gst_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  money_collected NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Cash',
  status TEXT NOT NULL DEFAULT 'completed',
  client_sale_id TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_pos_sales_created ON public.tc_pos_sales (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tc_pos_sales_customer ON public.tc_pos_sales (customer_id);
CREATE INDEX IF NOT EXISTS idx_tc_pos_sales_client_id ON public.tc_pos_sales (client_sale_id);

CREATE TABLE IF NOT EXISTS public.tc_pos_returns (
  id TEXT PRIMARY KEY,
  return_number TEXT NOT NULL UNIQUE,
  pos_sale_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  customer_id TEXT,
  total_refund NUMERIC(14, 2) NOT NULL DEFAULT 0,
  refund_method TEXT NOT NULL DEFAULT 'StoreCredit',
  voucher_code TEXT,
  exchange_sale_id TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_pos_returns_created ON public.tc_pos_returns (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tc_pos_returns_sale ON public.tc_pos_returns (pos_sale_id);

CREATE TABLE IF NOT EXISTS public.tc_return_vouchers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id TEXT,
  customer_phone TEXT NOT NULL DEFAULT '',
  source_invoice_number TEXT NOT NULL DEFAULT '',
  original_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  ledger JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_vouchers_status ON public.tc_return_vouchers (status);
CREATE INDEX IF NOT EXISTS idx_tc_vouchers_phone ON public.tc_return_vouchers (customer_phone);

CREATE TABLE IF NOT EXISTS public.tc_coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL DEFAULT 'percentage',
  discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
  usage_count INTEGER NOT NULL DEFAULT 0,
  total_revenue NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_savings NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tc_admins (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'cashier',
  status TEXT NOT NULL DEFAULT 'active',
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_admins_email ON public.tc_admins (LOWER(email));

CREATE TABLE IF NOT EXISTS public.tc_admin_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  expires_at TIMESTAMPTZ,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_sessions_expires ON public.tc_admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.tc_notifications (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL DEFAULT 'offline_pos',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target_tab TEXT NOT NULL DEFAULT 'dashboard',
  entity_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_notifications_created ON public.tc_notifications (created_at DESC);

CREATE TABLE IF NOT EXISTS public.tc_audit_logs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT 'System',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tc_audit_logs_created ON public.tc_audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.tc_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL
);

-- Enable strict service_role-only RLS on all tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'tc_categories',
      'tc_products',
      'tc_product_variants',
      'tc_customers',
      'tc_pos_sales',
      'tc_pos_returns',
      'tc_return_vouchers',
      'tc_coupons',
      'tc_admins',
      'tc_admin_sessions',
      'tc_notifications',
      'tc_audit_logs',
      'tc_rate_limits'
    ])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS service_role_only_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY service_role_only_%I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
      tbl,
      tbl
    );
  END LOOP;
END $$;

-- Distributed rate-limit helper for multi-instance serverless deployments
CREATE OR REPLACE FUNCTION public.tc_check_rate_limit(
  p_key TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_attempts INTEGER;
  v_reset TIMESTAMPTZ;
BEGIN
  SELECT attempts, reset_at INTO v_attempts, v_reset
  FROM public.tc_rate_limits
  WHERE bucket_key = p_key
  FOR UPDATE;

  IF NOT FOUND OR v_reset <= NOW() THEN
    INSERT INTO public.tc_rate_limits (bucket_key, attempts, reset_at)
    VALUES (p_key, 1, NOW() + make_interval(secs => p_window_seconds))
    ON CONFLICT (bucket_key) DO UPDATE
      SET attempts = 1,
          reset_at = NOW() + make_interval(secs => p_window_seconds);
    RETURN TRUE;
  END IF;

  IF v_attempts >= p_limit THEN
    RETURN FALSE;
  END IF;

  UPDATE public.tc_rate_limits
  SET attempts = v_attempts + 1
  WHERE bucket_key = p_key;

  RETURN TRUE;
END;
$$;
