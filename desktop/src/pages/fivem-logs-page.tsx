import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
  Shield,
  Terminal,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { useApp } from "@/context/app-context";
import { getSupabase } from "@/lib/supabase";
import { fetchWithSWR, getCached, invalidateCache } from "@/lib/cache";
import {
  CHANNEL_COLOR_SWATCHES,
  FIVEM_LOG_LEVEL_META,
  buildChannelCardSummaries,
  buildChannelWebhookUrl,
  createFiveMLogChannel,
  deleteFiveMLogChannel,
  fetchFiveMLogChannels,
  fetchFiveMLogs,
  groupChannelLogsByPlayer,
  sendTestLogToChannel,
  type FiveMLogChannel,
  type FiveMLogLevel,
  type FiveMLogRow,
  type FiveMLogTimeframe,
} from "@/lib/fivem-logs";
import { Button, Card, EmptyState, ImageLightbox, Modal, Skeleton, useToast } from "@/components/ui";
import { AppleSelect } from "@/components/select";
import { formatRelativeTimeTh } from "@/lib/format";
import { cn } from "@/lib/cn";

const TIMEFRAME_OPTIONS: Array<{ value: FiveMLogTimeframe; label: string }> = [
  { value: "today", label: "วันนี้" },
  { value: "7d", label: "7 วัน" },
  { value: "30d", label: "30 วัน" },
  { value: "all", label: "ทั้งหมด" },
];

const ANTI_DUMP_PROMPT = `ช่วยแก้ไขระบบ Log ของสคริปต์ FiveM นี้ให้ส่งเข้า Sun City Webhook (รูปแบบเดียวกับ Discord Webhook) และป้องกันการ Dump 100% ตามกฎต่อไปนี้:

1. ย้ายโค้ดส่ง Log ทั้งหมดมาอยู่ฝั่ง Server เท่านั้น (server_scripts) ห้ามมี Webhook URL, API Key หรือ PerformHttpRequest อยู่ใน client_scripts, shared_scripts หรือ config.lua ที่ฝั่ง Client โหลดได้โดยเด็ดขาด
2. ห้าม Hardcode ลิ้งค์ Webhook ลงในไฟล์ Lua โดยตรง ให้ดึงจาก server.cfg ด้วย GetConvar('suncity_wh_<ชื่อห้อง>', '') และใน server.cfg ใช้คำสั่ง set เท่านั้น ห้ามใช้ setr เพื่อไม่ให้ฝั่ง Client อ่านค่าได้ผ่าน Dumper
3. หากมีการเรียกจากฝั่ง Client ให้ส่งผ่าน TriggerServerEvent โดยห้ามเชื่อชื่อผู้เล่น/จำนวนเงิน/ไอเทมที่ส่งมาจาก Client — ให้ใช้ local src = source แล้วดึงชื่อผู้เล่น (GetPlayerName(src)), License (GetPlayerIdentifiers(src)) และข้อมูลจริงจากฝั่ง Server เท่านั้น พร้อมใส่ Rate Limit กันสแปม
4. รูปแบบ Payload ใช้ Discord Webhook JSON (embeds + fields) ได้เหมือนเดิม โดยบังคับให้มี field แสดง "ผู้เล่น", "ID", และ "License" เสมอ เพื่อให้ Sun City Desktop จัดกลุ่มตามรายชื่อผู้เล่นในแต่ละ Card ได้แม่นยำ
5. รวมศูนย์การส่งผ่าน exports['suncity_logs']:SendWebhook('<slug>', payload) ใน resource suncity_logs (server_only 'yes') ซึ่งตัว Dump ฝั่ง Client ไม่สามารถดึงซอร์สโค้ดหรือ Webhook URL ออกไปได้`;

