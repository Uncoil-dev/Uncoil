import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getConvexClient } from "@/lib/convex";
import { SAML_BROWSER_COOKIE, hashLoginCode } from "@/lib/login-code-hash";
import { personFromProfile, publicOrigin, samlFor } from "@/lib/saml-sp";

export const runtime = "nodejs";

/**
 * The company's identity provider posts its signed answer here. Once the signature, issuer, audience and age check
 * out, a one-time code is stored and the browser goes on to the sign-in service, which opens the session.
 */
export async function POST(request: NextRequest) {
  const origin = publicOrigin(request);
  const back = (reason: string) => NextResponse.redirect(`${origin}/sign-in?sso=${reason}`, 303);
  const form = await request.formData();
  const samlResponse = form.get("SAMLResponse");
  const connectionId = form.get("RelayState");
  if (typeof samlResponse !== "string" || typeof connectionId !== "string" || !connectionId) return back("failed");
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  const convex = getConvexClient();
  try {
    const connection = await convex.query(api.samlSso.connectionForCheck, { serverSecret, connectionId: connectionId as Id<"samlConnections"> });
    if (!connection) return back("not_set_up");
    const { profile } = await samlFor(origin, connection).validatePostResponseAsync({ SAMLResponse: samlResponse });
    const person = profile ? personFromProfile(profile) : null;
    if (!person?.email || !person.nameId) return back("no_email");
    const code = randomBytes(32).toString("base64url");
    const browser = randomBytes(32).toString("base64url");
    await convex.mutation(api.samlSso.issueLoginCode, { serverSecret, connectionId: connectionId as Id<"samlConnections">, codeHash: await hashLoginCode(code), browserHash: await hashLoginCode(browser), ...person });
    const response = NextResponse.redirect(`${origin}/api/auth/saml/finish?code=${code}`, 303);
    response.cookies.set(SAML_BROWSER_COOKIE, browser, { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/api/auth/saml", maxAge: 120 });
    return response;
  } catch (error) {
    console.warn("[saml] sign-in refused:", error instanceof Error ? error.message : error);
    return back("failed");
  }
}
