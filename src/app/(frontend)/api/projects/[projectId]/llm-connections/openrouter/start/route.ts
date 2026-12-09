import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { openRouterAuthUrl, pkceChallenge, randomToken } from "@/lib/openrouter-oauth";
import { connectionKey } from "@/lib/project-llm";
import { getPublicOrigin } from "@/lib/public-origin";
import { OPENROUTER_COOKIE, openRouterPaths } from "../shared";

/**
 * Sends the person to OpenRouter's own sign-in. The PKCE verifier waits in a short-lived cookie scoped to this
 * project's callback, so a code minted for anyone else's account can not be swapped in this browser.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const origin = getPublicOrigin(request);
  const paths = openRouterPaths(projectId);
  if (!(await isAuthenticated())) return NextResponse.redirect(`${origin}/sign-in`);
  if (!connectionKey()) return NextResponse.redirect(`${origin}${paths.settings}&openrouter=not-ready`);
  const verifier = randomToken();
  const response = NextResponse.redirect(openRouterAuthUrl(`${origin}${paths.callback}`, await pkceChallenge(verifier)));
  response.cookies.set(OPENROUTER_COOKIE, verifier, { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: paths.base, maxAge: 600 });
  return response;
}
