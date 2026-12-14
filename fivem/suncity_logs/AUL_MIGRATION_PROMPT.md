# Prompt สำเร็จรูป: แก้ระบบ Log เซิฟ Sun City RP (`AUL_logs` + สคริปต์ `AUL_*`) ให้ส่งเข้า Sun City Webhook + กัน Dump 100%

ก๊อปปี้ Prompt ด้านล่างไปวางใน AI Coding Agent ในโฟลเดอร์เซิฟ FiveM ของคุณได้เลยครับ:

```text
ช่วยปรับปรุงระบบ Log ของเซิฟเวอร์ FiveM (Sun City RP) ที่ใช้ `AUL_logs` และสคริปต์ที่ยิง Discord Webhook ตรงทั้งหมด ให้เปลี่ยนมาส่งเข้า **Sun City Webhook** (รูปแบบ Discord Webhook JSON เดิม 100%) และป้องกันการ Dump ฝั่ง Client ตามมาตรฐานความปลอดภัยต่อไปนี้:

### 1. กฎกัน Dump 100% (Anti-Dump Hardening)
- ห้ามมี Webhook URL (`discord.com/api/webhooks/...`, `discordapp.com/api/webhooks/...`, หรือ `supabase.co/functions/v1/fivem-log-ingest?token=...`) อยู่ใน `client_scripts`, `shared_scripts`, หรือไฟล์ `config.lua` ที่ฝั่ง Client โหลดได้โดยเด็ดขาด
- ย้าย `Config.Webhooks` และ `Config.General` ที่เก็บ URL ทั้งหมดใน `AUL_logs` มาเป็น `server_scripts` เท่านั้น และใน `fxmanifest.lua` ของ `AUL_logs` ให้แน่ใจว่าไม่มีไฟล์เก็บ Webhook ถูกส่งให้ Client
- ห้าม Hardcode ลิ้งค์ Webhook ลงในไฟล์ Lua โดยตรง ให้ดึงจาก `server.cfg` ด้วย `GetConvar('suncity_wh_<slug>', '')` และใน `server.cfg` ใช้คำสั่ง `set` เท่านั้น (ห้ามใช้ `setr` เด็ดขาด เพื่อไม่ให้ฝั่ง Client อ่านค่าผ่าน Convar/Dumper ได้)
- หากมีสคริปต์ฝั่ง Client ที่ต้องการส่ง Log (เช่น `AUL_defender`, `AUL_camera`, `AUL_emotes_ui`, `AUL_skinui`) ให้ส่งผ่าน `TriggerServerEvent` เท่านั้น โดยฝั่ง Server ต้อง:
  1. ใช้ `local src = source` เสมอ ห้ามเชื่อชื่อผู้เล่น/ID/License ที่ Client ส่งมา
  2. ดึงชื่อ (`GetPlayerName(src)`) และ Identifier (`GetPlayerIdentifiers(src)`) จากฝั่ง Server จริงเท่านั้น
  3. ใส่ Rate Limit (เช่น ไม่เกิน 5 ครั้ง / 10 วินาที ต่อผู้เล่น) กันผู้เล่นยิงสแปม Event
- หมายเหตุเรื่อง Screenshot (`Config.ImageCaches`, `AUL_camera`, `AUL_banclips`, `AUL_showimage`, `death` screenshot): การอัปโหลดไฟล์รูปภาพผ่าน `screenshot-basic` ยังคงต้องใช้ Image Host / Discord Image Cache เดิม (แต่ให้ย้าย Webhook Token ไปอยู่ฝั่ง Server-side `GetConvar` เท่านั้น) แล้วส่ง URL รูปที่ได้แนบมาใน Embed/Field เข้า Sun City Webhook

### 2. การแมป `AUL_logs` (`Config.Webhooks`) เข้ากับ 14 Convar ของ Sun City Desktop
ใน `server.cfg` ให้ตั้ง 14 บรรทัดนี้ (ก๊อปปี้ Webhook URL จากปุ่ม "คัดลอก Webhook" บนแต่ละ Card ในโปรแกรม Sun City Desktop):
- `set suncity_wh_connection "..."` -> login, logout, AUL_serverstarting
- `set suncity_wh_combat "..."` -> death, AUL_bodybag
- `set suncity_wh_admin "..."` -> admin, AUL_admin, AUL_banclips, AUL_code
- `set suncity_wh_anticheat "..."` -> AUL_defender (NUIDevTools, BannedbyAdmin, StoppedAULDefender, TriggerServerEvent, Resource, ResourceScript, illegal*, antitimefrozen), AUL_antihitbox
- `set suncity_wh_economy "..."` -> LogBankDeposit, LogBankWithdraw, LogBankTransfer, BankTransferPhone, Billing, SUNCITYBilling, SUNCITYBillingg, AUL_banking, AUL_donate, economy
- `set suncity_wh_inventory "..."` -> SUNCITYFashion, SUNCITYvehicle, give*, drop*, default*/admin*/police*/thief* put/take, openinventorytrunk, trunkput, trunktake, AUL_tradecard, AUL_itemexpire
- `set suncity_wh_vault "..."` -> createvault, removevault, changename, openinventory, vault*, pdvault*, mdvault* (AUL_vault)
- `set suncity_wh_vehicle "..."` -> carshop, shopcar, admingivecar, GiveCar, SUNCITYspawned, SUNCITYstored, SUNCITYpounded, SUNCITYsent_to_garage, SUNCITYCustomCAR, AUL_garage, AUL_vehiclestorage
- `set suncity_wh_crafting_gacha "..."` -> discord_item, discord_fail_item, discord_weapon, discord_fail_weapon, shopsuncity, ncitemset, zcAddCar, zcAdditem, AUL_gacha, AUL_crafting
- `set suncity_wh_illegal "..."` -> stealjobs, drugs, secret, robstore, AUL_gang, AUL_robstore, AUL_stealjobs, AUL_tradingjobs
- `set suncity_wh_jobs "..."` -> SUNCITYFishing, AUL_fishing, AUL_hunting, AUL_busking, AUL_process, AUL_quest, AUL_replight
- `set suncity_wh_agency "..."` -> POLICECASE, JAILREPORT, AUL_policejob, AUL_policereport, AUL_ambulancejob, AUL_medicreport, AUL_government, AUL_duty
- `set suncity_wh_chat_social "..."` -> chat, SUNCITYCHAT, SUNCITYLogPostTwitter, SUNCITYPosttwitter, AUL_iphone18, radiolist, musicplayers
- `set suncity_wh_events_misc "..."` -> reciveAirdropSuccess, baccarat, AUL_skinui, AUL_emotes_ui, AUL_camera, AUL_showimage, AUL_scoreboard

### 3. ปรับฟังก์ชัน `sendToDiscord` ใน `AUL_logs` และสคริปต์ที่ยิง Webhook ตรง
- ให้ทุก Webhook ที่เคยยิงไป Discord เปลี่ยนมาอ่าน URL จาก `GetConvar('suncity_wh_<หมวด>', '')` (ไม่ต้องเปลี่ยนโครงสร้าง Embed เดิม เพราะ Sun City Webhook รับ Discord JSON `embeds` + `fields` ได้ 100%)
- ตรวจสอบว่าทุก Embed ที่ส่งออกมี field `ผู้เล่น` (ชื่อผู้เล่น), `ID` (Server ID / CitizenID), และ `License` เสมอ เพื่อให้ Sun City Desktop จัดกลุ่มรายชื่อผู้เล่นในแต่ละ Card ได้ครบถ้วน
- ลบโค้ดเก่า `azael_dc` ที่ไม่ได้ใช้แล้วใน `AUL_admin`, `AUL_fishing` และสคริปต์ที่ปิดอยู่ (`AUL_phone`, `gcphone`) ไม่ต้องไปยุ่ง
- หลังแก้ไขเสร็จ ให้สรุปรายการไฟล์ทั้งหมดที่แก้ และตรวจสอบด้วย grep ว่าไม่มีลิ้งค์ `discord.com/api/webhooks` หรือ `discordapp.com/api/webhooks` หลงเหลืออยู่ในฝั่ง `client` หรือ `shared` อีก
```
