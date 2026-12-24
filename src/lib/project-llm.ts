import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { ConvexHttpClient } from "convex/browser";
import { decryptIntegrationSecret } from "@/lib/integration-crypto";
import { checkBaseUrl, connectionModel } from "./llm-providers.ts";

/** Needs UNCOIL_CONNECTION_KEY: 32 random bytes as base64. It lives only on the web server, never in Convex. */
export function connectionKey() {
  return process.env.UNCOIL_CONNECTION_KEY?.trim() || "";
}

/** The server-only secret Convex requires before it hands out a stored (sealed) key. */
export function connectionJobSecret() {
  return process.env.UNCOIL_RETENTION_SECRET?.trim() || process.env.TRACIFY_RETENTION_SECRET?.trim() || "";
}

export type ProjectLlm = { apiKey: string; baseUrl: string; model: string | null; provider: string };

/** The project's own default model connection, or null so callers fall back to the platform key. Never throws. */
export async function getProjectLlm(convex: ConvexHttpClient, projectId: string, forJob = false): Promise<ProjectLlm | null> {
  const key = connectionKey();
  if (!key) return null;
  try {
    const args = { projectId: projectId as Id<"projects">, jobSecret: connectionJobSecret() };
    // Background jobs have no signed-in user, so they read the connection with the job secret alone.
    const secret = forJob ? await convex.query(api.topics.jobGetConnection, args) : await convex.query(api.llmConnections.getDefaultSecret, args);
    if (!secret) return null;
    // The stored address is checked again right before use, not only when it was saved.
    const address = checkBaseUrl(secret.baseUrl);
    if (!address.ok) return null;
    return { apiKey: await decryptIntegrationSecret(secret.ciphertext, key, projectId, true), baseUrl: address.url, model: connectionModel(secret.provider, secret.defaultModel), provider: secret.provider };
  } catch (error) {
    console.warn("Project model connection could not be used:", error instanceof Error ? error.message : error);
    return null;
  }
}

export { chatUrl } from "./llm-providers.ts";
