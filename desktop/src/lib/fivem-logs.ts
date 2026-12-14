import { getSupabase } from "./supabase";
import type { UserProfile } from "./types";

export type FiveMLogLevel = "info" | "warn" | "error" | "critical";
export type FiveMLogTimeframe = "1h" | "today" | "7d" | "30d" | "all";

export interface FiveMLogRow {
  id: string;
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

export const FIVEM_LOG_CATEGORIES: Array<{
  slug: string;
  label: string;
  dotColor: string;
}> = [
  { slug: "", label: "ทั้งหมด", dotColor: "#18181B" },
  { slug: "economy", label: "การเงิน", dotColor: "#16A34A" },
  { slug: "inventory", label: "ไอเทม", dotColor: "#2563EB" },
  { slug: "combat", label: "คอมแบต/ฆ่า", dotColor: "#DC2626" },
  { slug: "admin", label: "แอดมิน", dotColor: "#7C3AED" },
  { slug: "connection", label: "เข้า-ออกเซิฟ", dotColor: "#0EA5E9" },
  { slug: "anticheat", label: "Anti-Cheat", dotColor: "#E11D48" },
  { slug: "vehicle", label: "ยานพาหนะ", dotColor: "#D97706" },
  { slug: "job", label: "อาชีพ", dotColor: "#0D9488" },
  { slug: "chat", label: "แชท", dotColor: "#6366F1" },
  { slug: "error", label: "Error", dotColor: "#B91C1C" },
  { slug: "general", label: "ทั่วไป", dotColor: "#71717A" },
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

function getTimeframeIso(tf: FiveMLogTimeframe): string | null {
  if (tf === "all") return null;
  const now = new Date();
  if (tf === "1h") {
    return new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  }
  if (tf === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  if (tf === "7d") {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
}

export async function fetchFiveMLogs(opts: {
  category?: string;
  level?: string;
  timeframe?: FiveMLogTimeframe;
  limit?: number;
}): Promise<FiveMLogRow[]> {
  const sb = getSupabase();
  let query = sb
    .from("fivem_logs")
    .select(
      "id, category, level, action, message, player_name, player_id, player_license, target_name, target_id, resource_name, server_name, metadata, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 300);

  if (opts.category) {
    query = query.eq("category", opts.category);
  }
  if (opts.level) {
    query = query.eq("level", opts.level);
  }
  const since = getTimeframeIso(opts.timeframe ?? "7d");
  if (since) {
    query = query.gte("created_at", since);
  }

  const { data, error } = await query;
  if (error) {
    if (error.message.includes("does not exist") || error.code === "42P01") {
      throw new Error(
        "ยังไม่ได้สร้างตาราง fivem_logs ใน Supabase กรุณารันไฟล์ 0008_fivem_logs.sql ใน Supabase SQL Editor ก่อนครับ",
      );
    }
    throw new Error(error.message);
  }

  return (data ?? []) as FiveMLogRow[];
}

export async function sendTestFiveMLog(user: UserProfile): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("fivem_logs").insert({
    category: "admin",
    level: "info",
    action: "desktop_test_ping",
    message: `ทดสอบระบบ FiveM Server Logs โดย ${user.display_name} — การเชื่อมต่อ Realtime ทำงานปกติ`,
    player_name: user.display_name,
    player_id: "0",
    player_license: `desktop:${user.username}`,
    resource_name: "suncity_logs",
    server_name: "Sun City RP",
    metadata: {
      tested_by: user.username,
      role: user.role,
      source: "Sun City Desktop",
    },
  });
  if (error) throw new Error(error.message);
}

export async function pruneOldFiveMLogs(daysToKeep = 30): Promise<number> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("prune_old_fivem_logs", {
    days_to_keep: daysToKeep,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}
