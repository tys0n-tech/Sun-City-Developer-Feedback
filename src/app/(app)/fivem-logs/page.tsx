"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  FlaskConical,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  ListFilter,
  MapPin,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
  Terminal,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useApp } from "@/components/providers/app-providers";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";

type FiveMLogLevel = "info" | "warn" | "error" | "critical";
type FiveMLogTimeframe = "today" | "7d" | "30d" | "all";

interface FiveMLogChannel {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  webhook_token: string;
  created_at: string;
}

interface FiveMLogRow {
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

const COLOR_SWATCHES = [
  "#0EA5E9",
  "#16A34A",
  "#2563EB",
  "#DC2626",
  "#7C3AED",
  "#E11D48",
  "#D97706",
  "#0D9488",
];

const LEVEL_META: Record<FiveMLogLevel, { label: string; bg: string; text: string }> = {
  info: { label: "INFO", bg: "bg-[#007AFF]/10", text: "text-[#0066D6]" },
  warn: { label: "WARN", bg: "bg-[#FF9500]/12", text: "text-[#B25000]" },
  error: { label: "ERROR", bg: "bg-[#FF3B30]/12", text: "text-[#D70015]" },
  critical: { label: "CRITICAL", bg: "bg-[#991B1B]", text: "text-white" },
};

const TIMEFRAMES: Array<{ value: FiveMLogTimeframe; label: string }> = [
  { value: "today", label: "วันนี้" },
  { value: "7d", label: "7 วัน" },
  { value: "30d", label: "30 วัน" },
  { value: "all", label: "ทั้งหมด" },
];

const META_LABELS: Record<string, string> = {
  amount: "จำนวนเงิน",
  account: "บัญชี",
  item: "ไอเทม",
  count: "จำนวน",
  weapon: "อาวุธ",
  distance: "ระยะห่าง (เมตร)",
  reason: "เหตุผล",
  target_coords: "พิกัดเป้าหมาย",
  zone: "พื้นที่",
  plate: "ทะเบียนรถ",
  model: "รุ่นรถ",
  job: "อาชีพ",
  health: "เลือด (HP)",
  armor: "เกราะ (Armor)",
  ping: "Ping (ms)",
  footer: "สคริปต์ / Footer",
  embed_title: "หัวข้อ",
  embed_description: "รายละเอียดเพิ่มเติม",
};

const HIDDEN_META_KEYS = new Set([
  "discord_webhook",
  "embed_color",
  "fields",
  "identifiers",
  "image_url",
  "thumbnail_url",
  "tp_cmd",
  "coords",
]);

function formatExactTimeTh(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("th-TH", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function buildWebhookUrl(token: string): string {
  return `https://suncity.kaeosopha.com/api/w/${token}`;
}

export default function WebFiveMLogsPage() {
  const { user } = useApp();
  const { pushToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const canManage = user?.role === "super_admin" || user?.role === "developer";
  const selectedChannelId = searchParams.get("channel") || null;
  const selectedPlayerKey = searchParams.get("player") || null;

  const setSelectedChannelId = useCallback(
    (id: string | null) => {
      router.push(id ? `/fivem-logs?channel=${encodeURIComponent(id)}` : "/fivem-logs");
    },
    [router],
  );

  const setSelectedPlayerKey = useCallback(
    (player: string | null) => {
      const ch = searchParams.get("channel");
      if (!ch) router.push("/fivem-logs");
      else if (!player) router.push(`/fivem-logs?channel=${encodeURIComponent(ch)}`);
      else
        router.push(
          `/fivem-logs?channel=${encodeURIComponent(ch)}&player=${encodeURIComponent(player)}`,
        );
    },
    [router, searchParams],
  );

  const [channels, setChannels] = useState<FiveMLogChannel[]>([]);
  const [logs, setLogs] = useState<FiveMLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [channelViewTab, setChannelViewTab] = useState<"players" | "all">("players");
  const [q, setQ] = useState("");
  const [timeframe, setTimeframe] = useState<FiveMLogTimeframe>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rawJsonIds, setRawJsonIds] = useState<Record<string, boolean>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newColor, setNewColor] = useState(COLOR_SWATCHES[0]);
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sb = createBrowserSupabaseClient();
      const [chRes, logRes] = await Promise.all([
        sb
          .from("fivem_log_channels")
          .select("id, name, slug, description, color, webhook_token, created_at")
          .order("created_at", { ascending: true }),
        sb
          .from("fivem_logs")
          .select(
            "id, channel_id, category, level, action, message, player_name, player_id, player_license, target_name, target_id, resource_name, server_name, metadata, created_at",
          )
          .order("created_at", { ascending: false })
          .limit(600),
      ]);
      if (chRes.error) throw new Error(chRes.error.message);
      if (logRes.error) throw new Error(logRes.error.message);
      setChannels((chRes.data ?? []) as FiveMLogChannel[]);
      setLogs((logRes.data ?? []) as FiveMLogRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "โหลด FiveM Logs ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const sb = createBrowserSupabaseClient();
    const ch = sb
      .channel("web-fivem-logs-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "fivem_logs" },
        (payload) => {
          const row = payload.new as FiveMLogRow;
          if (!row?.id) return;
          setLogs((prev) => (prev.some((x) => x.id === row.id) ? prev : [row, ...prev].slice(0, 800)));
        },
      )
      .subscribe();
    return () => {
      void sb.removeChannel(ch);
    };
  }, []);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  const cardSummaries = useMemo(() => {
    return channels.map((ch) => {
      const chLogs = logs.filter(
        (l) =>
          l.channel_id === ch.id ||
          (!l.channel_id && l.category.toLowerCase() === ch.slug.toLowerCase()),
      );
      const players = new Set(chLogs.map((l) => (l.player_name?.trim() || "System").toLowerCase()));
      return {
        channel: ch,
        totalLogs: chLogs.length,
        uniquePlayers: players.size,
        latestAt: chLogs[0]?.created_at ?? null,
      };
    });
  }, [channels, logs]);

  const channelLogs = useMemo(() => {
    if (!selectedChannel) return [];
    const now = Date.now();
    const cutoff =
      timeframe === "today"
        ? new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()
        : timeframe === "7d"
          ? now - 7 * 24 * 60 * 60 * 1000
          : timeframe === "30d"
            ? now - 30 * 24 * 60 * 60 * 1000
            : null;
    return logs.filter((l) => {
      const belongs =
        l.channel_id === selectedChannel.id ||
        (!l.channel_id && l.category.toLowerCase() === selectedChannel.slug.toLowerCase());
      if (!belongs) return false;
      if (cutoff !== null && new Date(l.created_at).getTime() < cutoff) return false;
      return true;
    });
  }, [logs, selectedChannel, timeframe]);

  const channelPlayers = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        id: string | null;
        license: string | null;
        count: number;
        latestAt: string;
        latestMsg: string;
      }
    >();
    for (const l of channelLogs) {
      const name = l.player_name?.trim() || "System";
      const key = name.toLowerCase();
      const cur = map.get(key);
      if (!cur) {
        map.set(key, {
          key,
          name,
          id: l.player_id,
          license: l.player_license,
          count: 1,
          latestAt: l.created_at,
          latestMsg: l.message,
        });
      } else {
        cur.count += 1;
      }
    }
    const needle = q.trim().toLowerCase();
    return Array.from(map.values())
      .filter(
        (p) =>
          !needle ||
          p.name.toLowerCase().includes(needle) ||
          (p.id?.toLowerCase().includes(needle) ?? false) ||
          (p.license?.toLowerCase().includes(needle) ?? false),
      )
      .sort((a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime());
  }, [channelLogs, q]);

  const visibleLogs = useMemo(() => {
    let list = channelLogs;
    if (selectedPlayerKey) {
      list = list.filter(
        (l) => (l.player_name?.trim() || "System").toLowerCase() === selectedPlayerKey,
      );
    }
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (l) =>
        l.message.toLowerCase().includes(needle) ||
        l.action.toLowerCase().includes(needle) ||
        (l.player_name?.toLowerCase().includes(needle) ?? false) ||
        (l.player_license?.toLowerCase().includes(needle) ?? false),
    );
  }, [channelLogs, selectedPlayerKey, q]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    pushToast({ variant: "success", title: `คัดลอก ${label} แล้ว` });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    try {
      const sb = createBrowserSupabaseClient();
      const cleanSlug = (newSlug || newName)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const { error: err } = await sb.from("fivem_log_channels").insert({
        name: newName.trim(),
        slug: cleanSlug || `log-${Date.now()}`,
        description: newDesc.trim() || null,
        color: newColor,
        created_by: user.id,
      });
      if (err) throw new Error(err.message);
      setNewName("");
      setNewSlug("");
      setNewDesc("");
      setCreateOpen(false);
      pushToast({ variant: "success", title: "สร้างห้อง Log ใหม่แล้ว" });
      await loadAll();
    } catch (err) {
      pushToast({
        variant: "error",
        title: "สร้างห้อง Log ไม่สำเร็จ",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (ch: FiveMLogChannel) => {
    if (!window.confirm(`ต้องการลบห้อง "${ch.name}" ใช่หรือไม่?`)) return;
    const sb = createBrowserSupabaseClient();
    const { error: err } = await sb.from("fivem_log_channels").delete().eq("id", ch.id);
    if (err) {
      pushToast({ variant: "error", title: "ลบไม่สำเร็จ", description: err.message });
      return;
    }
    if (selectedChannelId === ch.id) setSelectedChannelId(null);
    pushToast({ variant: "success", title: `ลบห้อง "${ch.name}" แล้ว` });
    await loadAll();
  };

  const handleTest = async (ch: FiveMLogChannel) => {
    if (!user) return;
    const sb = createBrowserSupabaseClient();
    const { error: err } = await sb.from("fivem_logs").insert({
      channel_id: ch.id,
      category: ch.slug,
      level: "info",
      action: "webhook_test",
      message: `ทดสอบส่ง Log เข้าห้อง "${ch.name}" โดย ${user.display_name}`,
      player_name: user.display_name,
      player_id: "1",
      player_license: `license:test_${user.username}`,
      resource_name: "suncity_logs",
      server_name: "Sun City RP",
      metadata: {
        coords: "vector3(215.76, -810.12, 30.73)",
        tp_cmd: "/tp 215.76 -810.12 30.73",
        fields: [
          { name: "ผู้เล่น", value: user.display_name, inline: true },
          { name: "ห้อง Log", value: ch.name, inline: true },
        ],
      },
    });
    if (err) {
      pushToast({ variant: "error", title: "ส่ง Log ทดสอบไม่สำเร็จ", description: err.message });
      return;
    }
    pushToast({ variant: "success", title: `ส่ง Log ทดสอบเข้า "${ch.name}" แล้ว` });
  };

  const renderLogRow = (log: FiveMLogRow) => {
    const expanded = expandedId === log.id;
    const lvl = LEVEL_META[log.level] ?? LEVEL_META.info;
    const meta = (log.metadata ?? {}) as Record<string, unknown>;
    const fields = Array.isArray(meta.fields)
      ? (meta.fields as Array<{ name?: string; value?: string }>)
      : [];
    const coordsStr = typeof meta.coords === "string" && meta.coords ? meta.coords : null;
    const tpCmdStr = typeof meta.tp_cmd === "string" && meta.tp_cmd ? meta.tp_cmd : null;
    const imageUrl =
      typeof meta.image_url === "string" && meta.image_url
        ? meta.image_url
        : typeof meta.thumbnail_url === "string" && meta.thumbnail_url
          ? meta.thumbnail_url
          : null;
    const extraMeta = Object.entries(meta)
      .filter(([k, v]) => !HIDDEN_META_KEYS.has(k) && v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => ({ label: META_LABELS[k] || k, value: typeof v === "object" ? JSON.stringify(v) : String(v) }));

    return (
      <div key={log.id} className="bg-white">
        <button
          type="button"
          onClick={() => setExpandedId(expanded ? null : log.id)}
          className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-[#FAFAFB] cursor-pointer"
        >
          <span className="mt-1 text-[#A1A1AA]">
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cn("rounded-md px-1.5 py-0.5 text-[10px] font-bold", lvl.bg, lvl.text)}>
                {lvl.label}
              </span>
              <span className="text-xs font-semibold text-[#18181B]">{log.action}</span>
              {log.resource_name && (
                <span className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[10px] text-[#71717A]">
                  {log.resource_name}
                </span>
              )}
              {imageUrl && (
                <span className="inline-flex items-center gap-1 rounded bg-[#007AFF]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0066D6]">
                  <ImageIcon className="h-3 w-3" /> มีรูปภาพ
                </span>
              )}
            </div>
            <p className="text-[13px] font-medium text-[#18181B] break-words">{log.message}</p>
            <div className="flex flex-wrap gap-3 text-[11px] text-[#71717A]">
              {log.player_name && (
                <span>
                  ผู้เล่น: <strong className="text-[#18181B]">{log.player_name}</strong>
                  {log.player_id ? ` [ID: ${log.player_id}]` : ""}
                </span>
              )}
              {coordsStr && <span className="font-mono text-[#0066D6]">{coordsStr}</span>}
            </div>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-[#71717A]">
            {formatExactTimeTh(log.created_at)}
          </span>
        </button>

        {expanded && (
          <div className="border-t border-[#F4F4F5] bg-[#FAFAFB] px-6 py-4 space-y-3 text-xs">
            <div className="rounded-xl border border-black/[0.06] bg-white p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#71717A]">ข้อมูลผู้เล่น &amp; พิกัด</span>
                <button
                  type="button"
                  onClick={() => setRawJsonIds((p) => ({ ...p, [log.id]: !p[log.id] }))}
                  className="inline-flex items-center gap-1 text-[11px] text-[#71717A] hover:text-[#18181B] cursor-pointer"
                >
                  <Code2 className="h-3 w-3" /> {rawJsonIds[log.id] ? "ซ่อน JSON" : "JSON"}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                  <p className="text-[10px] text-[#71717A]">ผู้เล่น</p>
                  <p className="font-semibold text-[#18181B]">
                    {log.player_name || "System"} {log.player_id ? `(ID: ${log.player_id})` : ""}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                  <p className="text-[10px] text-[#71717A]">เวลาเกิดเหตุ</p>
                  <p className="inline-flex items-center gap-1 font-medium text-[#18181B]">
                    <Clock className="h-3 w-3 text-[#71717A]" /> {formatExactTimeTh(log.created_at)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                  <p className="text-[10px] text-[#71717A]">เซิฟเวอร์ / สคริปต์</p>
                  <p className="inline-flex items-center gap-1 font-medium text-[#18181B]">
                    <Server className="h-3 w-3 text-[#71717A]" /> {log.server_name} · {log.resource_name || "webhook"}
                  </p>
                </div>
              </div>
              {coordsStr && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#007AFF]/20 bg-[#007AFF]/[0.05] px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] font-semibold text-[#18181B]">
                    <MapPin className="h-3.5 w-3.5 text-[#007AFF]" /> {coordsStr}
                  </span>
                  {tpCmdStr && (
                    <button
                      type="button"
                      onClick={() => copyText(tpCmdStr, "คำสั่งวาร์ป")}
                      className="rounded-md bg-[#007AFF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0066D6] cursor-pointer"
                    >
                      คัดลอก {tpCmdStr}
                    </button>
                  )}
                </div>
              )}
              {log.player_license && (
                <button
                  type="button"
                  onClick={() => copyText(log.player_license!, "License")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#F8F8FA] px-2.5 py-1 font-mono text-[11px] text-[#0066D6] cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> {log.player_license}
                </button>
              )}
            </div>

            {(fields.length > 0 || extraMeta.length > 0) && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {fields.map((f, i) => (
                  <div key={`f-${i}`} className="rounded-lg border border-black/[0.06] bg-white px-3 py-2">
                    <p className="text-[10.5px] text-[#71717A]">{f.name || "-"}</p>
                    <p className="font-semibold text-[#18181B]">{f.value || "-"}</p>
                  </div>
                ))}
                {extraMeta.map((m, i) => (
                  <div key={`m-${i}`} className="rounded-lg border border-black/[0.06] bg-white px-3 py-2">
                    <p className="text-[10.5px] text-[#71717A]">{m.label}</p>
                    <p className="font-semibold text-[#18181B]">{m.value}</p>
                  </div>
                ))}
              </div>
            )}

            {imageUrl && (
              <a href={imageUrl} target="_blank" rel="noreferrer" className="inline-block">
                <img src={imageUrl} alt={log.action} className="max-h-64 rounded-xl border border-black/[0.08]" />
              </a>
            )}

            {rawJsonIds[log.id] && (
              <pre className="max-h-56 overflow-auto rounded-xl bg-[#18181B] p-3 font-mono text-[11px] text-[#E4E4E7]">
                {JSON.stringify(log, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-[#71717A]">
            <button type="button" onClick={() => setSelectedChannelId(null)} className="hover:text-[#18181B] cursor-pointer">
              FiveM Logs
            </button>
            {selectedChannel && (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                <button type="button" onClick={() => setSelectedPlayerKey(null)} className="hover:text-[#18181B] cursor-pointer">
                  {selectedChannel.name}
                </button>
              </>
            )}
            {selectedPlayerKey && (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                <span className="font-semibold text-[#18181B]">{selectedPlayerKey}</span>
              </>
            )}
          </div>
          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.03em] text-[#1D1D1F]">
            {selectedChannel ? selectedChannel.name : "FiveM Server Logs"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedChannel && (
            <button
              type="button"
              onClick={() => router.back()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#D2D2D7] bg-white px-3 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> ย้อนกลับ
            </button>
          )}
          {canManage && !selectedChannel && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[#007AFF] px-3.5 text-xs font-medium text-white hover:bg-[#0066D6] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> สร้างห้อง Log ใหม่
            </button>
          )}
          {canManage && selectedChannel && (
            <button
              type="button"
              onClick={() => copyText(buildWebhookUrl(selectedChannel.webhook_token), "Webhook URL")}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#D2D2D7] bg-white px-3 text-xs font-medium text-[#0066D6] hover:bg-[#F5F5F7] cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" /> คัดลอก Webhook URL
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#D2D2D7] bg-white px-3 text-xs font-medium text-[#1D1D1F] hover:bg-[#F5F5F7] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> รีเฟรช
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#FF3B30]/30 bg-[#FF3B30]/[0.05] p-4 text-xs text-[#D70015]">
          {error}
        </div>
      )}

      {!selectedChannel ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cardSummaries.map(({ channel: ch, totalLogs, uniquePlayers }) => (
            <div
              key={ch.id}
              onClick={() => setSelectedChannelId(ch.id)}
              className="apple-surface flex flex-col justify-between rounded-[18px] bg-white p-5 transition-all hover:-translate-y-[1px] hover:border-[#D2D2D7] cursor-pointer"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white"
                      style={{ backgroundColor: ch.color || "#007AFF" }}
                    >
                      <Terminal className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-[15px] font-semibold text-[#18181B]">{ch.name}</h3>
                      <p className="font-mono text-[11px] text-[#A1A1AA]">#{ch.slug}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[#A1A1AA]" />
                </div>
                {ch.description && <p className="mt-2 line-clamp-2 text-xs text-[#71717A]">{ch.description}</p>}
                <div className="mt-3 flex gap-2 text-[11px]">
                  <span className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 font-semibold text-[#18181B]">
                    {uniquePlayers} รายชื่อ
                  </span>
                  <span className="rounded-full bg-[#F4F4F5] px-2.5 py-0.5 font-medium text-[#52525B]">
                    {totalLogs} Logs
                  </span>
                </div>
              </div>
              {canManage && (
                <div
                  className="mt-4 flex items-center justify-between border-t border-[#F4F4F5] pt-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => copyText(buildWebhookUrl(ch.webhook_token), `Webhook (${ch.name})`)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#007AFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#0066D6] cursor-pointer"
                  >
                    <Link2 className="h-3 w-3" /> คัดลอก Webhook
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleTest(ch)}
                      className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F4F5] cursor-pointer"
                      title="ทดสอบส่ง Log"
                    >
                      <FlaskConical className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(ch)}
                      className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-[#FF3B30] cursor-pointer"
                      title="ลบห้อง"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : !selectedPlayerKey ? (
        <div className="space-y-4">
          <div className="apple-surface flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-white p-3.5">
            <div className="flex flex-wrap gap-2">
              <div className="inline-flex rounded-[10px] bg-[#F4F4F5] p-0.5">
                <button
                  type="button"
                  onClick={() => setChannelViewTab("players")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-xs font-medium cursor-pointer",
                    channelViewTab === "players" ? "bg-white text-[#18181B]" : "text-[#71717A]",
                  )}
                >
                  <Users className="h-3.5 w-3.5" /> รายชื่อทั้งหมด ({channelPlayers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setChannelViewTab("all")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-xs font-medium cursor-pointer",
                    channelViewTab === "all" ? "bg-white text-[#18181B]" : "text-[#71717A]",
                  )}
                >
                  <ListFilter className="h-3.5 w-3.5" /> Log รวม ({channelLogs.length})
                </button>
              </div>
              <div className="inline-flex rounded-[10px] bg-[#F4F4F5] p-0.5">
                {TIMEFRAMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setTimeframe(t.value)}
                    className={cn(
                      "rounded-[7px] px-2.5 py-1 text-xs font-medium cursor-pointer",
                      timeframe === t.value ? "bg-white text-[#18181B]" : "text-[#71717A]",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหาชื่อ, ID, License..."
                className="apple-input h-9 w-full pl-8 pr-7 text-xs"
              />
              {q && (
                <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer">
                  <X className="h-3.5 w-3.5 text-[#86868B]" />
                </button>
              )}
            </div>
          </div>

          {channelViewTab === "players" ? (
            channelPlayers.length === 0 ? (
              <div className="apple-surface rounded-[18px] bg-white p-10 text-center text-xs text-[#71717A]">
                <Radio className="mx-auto mb-2 h-6 w-6 text-[#A1A1AA]" />
                ยังไม่มี Log ในห้องนี้
              </div>
            ) : (
              <div className="apple-surface overflow-hidden divide-y divide-[#F4F4F5] rounded-[18px] bg-white">
                {channelPlayers.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setSelectedPlayerKey(p.key)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#FAFAFB] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: selectedChannel.color || "#007AFF" }}
                      >
                        <User className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#18181B]">
                          {p.name} {p.id ? <span className="font-mono text-xs text-[#71717A]">ID: {p.id}</span> : null}
                        </p>
                        <p className="truncate text-xs text-[#71717A]">{p.latestMsg}</p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#18181B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      {p.count} Logs
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="apple-surface overflow-hidden divide-y divide-[#F4F4F5] rounded-[18px] bg-white">
              {visibleLogs.map(renderLogRow)}
            </div>
          )}
        </div>
      ) : (
        <div className="apple-surface overflow-hidden divide-y divide-[#F4F4F5] rounded-[18px] bg-white">
          {visibleLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#71717A]">ไม่พบ Log</div>
          ) : (
            visibleLogs.map(renderLogRow)
          )}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" onClick={() => setCreateOpen(false)}>
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[20px] border border-[#E5E5EA] bg-white p-6 space-y-3.5 shadow-2xl"
          >
            <h3 className="text-base font-semibold text-[#18181B]">สร้างห้อง Log ใหม่</h3>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="ชื่อห้อง Log (เช่น เปิดกาชา)"
              className="apple-input h-10 w-full px-3 text-sm"
            />
            <input
              type="text"
              required
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              placeholder="รหัส Slug (เช่น gacha)"
              className="apple-input h-10 w-full px-3 font-mono text-sm"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="คำอธิบาย (ไม่บังคับ)"
              className="apple-input h-10 w-full px-3 text-sm"
            />
            <div className="flex gap-2">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  className={cn("h-7 w-7 rounded-full cursor-pointer", newColor === c && "ring-2 ring-[#18181B] ring-offset-2")}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border px-3 py-1.5 text-xs cursor-pointer">
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1 rounded-lg bg-[#007AFF] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" /> สร้างห้อง Log
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
