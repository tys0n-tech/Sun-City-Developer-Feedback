Config = {}

-- แนะนำให้ตั้งค่าใน server.cfg แทนการเขียนคีย์ตรงในไฟล์นี้:
--   set suncity_log_url "https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest"
--   set suncity_log_key "your-secret-api-key"
--   set suncity_server_name "Sun City RP"
Config.EndpointUrl = GetConvar('suncity_log_url', '')
Config.ApiKey = GetConvar('suncity_log_key', '')
Config.ServerName = GetConvar('suncity_server_name', 'Sun City RP')

-- ระบบ Batch Queue รวมส่งเป็นชุดเพื่อไม่ให้เซิฟเวอร์เกิด hitch
Config.FlushIntervalMs = 2000
Config.MaxBatchSize = 50
Config.MaxQueueSize = 1000
Config.Debug = GetConvarInt('suncity_log_debug', 0) == 1

-- Auto-Hooks พื้นฐานที่เปิดใช้งานทันทีเมื่อ ensure suncity_logs
Config.AutoHooks = {
    Connections = true,   -- playerConnecting / playerDropped
    TxAdmin = true,       -- ban / kick / warn / scheduledRestart
    Resources = true,     -- onResourceStart / onResourceStop
    Chat = true,          -- chatMessage
}
