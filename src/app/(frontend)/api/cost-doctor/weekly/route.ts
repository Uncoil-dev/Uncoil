import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { costDoctor } from "@/lib/cost-doctor-data";
import { totalSaved } from "@/lib/cost-doctor";
import { formatCostUsd } from "@/lib/cost-breakdown";

const WEEK_MS = 7 * 24 * 60 * 60_000;
const LINES = 3;

function sameSecret(provided: string, configured: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(configured);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The weekly email asks for a project's top cost fixes as ready-to-print lines. Called by the backend with the job secret. */
export async function POST(request: NextRequest) {
  const configured = process.env.UNCOIL_RETENTION_SECRET ?? process.env.TRACIFY_RETENTION_SECRET;
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!configured || !provided || !sameSecret(provided, configured)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { projectId?: unknown } | null;
  if (typeof body?.projectId !== "string" || !body.projectId || body.projectId.length > 100) return NextResponse.json({ error: "projectId is required" }, { status: 400 });
  try {
    const to = Date.now();
    const { fixes } = await costDoctor(body.projectId, to - WEEK_MS, to);
    return NextResponse.json({ totalUsd: totalSaved(fixes), lines: fixes.slice(0, LINES).map((fix) => `${fix.title}: ${formatCostUsd(fix.savedUsd)} a week`) });
  } catch (error) {
    console.error("Weekly cost doctor failed:", error);
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
