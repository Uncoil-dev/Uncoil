import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { fetchAuthQuery } from "@/lib/auth-server";
import { inngest } from "@/lib/inngest";

/** Schedules the no-trace reminder for the signed-in user's project. The address comes from the session, never from the request. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; projectName?: unknown } | null;
  if (typeof body?.projectId !== "string") return NextResponse.json({ error: "Invalid request" }, { status: 422 });
  const recipient = await fetchAuthQuery(api.projects.lifecycleRecipient, { projectId: body.projectId as Id<"projects"> }).catch(() => null);
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await inngest.send({ name: "uncoil/onboarding.reminder", data: { email: recipient.email, name: recipient.name.trim().slice(0, 120) || undefined, projectId: body.projectId, projectName: typeof body.projectName === "string" ? body.projectName.trim().slice(0, 80) : undefined } });
    return NextResponse.json({ ok: true }, { status: 202 });
  } catch (error) {
    console.error("Onboarding reminder scheduling failed", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
