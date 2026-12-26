import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { hashApiKey } from "@/lib/api-keys";
import { projectForApiKeyRequest } from "@/lib/api-key-auth";
import { privateJson } from "@/lib/private-json";
import { reportHandledError } from "@/lib/crash-report";
import { fingerprintOfFailure, summarizeFailure } from "@/lib/run-failure";
import { getSpansForRun } from "@/lib/tinybird";
import { redactString } from "@/lib/redaction";
import { consumeRateLimit } from "@/lib/redis-cache";

const MAX_BODY_BYTES = 8 * 1024;
const WRITES_PER_MINUTE = 60;
const READS_PER_MINUTE = 300;
const MAX_FIELD = 200;
const MAX_NOTE = 500;

type Redact = (text: string) => string;

/** Counts one request against the project's per-minute allowance. A broken limiter lets the request through outside production. */
async function withinLimit(projectId: string, kind: "read" | "write") {
  try {
    const result = await consumeRateLimit(`v1-fixes-${kind}:${projectId}`, 1, kind === "write" ? WRITES_PER_MINUTE : READS_PER_MINUTE, 60);
    return result.allowed;
  } catch {
    return process.env.NODE_ENV !== "production";
  }
}

function tooMany() {
  return privateJson({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: { "Retry-After": "60" } });
}

function present(note: { id: string; fingerprint: string; note: string; runId?: string; release?: string; createdAt: number }, redact: Redact) {
  return { id: note.id, fingerprint: note.fingerprint, note: redact(note.note), runId: note.runId ?? null, release: note.release ?? null, createdAt: new Date(note.createdAt).toISOString() };
}

/** Saves a fix note under a failure fingerprint for the key's own project. */
export async function POST(request: Request) {
  const auth = await projectForApiKeyRequest(request, "manage");
  if ("error" in auth) return auth.error;
  if (!(await withinLimit(auth.projectId, "write"))) return tooMany();

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return privateJson({ error: "Body too large." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { body = null; }
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const text = (key: string, max: number, required: boolean) => {
    const value = input?.[key];
    if (value === undefined && !required) return undefined;
    return typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null;
  };
  let fingerprint = text("fingerprint", MAX_FIELD, false);
  const note = text("note", MAX_NOTE, true);
  const runId = text("runId", MAX_FIELD, false);
  const release = text("release", MAX_FIELD, false);
  if (fingerprint === undefined && runId) {
    // No fingerprint given: take it from the step whose error ended the run, the same way run detail looks it up.
    try {
      const failure = summarizeFailure(await getSpansForRun(runId, auth.projectId), auth.redactionRules);
      if (!failure) return privateJson({ error: "That run has no failed step, so there is no failure to attach a fix to." }, { status: 404 });
      fingerprint = fingerprintOfFailure(failure);
    } catch (error) {
      await reportHandledError("POST /api/v1/fixes", error);
      return privateJson({ error: "Run data is temporarily unavailable. Try again in a moment." }, { status: 503 });
    }
  }
  if (!fingerprint || !note || runId === null || release === null) {
    return privateJson({ error: `Invalid body. fingerprint: text up to ${MAX_FIELD} characters (or a runId that failed), note: text up to ${MAX_NOTE} characters, runId and release: optional text.` }, { status: 400 });
  }

  const rules = auth.redactionRules?.length ? auth.redactionRules : undefined;
  const redact: Redact = (value) => (auth.redactionRules ? redactString(value, rules) : value);
  try {
    // The note is redacted before it is stored, so secrets pasted into it never reach the database.
    const saved = await getConvexClient().mutation(api.fixes.add, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint, note: redact(note), runId, release });
    if (!saved) return privateJson({ error: "Invalid API key" }, { status: 401 });
    return privateJson({ fix: present(saved, redact) }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("Fix note limit reached")) {
      return privateJson({ error: "This project has reached its fix note limit (2,000). Fix notes for one failure keep the newest 20." }, { status: 429 });
    }
    await reportHandledError("POST /api/v1/fixes", error);
    return privateJson({ error: "Fix notes are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}

/** Lists the key's own project notes for one fingerprint, newest first. */
export async function GET(request: Request) {
  const auth = await projectForApiKeyRequest(request);
  if ("error" in auth) return auth.error;
  const fingerprint = new URL(request.url).searchParams.get("fingerprint")?.trim();
  if (!fingerprint || fingerprint.length > MAX_FIELD) {
    return privateJson({ error: `Invalid query. fingerprint: required, up to ${MAX_FIELD} characters.` }, { status: 400 });
  }
  if (!(await withinLimit(auth.projectId, "read"))) return tooMany();

  const rules = auth.redactionRules?.length ? auth.redactionRules : undefined;
  const redact: Redact = (value) => (auth.redactionRules ? redactString(value, rules) : value);
  try {
    const notes = await getConvexClient().query(api.fixes.listByFingerprint, { apiKeyHash: hashApiKey(request.headers.get("authorization")!.slice(7).trim()), fingerprint });
    if (!notes) return privateJson({ error: "Invalid API key" }, { status: 401 });
    return privateJson({ fixes: notes.map((note) => present(note, redact)) });
  } catch (error) {
    await reportHandledError("GET /api/v1/fixes", error);
    return privateJson({ error: "Fix notes are temporarily unavailable. Try again in a moment." }, { status: 503 });
  }
}
