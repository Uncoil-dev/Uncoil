import { api } from "convex/_generated/api";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { hashApiKey } from "@/lib/api-keys";
import { getConvexClient } from "@/lib/convex";
import { reportHandledError } from "@/lib/crash-report";
import { privateJson } from "@/lib/private-json";

const DAY_MS = 24 * 60 * 60_000;
/** Matches MAX_END_USER_RANGE_DAYS in convex/agentRuns.ts, which refuses longer ranges. */
const MAX_END_USER_RANGE_DAYS = 92;

/** Midnight UTC of a real YYYY-MM-DD date, or null. */
function parseDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? null : ms;
}

function csvCell(value: string | number | null) {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Cost, runs and failed runs per end user between two UTC dates (both whole days). Defaults to last calendar month. */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;

  const search = new URL(request.url).searchParams;
  const now = new Date();
  const lastMonthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const thisMonthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const from = search.get("from") ?? new Date(lastMonthStart).toISOString().slice(0, 10);
  const to = search.get("to") ?? new Date(thisMonthStart - DAY_MS).toISOString().slice(0, 10);
  const format = search.get("format") ?? "json";
  const fromMs = parseDay(from);
  const endMs = parseDay(to);
  if (fromMs === null || endMs === null || endMs < fromMs || endMs + DAY_MS - fromMs > MAX_END_USER_RANGE_DAYS * DAY_MS || (format !== "json" && format !== "csv")) {
    return privateJson(
      { error: `Invalid query. from and to: dates as YYYY-MM-DD, from not after to, at most ${MAX_END_USER_RANGE_DAYS} days. format: json or csv.` },
      { status: 422 },
    );
  }

  try {
    const apiKeyHash = hashApiKey(request.headers.get("authorization")!.slice(7).trim());
    const result = await getConvexClient().query(api.agentRuns.endUserCostsByApiKey, {
      apiKeyHash, from: new Date(fromMs).toISOString(), to: new Date(endMs + DAY_MS).toISOString(),
    });
    if (!result) return privateJson({ error: "Invalid API key" }, { status: 401 });
    if (format === "csv") {
      const rows = result.users.map((u) => [u.endUserId, u.costUsd, u.runs, u.failedRuns].map(csvCell).join(","));
      return new Response(["endUserId,costUsd,runs,failedRuns", ...rows].join("\n") + "\n", {
        headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "private, no-store", "content-disposition": `attachment; filename="user-costs-${from}-${to}.csv"` },
      });
    }
    return privateJson({ from, to, truncated: result.truncated, users: result.users });
  } catch (error) {
    await reportHandledError("GET /api/v1/users/costs", error);
    return privateJson({ error: "Cost data is temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
