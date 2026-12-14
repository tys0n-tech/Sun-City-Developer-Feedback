fx_version 'cerulean'
game 'gta5'
lua54 'yes'
server_only 'yes'

name 'suncity_logs'
description 'Sun City RP centralized FiveM server logger to Supabase (batch queue, zero-lag)'
author 'Sun City Dev Team'
version '1.0.0'

server_scripts {
    'config.lua',
    'server.lua',
}

server_exports {
    'Log',
    'LogPlayer',
    'SendWebhook',
    'Flush',
}
