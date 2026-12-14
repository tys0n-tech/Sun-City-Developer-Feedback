import { getSupabase } from "./supabase";
import type { UserProfile } from "./types";

export type FiveMLogLevel = "info" | "warn" | "error" | "critical";
export type FiveMLogTimeframe = "today" | "7d" | "30d" | "all";

export interface FiveMLogChannel {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  webhook_token: string;
  created_by: string | null;
  created_at: string;
}

export interface FiveMLogRow {
  id: string;
  channel_id: string | null;
  category: string;
  level: FiveMLogLevel;
  action: string;
  message: string;
  player_name: string | null;
  player_id: string | null;
  player_license: string | null;
  target_name: string | null;
  target_id: string | null;
  resource_name: string | null;
  server_name: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ChannelCardSummary {
  channel: FiveMLogChannel;
  totalLogs: number;
  uniquePlayers: number;
  latestAt: string | null;
  latestMessage: string | null;
}

export interface ChannelPlayerSummary {
  playerKey: string;
  playerName: string;
  playerId: string | null;
  playerLicense: string | null;
  logCount: number;
  latestAt: string;
  latestMessage: string;
  latestLevel: FiveMLogLevel;
}

export const CHANNEL_COLOR_SWATCHES = [
  "#0EA5E9",
  "#16A34A",
  "#2563EB",
  "#DC2626",
  "#7C3AED",
  "#E11D48",
  "#D97706",
  "#0D9488",
];

export const FIVEM_LOG_LEVEL_META: Record<
  FiveMLogLevel,
  { label: string; bgClass: string; textClass: string; dotColor: string }
> = {
  info: {
    label: "INFO",
    bgClass: "bg-[#007AFF]/10",
    textClass: "text-[#0066D6]",
    dotColor: "#007AFF",
  },
  warn: {
    label: "WARN",
    bgClass: "bg-[#FF9500]/12",
    textClass: "text-[#B25000]",
    dotColor: "#FF9500",
  },
  error: {
    label: "ERROR",
    bgClass: "bg-[#FF3B30]/12",
    textClass: "text-[#D70015]",
    dotColor: "#FF3B30",
  },
  critical: {
    label: "CRITICAL",
    bgClass: "bg-[#991B1B]",
    textClass: "text-white",
    dotColor: "#FFFFFF",
  },
};

export function buildChannelWebhookUrl(webhookToken: string): string {
  const baseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(
    /\/+$/,
    "",
  );
  if (!baseUrl) return `https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest?token=${webhookToken}`;
  return `${baseUrl}/functions/v1/fivem-log-ingest?token=${webhookToken}`;
}

function getTimeframeIso(tf: FiveMLogTimeframe): string | null {
  if (tf === "all") return null;
  const now = new Date();
  if (tf === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  if (tf === "7d") {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
}

export async function fetchFiveMLogChannels(): Promise<FiveMLogChannel[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("fivem_log_channels")
    .select("id, name, slug, description, color, webhook_token, created_by, created_at")
    .order("created_at", { ascending: true });

  if (error) {
    if (error.message.includes("does not exist") || error.code === "42P01") {
      throw new Error(
        "ยังไม่ได้สร้างตาราง fivem_log_channels ใน Supabase กรุณารันไฟล์ 0009_fivem_log_channels.sql ใน Supabase SQL Editor ก่อนครับ",
      );
    }
    throw new Error(error.message);
  }
  return (data ?? []) as FiveMLogChannel[];
}

export async function createFiveMLogChannel(
  user: UserProfile,
  input: {
    name: string;
    slug: string;
    description?: string;
    color: string;
  },
): Promise<FiveMLogChannel> {
  const sb = getSupabase();
  const cleanSlug = input.slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!input.name.trim()) throw new Error("กรุณากรอกชื่อห้อง Log");
  if (!cleanSlug) throw new Error("กรุณากรอกรหัส Slug (ภาษาอังกฤษหรือตัวเลข)");

  const { data, error } = await sb
    .from("fivem_log_channels")
    .insert({
      name: input.name.trim(),
      slug: cleanSlug,
      description: input.description?.trim() || null,
      color: input.color || "#007AFF",
      created_by: user.id,
    })
    .select("id, name, slug, description, color, webhook_token, created_by, created_at")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "สร้างห้อง Log ไม่สำเร็จ");
  }
  return data as FiveMLogChannel;
}

