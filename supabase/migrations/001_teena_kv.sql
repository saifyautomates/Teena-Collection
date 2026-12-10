-- Teena Collection Supabase Schema Migration
CREATE TABLE IF NOT EXISTS public.teena_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.teena_kv ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  DROP POLICY IF EXISTS allow_all_teena_kv ON public.teena_kv;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'teena_kv' AND policyname = 'service_role_only_teena_kv'
  ) THEN
    CREATE POLICY service_role_only_teena_kv
      ON public.teena_kv
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
