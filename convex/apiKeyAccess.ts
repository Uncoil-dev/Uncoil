import { v } from "convex/values";

/**
 * What a project API key may do. Keys made before scopes existed have no scope stored and count as "full".
 * - full: everything below.
 * - ingest: send runs and feedback, plus the calls the SDK makes while an app runs (guard checks, prompts, whoami).
 * - read: read runs, costs and fix notes, plus the same runtime calls. It cannot send data.
 */
export const apiKeyScopeValidator = v.union(v.literal("full"), v.literal("ingest"), v.literal("read"));
export type ApiKeyScope = "full" | "ingest" | "read";

/** Kinds of key-authenticated request: send data, read data, SDK runtime calls, and changing project state. */
export type ApiKeyAction = "send" | "read" | "runtime" | "manage";

const ALLOWED: Record<ApiKeyScope, readonly ApiKeyAction[]> = {
  full: ["send", "read", "runtime", "manage"],
  ingest: ["send", "runtime"],
  read: ["read", "runtime"],
};

/** Expiry choices offered when a key is made, in days. */
export const API_KEY_EXPIRY_DAYS = [30, 90, 365] as const;

type KeyFields = { apiKeyStatus?: string; apiKeyScope?: ApiKeyScope; apiKeyExpiresAt?: number | null };

/** True when the key has passed its expiry time. Keys without one never expire. */
export function apiKeyExpired(key: KeyFields, now: number) {
  return typeof key.apiKeyExpiresAt === "number" && key.apiKeyExpiresAt <= now;
}

/** True when the key's scope covers the action. Status and expiry are checked separately. */
export function scopeAllows(scope: ApiKeyScope | null | undefined, action: ApiKeyAction) {
  return ALLOWED[scope ?? "full"].includes(action);
}

/** True when an active, unexpired key may perform the action. */
export function keyAllows(key: KeyFields, action: ApiKeyAction, now: number) {
  return key.apiKeyStatus === "active" && !apiKeyExpired(key, now) && scopeAllows(key.apiKeyScope, action);
}
