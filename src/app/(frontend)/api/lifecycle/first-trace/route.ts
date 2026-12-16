import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { fetchAuthQuery } from "@/lib/auth-server";
import { renderFirstTraceEmail } from "@/lib/email-templates";
import { sendTransactionalEmail } from "@/lib/transactional-email";
import { getUncoilRegion } from "@/lib/regions";

/** Emails the signed-in user when their project's first trace lands. The address comes from the session, never from the request. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; runId?: unknown } | null;
  if (typeof body?.projectId !== "string") return NextResponse.json({ error: "Invalid request" }, { status: 422 });
  const recipient = await fetchAuthQuery(api.projects.lifecycleRecipient, { projectId: body.projectId as Id<"projects"> }).catch(() => null);
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // The trace lives on this deployment's region host, like the reminder email's links.
  const origin = getUncoilRegion().origin;
  try { await sendTransactionalEmail({ to: recipient.email, ...renderFirstTraceEmail({ name: recipient.name || undefined, projectId: body.projectId, runId: String(body.runId || ""), origin }), priority: "routine", idempotencyKey: `first-trace-${recipient.email}-${body.projectId}` }); return NextResponse.json({ ok: true }); } catch (error) { console.error("First trace email failed", error); return NextResponse.json({ ok: false }, { status: 202 }); }
}
