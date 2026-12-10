-- Teena Collection Supabase Schema Migration
CREATE TABLE IF NOT EXISTS public.teena_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.teena_kv ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'teena_kv' AND policyname = 'allow_all_teena_kv'
  ) THEN
    CREATE POLICY allow_all_teena_kv ON public.teena_kv FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;