export async function deleteFiveMLogChannel(channelId: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from("fivem_log_channels")
    .delete()
    .eq("id", channelId);
  if (error) throw new Error(error.message);
}

export async function fetchFiveMLogs(opts: {
  channelId?: string;
  channelSlug?: string;
  timeframe?: FiveMLogTimeframe;
  limit?: number;
}): Promise<FiveMLogRow[]> {
  const sb = getSupabase();
  let query = sb
    .from("fivem_logs")
    .select(
      "id, channel_id, category, level, action, message, player_name, player_id, player_license, target_name, target_id, resource_name, server_name, metadata, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 500);

  if (opts.channelId && opts.channelSlug) {
    query = query.or(
      `channel_id.eq.${opts.channelId},and(channel_id.is.null,category.eq.${opts.channelSlug})`,
    );
  } else if (opts.channelId) {
    query = query.eq("channel_id", opts.channelId);
  }

  const since = getTimeframeIso(opts.timeframe ?? "all");
  if (since) {
    query = query.gte("created_at", since);
  }

  const { data, error } = await query;
  if (error) {
    if (error.message.includes("does not exist") || error.code === "42P01") {
      throw new Error(
        "ยังไม่ได้สร้างตาราง fivem_logs ใน Supabase กรุณารันไฟล์ 0008_fivem_logs.sql และ 0009_fivem_log_channels.sql ก่อนครับ",
      );
    }
    throw new Error(error.message);
  }

  return (data ?? []) as FiveMLogRow[];
}

export function buildChannelCardSummaries(
  channels: FiveMLogChannel[],
  allLogs: FiveMLogRow[],
): ChannelCardSummary[] {
  return channels.map((ch) => {
    const chLogs = allLogs.filter(
      (l) =>
        l.channel_id === ch.id ||
        (!l.channel_id && l.category.toLowerCase() === ch.slug.toLowerCase()),
    );
    const playerSet = new Set<string>();
    for (const l of chLogs) {
      const p = (l.player_name?.trim() || "System").toLowerCase();
      playerSet.add(p);
    }
    return {
      channel: ch,
      totalLogs: chLogs.length,
      uniquePlayers: playerSet.size,
      latestAt: chLogs[0]?.created_at ?? null,
      latestMessage: chLogs[0]?.message ?? null,
    };
  });
}

export function groupChannelLogsByPlayer(
  logs: FiveMLogRow[],
): ChannelPlayerSummary[] {
  const map = new Map<string, ChannelPlayerSummary>();
  for (const l of logs) {
    const name = l.player_name?.trim() || "System";
    const key = name.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        playerKey: key,
        playerName: name,
        playerId: l.player_id,
        playerLicense: l.player_license,
        logCount: 1,
        latestAt: l.created_at,
        latestMessage: l.message,
        latestLevel: l.level,
      });
    } else {
      existing.logCount += 1;
      if (!existing.playerId && l.player_id) existing.playerId = l.player_id;
      if (!existing.playerLicense && l.player_license) {
        existing.playerLicense = l.player_license;
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime(),
  );
}

export async function sendTestLogToChannel(
  user: UserProfile,
  channel: FiveMLogChannel,
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("fivem_logs").insert({
    channel_id: channel.id,
    category: channel.slug,
    level: "info",
    action: "webhook_test",
    message: `ทดสอบส่ง Log เข้าห้อง "${channel.name}" โดย ${user.display_name}`,
    player_name: user.display_name,
    player_id: "1",
    player_license: `license:test_${user.username}`,
    resource_name: "suncity_logs",
    server_name: "Sun City RP",
    metadata: {
      discord_webhook: true,
      embed_title: `ทดสอบห้อง ${channel.name}`,
      fields: [
        { name: "ผู้เล่น", value: user.display_name, inline: true },
        { name: "ห้อง Log", value: channel.name, inline: true },
        { name: "สถานะ", value: "เชื่อมต่อ Webhook สำเร็จ", inline: false },
      ],
    },
  });
  if (error) throw new Error(error.message);
}
