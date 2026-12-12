import { NextResponse, type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { SAML_LINK_COOKIE } from "@/lib/login-code-hash";
import { publicOrigin, samlFor } from "@/lib/saml-sp";

export const runtime = "nodejs";

/**
 * Sends someone to their company's sign-in page, found from the domain of their work email. With `link`, the token
 * from "Link company sign-in" goes into an httpOnly cookie so the last step knows this browser asked to link.
 */
export async function GET(request: NextRequest) {
  const origin = publicOrigin(request);
  const email = request.nextUrl.searchParams.get("email") ?? "";
  const link = request.nextUrl.searchParams.get("link");
  const connection = await getConvexClient().query(api.samlSso.startForEmail, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", email });
  if (!connection) return NextResponse.redirect(`${origin}/sign-in?sso=not_set_up`, 303);
  const response = NextResponse.redirect(await samlFor(origin, connection).getAuthorizeUrlAsync(connection.connectionId, {}), 303);
  if (link && /^[A-Za-z0-9_-]{32,128}$/.test(link)) {
    response.cookies.set(SAML_LINK_COOKIE, link, { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/api/auth/saml", maxAge: 600 });
  }
  return response;
}
