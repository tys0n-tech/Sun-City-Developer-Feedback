local queue = {}
local flushing = false

local function getPlayerIdentifiersMap(src)
    local out = {}
    if not src or tonumber(src) == nil or tonumber(src) <= 0 then
        return out
    end
    local ids = GetPlayerIdentifiers(src)
    if type(ids) ~= 'table' then return out end
    for i = 1, #ids do
        local id = ids[i]
        local prefix = id:match('^([^:]+):')
        if prefix then
            out[prefix] = id
        end
    end
    return out
end

local function extractPlayerInfo(src)
    if not src or tonumber(src) == nil or tonumber(src) <= 0 then
        return nil, nil, nil, nil
    end
    local name = GetPlayerName(src)
    local ids = getPlayerIdentifiersMap(src)
    local license = ids.license2 or ids.license or ids.steam or ids.discord
    return name, tostring(src), license, ids
end

local function enqueue(entry)
    if type(entry) ~= 'table' or not entry.message or entry.message == '' then
        return false
    end

    if #queue >= (Config.MaxQueueSize or 1000) then
        table.remove(queue, 1)
    end

    queue[#queue + 1] = entry

    if #queue >= (Config.MaxBatchSize or 50) then
        Flush()
    end
    return true
end

function Flush()
    if flushing or #queue == 0 then return end
    if not Config.EndpointUrl or Config.EndpointUrl == '' or not Config.ApiKey or Config.ApiKey == '' then
        if Config.Debug then
            print('^3[suncity_logs] Missing suncity_log_url or suncity_log_key convar in server.cfg^0')
        end
        return
    end

    flushing = true
    local batchSize = math.min(#queue, Config.MaxBatchSize or 50)
    local batch = {}
    for i = 1, batchSize do
        batch[i] = table.remove(queue, 1)
    end

    local payload = json.encode({ logs = batch })
    PerformHttpRequest(
        Config.EndpointUrl,
        function(statusCode, responseText)
            flushing = false
            if statusCode < 200 or statusCode >= 300 then
                print(('^1[suncity_logs] Failed to ingest %d logs (HTTP %s): %s^0'):format(
                    #batch,
                    tostring(statusCode),
                    tostring(responseText or '')
                ))
            elseif Config.Debug then
                print(('^2[suncity_logs] Sent %d logs (HTTP %d)^0'):format(#batch, statusCode))
            end
        end,
        'POST',
        payload,
        {
            ['Content-Type'] = 'application/json',
            ['x-api-key'] = Config.ApiKey,
        }
    )
end

local function extractPlayerTelemetry(src)
    if not src or tonumber(src) == nil or tonumber(src) <= 0 then
        return nil
    end
    local ped = GetPlayerPed(src)
    if not ped or ped == 0 then return nil end

    local c = GetEntityCoords(ped)
    local x = tonumber(string.format('%.2f', c.x))
    local y = tonumber(string.format('%.2f', c.y))
    local z = tonumber(string.format('%.2f', c.z))
    local heading = tonumber(string.format('%.1f', GetEntityHeading(ped)))
    local health = GetEntityHealth(ped)
    local armor = GetPedArmour(ped)
    local ping = GetPlayerPing(src)

    local veh = GetVehiclePedIsIn(ped, false)
    local plate = nil
    if veh and veh ~= 0 then
        plate = GetVehicleNumberPlateText(veh)
    end

    return {
        coords = ('vector3(%.2f, %.2f, %.2f)'):format(x, y, z),
        tp_cmd = ('/tp %.2f %.2f %.2f'):format(x, y, z),
        x = x,
        y = y,
        z = z,
        heading = heading,
        health = health,
        armor = armor,
        ping = ping,
        plate = plate,
        raw_vec = c,
    }
end

--- ส่ง Log จากสคริปต์ใดก็ได้ในเซิฟเวอร์
--- @param data table { category, level, action, message, source, target, player_name, player_id, player_license, target_name, target_id, resource_name, metadata }
function Log(data)
    if type(data) ~= 'table' then return false end

    local pName, pId, pLicense, pIds = extractPlayerInfo(data.source)
    local tName, tId = extractPlayerInfo(data.target)
    local pTel = extractPlayerTelemetry(data.source)
    local tTel = extractPlayerTelemetry(data.target)

    local meta = {}
    if type(data.metadata) == 'table' then
        for k, v in pairs(data.metadata) do
            meta[k] = v
        end
    end
    if pIds and next(pIds) ~= nil and meta.identifiers == nil then
        meta.identifiers = pIds
    end
    if pTel then
        if meta.coords == nil then meta.coords = pTel.coords end
        if meta.tp_cmd == nil then meta.tp_cmd = pTel.tp_cmd end
        if meta.health == nil then meta.health = pTel.health end
        if meta.armor == nil then meta.armor = pTel.armor end
        if meta.ping == nil then meta.ping = pTel.ping end
        if pTel.plate and meta.plate == nil then meta.plate = pTel.plate end
    end
    if tTel then
        if meta.target_coords == nil then meta.target_coords = tTel.coords end
        if pTel and pTel.raw_vec and tTel.raw_vec and meta.distance == nil then
            meta.distance = tonumber(string.format('%.1f', #(pTel.raw_vec - tTel.raw_vec)))
        end
    end

    local invoking = GetInvokingResource() or GetCurrentResourceName()

    return enqueue({
        category = tostring(data.category or 'general'):lower(),
        level = tostring(data.level or 'info'):lower(),
        action = tostring(data.action or 'event'),
        message = tostring(data.message or ''),
        player_name = data.player_name or pName,
        player_id = data.player_id and tostring(data.player_id) or pId,
        player_license = data.player_license or pLicense,
        target_name = data.target_name or tName,
        target_id = data.target_id and tostring(data.target_id) or tId,
        resource_name = data.resource_name or invoking,
        server_name = Config.ServerName or 'Sun City RP',
        metadata = meta,
    })
end

--- ชอร์ตคัตสำหรับส่ง Log ที่ผูกกับผู้เล่น
function LogPlayer(src, category, action, message, metadata, level)
    return Log({
        source = src,
        category = category,
        level = level or 'info',
        action = action,
        message = message,
        metadata = metadata,
    })
end

--- ส่ง Discord-style payload ไปยัง Webhook URL ของห้องที่ตั้งค่าไว้ใน server.cfg
--- ตัวอย่างใน server.cfg (ใช้ set เท่านั้น ห้ามใช้ setr เพื่อกัน Dump 100%):
---   set suncity_wh_connection "https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest?token=xxxx"
---   set suncity_wh_economy    "https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest?token=yyyy"
function SendWebhook(channelSlug, payload)
    if type(channelSlug) ~= 'string' or channelSlug == '' then return false end
    local webhookUrl = GetConvar('suncity_wh_' .. channelSlug:lower(), '')
    if not webhookUrl or webhookUrl == '' then
        if Config.Debug then
            print(('^3[suncity_logs] Missing convar suncity_wh_%s in server.cfg^0'):format(channelSlug:lower()))
        end
        return false
    end

    local body = type(payload) == 'string' and payload or json.encode(payload)
    PerformHttpRequest(
        webhookUrl,
        function(statusCode)
            if statusCode < 200 or statusCode >= 300 then
                print(('^1[suncity_logs] SendWebhook(%s) failed HTTP %s^0'):format(channelSlug, tostring(statusCode)))
            end
        end,
        'POST',
        body,
        { ['Content-Type'] = 'application/json' }
    )
    return true
end

exports('Log', Log)
exports('LogPlayer', LogPlayer)
exports('SendWebhook', SendWebhook)
exports('Flush', Flush)

-- Background batch flush loop (non-blocking)
CreateThread(function()
    local interval = Config.FlushIntervalMs or 2000
    while true do
        Wait(interval)
        if #queue > 0 then
            Flush()
        end
    end
end)

-- ============================================================================
-- Built-in Server Auto-Hooks
-- ============================================================================
if Config.AutoHooks.Connections then
    AddEventHandler('playerConnecting', function(name)
        local src = source
        Log({
            source = src,
            category = 'connection',
            level = 'info',
            action = 'player_join',
            message = ('ผู้เล่น %s กำลังเชื่อมต่อเข้าเซิฟเวอร์'):format(tostring(name or 'Unknown')),
            player_name = name,
            resource_name = 'suncity_logs',
        })
    end)

    AddEventHandler('playerDropped', function(reason)
        local src = source
        local name = GetPlayerName(src) or 'Unknown'
        Log({
            source = src,
            category = 'connection',
            level = 'info',
            action = 'player_leave',
            message = ('ผู้เล่น %s ออกจากเซิฟเวอร์ (%s)'):format(name, tostring(reason or 'Disconnected')),
            resource_name = 'suncity_logs',
            metadata = { reason = reason },
        })
    end)
end

if Config.AutoHooks.TxAdmin then
    AddEventHandler('txAdmin:events:playerBanned', function(eventData)
        Log({
            category = 'admin',
            level = 'critical',
            action = 'txadmin_ban',
            message = ('[txAdmin] %s แบน %s: %s'):format(
                tostring(eventData.author or 'Admin'),
                tostring(eventData.targetName or 'Unknown'),
                tostring(eventData.reason or '-')
            ),
            player_name = eventData.author,
            target_name = eventData.targetName,
            resource_name = 'txAdmin',
            metadata = eventData,
        })
    end)

    AddEventHandler('txAdmin:events:playerKicked', function(eventData)
        Log({
            category = 'admin',
            level = 'warn',
            action = 'txadmin_kick',
            message = ('[txAdmin] %s เตะ %s: %s'):format(
                tostring(eventData.author or 'Admin'),
                tostring(eventData.target or 'Unknown'),
                tostring(eventData.reason or '-')
            ),
            player_name = eventData.author,
            target_id = tostring(eventData.target or ''),
            resource_name = 'txAdmin',
            metadata = eventData,
        })
    end)

    AddEventHandler('txAdmin:events:playerWarned', function(eventData)
        Log({
            category = 'admin',
            level = 'warn',
            action = 'txadmin_warn',
            message = ('[txAdmin] %s เตือน %s: %s'):format(
                tostring(eventData.author or 'Admin'),
                tostring(eventData.targetName or 'Unknown'),
                tostring(eventData.reason or '-')
            ),
            player_name = eventData.author,
            target_name = eventData.targetName,
            resource_name = 'txAdmin',
            metadata = eventData,
        })
    end)

    AddEventHandler('txAdmin:events:scheduledRestart', function(eventData)
        Log({
            category = 'admin',
            level = 'warn',
            action = 'scheduled_restart',
            message = ('[txAdmin] รีสตาร์ตเซิฟเวอร์ในอีก %s วินาที'):format(tostring(eventData.secondsRemaining or '?')),
            resource_name = 'txAdmin',
            metadata = eventData,
        })
    end)
end

if Config.AutoHooks.Resources then
    AddEventHandler('onResourceStart', function(resName)
        if resName == GetCurrentResourceName() then
            Log({
                category = 'general',
                level = 'info',
                action = 'logger_started',
                message = 'เริ่มทำงานระบบ Sun City Server Logs เรียบร้อยแล้ว',
                resource_name = resName,
            })
            return
        end
        Log({
            category = 'general',
            level = 'info',
            action = 'resource_start',
            message = ('เริ่มทำงาน resource: %s'):format(resName),
            resource_name = resName,
        })
    end)

    AddEventHandler('onResourceStop', function(resName)
        if resName == GetCurrentResourceName() then
            Flush()
            return
        end
        Log({
            category = 'general',
            level = 'warn',
            action = 'resource_stop',
            message = ('หยุดทำงาน resource: %s'):format(resName),
            resource_name = resName,
        })
    end)
end

if Config.AutoHooks.Chat then
    AddEventHandler('chatMessage', function(src, author, msg)
        if not msg or msg == '' then return end
        Log({
            source = src,
            category = 'chat',
            level = 'info',
            action = 'chat_message',
            message = ('%s: %s'):format(tostring(author or GetPlayerName(src) or 'Player'), msg),
            resource_name = 'chat',
        })
    end)
end
