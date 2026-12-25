import type { NextRequest } from "next/server";
import { api } from "convex/_generated/api";
import { keyAccessError, lookupProjectByKeyHash, projectForApiKeyRequest } from "@/lib/api-key-auth";
import { hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { getConvexClient } from "@/lib/convex";
import { claimOnce, getStrings } from "@/lib/redis-cache";
import { callToOtlp, type VoiceCall } from "@/lib/voice-calls/call";
import { POST as storeSpans } from "../otel/route.ts";

const MAX_BODY_BYTES = 4 * 1024 * 1024;
/** Platforms try again for minutes, or hours when set to; a call without a time keeps its first one this long. */
const UNTIMED_SECONDS = 24 * 60 * 60;

/** The client's name as a tag. Tags are split on commas, so one becomes a space. A call is never refused over its label. */
function clientName(url: URL) {
  return (url.searchParams.get("client") ?? "").normalize("NFC").replace(/[,\p{Cc}\s]+/gu, " ").trim().match(/^.{0,60}/u)?.[0].trim() || undefined;
}

/** The time a call without one was first received, so that sending it again does not make a second run. */
async function firstReceived(call: VoiceCall, key: string) {
  const claim = `voice:untimed:${hashApiKey(`${key}:${call.platform}:${call.id}`)}`;
  try {
    if (await claimOnce(claim, UNTIMED_SECONDS, String(call.startMs))) return call;
    const ms = Number((await getStrings([claim]))[0]);
    const shift = ms - call.startMs;
    return ms ? { ...call, startMs: ms, endMs: ms, steps: call.steps.map((step) => ({ ...step, startMs: step.startMs + shift, endMs: step.endMs + shift })) } : call;
  } catch {
    return call;
  }
}

/**
 * The key a voice platform sends: the Authorization header, or `?key=` for platforms that can only be given a web
 * address. Web addresses end up in logs and settings pages, so a key in one may only be able to send data. The key is
 * checked before the call is read, so a wrong one shows on the first event and costs no work.
 */
async function keyFrom(request: Request, url: URL): Promise<string | Response> {
  const header = request.headers.get("authorization");
  const key = (header ? header.replace(/^Bearer\s+/i, "") : url.searchParams.get("key") ?? "").trim();
  if (!isUncoilApiKey(key)) return Response.json({ error: header ? "Invalid API key" : "Add a send-only Uncoil API key to the web address: ?key=YOUR_KEY" }, { status: 401 });
  const project = await lookupProjectByKeyHash(hashApiKey(key));
  if (!project) {
    const paused = await getConvexClient().query(api.projects.isApiKeyPaused, { apiKeyHash: hashApiKey(key) }).catch(() => false);
    if (paused) return Response.json({ error: "This API key was paused after repeated rate-limit errors. Create a new key on the API keys page.", code: "key_paused" }, { status: 403 });
    // Says whether the key is from another region. Known keys skip it, because it has a limit per minute for them.
    const found = await projectFor(url, key);
    return "error" in found ? found.error : key;
  }
  if (!header && !keyAccessError(project, "read")) {
    return Response.json({ error: "This key can read your runs, so it can't go in a web address. Make a key with \"Send data only\" on the API keys page and use that.", code: "key_scope" }, { status: 403 });
  }
  return keyAccessError(project, "send") ?? key;
}

const projectFor = (url: URL, key: string) => projectForApiKeyRequest(new Request(url, { headers: { authorization: `Bearer ${key}` } }), "runtime");

/**
 * Takes one webhook of a voice platform. `read` returns the finished call, or null for every other event, which is
 * answered with 200 so the platform does not send it again. The call then goes through the OpenTelemetry route, so
 * masking, limits and duplicate checks are the same as for any other run.
 */
export async function receiveCall(request: NextRequest, read: (body: Record<string, unknown>) => VoiceCall | null) {
  const url = new URL(request.url);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return Response.json({ error: "Payload too large" }, { status: 413 });
  const key = await keyFrom(request, url);
  if (key instanceof Response) return key;

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return Response.json({ error: "Payload too large" }, { status: 413 });
  let spans: string | undefined;
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
    const call = read(body as Record<string, unknown>);
    spans = call ? JSON.stringify(callToOtlp(call.untimed ? await firstReceived(call, key) : call, clientName(url))) : undefined;
  } catch {
    return Response.json({ error: "The body is not a call this address understands. Forward the webhook unchanged, as JSON." }, { status: 422 });
  }
  if (!spans) return Response.json({ ok: true, ignored: true });

  return storeSpans(new Request(new URL("/api/otel", url), {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: spans,
  }) as NextRequest);
}

/** Opening the address in a browser says whether it is right and which project its calls go to. */
export async function checkAddress(request: NextRequest) {
  const url = new URL(request.url);
  const key = await keyFrom(request, url);
  if (key instanceof Response) return key;
  const found = await projectFor(url, key);
  if ("error" in found) return found.error;
  return Response.json({ ok: true, project: found.projectName, client: clientName(url), message: "This address works. Paste it in your voice platform, then make a test call." });
}
