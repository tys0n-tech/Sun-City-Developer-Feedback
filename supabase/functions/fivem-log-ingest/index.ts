// Supabase Edge Function: fivem-log-ingest
// Supports BOTH:
//   1. Drop-in Discord Webhook URL replacement:
//      POST /functions/v1/fivem-log-ingest?token=<channel.webhook_token>
//      Accepts standard Discord Webhook JSON ({ content, username, embeds: [...] })
//      OR structured JSON ({ message, player_name, player_id, ... })
//   2. Legacy Batch API Key mode:
//      POST /functions/v1/fivem-log-ingest with header x-api-key: <FIVEM_LOG_API_KEY>

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-api-key, authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_LEVELS = new Set(["info", "warn", "error", "critical"]);

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeStr(v: unknown, maxLen: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, maxLen);
}

interface DiscordField {
  name?: string;
  value?: string;
  inline?: boolean;
}

interface DiscordEmbed {
  title?: string;
  description?: string;
  color?: number;
  fields?: DiscordField[];
  footer?: { text?: string };
  author?: { name?: string };
  timestamp?: string;
}

interface IncomingPayload {
  // Structured fields
  category?: unknown;
  level?: unknown;
  action?: unknown;
  message?: unknown;
  player_name?: unknown;
  player_id?: unknown;
  player_license?: unknown;
  target_name?: unknown;
  target_id?: unknown;
  resource_name?: unknown;
  server_name?: unknown;
  metadata?: unknown;
  created_at?: unknown;
  // Discord Webhook compatible fields
  content?: unknown;
  username?: unknown;
  embeds?: DiscordEmbed[];
}

