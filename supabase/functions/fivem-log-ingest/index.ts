// Supabase Edge Function: fivem-log-ingest
// Receives single or batched logs from the FiveM server (suncity_logs resource)
// and inserts them into public.fivem_logs using the service role key.
//
// Required Supabase Secret:
//   supabase secrets set FIVEM_LOG_API_KEY="your-long-random-secret"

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

interface IncomingLog {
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
}

function sanitizeStr(v: unknown, maxLen: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, maxLen);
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

  const expectedKey = Deno.env.get("FIVEM_LOG_API_KEY") ?? "";
  const providedKey = req.headers.get("x-api-key") ?? "";

  if (!expectedKey || !providedKey || !constantTimeEquals(providedKey, expectedKey)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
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

  const rawList: IncomingLog[] = Array.isArray((body as { logs?: unknown })?.logs)
    ? ((body as { logs: IncomingLog[] }).logs).slice(0, 100)
    : [body as IncomingLog];

  const rows = rawList
    .map((item) => {
      const message = sanitizeStr(item.message, 2000);
      if (!message) return null;
      const rawLevel = sanitizeStr(item.level, 16)?.toLowerCase() ?? "info";
      const level = VALID_LEVELS.has(rawLevel) ? rawLevel : "info";
      const category = (sanitizeStr(item.category, 48) ?? "general").toLowerCase();
      const action = sanitizeStr(item.action, 96) ?? "event";
      const metadata =
        item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
          ? item.metadata
          : {};

      const row: Record<string, unknown> = {
        category,
        level,
        action,
        message,
        player_name: sanitizeStr(item.player_name, 128),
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
    })
    .filter((r): r is Record<string, unknown> => r !== null);

  if (rows.length === 0) {
    return new Response(JSON.stringify({ error: "No valid log entries" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await admin.from("fivem_logs").insert(rows);
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({ ok: true, inserted: rows.length }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
