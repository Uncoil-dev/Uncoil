import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { isAuthenticated } from "@/lib/auth-server";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { encryptIntegrationSecret } from "@/lib/integration-crypto";
import { lastFour, presetFor } from "@/lib/llm-providers";
import { exchangeOpenRouterCode } from "@/lib/openrouter-oauth";
import { connectionKey } from "@/lib/project-llm";
import { getPublicOrigin } from "@/lib/public-origin";
import { OPENROUTER_COOKIE, openRouterPaths } from "../shared";

function sameText(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** OpenRouter sends the person back here with a one-time code. We swap it for their key, lock it, and save it as a connection. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const paths = openRouterPaths(projectId);
  const back = (result: string) => {
    const response = NextResponse.redirect(`${getPublicOrigin(request)}${paths.settings}?openrouter=${result}`);
    response.cookies.set(OPENROUTER_COOKIE, "", { path: paths.base, maxAge: 0 });
    return response;
  };
  const [state, verifier] = (request.cookies.get(OPENROUTER_COOKIE)?.value ?? "").split(".");
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const returnedState = request.nextUrl.searchParams.get("state") ?? "";
  if (!state || !verifier || !code || !sameText(state, returnedState)) return back("expired");
  if (!(await isAuthenticated())) return back("expired");
  const secretKey = connectionKey();
  if (!secretKey) return back("not-ready");
  const key = await exchangeOpenRouterCode(code, verifier);
  if (!key) return back("refused");
  const preset = presetFor("openrouter")!;
  try {
    const convex = await getAuthedConvexClient();
    const connectionId = await convex.mutation(api.llmConnections.create, {
      projectId: projectId as Id<"projects">,
      label: "OpenRouter (signed in)",
      provider: preset.id,
      baseUrl: preset.baseUrl,
      defaultModel: preset.defaultModel,
      ciphertext: await encryptIntegrationSecret(key, secretKey, projectId),
      keyLast4: lastFour(key),
    });
    // Signing in is an explicit choice to use this account, so it becomes the one AI checks use.
    await convex.mutation(api.llmConnections.setDefault, { projectId: projectId as Id<"projects">, connectionId });
  } catch {
    return back("not-saved");
  }
  return back("connected");
}