function stripMarkdown(s: string): string {
  return s.replace(/[`*_~>]/g, "").trim();
}

function inferLevelFromColor(color?: number): string {
  if (typeof color !== "number") return "info";
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  if (r > 180 && g < 80 && b < 80) return "error";
  if (r > 200 && g > 120 && b < 80) return "warn";
  return "info";
}

function parseIncomingItem(
  item: IncomingPayload,
  defaultChannel: { id: string; slug: string; name: string } | null,
): Record<string, unknown> | null {
  // Check if this is a Discord Webhook payload ({ content, embeds, username })
  const hasDiscordShape =
    !item.message &&
    (typeof item.content === "string" ||
      (Array.isArray(item.embeds) && item.embeds.length > 0));

  if (hasDiscordShape) {
    const embed: DiscordEmbed | undefined = Array.isArray(item.embeds)
      ? item.embeds[0]
      : undefined;
    const fields = Array.isArray(embed?.fields) ? embed.fields : [];

    const title = sanitizeStr(embed?.title, 180);
    const desc = sanitizeStr(embed?.description, 1600);
    const content = sanitizeStr(item.content, 1600);

    // Build readable message
    const parts = [title, desc, content].filter(Boolean);
    const message =
      parts.length > 0
        ? parts.join(" — ").slice(0, 2000)
        : fields.length > 0
          ? fields
              .map((f) => `${f.name ?? ""}: ${f.value ?? ""}`)
              .join(" | ")
              .slice(0, 2000)
          : null;

    if (!message) return null;

    // Smartly extract player_name, player_id, player_license from Discord embed fields or text
    let playerName: string | null = null;
    let playerId: string | null = null;
    let playerLicense: string | null = null;
    let targetName: string | null = null;

    for (const f of fields) {
      const k = (f.name ?? "").toLowerCase();
      const v = stripMarkdown(String(f.value ?? ""));
      if (!v) continue;

      if (
        !playerName &&
        (k.includes("player") ||
          k.includes("ผู้เล่น") ||
          k.includes("ชื่อ") ||
          k.includes("name") ||
          k.includes("source") ||
          k.includes("sender") ||
          k.includes("ผู้ส่ง") ||
          k.includes("แอดมิน") ||
          k.includes("admin"))
      ) {
        playerName = v.slice(0, 128);
      } else if (
        !targetName &&
        (k.includes("target") ||
          k.includes("เป้าหมาย") ||
          k.includes("ผู้รับ") ||
          k.includes("victim") ||
          k.includes("receiver"))
      ) {
        targetName = v.slice(0, 128);
      }

      if (
        !playerId &&
        (k === "id" ||
          k.includes("server id") ||
          k.includes("citizenid") ||
          k.includes("citizen") ||
          k.includes("ไอดี"))
      ) {
        playerId = v.slice(0, 64);
      }

      if (
        !playerLicense &&
        (k.includes("license") ||
          k.includes("identifier") ||
          k.includes("steam") ||
          k.includes("discord"))
      ) {
        playerLicense = v.slice(0, 128);
      }
    }

    // Fallback regex extraction from full text
    const fullText = `${title ?? ""}\n${desc ?? ""}\n${content ?? ""}`;
    if (!playerLicense) {
      const m = fullText.match(
        /\b((?:license2?|steam|discord|fivem|char\d+):[a-zA-Z0-9_:-]+)\b/i,
      );
      if (m?.[1]) playerLicense = m[1].slice(0, 128);
    }
    if (!playerName && embed?.author?.name) {
      playerName = stripMarkdown(embed.author.name).slice(0, 128);
    }
    if (!playerName) {
      const nameMatch = fullText.match(
        /(?:ผู้เล่น|Player|Name|ชื่อ)\s*[:：]\s*([^\n|•]+)/i,
      );
      if (nameMatch?.[1]) playerName = stripMarkdown(nameMatch[1]).slice(0, 128);
    }
    if (!playerName && typeof item.username === "string" && item.username.trim()) {
      playerName = item.username.trim().slice(0, 128);
    }

    const row: Record<string, unknown> = {
      channel_id: defaultChannel?.id ?? null,
      category: defaultChannel?.slug ?? "general",
      level: inferLevelFromColor(embed?.color),
      action: title ? title.slice(0, 96) : "discord_webhook",
      message,
      player_name: playerName ?? "System",
      player_id: playerId,
      player_license: playerLicense,
      target_name: targetName,
      target_id: null,
      resource_name: sanitizeStr(embed?.footer?.text, 96) ?? "webhook",
      server_name: sanitizeStr(item.server_name, 96) ?? "Sun City RP",
      metadata: {
        discord_webhook: true,
        username: item.username ?? null,
        embed_title: title,
        embed_description: desc,
        embed_color: embed?.color ?? null,
        fields,
        footer: embed?.footer?.text ?? null,
      },
    };

    if (embed?.timestamp && !Number.isNaN(Date.parse(embed.timestamp))) {
      row.created_at = embed.timestamp;
    }

    return row;
  }

  // Structured JSON payload
  const message = sanitizeStr(item.message, 2000);
  if (!message) return null;
  const rawLevel = sanitizeStr(item.level, 16)?.toLowerCase() ?? "info";
  const level = VALID_LEVELS.has(rawLevel) ? rawLevel : "info";
  const category = (
    sanitizeStr(item.category, 48) ??
    defaultChannel?.slug ??
    "general"
  ).toLowerCase();
  const action = sanitizeStr(item.action, 96) ?? "event";
  const metadata =
    item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
      ? item.metadata
      : {};

  const row: Record<string, unknown> = {
    channel_id: defaultChannel?.id ?? null,
    category,
    level,
    action,
    message,
    player_name: sanitizeStr(item.player_name, 128) ?? "System",
    player_id: sanitizeStr(item.player_id, 64),
    player_license: sanitizeStr(item.player_license, 128),
    target_name: sanitizeStr(item.target_name, 128),
    target_id: sanitizeStr(item.target_id, 64),
    resource_name: sanitizeStr(item.resource_name, 96),
    server_name: sanitizeStr(item.server_name, 96) ?? "Sun City RP",
    metadata,
  };

  const ts = sanitizeStr(item.created_at, 40);
  if (ts && !Number.isNaN(Date.parse(ts))) {
    row.created_at = ts;
  }

  return row;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const url = new URL(req.url);
  const webhookToken = url.searchParams.get("token")?.trim() ?? "";

  let matchedChannel: { id: string; slug: string; name: string } | null = null;

  if (webhookToken) {
    // Mode 1: Per-card Discord-compatible Webhook URL (?token=...)
    const { data: ch, error: chErr } = await admin
      .from("fivem_log_channels")
      .select("id, slug, name")
      .eq("webhook_token", webhookToken)
      .maybeSingle();

    if (chErr || !ch) {
      return new Response(JSON.stringify({ error: "Invalid webhook token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    matchedChannel = ch;
  } else {
    // Mode 2: Global API key (x-api-key header)
    const expectedKey = Deno.env.get("FIVEM_LOG_API_KEY") ?? "";
    const providedKey = req.headers.get("x-api-key") ?? "";
    if (!expectedKey || !providedKey || !constantTimeEquals(providedKey, expectedKey)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawList: IncomingPayload[] = Array.isArray((body as { logs?: unknown })?.logs)
    ? ((body as { logs: IncomingPayload[] }).logs).slice(0, 100)
    : [body as IncomingPayload];

  // If no explicit channel from token, map category slug -> channel_id automatically
  let channelBySlug = new Map<string, string>();
  if (!matchedChannel) {
    const { data: allCh } = await admin
      .from("fivem_log_channels")
      .select("id, slug");
    for (const c of allCh ?? []) {
      channelBySlug.set(String(c.slug).toLowerCase(), String(c.id));
    }
  }

  const rows = rawList
    .map((item) => {
      const parsed = parseIncomingItem(item, matchedChannel);
      if (!parsed) return null;
      if (!parsed.channel_id && typeof parsed.category === "string") {
        parsed.channel_id = channelBySlug.get(parsed.category.toLowerCase()) ?? null;
      }
      return parsed;
    })
    .filter((r): r is Record<string, unknown> => r !== null);

  if (rows.length === 0) {
    return new Response(JSON.stringify({ error: "No valid log entries" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { error } = await admin.from("fivem_logs").insert(rows);
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Return 200 OK (Discord clients accept 200/204 cleanly)
  return new Response(JSON.stringify({ ok: true, inserted: rows.length }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
