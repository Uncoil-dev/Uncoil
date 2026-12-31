import { NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import { fetchAuthQuery } from "@/lib/auth-server";
import { consentCookieDomain } from "@/lib/consent";
import { readVisits } from "@/lib/visit-store";
import { OWN_VISIT_COOKIE } from "@/lib/visits";

export const dynamic = "force-dynamic";

/** Admin only, after the admin code. Anyone else gets a plain 404. */
export async function GET(request: Request) {
  const access = await fetchAuthQuery(api.admin.access, {}).catch(() => null);
  if (!access?.allowed || !access.passed) return new NextResponse(null, { status: 404 });
  const days = await readVisits(30).catch(() => null);
  if (!days) return new NextResponse(null, { status: 503 });
  const response = NextResponse.json({ days }, { headers: { "cache-control": "private, no-store" } });
  // Marks this browser as ours, so its own visits are left out of the totals from now on.
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(":")[0];
  response.cookies.set(OWN_VISIT_COOKIE, "1", { domain: consentCookieDomain(host), path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: true });
  return response;
}
