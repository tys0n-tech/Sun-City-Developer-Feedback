-- ============================================================================
-- Sun City RP - Full AUL_logs & Server Resources Log Cards Seed
-- Migration 0010: Pre-create all 14 Sun City RP Log Cards with unique
-- Discord-compatible Webhook URLs (idempotent: ON CONFLICT DO UPDATE/NOTHING)
-- ============================================================================

INSERT INTO public.fivem_log_channels (name, slug, description, color)
VALUES
  (
    'เข้า-ออกเซิฟ',
    'connection',
    'login, logout, AUL_serverstarting (ผู้เล่นเข้า-ออกเมือง และแจ้งเตือนเปิดเซิฟ)',
    '#0EA5E9'
  ),
  (
    'การตาย / คอมแบต',
    'combat',
    'death (รวม screenshot/blocked_zone), AUL_bodybag และการฆ่า/ดาเมจ',
    '#DC2626'
  ),
  (
    'คำสั่งแอดมิน',
    'admin',
    'admin, AUL_admin, AUL_banclips, AUL_code, txAdmin (แบน/เตะ/วาร์ป/เสกของ)',
    '#7C3AED'
  ),
  (
    'ระบบกันโปร (AUL_defender)',
    'anticheat',
    'NUIDevTools, BannedbyAdmin, StoppedAULDefender, TriggerServerEvent, Resource*, illegal*, antitimefrozen, AUL_antihitbox',
    '#E11D48'
  ),
  (
    'ธนาคาร / โอนเงิน / บิล / โดเนท',
    'economy',
    'LogBankDeposit, LogBankWithdraw, LogBankTransfer, BankTransferPhone, Billing, SUNCITYBilling, AUL_banking, AUL_donate, economy',
    '#16A34A'
  ),
  (
    'กระเป๋า / โอนของ / ค้นตัว / ท้ายรถ',
    'inventory',
    'SUNCITYFashion, SUNCITYvehicle, give*, drop*, default*/admin*/police*/thief* put/take, openinventorytrunk, trunkput/take, AUL_tradecard, AUL_itemexpire',
    '#2563EB'
  ),
  (
    'ตู้เซฟ (ประชาชน / ตำรวจ / หมอ)',
    'vault',
    'createvault, removevault, changename, openinventory, vault*, pdvault*, mdvault* (AUL_vault)',
    '#4F46E5'
  ),
  (
    'รถ / การาจ / ร้านแต่งรถ',
    'vehicle',
    'carshop, shopcar, admingivecar, GiveCar, SUNCITYspawned/stored/pounded/sent_to_garage, SUNCITYCustomCAR, AUL_garage, AUL_vehiclestorage',
    '#D97706'
  ),
  (
    'คราฟของ / ร้านค้า / กาชา / หมดอายุ',
    'crafting-gacha',
    'discord_item/weapon (สำเร็จ/ล้มเหลว), shopsuncity, ncitemset, zcAddCar, zcAdditem, AUL_gacha, AUL_crafting',
    '#EC4899'
  ),
  (
    'งานดำ / แก๊ง / ผิดกฎหมาย',
    'illegal',
    'stealjobs, drugs, secret, robstore, AUL_gang, AUL_robstore, AUL_stealjobs, AUL_tradingjobs',
    '#991B1B'
  ),
  (
    'อาชีพ / ตกปลา / ล่าสัตว์ / เควส',
    'jobs',
    'SUNCITYFishing, AUL_fishing, AUL_hunting, AUL_busking, AUL_process, AUL_quest, AUL_replight',
    '#0D9488'
  ),
  (
    'หน่วยงาน / ตำรวจ / หมอ / ศาล / คุก',
    'agency',
    'POLICECASE, JAILREPORT, AUL_policejob, AUL_policereport, AUL_ambulancejob, AUL_medicreport, AUL_government, AUL_duty',
    '#0284C7'
  ),
  (
    'แชท / ทวิตเตอร์ / โทรศัพท์ / วอ',
    'chat-social',
    'chat, SUNCITYCHAT, SUNCITYLogPostTwitter, SUNCITYPosttwitter, AUL_iphone18, radiolist, musicplayers',
    '#6366F1'
  ),
  (
    'กิจกรรม / แอร์ดรอป / บาคาร่า / อื่นๆ',
    'events-misc',
    'reciveAirdropSuccess, baccarat, AUL_skinui, AUL_emotes_ui, AUL_camera, AUL_showimage, AUL_scoreboard',
    '#71717A'
  )
ON CONFLICT (slug) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  color = EXCLUDED.color;
