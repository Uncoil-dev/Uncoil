import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { fetchAuthQuery } from "@/lib/auth-server";
import { renderSetupEmail } from "@/lib/email-templates";
import { sendTransactionalEmail } from "@/lib/transactional-email";
import { buildAgentPrompt } from "@/lib/quickstart-agent-prompt";
import { getUncoilRegion } from "@/lib/regions";

/**
 * Emails the setup prompt and steps to the signed-in user, so a phone sign-up can finish on a computer.
 * The address comes from the session, never from the request. The provider key makes a repeat within a day a no-op.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { projectId?: unknown; lang?: unknown } | null;
  if (typeof body?.projectId !== "string") return NextResponse.json({ error: "Invalid request" }, { status: 422 });
  const lang = body.lang === "typescript" || body.lang === "python" ? body.lang : "both";
  const recipient = await fetchAuthQuery(api.projects.lifecycleRecipient, { projectId: body.projectId as Id<"projects"> }).catch(() => null);
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const region = getUncoilRegion();
  const project = await fetchAuthQuery(api.projects.getProjectById, { projectId: body.projectId as Id<"projects"> }).catch(() => null);
  const prompt = buildAgentPrompt({ lang, region: region.id, projectId: body.projectId, projectName: project?.name });
  try {
    await sendTransactionalEmail({
      to: recipient.email,
      ...renderSetupEmail({ name: recipient.name || undefined, projectId: body.projectId, origin: region.origin, prompt }),
      idempotencyKey: `setup-email-${recipient.email}-${body.projectId}-${lang}`,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Setup email failed", error);
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
