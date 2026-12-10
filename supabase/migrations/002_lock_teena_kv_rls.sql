-- Optional strict RLS lock-down for public.teena_kv
-- Run this ONLY AFTER adding SUPABASE_SERVICE_ROLE_KEY to Vercel Environment Variables & .env.local.
DROP POLICY IF EXISTS allow_all_teena_kv ON public.teena_kv;

DO $$
BEGIN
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
