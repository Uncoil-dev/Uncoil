import { createHash } from "node:crypto";
import { inngest } from "@/lib/inngest";
import { inngestFunctions } from "@/inngest/functions";

export type RegistrationCheck =
  | { ok: boolean; expected: number; registered: number; missing: string[]; extra: string[] }
  | { ok: false; error: string };

type RegisteredFunction = { id?: string; archived_at?: string | null };

// Inngest accepts the signing key either plain or hashed. Send the hash, as the SDK does, so the
// plain key never leaves the app.
export function hashSigningKey(signingKey: string) {
  const prefix = signingKey.match(/^signkey-\w+-/)?.[0] ?? "";
  const key = signingKey.slice(prefix.length);
  return `${prefix}${createHash("sha256").update(Buffer.from(key, "hex")).digest("hex")}`;
}

// Go writes an unset time as year 1; anything else means the function was removed.
const isArchived = (fn: RegisteredFunction) => Boolean(fn.archived_at) && !fn.archived_at!.startsWith("0001-01-01");

type ConfigSource = { getConfig(options: { baseUrl: URL; appPrefix: string }): { id: string }[] };

// The ids the serve route registers. The SDK's own config is used because a job with an
// onFailure handler registers a second function, "<id>-failure".
export function registeredIdsFor(functions: readonly unknown[]) {
  const baseUrl = new URL("http://localhost/api/inngest");
  return functions.flatMap((fn) => (fn as ConfigSource).getConfig({ baseUrl, appPrefix: inngest.id }).map((config) => config.id));
}

/**
 * Compares the jobs this build serves with the jobs the Inngest server has registered for the
 * app. A job that is served but not registered never runs; one that is registered but no longer
 * served fails every time it is called.
 */
export async function checkInngestRegistration(options: {
  baseUrl?: string;
  signingKey?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<RegistrationCheck> {
  const baseUrl = (options.baseUrl ?? process.env.INNGEST_BASE_URL)?.trim().replace(/\/+$/, "");
  const signingKey = (options.signingKey ?? process.env.INNGEST_SIGNING_KEY)?.trim();
  if (!baseUrl || !signingKey) return { ok: false, error: "not configured" };

  const expectedIds = registeredIdsFor(inngestFunctions).sort();
  let registered: RegisteredFunction[];
  try {
    const response = await (options.fetchImpl ?? fetch)(`${baseUrl}/v1/apps/${encodeURIComponent(inngest.id)}/functions`, {
      headers: { Authorization: `Bearer ${hashSigningKey(signingKey)}` },
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return { ok: false, error: `inngest answered ${response.status}` };
    const body: unknown = await response.json();
    if (!Array.isArray(body)) return { ok: false, error: "unexpected answer" };
    registered = body as RegisteredFunction[];
  } catch {
    return { ok: false, error: "inngest unreachable" };
  }

  const registeredIds = [...new Set(registered.filter((fn) => !isArchived(fn)).map((fn) => fn.id ?? ""))].sort();
  const missing = expectedIds.filter((id) => !registeredIds.includes(id));
  const extra = registeredIds.filter((id) => !expectedIds.includes(id));
  return { ok: missing.length === 0 && extra.length === 0, expected: expectedIds.length, registered: registeredIds.length, missing, extra };
}
