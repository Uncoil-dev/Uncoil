import { NextRequest, NextResponse } from "next/server";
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

/** OpenRouter sends the person back here with a one-time code. We swap it for their key, lock it, and save it as a connection. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const paths = openRouterPaths(projectId);
  const back = (result: string) => {
    const response = NextResponse.redirect(`${getPublicOrigin(request)}${paths.settings}&openrouter=${result}`);
    response.cookies.set(OPENROUTER_COOKIE, "", { path: paths.base, maxAge: 0 });
    return response;
  };
  const verifier = request.cookies.get(OPENROUTER_COOKIE)?.value ?? "";
  const code = request.nextUrl.searchParams.get("code") ?? "";
  if (!verifier || !code) return back("expired");
  if (!(await isAuthenticated())) return back("expired");
  const secretKey = connectionKey();
  if (!secretKey) return back("not-ready");
  const key = await exchangeOpenRouterCode(code, verifier);
  if (!key) return back("refused");
  const preset = presetFor("openrouter")!;
  let convex: Awaited<ReturnType<typeof getAuthedConvexClient>>;
  let connectionId: Id<"llmConnections">;
  try {
    convex = await getAuthedConvexClient();
    connectionId = await convex.mutation(api.llmConnections.create, {
      projectId: projectId as Id<"projects">,
      label: "OpenRouter (signed in)",
      provider: preset.id,
      baseUrl: preset.baseUrl,
      defaultModel: preset.defaultModel,
      ciphertext: await encryptIntegrationSecret(key, secretKey, projectId),
      keyLast4: lastFour(key),
    });
  } catch {
    return back("not-saved");
  }
  try {
    // Signing in is an explicit choice to use this account, so it becomes the one AI checks use.
    await convex.mutation(api.llmConnections.setDefault, { projectId: projectId as Id<"projects">, connectionId });
  } catch {
    return back("not-default");
  }
  return back("connected");
}
