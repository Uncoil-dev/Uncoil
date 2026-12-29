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

const ADD_AGAIN = "Nothing was sent to any AI. Remove the connection and add it again in Project settings, under AI and model keys.";
const UNREADABLE = `This project has its own AI connection, but we can't open its key. ${ADD_AGAIN}`;
const NO_OPENING_KEY = "This project has its own AI connection, but our server can't open saved keys right now. Nothing was sent to any AI. The problem is on our side, so you don't have to change the connection.";
const BAD_ADDRESS = `This project has its own AI connection, but we can't call its address. ${ADD_AGAIN}`;
const NOT_CHECKED = "We couldn't check whether this project has its own AI connection, so nothing was sent to any AI. Try again in a moment. If it keeps happening, check AI and model keys in Project settings.";

/** The lookup itself failed, so it is not known whether the project has a connection. Worth another try, unlike one that can't be used. */
export class ConnectionNotCheckedError extends Error {}

/**
 * The project's own default model connection, or null when it has none, so callers use the platform key.
 * Throws a sentence for the person when there is one that can't be used, or when that can't be told: the
 * customer chose where their text goes, so it must never go out on the platform key instead.
 */
export async function getProjectLlm(convex: ConvexHttpClient, projectId: string, forJob = false): Promise<ProjectLlm | null> {
  const args = { projectId: projectId as Id<"projects">, jobSecret: connectionJobSecret() };
  // Background jobs have no signed-in user, so they read the connection with the job secret alone.
  const secret = await (forJob ? convex.query(api.topics.jobGetConnection, args) : convex.query(api.llmConnections.getDefaultSecret, args)).catch((error: unknown) => refuse(new ConnectionNotCheckedError(NOT_CHECKED), error));
  if (!secret) return null;
  const key = connectionKey();
  if (!key) return refuse(NO_OPENING_KEY, "UNCOIL_CONNECTION_KEY is not set");
  // The stored address is checked again right before use, not only when it was saved.
  const address = checkBaseUrl(secret.baseUrl, true);
  if (!address.ok) return refuse(BAD_ADDRESS, address.reason);
  const apiKey = await decryptIntegrationSecret(secret.ciphertext, key, projectId, true).catch((error: unknown) => refuse(UNREADABLE, error));
  return { apiKey, baseUrl: address.url, model: connectionModel(secret.provider, secret.defaultModel), provider: secret.provider };
}

function refuse(problem: string | Error, cause: unknown): never {
  console.warn("Project model connection could not be used:", cause instanceof Error ? cause.message : cause);
  throw typeof problem === "string" ? new Error(problem) : problem;
}

export { chatUrl } from "./llm-providers.ts";
