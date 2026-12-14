import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  FlaskConical,
  Info,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/context/app-context";
import { getSupabase } from "@/lib/supabase";
import { fetchWithSWR, getCached, invalidateCache } from "@/lib/cache";
import {
  FIVEM_LOG_CATEGORIES,
  FIVEM_LOG_LEVEL_META,
  fetchFiveMLogs,
  pruneOldFiveMLogs,
  sendTestFiveMLog,
  type FiveMLogLevel,
  type FiveMLogRow,
  type FiveMLogTimeframe,
} from "@/lib/fivem-logs";
import { Button, Card, EmptyState, Modal, Skeleton, useToast } from "@/components/ui";
import { AppleSelect } from "@/components/select";
import { formatDateTimeTh, formatRelativeTimeTh } from "@/lib/format";
import { cn } from "@/lib/cn";

const TIMEFRAME_OPTIONS: Array<{ value: FiveMLogTimeframe; label: string }> = [
  { value: "1h", label: "1 ชม." },
  { value: "today", label: "วันนี้" },
  { value: "7d", label: "7 วัน" },
  { value: "30d", label: "30 วัน" },
  { value: "all", label: "ทั้งหมด" },
];

const LUA_SNIPPET = `-- 1) เพิ่มใน server.cfg
set suncity_log_url "https://<PROJECT_REF>.supabase.co/functions/v1/fivem-log-ingest"
set suncity_log_key "your-secret-api-key"
set suncity_server_name "Sun City RP"
ensure suncity_logs

-- 2) เรียกส่ง Log จากสคริปต์ใดก็ได้ในเซิฟเวอร์
exports['suncity_logs']:Log({
    category = 'economy', -- economy | inventory | combat | admin | connection | anticheat | vehicle | job | chat | error
    level = 'info',       -- info | warn | error | critical
    action = 'bank_transfer',
    message = 'โอนเงิน $50,000 ให้ผู้เล่นอื่น',
    source = src,
    target = targetSrc,
    metadata = { amount = 50000, account = 'bank' }
})`;

