-- ============================================================================
-- Sun City - Developer Feedback & FiveM Server Logs
-- Migration 0008: FiveM Server Logs table, indexes, RLS & Realtime
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.fivem_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL DEFAULT 'general',
  level TEXT NOT NULL DEFAULT 'info'
    CHECK (level IN ('info', 'warn', 'error', 'critical')),
  action TEXT NOT NULL DEFAULT 'event',
  message TEXT NOT NULL,
  player_name TEXT,
  player_id TEXT,
  player_license TEXT,
  target_name TEXT,
  target_id TEXT,
  resource_name TEXT,
  server_name TEXT NOT NULL DEFAULT 'Sun City RP',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- High-speed indexes for filtering & realtime tailing
CREATE INDEX IF NOT EXISTS idx_fivem_logs_created_at
  ON public.fivem_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fivem_logs_category_created
  ON public.fivem_logs (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fivem_logs_level_created
  ON public.fivem_logs (level, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fivem_logs_player_license
  ON public.fivem_logs (player_license, created_at DESC)
  WHERE player_license IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fivem_logs_player_id
  ON public.fivem_logs (player_id, created_at DESC)
  WHERE player_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fivem_logs_resource
  ON public.fivem_logs (resource_name, created_at DESC)
  WHERE resource_name IS NOT NULL;

-- Enable RLS
ALTER TABLE public.fivem_logs ENABLE ROW LEVEL SECURITY;

-- All active members (Super Admin, Developer, Admin) can read FiveM Logs
DROP POLICY IF EXISTS "fivem_logs_select_members" ON public.fivem_logs;
CREATE POLICY "fivem_logs_select_members" ON public.fivem_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('admin', 'developer', 'super_admin'));

-- Active members with developer/super_admin role can insert test logs from desktop app
-- (Production logs from FiveM server go through Edge Function using service_role)
DROP POLICY IF EXISTS "fivem_logs_insert_staff" ON public.fivem_logs;
CREATE POLICY "fivem_logs_insert_staff" ON public.fivem_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('developer', 'super_admin'));

-- Super Admin can prune/delete old logs
DROP POLICY IF EXISTS "fivem_logs_delete_super_admin" ON public.fivem_logs;
CREATE POLICY "fivem_logs_delete_super_admin" ON public.fivem_logs
  FOR DELETE TO authenticated
  USING (public.current_user_role() = 'super_admin');

-- Grants
GRANT SELECT, INSERT, DELETE ON public.fivem_logs TO authenticated;
GRANT ALL PRIVILEGES ON public.fivem_logs TO service_role;

-- Enable Supabase Realtime for live log streaming in desktop app
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'fivem_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.fivem_logs;
  END IF;
END $$;

-- Optional helper RPC to prune logs older than N days (Super Admin only)
CREATE OR REPLACE FUNCTION public.prune_old_fivem_logs(days_to_keep INTEGER DEFAULT 30)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  IF public.current_user_role() <> 'super_admin' THEN
    RAISE EXCEPTION 'Only super_admin can prune logs';
  END IF;
  DELETE FROM public.fivem_logs
  WHERE created_at < now() - make_interval(days => GREATEST(1, days_to_keep));
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
