# Prompt สำหรับแก้สคริปต์ Log ในเซิฟ FiveM ให้ส่งเข้า Sun City Webhook + กัน Dump 100%

ก๊อปปี้ข้อความด้านล่างไปสั่ง AI (หรือส่งให้ทีม Dev) ตอนจะแก้สคริปต์ FiveM ตัวไหนก็ได้ในเซิฟ:

```text
ช่วยแก้ไขระบบ Log ของสคริปต์ FiveM นี้ให้ส่งเข้า Sun City Webhook (รูปแบบเดียวกับ Discord Webhook) และป้องกันการ Dump 100% ตามกฎต่อไปนี้:

1. ย้ายโค้ดส่ง Log ทั้งหมดมาอยู่ฝั่ง Server เท่านั้น (`server_scripts`) ห้ามมี Webhook URL, API Key, หรือ `PerformHttpRequest` อยู่ใน `client_scripts` หรือ `shared_scripts` หรือ `config.lua` ที่ client โหลดได้โดยเด็ดขาด
2. ห้าม Hardcode ลิ้งค์ Webhook ลงในไฟล์ Lua โดยตรง ให้ดึงจาก `server.cfg` ด้วย `GetConvar('suncity_wh_<ชื่อห้อง>', '')` (และใน `server.cfg` ใช้คำสั่ง `set` เท่านั้น ห้ามใช้ `setr` เพื่อไม่ให้ฝั่ง Client อ่านค่าได้ผ่าน Convar หรือ Dumper)
3. หากมีการเรียกจากฝั่ง Client ให้ส่งผ่าน `TriggerServerEvent` โดยห้ามเชื่อชื่อผู้เล่น/จำนวนเงิน/ไอเทมที่ส่งมาจาก Client — ให้ใช้ `local src = source` แล้วดึงชื่อผู้เล่น (`GetPlayerName(src)`), License (`GetPlayerIdentifiers(src)`), และข้อมูลจริงจากฝั่ง Server เท่านั้น พร้อมใส่ Rate Limit กันผู้เล่นยิงสแปม Event
4. รูปแบบ Payload ที่ส่งไปยังคงใช้ Discord Webhook JSON (`embeds` + `fields`) ได้เหมือนเดิม โดยบังคับให้มี field แสดงชื่อผู้เล่น (`ผู้เล่น`), Server ID (`ID`), และ `License` เสมอ เพื่อให้ระบบ Sun City Desktop จัดกลุ่มตามรายชื่อผู้เล่นในแต่ละ Card ได้แม่นยำ
5. หากมีหลายสคริปต์ ให้เรียกใช้ผ่าน `exports['suncity_logs']:SendWebhook('<slug>', payload)` หรือ `exports['suncity_logs']:Log(...)` เพื่อรวมศูนย์ไว้ที่ resource `suncity_logs` (`server_only 'yes'`) ซึ่งตัว Dump ฝั่ง Client ไม่สามารถดึงซอร์สโค้ดหรือ Webhook URL ออกไปได้
6. ตรวจสอบ `fxmanifest.lua` ให้ใช้ `fx_version 'cerulean'`, `lua54 'yes'` และถ้าเป็น resource log ล้วนให้ใส่ `server_only 'yes'`
```