export function FiveMLogsPage() {
  const { user } = useApp();
  const { pushToast } = useToast();

  const [category, setCategory] = useState("");
  const [level, setLevel] = useState("");
  const [timeframe, setTimeframe] = useState<FiveMLogTimeframe>("7d");
  const [q, setQ] = useState("");
  const [liveMode, setLiveMode] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [testing, setTesting] = useState(false);

  const cacheKey = `fivem-logs:${category}:${level}:${timeframe}`;
  const [logs, setLogs] = useState<FiveMLogRow[]>(
    () => getCached<FiveMLogRow[]>(cacheKey) ?? [],
  );
  const [loading, setLoading] = useState(() => !getCached(cacheKey));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (force = false) => {
      if (force) invalidateCache("fivem-logs:");
      if (!getCached(cacheKey)) setLoading(true);
      setError(null);
      try {
        const rows = await fetchWithSWR(
          cacheKey,
          () =>
            fetchFiveMLogs({
              category,
              level,
              timeframe,
              limit: 300,
            }),
          force ? 0 : 10_000,
        );
        setLogs(rows);
      } catch (err) {
        setError(err instanceof Error ? err.message : "โหลด FiveM Logs ไม่สำเร็จ");
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, category, level, timeframe],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Realtime live log streaming
  useEffect(() => {
    if (!liveMode || !user) return;
    const sb = getSupabase();
    const channel = sb
      .channel("desktop-fivem-logs-live")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "fivem_logs",
        },
        (payload) => {
          const row = payload.new as FiveMLogRow;
          if (!row?.id) return;
          if (category && row.category !== category) return;
          if (level && row.level !== level) return;
          setLogs((prev) => {
            if (prev.some((x) => x.id === row.id)) return prev;
            return [row, ...prev].slice(0, 400);
          });
        },
      )
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [liveMode, user, category, level]);

  // Instant <1ms client-side search across all log fields
  const filteredLogs = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return logs;
    return logs.filter((l) => {
      return (
        l.message.toLowerCase().includes(needle) ||
        l.action.toLowerCase().includes(needle) ||
        l.category.toLowerCase().includes(needle) ||
        (l.player_name?.toLowerCase().includes(needle) ?? false) ||
        (l.player_id?.toLowerCase().includes(needle) ?? false) ||
        (l.player_license?.toLowerCase().includes(needle) ?? false) ||
        (l.target_name?.toLowerCase().includes(needle) ?? false) ||
        (l.resource_name?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [logs, q]);

  const counts = useMemo(() => {
    let info = 0;
    let warn = 0;
    let errCrit = 0;
    for (const l of filteredLogs) {
      if (l.level === "info") info++;
      else if (l.level === "warn") warn++;
      else errCrit++;
    }
    return { total: filteredLogs.length, info, warn, errCrit };
  }, [filteredLogs]);

  const handleTestLog = async () => {
    if (!user) return;
    setTesting(true);
    try {
      await sendTestFiveMLog(user);
      pushToast({
        variant: "success",
        title: "ส่ง Log ทดสอบแล้ว",
        description: "หากเปิดโหมด LIVE จะเห็นรายการใหม่เด้งขึ้นด้านบนทันที",
      });
      if (!liveMode) void load(true);
    } catch (err) {
      pushToast({
        variant: "error",
        title: "ส่ง Log ทดสอบไม่สำเร็จ",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTesting(false);
    }
  };

  const handlePrune = async () => {
    if (!window.confirm("ต้องการลบ FiveM Logs ที่เก่ากว่า 30 วันใช่หรือไม่?")) return;
    try {
      const deleted = await pruneOldFiveMLogs(30);
      pushToast({
        variant: "success",
        title: `ล้าง Log เก่าออกแล้ว ${deleted} รายการ`,
      });
      void load(true);
    } catch (err) {
      pushToast({
        variant: "error",
        title: "ล้าง Log ไม่สำเร็จ",
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    pushToast({ variant: "success", title: `คัดลอก ${label} แล้ว` });
  };

  const canSendTest = user?.role === "super_admin" || user?.role === "developer";

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#86868B]">
              FiveM Server Monitor
            </span>
            <button
              type="button"
              onClick={() => setLiveMode((p) => !p)}
              title="เปิด/ปิดการรับ Log แบบเรียลไทม์"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer",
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
            FiveM Server Logs
          </h1>
          <p className="mt-0.5 text-sm text-[#71717A]">
            ศูนย์รวม Log ทั้งหมดของเซิฟเวอร์ Sun City RP แยกจากระบบ Feedback แบบเรียลไทม์
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setGuideOpen(true)}>
            <BookOpen className="h-3.5 w-3.5" />
            วิธีเชื่อมต่อเซิฟ
          </Button>
          {canSendTest && (
            <Button
              variant="secondary"
              size="sm"
              loading={testing}
              onClick={() => void handleTestLog()}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              ทดสอบส่ง Log
            </Button>
          )}
          {user?.role === "super_admin" && (
            <Button variant="ghost" size="sm" onClick={() => void handlePrune()}>
              <Trash2 className="h-3.5 w-3.5 text-[#71717A]" />
              ล้างเกิน 30 วัน
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load(true)}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            รีเฟรช
          </Button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#71717A]">Log ที่แสดง</span>
            <Server className="h-4 w-4 text-[#18181B]" />
          </div>
          <p className="mt-2 text-[22px] font-semibold leading-none text-[#18181B]">
            {counts.total}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#71717A]">Info</span>
            <Info className="h-4 w-4 text-[#007AFF]" />
          </div>
          <p className="mt-2 text-[22px] font-semibold leading-none text-[#18181B]">
            {counts.info}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#71717A]">Warning</span>
            <AlertTriangle className="h-4 w-4 text-[#FF9500]" />
          </div>
          <p className="mt-2 text-[22px] font-semibold leading-none text-[#18181B]">
            {counts.warn}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#71717A]">Error / Critical</span>
            <ShieldAlert className="h-4 w-4 text-[#FF3B30]" />
          </div>
          <p className="mt-2 text-[22px] font-semibold leading-none text-[#18181B]">
            {counts.errCrit}
          </p>
        </Card>
      </div>

      {/* Filters Card */}
      <Card className="p-4 space-y-3">
        {/* Category Quick Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {FIVEM_LOG_CATEGORIES.map((c) => {
            const active = category === c.slug;
            return (
              <button
                key={c.slug || "all"}
                type="button"
                onClick={() => setCategory(c.slug)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "bg-[#18181B] text-white"
                    : "bg-[#F4F4F5] text-[#52525B] hover:bg-[#E4E4E7] hover:text-[#18181B]",
                )}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: active ? "#FFFFFF" : c.dotColor }}
                />
                {c.label}
              </button>
            );
          })}
        </div>

        {/* Search + Level + Timeframe */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ค้นหาชื่อผู้เล่น, Server ID, License, Resource, Action หรือข้อความ..."
              className="apple-input h-9 w-full pl-9 pr-8 text-xs"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#86868B] hover:bg-[#F5F5F7] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppleSelect
              size="sm"
              value={level}
              onChange={setLevel}
              menuMinWidth={160}
              options={[
                { value: "", label: "ทุกระดับ (Level)" },
                { value: "info", label: "INFO", dotColor: "#007AFF" },
                { value: "warn", label: "WARN", dotColor: "#FF9500" },
                { value: "error", label: "ERROR", dotColor: "#FF3B30" },
                { value: "critical", label: "CRITICAL", dotColor: "#991B1B" },
              ]}
            />

            <div className="inline-flex items-center rounded-[10px] border border-black/[0.06] bg-[#F4F4F5] p-0.5">
              {TIMEFRAME_OPTIONS.map((opt) => {
                const active = timeframe === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTimeframe(opt.value)}
                    className={cn(
                      "rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                      active
                        ? "bg-white text-[#18181B] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[#71717A] hover:text-[#18181B]",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {error && (
        <Card className="border-[#FF3B30]/30 bg-[#FF3B30]/[0.05] p-4 text-xs text-[#D70015]">
          {error}
        </Card>
      )}

      {/* Log Stream Table / List */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-[12px]" />
          ))}
        </div>
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          icon={<Radio className="h-6 w-6" />}
          title="ยังไม่มีข้อมูล FiveM Logs ในช่วงเวลานี้"
          description="ติดตั้ง resource suncity_logs ในเซิฟเวอร์ FiveM หรือกดปุ่ม ทดสอบส่ง Log ด้านบนเพื่อเริ่มดูข้อมูลแบบเรียลไทม์"
          action={
            <Button size="sm" variant="secondary" onClick={() => setGuideOpen(true)}>
              <BookOpen className="h-3.5 w-3.5" /> เปิดคู่มือเชื่อมต่อเซิฟ FiveM
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden divide-y divide-[#F4F4F5]">
          {filteredLogs.map((log) => {
            const expanded = expandedId === log.id;
            const lvl = FIVEM_LOG_LEVEL_META[log.level as FiveMLogLevel] ?? FIVEM_LOG_LEVEL_META.info;
            const catMeta = FIVEM_LOG_CATEGORIES.find((c) => c.slug === log.category);

            return (
              <div key={log.id} className="perf-card bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : log.id)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAFAFB] cursor-pointer"
                >
                  <span className="mt-1 text-[#A1A1AA]">
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide",
                          lvl.bgClass,
                          lvl.textClass,
                        )}
                      >
                        {lvl.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#F4F4F5] px-2 py-0.5 text-[10.5px] font-semibold text-[#3F3F46]">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: catMeta?.dotColor ?? "#71717A" }}
                        />
                        {catMeta?.label ?? log.category}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#71717A]">
                        {log.action}
                      </span>
                      {log.resource_name && (
                        <span className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[10px] text-[#71717A]">
                          {log.resource_name}
                        </span>
                      )}
                    </div>

                    <p className="text-[13px] font-medium text-[#18181B] break-words">
                      {log.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#71717A]">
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
                          {log.target_id ? ` [ID: ${log.target_id}]` : ""}
                        </span>
                      )}
                      {log.player_license && (
                        <span className="font-mono text-[10.5px] text-[#A1A1AA]">
                          {log.player_license}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-[11px] font-medium text-[#52525B]">
                      {formatRelativeTimeTh(log.created_at)}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#A1A1AA]">
                      {formatDateTimeTh(log.created_at)}
                    </p>
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-[#F4F4F5] bg-[#FAFAFB] px-10 py-3 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-3 text-[11px] text-[#52525B]">
                        <span>
                          <strong>Server:</strong> {log.server_name}
                        </span>
                        {log.player_license && (
                          <button
                            type="button"
                            onClick={() => copyText(log.player_license!, "License")}
                            className="inline-flex items-center gap-1 font-mono text-[#007AFF] hover:underline cursor-pointer"
                          >
                            <Copy className="h-3 w-3" /> {log.player_license}
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(JSON.stringify(log, null, 2), "JSON Log")
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F4F4F5] cursor-pointer"
                      >
                        <Copy className="h-3 w-3" /> คัดลอก JSON
                      </button>
                    </div>
                    <pre className="max-h-60 overflow-auto rounded-[10px] bg-[#18181B] p-3 font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
                      {JSON.stringify(log.metadata ?? {}, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {/* Setup Guide Modal */}
      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="วิธีเชื่อมต่อ FiveM Server → Sun City Logs"
      >
        <div className="space-y-3 text-xs text-[#3F3F46]">
          <p>
            ก๊อปปี้โฟลเดอร์ <code className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono">fivem/suncity_logs</code>{" "}
            ไปวางในโฟลเดอร์ resources ของเซิฟ FiveM แล้วเพิ่มค่าคอนฟิกใน{" "}
            <code className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono">server.cfg</code>:
          </p>
          <pre className="max-h-64 overflow-auto rounded-[12px] bg-[#18181B] p-3 font-mono text-[11px] leading-relaxed text-[#E4E4E7]">
            {LUA_SNIPPET}
          </pre>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => copyText(LUA_SNIPPET, "โค้ด Lua")}
            >
              <Copy className="h-3.5 w-3.5" /> คัดลอกโค้ด
            </Button>
            <Button size="sm" onClick={() => setGuideOpen(false)}>
              ปิดหน้าต่าง
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
