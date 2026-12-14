# suncity_logs — FiveM Server Logger สำหรับ Sun City Desktop

Resource ฝั่งเซิฟเวอร์สำหรับส่ง Log ทั้งหมดจากเซิฟ FiveM เข้าสู่ **Sun City Desktop (เมนู FiveM Logs)** แบบ Realtime โดยใช้ **Batch Queue** (รวมส่งทุก 2 วินาที ไม่ทำให้เซิฟแลคหรือเกิด hitch)

## 1. ตั้งค่าใน Supabase (ทำครั้งเดียว)
1. รัน SQL migration `supabase/migrations/0008_fivem_logs.sql` ใน Supabase SQL Editor
2. Deploy Edge Function `fivem-log-ingest` และตั้ง Secret API Key:
   ```bash
   supabase secrets set FIVEM_LOG_API_KEY="ใส่-secret-ยาวๆ-ที่ตั้งเอง"
   supabase functions deploy fivem-log-ingest --no-verify-jwt
   ```

## 2. ติดตั้งในเซิฟ FiveM
1. ก๊อปปี้โฟลเดอร์ `fivem/suncity_logs` ไปวางใน `resources/[standalone]/suncity_logs`
2. เพิ่ม 4 บรรทัดนี้ใน `server.cfg`:
   ```cfg
   set suncity_log_url "https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest"
   set suncity_log_key "ใส่-secret-เดียวกับ-FIVEM_LOG_API_KEY"
   set suncity_server_name "Sun City RP"
   ensure suncity_logs
   ```

## 3. ตัวอย่างการเรียกใช้จากสคริปต์อื่น (ESX / QBCore / ox_inventory / Custom)

```lua
-- 1) การเงิน / ธนาคาร (economy)
exports['suncity_logs']:Log({
    category = 'economy',
    level = 'info',
    action = 'bank_transfer',
    message = ('โอนเงิน $%s ให้ %s'):format(amount, GetPlayerName(targetSrc)),
    source = src,
    target = targetSrc,
    metadata = { amount = amount, account = 'bank' }
})

-- 2) ไอเทม / กระเป๋า (inventory)
exports['suncity_logs']:LogPlayer(src, 'inventory', 'item_give', 'ให้ไอเทม bread x5', {
    item = 'bread', count = 5, to = targetSrc
})

-- 3) การฆ่า / คอมแบต (combat)
exports['suncity_logs']:Log({
    category = 'combat',
    level = 'warn',
    action = 'player_killed',
    message = 'ฆ่าผู้เล่นด้วย WEAPON_PISTOL',
    source = killerSrc,
    target = victimSrc,
    metadata = { weapon = 'WEAPON_PISTOL', distance = 18.4 }
})

-- 4) Anti-Cheat (anticheat)
exports['suncity_logs']:LogPlayer(src, 'anticheat', 'suspicious_money', 'ตรวจพบเงินเพิ่มผิดปกติ +$9,999,999', {
    delta = 9999999
}, 'critical')
```

**หมวดหมู่ที่รองรับ (Category):**
`economy`, `inventory`, `combat`, `admin`, `connection`, `anticheat`, `vehicle`, `job`, `chat`, `error`, `general` (หรือกำหนดชื่อหมวดเองได้อิสระ)

**ระดับความสำคัญ (Level):**
`info`, `warn`, `error`, `critical`
