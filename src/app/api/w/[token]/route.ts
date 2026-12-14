import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_LEVELS = new Set(["info", "warn", "error", "critical"]);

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
  image?: { url?: string };
  thumbnail?: { url?: string };
  timestamp?: string;
}

interface IncomingPayload {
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
  content?: unknown;
  username?: unknown;
  embeds?: DiscordEmbed[];
}

function sanitizeStr(v: unknown, maxLen: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, maxLen);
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
  channel: { id: string; slug: string; name: string },
): Record<string, unknown> | null {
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

    const fullText = `${title ?? ""}\n${desc ?? ""}\n${content ?? ""}\n${fields.map((f) => `${f.name ?? ""}: ${f.value ?? ""}`).join("\n")}`;
    const identifiers: Record<string, string> = {};
    const idMatches = fullText.matchAll(
      /\b(license2?|steam|discord|fivem|char\d+):([a-zA-Z0-9_:-]+)\b/gi,
    );
    for (const m of idMatches) {
      const k = m[1].toLowerCase();
      if (!identifiers[k]) identifiers[k] = `${k}:${m[2]}`;
    }
    if (!playerLicense) {
      playerLicense =
        identifiers.license2 ||
        identifiers.license ||
        identifiers.steam ||
        identifiers.discord ||
        null;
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

    const imageUrl = sanitizeStr(embed?.image?.url, 1000);
    const thumbnailUrl = sanitizeStr(embed?.thumbnail?.url, 1000);

    // Auto-extract coordinates (vector3(x, y, z) or x, y, z) from embed text/fields
    let coords: string | null = null;
    let tpCmd: string | null = null;
    const vecMatch = fullText.match(
      /vector3\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/i,
    );
    if (vecMatch) {
      coords = `vector3(${vecMatch[1]}, ${vecMatch[2]}, ${vecMatch[3]})`;
      tpCmd = `/tp ${vecMatch[1]} ${vecMatch[2]} ${vecMatch[3]}`;
    }

    const row: Record<string, unknown> = {
      channel_id: channel.id,
      category: channel.slug,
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
        image_url: imageUrl,
        thumbnail_url: thumbnailUrl,
        coords,
        tp_cmd: tpCmd,
        identifiers,
        fields,
        footer: embed?.footer?.text ?? null,
      },
    };

    if (embed?.timestamp && !Number.isNaN(Date.parse(embed.timestamp))) {
      row.created_at = embed.timestamp;
    }

    return row;
  }

  const message = sanitizeStr(item.message, 2000);
  if (!message) return null;
  const rawLevel = sanitizeStr(item.level, 16)?.toLowerCase() ?? "info";
  const level = VALID_LEVELS.has(rawLevel) ? rawLevel : "info";
  const category = (sanitizeStr(item.category, 48) ?? channel.slug).toLowerCase();
  const action = sanitizeStr(item.action, 96) ?? "event";
  const metadata =
    item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
      ? item.metadata
      : {};

  const row: Record<string, unknown> = {
    channel_id: channel.id,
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

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const cleanToken = token?.trim() ?? "";
  if (!cleanToken) {
    return NextResponse.json({ error: "Missing webhook token" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const { data: channel, error: chErr } = await admin
    .from("fivem_log_channels")
    .select("id, slug, name")
    .eq("webhook_token", cleanToken)
    .maybeSingle();

  if (chErr || !channel) {
    return NextResponse.json({ error: "Invalid webhook token" }, { status: 401 });
  }

  const rawList: IncomingPayload[] = Array.isArray((body as { logs?: unknown })?.logs)
    ? ((body as { logs: IncomingPayload[] }).logs).slice(0, 100)
    : [body as IncomingPayload];

  const rows = rawList
    .map((item) => parseIncomingItem(item, channel))
    .filter((r): r is Record<string, unknown> => r !== null);

  if (rows.length === 0) {
    return NextResponse.json({ error: "No valid log entries" }, { status: 400 });
  }

  const { error } = await admin.from("fivem_logs").insert(rows);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, inserted: rows.length }, { status: 200 });
}
