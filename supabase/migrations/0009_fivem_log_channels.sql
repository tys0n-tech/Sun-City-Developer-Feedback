-- ============================================================================
-- Sun City - FiveM Server Logs (Card Channels + Discord-Compatible Webhooks)
-- Migration 0009: fivem_log_channels table, webhook_token, default cards, RLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.fivem_log_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#007AFF',
  webhook_token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Link fivem_logs rows to a channel card
ALTER TABLE public.fivem_logs
  ADD COLUMN IF NOT EXISTS channel_id UUID REFERENCES public.fivem_log_channels(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_fivem_logs_channel_created
  ON public.fivem_logs (channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fivem_logs_channel_player
  ON public.fivem_logs (channel_id, player_name, created_at DESC);

-- Enable RLS on fivem_log_channels
ALTER TABLE public.fivem_log_channels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fivem_log_channels_select_members" ON public.fivem_log_channels;
CREATE POLICY "fivem_log_channels_select_members" ON public.fivem_log_channels
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('admin', 'developer', 'super_admin'));

DROP POLICY IF EXISTS "fivem_log_channels_write_staff" ON public.fivem_log_channels;
CREATE POLICY "fivem_log_channels_write_staff" ON public.fivem_log_channels
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('developer', 'super_admin'))
  WITH CHECK (public.current_user_role() IN ('developer', 'super_admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.fivem_log_channels TO authenticated;
GRANT ALL PRIVILEGES ON public.fivem_log_channels TO service_role;

-- Seed default FiveM Log Cards
INSERT INTO public.fivem_log_channels (name, slug, description, color)
VALUES
  ('เข้า-ออกเซิฟ', 'connection', 'ผู้เล่นเชื่อมต่อเข้าและออกจากเซิฟเวอร์', '#0EA5E9'),
  ('การเงิน / ธนาคาร', 'economy', 'โอนเงิน ฝาก-ถอน เงินสด เงินแดง และการซื้อขาย', '#16A34A'),
  ('ไอเทม / กระเป๋า', 'inventory', 'ให้-รับไอเทม ทิ้งของ เปิดตู้เซฟ และคราฟของ', '#2563EB'),
  ('คอมแบต / การฆ่า', 'combat', 'การยิง การฆ่า ดาเมจ และอาวุธที่ใช้', '#DC2626'),
  ('คำสั่งแอดมิน', 'admin', 'แบน เตะ เตือน วาร์ป เสกของ และคำสั่ง txAdmin', '#7C3AED'),
  ('Anti-Cheat', 'anticheat', 'ตรวจจับพฤติกรรมผิดปกติและการโกงในเซิฟเวอร์', '#E11D48')
ON CONFLICT (slug) DO NOTHING;

-- Backfill existing fivem_logs rows to matching channel cards by category/slug
UPDATE public.fivem_logs l
SET channel_id = c.id
FROM public.fivem_log_channels c
WHERE l.channel_id IS NULL
  AND lower(l.category) = c.slug;

-- Enable Realtime on fivem_log_channels
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'fivem_log_channels'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.fivem_log_channels;
  END IF;
END $$;
