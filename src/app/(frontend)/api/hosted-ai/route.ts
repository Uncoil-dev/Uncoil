import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { hostedChatWorks, hostedJudgesWork } from "@/lib/hosted-ai-ready";

/** Whether Uncoil's own AI gives answers right now, so the dashboard only offers it while it does. */
export async function GET() {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [chat, judges] = await Promise.all([hostedChatWorks(), hostedJudgesWork()]);
  return NextResponse.json({ chat, judges }, { headers: { "cache-control": "no-store" } });
}
