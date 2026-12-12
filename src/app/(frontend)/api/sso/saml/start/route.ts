import { NextResponse, type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { publicOrigin, samlFor } from "@/lib/saml-sp";

export const runtime = "nodejs";

/** Sends someone to their company's sign-in page, found from the domain of their work email. */
export async function GET(request: NextRequest) {
  const origin = publicOrigin(request);
  const back = (reason: string) => NextResponse.redirect(`${origin}/sign-in?sso=${reason}`, 303);
  const email = request.nextUrl.searchParams.get("email") ?? "";
  const convex = getConvexClient();
  const start = await convex.query(api.samlSso.startForEmail, { email });
  if (!start) return back("not_set_up");
  const connection = await convex.query(api.samlSso.connectionForCheck, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", connectionId: start.connectionId });
  if (!connection) return back("not_set_up");
  const url = await samlFor(origin, connection).getAuthorizeUrlAsync(start.connectionId, {});
  return NextResponse.redirect(url, 303);
}