const META_LABELS: Record<string, string> = {
  amount: "จำนวนเงิน",
  account: "บัญชี",
  item: "ไอเทม",
  count: "จำนวน",
  weapon: "อาวุธ",
  distance: "ระยะห่าง (เมตร)",
  reason: "เหตุผล",
  coords: "จุดเกิดเหตุ (พิกัด)",
  target_coords: "พิกัดเป้าหมาย",
  zone: "พื้นที่",
  plate: "ทะเบียนรถ",
  model: "รุ่นรถ",
  job: "อาชีพ",
  health: "เลือด (HP)",
  armor: "เกราะ (Armor)",
  ping: "Ping (ms)",
  source: "แหล่งที่มา",
  footer: "สคริปต์ / Footer",
  username: "ชื่อผู้ส่ง Webhook",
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

function LogEntryCard({
  log,
  expanded,
  onToggle,
  onCopy,
  onOpenImage,
}: {
  log: FiveMLogRow;
  expanded: boolean;
  onToggle: () => void;
  onCopy: (text: string, label: string) => void;
  onOpenImage: (url: string, title: string) => void;
}) {
  const [showRawJson, setShowRawJson] = useState(false);

  const lvl =
    FIVEM_LOG_LEVEL_META[log.level as FiveMLogLevel] ?? FIVEM_LOG_LEVEL_META.info;
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  const embedFields = Array.isArray(meta.fields)
    ? (meta.fields as Array<{ name?: string; value?: string; inline?: boolean }>)
    : [];
  const identifiers =
    meta.identifiers && typeof meta.identifiers === "object" && !Array.isArray(meta.identifiers)
      ? (meta.identifiers as Record<string, string>)
      : {};
  const imageUrl =
    typeof meta.image_url === "string" && meta.image_url
      ? meta.image_url
      : typeof meta.thumbnail_url === "string" && meta.thumbnail_url
        ? meta.thumbnail_url
        : null;
  const coordsStr = typeof meta.coords === "string" && meta.coords ? meta.coords : null;
  const tpCmdStr = typeof meta.tp_cmd === "string" && meta.tp_cmd ? meta.tp_cmd : null;

  // Build extra human-readable metadata pairs (excluding internal/duplicate keys)
  const extraMetaRows = Object.entries(meta)
    .filter(([k, v]) => !HIDDEN_META_KEYS.has(k) && v !== null && v !== undefined && String(v).trim() !== "")
    .map(([k, v]) => ({
      label: META_LABELS[k] || k,
      value: typeof v === "object" ? JSON.stringify(v) : String(v),
    }));

  // Combine all identifiers (from metadata.identifiers + player_license)
  const identifierEntries: Array<{ key: string; value: string }> = [];
  for (const [k, v] of Object.entries(identifiers)) {
    if (v) identifierEntries.push({ key: k.toUpperCase(), value: String(v) });
  }
  if (
    log.player_license &&
    !identifierEntries.some((x) => x.value === log.player_license)
  ) {
    identifierEntries.unshift({ key: "LICENSE", value: log.player_license });
  }

  const accentColor =
    log.level === "critical" || log.level === "error"
      ? "#EF4444"
      : log.level === "warn"
        ? "#F59E0B"
        : "#007AFF";

  const buildSummaryText = () => {
    const lines = [
      `[${lvl.label}] ${log.action} (${formatExactTimeTh(log.created_at)})`,
      `รายละเอียด: ${log.message}`,
      log.player_name
        ? `ผู้เล่น: ${log.player_name}${log.player_id ? ` [ID: ${log.player_id}]` : ""}`
        : null,
      log.target_name ? `เป้าหมาย: ${log.target_name}` : null,
      log.player_license ? `License: ${log.player_license}` : null,
      ...embedFields.map((f) => `${f.name ?? "-"}: ${f.value ?? "-"}`),
    ].filter(Boolean);
    return lines.join("\n");
  };

  return (
    <div className="perf-card relative bg-white">
      {/* Subtle left severity bar */}
      <div
        className="absolute bottom-0 left-0 top-0 w-[3px]"
        style={{ backgroundColor: accentColor }}
      />

      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-start gap-3 py-3.5 pl-4 pr-4 text-left transition-colors hover:bg-[#FAFAFB] cursor-pointer"
      >
        <span className="mt-1 text-[#A1A1AA]">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide",
                lvl.bgClass,
                lvl.textClass,
              )}
            >
              {lvl.label}
            </span>
            <span className="text-[12px] font-semibold text-[#18181B]">
              {log.action}
            </span>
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

          <p className="text-[13px] font-medium leading-snug text-[#18181B] break-words">
            {log.message}
          </p>

          {/* Compact summary chips */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#71717A]">
            {log.player_name && (
              <span>
                ผู้เล่น:{" "}
                <strong className="font-semibold text-[#18181B]">
                  {log.player_name}
                </strong>
                {log.player_id ? ` [ID: ${log.player_id}]` : ""}
              </span>
            )}
            {log.target_name && (
              <span>
                เป้าหมาย:{" "}
                <strong className="font-semibold text-[#18181B]">
                  {log.target_name}
                </strong>
              </span>
            )}
            {embedFields.slice(0, 3).map((f, i) => (
              <span key={i} className="truncate max-w-[220px]">
                {f.name}: <strong className="font-medium text-[#3F3F46]">{f.value}</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-[11px] font-semibold text-[#3F3F46]">
            {formatRelativeTimeTh(log.created_at)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-[#A1A1AA]">
            {formatExactTimeTh(log.created_at)}
          </p>
        </div>
      </button>

      {/* Human-Friendly Detailed Inspector (NO ugly black JSON by default!) */}
      {expanded && (
        <div className="border-t border-[#F4F4F5] bg-[#FAFAFB] px-5 py-4 pl-10 space-y-4 text-xs">
          {/* 1. Player & Identifiers Section */}
          <div className="rounded-[12px] border border-black/[0.06] bg-white p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                ข้อมูลผู้เล่น &amp; ตัวตน (Identifiers)
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onCopy(buildSummaryText(), "สรุป Log")}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-[#FAFAFB] px-2.5 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F4F4F5] cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> คัดลอกสรุป
                </button>
                <button
                  type="button"
                  onClick={() => setShowRawJson((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#18181B] cursor-pointer"
                >
                  <Code2 className="h-3 w-3" /> {showRawJson ? "ซ่อน JSON" : "JSON"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                <p className="text-[10px] text-[#71717A]">ผู้เล่น (Source)</p>
                <p className="mt-0.5 font-semibold text-[#18181B]">
                  {log.player_name || "System"}
                  {log.player_id ? ` (ID: ${log.player_id})` : ""}
                </p>
              </div>
              {log.target_name && (
                <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                  <p className="text-[10px] text-[#71717A]">เป้าหมาย (Target)</p>
                  <p className="mt-0.5 font-semibold text-[#18181B]">
                    {log.target_name}
                    {log.target_id ? ` (ID: ${log.target_id})` : ""}
                  </p>
                </div>
              )}
              <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                <p className="text-[10px] text-[#71717A]">เวลาเกิดเหตุ</p>
                <p className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#18181B]">
                  <Clock className="h-3 w-3 text-[#71717A]" />
                  {formatExactTimeTh(log.created_at)}
                </p>
              </div>
              <div className="rounded-lg bg-[#FAFAFB] px-3 py-2">
                <p className="text-[10px] text-[#71717A]">เซิฟเวอร์ / สคริปต์</p>
                <p className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#18181B]">
                  <Server className="h-3 w-3 text-[#71717A]" />
                  {log.server_name} · {log.resource_name || "webhook"}
                </p>
              </div>
            </div>

            {coordsStr && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#007AFF]/20 bg-[#007AFF]/[0.05] px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#007AFF]" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium text-[#0066D6]">จุดเกิดเหตุ (พิกัด)</p>
                    <p className="truncate font-mono text-[11.5px] font-semibold text-[#18181B]">
                      {coordsStr}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCopy(coordsStr, "พิกัด")}
                    className="inline-flex items-center gap-1 rounded-md border border-black/[0.08] bg-white px-2 py-1 text-[10.5px] font-medium text-[#18181B] hover:bg-[#F4F4F5] cursor-pointer"
                  >
                    <Copy className="h-3 w-3" /> คัดลอกพิกัด
                  </button>
                  {tpCmdStr && (
                    <button
                      type="button"
                      onClick={() => onCopy(tpCmdStr, "คำสั่งวาร์ป")}
                      className="inline-flex items-center gap-1 rounded-md bg-[#007AFF] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#0066D6] cursor-pointer"
                    >
                      <MapPin className="h-3 w-3" /> คัดลอก {tpCmdStr}
                    </button>
                  )}
                </div>
              </div>
            )}

            {identifierEntries.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {identifierEntries.map((id) => (
                  <button
                    key={`${id.key}-${id.value}`}
                    type="button"
                    onClick={() => onCopy(id.value, id.key)}
                    title="คลิกเพื่อคัดลอก"
                    className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.07] bg-[#F8F8FA] px-2.5 py-1 text-[11px] transition-colors hover:border-[#007AFF]/40 hover:bg-[#007AFF]/[0.06] cursor-pointer"
                  >
                    <span className="font-semibold text-[#52525B]">{id.key}</span>
                    <span className="font-mono text-[#0066D6]">{id.value}</span>
                    <Copy className="h-2.5 w-2.5 text-[#A1A1AA]" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Structured Event Details (Discord Embed Fields + Extra Metadata) */}
          {(embedFields.length > 0 || extraMetaRows.length > 0) && (
            <div className="rounded-[12px] border border-black/[0.06] bg-white p-3.5 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                รายละเอียดเหตุการณ์
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {embedFields.map((f, idx) => (
                  <div
                    key={`field-${idx}`}
                    className="rounded-lg border border-black/[0.05] bg-[#FAFAFB] px-3 py-2"
                  >
                    <p className="text-[10.5px] font-medium text-[#71717A]">
                      {f.name || "-"}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] font-semibold text-[#18181B]">
                      {f.value || "-"}
                    </p>
                  </div>
                ))}
                {extraMetaRows.map((m, idx) => (
                  <div
                    key={`meta-${idx}`}
                    className="rounded-lg border border-black/[0.05] bg-[#FAFAFB] px-3 py-2"
                  >
                    <p className="text-[10.5px] font-medium text-[#71717A]">
                      {m.label}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] font-semibold text-[#18181B]">
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Embedded Screenshot / Image Preview */}
          {imageUrl && (
            <div className="rounded-[12px] border border-black/[0.06] bg-white p-3.5 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#71717A]">
                ภาพประกอบ / Screenshot
              </p>
              <button
                type="button"
                onClick={() => onOpenImage(imageUrl, log.action || "Screenshot")}
                className="group relative overflow-hidden rounded-[10px] border border-black/[0.08] bg-[#F4F4F5] cursor-pointer"
              >
                <img
                  src={imageUrl}
                  alt={log.action}
                  loading="lazy"
                  className="max-h-64 w-auto object-contain transition-transform duration-150 group-hover:scale-[1.02]"
                />
              </button>
            </div>
          )}

          {/* 4. Optional Raw JSON (Hidden by default — for Developers only) */}
          {showRawJson && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#71717A]">
                  ข้อมูลดิบ (Raw JSON)
                </span>
                <button
                  type="button"
                  onClick={() => onCopy(JSON.stringify(log, null, 2), "JSON")}
                  className="text-[11px] font-medium text-[#007AFF] hover:underline cursor-pointer"
                >
                  คัดลอก JSON
                </button>
              </div>
              <pre className="max-h-56 overflow-auto rounded-[10px] bg-[#18181B] p-3 font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
                {JSON.stringify(log, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function FiveMLogsPage() {
  const { user } = useApp();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const canManageChannels =
    user?.role === "super_admin" || user?.role === "developer";

  // 3-Level Drill-Down Navigation synced with URL history (fixes Back/Forward buttons!)
  const selectedChannelId = searchParams.get("channel") || null;
  const selectedPlayerKey = searchParams.get("player") || null;

  const setSelectedChannelId = useCallback(
    (nextId: string | null) => {
      if (!nextId) {
        setSearchParams({});
      } else {
        setSearchParams({ channel: nextId });
      }
    },
    [setSearchParams],
  );

  const setSelectedPlayerKey = useCallback(
    (nextPlayer: string | null) => {
      const ch = searchParams.get("channel");
      if (!ch) {
        setSearchParams({});
      } else if (!nextPlayer) {
        setSearchParams({ channel: ch });
      } else {
        setSearchParams({ channel: ch, player: nextPlayer });
      }
    },
    [searchParams, setSearchParams],
  );

  const [channelViewTab, setChannelViewTab] = useState<"players" | "all">("players");

  // Data state (SWR cached)
  const [channels, setChannels] = useState<FiveMLogChannel[]>(
    () => getCached<FiveMLogChannel[]>("fivem-channels") ?? [],
  );
  const [logs, setLogs] = useState<FiveMLogRow[]>(
    () => getCached<FiveMLogRow[]>("fivem-logs:all") ?? [],
  );
  const [loading, setLoading] = useState(
    () => !getCached("fivem-channels") || !getCached("fivem-logs:all"),
  );
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [timeframe, setTimeframe] = useState<FiveMLogTimeframe>("all");
  const [liveMode, setLiveMode] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ url: string; fileName: string } | null>(null);
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newColor, setNewColor] = useState(CHANNEL_COLOR_SWATCHES[0]);
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async (force = false) => {
    if (force) {
      invalidateCache("fivem-channels");
      invalidateCache("fivem-logs:");
    }
    if (!getCached("fivem-channels")) setLoading(true);
    setError(null);
    try {
      const [chs, allLogs] = await Promise.all([
        fetchWithSWR("fivem-channels", fetchFiveMLogChannels, force ? 0 : 15_000),
        fetchWithSWR(
          "fivem-logs:all",
          () => fetchFiveMLogs({ timeframe: "all", limit: 600 }),
          force ? 0 : 10_000,
        ),
      ]);
      setChannels(chs);
      setLogs(allLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "โหลด FiveM Logs ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Realtime live stream for new logs & channels
  useEffect(() => {
    if (!liveMode || !user) return;
    const sb = getSupabase();
    const channel = sb
      .channel("desktop-fivem-logs-cards-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "fivem_logs" },
        (payload) => {
          const row = payload.new as FiveMLogRow;
          if (!row?.id) return;
          setLogs((prev) => {
            if (prev.some((x) => x.id === row.id)) return prev;
            return [row, ...prev].slice(0, 800);
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "fivem_log_channels" },
        () => {
          void loadAll(true);
        },
      )
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [liveMode, user, loadAll]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  // Level 1: Card summaries
  const cardSummaries = useMemo(
    () => buildChannelCardSummaries(channels, logs),
    [channels, logs],
  );

  // Logs belonging to selected channel (Level 2 & 3)
  const channelLogs = useMemo(() => {
    if (!selectedChannel) return [];
    const now = Date.now();
    const cutoff =
      timeframe === "today"
        ? new Date(
            new Date().getFullYear(),
            new Date().getMonth(),
            new Date().getDate(),
          ).getTime()
        : timeframe === "7d"
          ? now - 7 * 24 * 60 * 60 * 1000
          : timeframe === "30d"
            ? now - 30 * 24 * 60 * 60 * 1000
            : null;

    return logs.filter((l) => {
      const belongs =
        l.channel_id === selectedChannel.id ||
        (!l.channel_id &&
          l.category.toLowerCase() === selectedChannel.slug.toLowerCase());
      if (!belongs) return false;
      if (level && l.level !== level) return false;
      if (cutoff !== null && new Date(l.created_at).getTime() < cutoff) {
        return false;
      }
      return true;
    });
  }, [logs, selectedChannel, timeframe, level]);

  // Level 2: Player list inside selected channel
  const channelPlayers = useMemo(() => {
    const all = groupChannelLogsByPlayer(channelLogs);
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter(
      (p) =>
        p.playerName.toLowerCase().includes(needle) ||
        (p.playerId?.toLowerCase().includes(needle) ?? false) ||
        (p.playerLicense?.toLowerCase().includes(needle) ?? false) ||
        p.latestMessage.toLowerCase().includes(needle),
    );
  }, [channelLogs, q]);

  const selectedPlayer = useMemo(
    () =>
      channelPlayers.find((p) => p.playerKey === selectedPlayerKey) ??
      groupChannelLogsByPlayer(channelLogs).find(
        (p) => p.playerKey === selectedPlayerKey,
      ) ??
      null,
    [channelPlayers, channelLogs, selectedPlayerKey],
  );

  // Level 3: Logs for selected player (or all channel logs)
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
        (l.player_license?.toLowerCase().includes(needle) ?? false) ||
        (l.target_name?.toLowerCase().includes(needle) ?? false) ||
        (l.resource_name?.toLowerCase().includes(needle) ?? false),
    );
  }, [channelLogs, selectedPlayerKey, q]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    pushToast({ variant: "success", title: `คัดลอก ${label} แล้ว` });
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    try {
      const created = await createFiveMLogChannel(user, {
        name: newName,
        slug: newSlug || newName,
        description: newDesc,
        color: newColor,
      });
      setChannels((prev) => [...prev, created]);
      setNewName("");
      setNewSlug("");
      setNewDesc("");
      setCreateOpen(false);
      pushToast({
        variant: "success",
        title: `สร้างห้อง "${created.name}" แล้ว`,
        description: "กดคัดลอก Webhook URL บนการ์ดไปวางในเซิฟ FiveM ได้ทันที",
      });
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

  const handleDeleteChannel = async (ch: FiveMLogChannel) => {
    if (!window.confirm(`ต้องการลบห้อง Log "${ch.name}" และ Log ทั้งหมดในห้องนี้ใช่หรือไม่?`)) {
      return;
    }
    try {
      await deleteFiveMLogChannel(ch.id);
      if (selectedChannelId === ch.id) {
        setSelectedChannelId(null);
      }
      pushToast({ variant: "success", title: `ลบห้อง "${ch.name}" แล้ว` });
      void loadAll(true);
    } catch (err) {
      pushToast({
        variant: "error",
        title: "ลบไม่สำเร็จ",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleTestChannel = async (ch: FiveMLogChannel) => {
    if (!user) return;
    try {
      await sendTestLogToChannel(user, ch);
      pushToast({
        variant: "success",
        title: `ส่ง Log ทดสอบเข้า "${ch.name}" แล้ว`,
      });
      if (!liveMode) void loadAll(true);
    } catch (err) {
      pushToast({
        variant: "error",
        title: "ส่ง Log ทดสอบไม่สำเร็จ",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header + Breadcrumb */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#71717A]">
            <button
              type="button"
              onClick={() => {
                setSelectedChannelId(null);
                setQ("");
              }}
              className="hover:text-[#18181B] cursor-pointer"
            >
              FiveM Logs
            </button>
            {selectedChannel && (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlayerKey(null);
                    setQ("");
                  }}
                  className="hover:text-[#18181B] cursor-pointer"
                >
                  {selectedChannel.name}
                </button>
              </>
            )}
            {selectedPlayer && (
              <>
                <ChevronRight className="h-3.5 w-3.5" />
                <span className="font-semibold text-[#18181B]">
                  {selectedPlayer.playerName}
                </span>
              </>
            )}
            <button
              type="button"
              onClick={() => setLiveMode((p) => !p)}
              className={cn(
                "ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold cursor-pointer",
                liveMode
                  ? "bg-[#34C759]/15 text-[#15803D]"
                  : "bg-[#F4F4F5] text-[#71717A]",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  liveMode ? "bg-[#22C55E] animate-pulse" : "bg-[#A1A1AA]",
                )}
              />
              {liveMode ? "LIVE" : "PAUSED"}
            </button>
          </div>

          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.03em] text-[#18181B]">
            {selectedPlayer
              ? `${selectedPlayer.playerName} · ${selectedChannel?.name}`
              : selectedChannel
                ? selectedChannel.name
                : "FiveM Server Logs"}
          </h1>
          <p className="mt-0.5 text-sm text-[#71717A]">
            {selectedPlayer
              ? `รายการ Log ทั้งหมดของ ${selectedPlayer.playerName} ในหัวข้อ ${selectedChannel?.name}`
              : selectedChannel
                ? "เลือกรายชื่อผู้เล่นเพื่อดู Log ทั้งหมดในหัวข้อนี้ หรือคัดลอก Webhook URL ไปใช้แทน Discord ได้ทันที"
                : "เลือก Card หัวข้อ Log เพื่อดูรายชื่อผู้เล่นทั้งหมด หรือสร้างห้อง Log ใหม่พร้อมลิ้งค์ Webhook แบบ Discord"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedChannel && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (selectedPlayerKey) {
                  setSelectedPlayerKey(null);
                  setQ("");
                } else {
                  setSelectedChannelId(null);
                  setQ("");
                }
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> ย้อนกลับ
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setPromptOpen(true)}>
            <Shield className="h-3.5 w-3.5" /> Prompt กัน Dump
          </Button>
          {canManageChannels && !selectedChannel && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> สร้างห้อง Log ใหม่
            </Button>
          )}
          {canManageChannels && selectedChannel && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                copyText(
                  buildChannelWebhookUrl(selectedChannel.webhook_token),
                  `Webhook URL (${selectedChannel.name})`,
                )
              }
            >
              <Link2 className="h-3.5 w-3.5 text-[#007AFF]" /> คัดลอก Webhook URL
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadAll(true)}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            รีเฟรช
          </Button>
        </div>
      </div>

      {error && (
        <Card className="border-[#FF3B30]/30 bg-[#FF3B30]/[0.05] p-4 text-xs text-[#D70015]">
          {error}
        </Card>
      )}

      {/* ================================================================= */}
      {/* LEVEL 1: CARDS GRID                                               */}
      {/* ================================================================= */}
      {!selectedChannel ? (
        loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[172px] rounded-[16px]" />
            ))}
          </div>
        ) : cardSummaries.length === 0 ? (
          <EmptyState
            icon={<Terminal className="h-6 w-6" />}
            title="ยังไม่มีห้อง Log"
            description="กดปุ่ม สร้างห้อง Log ใหม่ เพื่อสร้าง Card และรับลิ้งค์ Webhook แบบ Discord"
            action={
              canManageChannels ? (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" /> สร้างห้อง Log ใหม่
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cardSummaries.map((item) => {
              const ch = item.channel;
              return (
                <Card
                  key={ch.id}
                  interactive
                  onClick={() => {
                    setSelectedChannelId(ch.id);
                    setChannelViewTab("players");
                    setQ("");
                  }}
                  className="perf-card flex flex-col justify-between p-5 cursor-pointer"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white font-semibold text-sm"
                          style={{ backgroundColor: ch.color || "#007AFF" }}
                        >
                          <Terminal className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-[15px] font-semibold text-[#18181B]">
                            {ch.name}
                          </h3>
                          <p className="font-mono text-[11px] text-[#A1A1AA]">
                            #{ch.slug}
                          </p>
                        </div>
                      </div>

                      <ChevronRight className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
                    </div>

                    {ch.description && (
                      <p className="mt-2.5 line-clamp-2 text-xs text-[#71717A]">
                        {ch.description}
                      </p>
                    )}

                    <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F4F5] px-2.5 py-0.5 font-semibold text-[#18181B]">
                        <Users className="h-3 w-3 text-[#71717A]" />
                        {item.uniquePlayers} รายชื่อ
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F4F5] px-2.5 py-0.5 font-medium text-[#52525B]">
                        {item.totalLogs} Logs
                      </span>
                      {item.latestAt && (
                        <span className="text-[#A1A1AA]">
                          ล่าสุด {formatRelativeTimeTh(item.latestAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Footer: Copy Webhook URL + Test + Delete */}
                  {canManageChannels && (
                    <div
                      className="mt-4 flex items-center justify-between gap-2 border-t border-[#F4F4F5] pt-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            buildChannelWebhookUrl(ch.webhook_token),
                            `Webhook URL (${ch.name})`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#007AFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#0066D6] transition-colors hover:bg-[#007AFF]/18 cursor-pointer"
                      >
                        <Link2 className="h-3 w-3" /> คัดลอก Webhook
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleTestChannel(ch)}
                          title="ทดสอบส่ง Log เข้าห้องนี้"
                          className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#18181B] cursor-pointer"
                        >
                          <FlaskConical className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteChannel(ch)}
                          title="ลบห้อง Log"
                          className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )
      ) : !selectedPlayerKey ? (
        /* =============================================================== */
        /* LEVEL 2: PLAYER LIST INSIDE SELECTED CARD                       */
        /* =============================================================== */
        <div className="space-y-4">
          <Card className="p-3.5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[10px] border border-black/[0.06] bg-[#F4F4F5] p-0.5">
                <button
                  type="button"
                  onClick={() => setChannelViewTab("players")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-xs font-medium cursor-pointer",
                    channelViewTab === "players"
                      ? "bg-white text-[#18181B] shadow-xs"
                      : "text-[#71717A] hover:text-[#18181B]",
                  )}
                >
                  <Users className="h-3.5 w-3.5" />
                  รายชื่อทั้งหมด ({channelPlayers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setChannelViewTab("all")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-xs font-medium cursor-pointer",
                    channelViewTab === "all"
                      ? "bg-white text-[#18181B] shadow-xs"
                      : "text-[#71717A] hover:text-[#18181B]",
                  )}
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  Log รวมทั้งหมด ({channelLogs.length})
                </button>
              </div>

              <div className="inline-flex rounded-[10px] border border-black/[0.06] bg-[#F4F4F5] p-0.5">
                {TIMEFRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTimeframe(opt.value)}
                    className={cn(
                      "rounded-[7px] px-2.5 py-1 text-xs font-medium cursor-pointer",
                      timeframe === opt.value
                        ? "bg-white text-[#18181B] shadow-xs"
                        : "text-[#71717A] hover:text-[#18181B]",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหาชื่อผู้เล่น, ID, License..."
                className="apple-input h-9 w-full pl-8 pr-7 text-xs"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#86868B] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </Card>

          {channelViewTab === "players" ? (
            channelPlayers.length === 0 ? (
              <EmptyState
                icon={<Radio className="h-6 w-6" />}
                title={`ยังไม่มี Log ในห้อง "${selectedChannel.name}"`}
                description="คัดลอก Webhook URL ไปวางแทนลิ้งค์ Discord ในเซิฟ FiveM หรือกดปุ่มทดสอบส่ง Log"
                action={
                  canManageChannels ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleTestChannel(selectedChannel)}
                    >
                      <FlaskConical className="h-3.5 w-3.5" /> ทดสอบส่ง Log เข้าห้องนี้
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Card className="overflow-hidden divide-y divide-[#F4F4F5]">
                {channelPlayers.map((p) => (
                  <button
                    key={p.playerKey}
                    type="button"
                    onClick={() => {
                      setSelectedPlayerKey(p.playerKey);
                      setQ("");
                    }}
                    className="perf-card flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAFB] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: selectedChannel.color || "#007AFF" }}
                      >
                        {(p.playerName[0] || "?").toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-[13.5px] font-semibold text-[#18181B]">
                            {p.playerName}
                          </p>
                          {p.playerId && (
                            <span className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#52525B]">
                              ID: {p.playerId}
                            </span>
                          )}
                          {p.playerLicense && (
                            <span className="hidden sm:inline font-mono text-[10.5px] text-[#A1A1AA]">
                              {p.playerLicense}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#71717A]">
                          {p.latestMessage}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <span className="inline-flex rounded-full bg-[#18181B] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {p.logCount} Logs
                        </span>
                        <p className="mt-0.5 text-[10.5px] text-[#A1A1AA]">
                          {formatRelativeTimeTh(p.latestAt)}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 text-[#A1A1AA]" />
                    </div>
                  </button>
                ))}
              </Card>
            )
          ) : visibleLogs.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-6 w-6" />}
              title="ไม่พบ Log ที่ตรงกับเงื่อนไข"
            />
          ) : (
            <Card className="overflow-hidden divide-y divide-[#F4F4F5]">
              {visibleLogs.map((log) => (
                <LogEntryCard
                  key={log.id}
                  log={log}
                  expanded={expandedId === log.id}
                  onToggle={() =>
                    setExpandedId(expandedId === log.id ? null : log.id)
                  }
                  onCopy={copyText}
                  onOpenImage={(url, title) =>
                    setPreviewImg({ url, fileName: title })
                  }
                />
              ))}
            </Card>
          )}
        </div>
      ) : (
        /* =============================================================== */
        /* LEVEL 3: FULL LOGS OF SELECTED PLAYER INSIDE SELECTED CARD      */
        /* =============================================================== */
        <div className="space-y-4">
          {selectedPlayer && (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white"
                  style={{ backgroundColor: selectedChannel.color || "#007AFF" }}
                >
                  <User className="h-4.5 w-4.5" />
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-[#18181B]">
                    {selectedPlayer.playerName}
                    {selectedPlayer.playerId ? (
                      <span className="ml-2 font-mono text-xs font-normal text-[#71717A]">
                        ID: {selectedPlayer.playerId}
                      </span>
                    ) : null}
                  </p>
                  {selectedPlayer.playerLicense && (
                    <button
                      type="button"
                      onClick={() =>
                        copyText(selectedPlayer.playerLicense!, "License")
                      }
                      className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-[#007AFF] hover:underline cursor-pointer"
                    >
                      <Copy className="h-3 w-3" /> {selectedPlayer.playerLicense}
                    </button>
                  )}
                </div>
              </div>

              <span className="rounded-full bg-[#F4F4F5] px-3 py-1 text-xs font-semibold text-[#18181B]">
                ทั้งหมด {visibleLogs.length} รายการใน {selectedChannel.name}
              </span>
            </Card>
          )}

          <Card className="p-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868B]" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหาข้อความ, Action, Resource, เป้าหมาย..."
                className="apple-input h-9 w-full pl-8 pr-7 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AppleSelect
                size="sm"
                value={level}
                onChange={setLevel}
                menuMinWidth={150}
                options={[
                  { value: "", label: "ทุกระดับ" },
                  { value: "info", label: "INFO", dotColor: "#007AFF" },
                  { value: "warn", label: "WARN", dotColor: "#FF9500" },
                  { value: "error", label: "ERROR", dotColor: "#FF3B30" },
                  { value: "critical", label: "CRITICAL", dotColor: "#991B1B" },
                ]}
              />

              <div className="inline-flex rounded-[10px] border border-black/[0.06] bg-[#F4F4F5] p-0.5">
                {TIMEFRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTimeframe(opt.value)}
                    className={cn(
                      "rounded-[7px] px-2.5 py-1 text-xs font-medium cursor-pointer",
                      timeframe === opt.value
                        ? "bg-white text-[#18181B] shadow-xs"
                        : "text-[#71717A] hover:text-[#18181B]",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {visibleLogs.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-6 w-6" />}
              title="ไม่พบ Log ของผู้เล่นนี้ในช่วงเวลาที่เลือก"
            />
          ) : (
            <Card className="overflow-hidden divide-y divide-[#F4F4F5]">
              {visibleLogs.map((log) => (
                <LogEntryCard
                  key={log.id}
                  log={log}
                  expanded={expandedId === log.id}
                  onToggle={() =>
                    setExpandedId(expandedId === log.id ? null : log.id)
                  }
                  onCopy={copyText}
                  onOpenImage={(url, title) =>
                    setPreviewImg({ url, fileName: title })
                  }
                />
              ))}
            </Card>
          )}
        </div>
      )}

      {/* Create Log Card Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="สร้างห้อง Log ใหม่ (พร้อมลิ้งค์ Webhook)"
      >
        <form onSubmit={handleCreateChannel} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#18181B]">
              ชื่อห้อง Log (แสดงบน Card) *
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="เช่น เข้า-ออกเซิฟ, เปิดกาชา, ซื้อขายรถ"
              className="apple-input h-10 w-full px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#18181B]">
              รหัส Slug (ภาษาอังกฤษ) *
            </label>
            <input
              type="text"
              required
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              placeholder="เช่น gacha, vehicle-shop, gang-war"
              className="apple-input h-10 w-full px-3 font-mono text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#18181B]">
              คำอธิบาย (ไม่บังคับ)
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="สรุปว่าห้องนี้เก็บ Log อะไรบ้าง"
              className="apple-input h-10 w-full px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#18181B]">
              สีประจำ Card
            </label>
            <div className="flex flex-wrap gap-2">
              {CHANNEL_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewColor(c)}
                  className={cn(
                    "h-7 w-7 rounded-full transition-transform cursor-pointer",
                    newColor === c
                      ? "scale-110 ring-2 ring-[#18181B] ring-offset-2"
                      : "opacity-80 hover:opacity-100",
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              ยกเลิก
            </Button>
            <Button type="submit" size="sm" loading={creating}>
              <FolderPlus className="h-3.5 w-3.5" /> สร้างห้อง Log
            </Button>
          </div>
        </form>
      </Modal>

      {/* Anti-Dump FiveM Prompt Modal */}
      <Modal
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
        title="Prompt แก้สคริปต์ Log FiveM + กัน Dump 100%"
      >
        <div className="space-y-3 text-xs text-[#3F3F46]">
          <p>
            ก๊อปปี้ Prompt นี้ไปสั่งแก้สคริปต์ FiveM ตัวเดิมให้เปลี่ยนมาใช้ลิ้งค์{" "}
            <strong>Sun City Webhook</strong> พร้อมป้องกันการ Dump ฝั่ง Client 100%:
          </p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-[12px] bg-[#18181B] p-3.5 font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
            {ANTI_DUMP_PROMPT}
          </pre>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => copyText(ANTI_DUMP_PROMPT, "Prompt กัน Dump")}
            >
              <Copy className="h-3.5 w-3.5" /> คัดลอก Prompt
            </Button>
            <Button size="sm" onClick={() => setPromptOpen(false)}>
              ปิดหน้าต่าง
            </Button>
          </div>
        </div>
      </Modal>

      <ImageLightbox
        images={previewImg ? [previewImg] : []}
        index={previewImg ? 0 : null}
        onClose={() => setPreviewImg(null)}
      />
    </div>
  );
}
