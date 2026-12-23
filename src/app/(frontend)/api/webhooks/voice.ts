import type { NextRequest } from "next/server";
import { keyAccessError, lookupProjectByKeyHash, projectForApiKeyRequest } from "@/lib/api-key-auth";
import { hashApiKey, isUncoilApiKey } from "@/lib/api-keys";
import { callToOtlp, type VoiceCall } from "@/lib/voice-calls/call";
import { POST as storeSpans } from "../otel/route.ts";

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const CLIENT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._&'-]{0,59}$/u;

/**
 * The key a voice platform sends: the Authorization header, or `?key=` for platforms that can only be given a web
 * address. Web addresses end up in logs and settings pages, so a key in one may only be able to send data.
 */
async function keyFrom(request: Request, url: URL): Promise<string | Response> {
  const header = request.headers.get("authorization");
  if (header) return header.replace(/^Bearer\s+/i, "").trim();
  const key = url.searchParams.get("key")?.trim() ?? "";
  if (!isUncoilApiKey(key)) return Response.json({ error: "Add a send-only Uncoil API key to the web address: ?key=YOUR_KEY" }, { status: 401 });
  const project = await lookupProjectByKeyHash(hashApiKey(key));
  // An unknown, paused or wrong-region key gets its own answer from the ingest route.
  if (project && !keyAccessError(project, "read")) {
    return Response.json({ error: "This key can read your runs, so it can't go in a web address. Make a key with \"Send data only\" on the API keys page and use that.", code: "key_scope" }, { status: 403 });
  }
  return key;
}

/**
 * Takes one webhook of a voice platform. `read` returns the finished call, or null for every other event, which is
 * answered with 200 so the platform does not send it again. The call then goes through the OpenTelemetry route, so
 * masking, limits and duplicate checks are the same as for any other run.
 */
export async function receiveCall(request: NextRequest, read: (body: Record<string, unknown>) => VoiceCall | null) {
  const url = new URL(request.url);
  const client = url.searchParams.get("client")?.trim();
  if (client && !CLIENT_NAME.test(client)) return Response.json({ error: "The client name can hold letters, digits, spaces and . _ & ' - and at most 60 characters." }, { status: 400 });
  const key = await keyFrom(request, url);
  if (key instanceof Response) return key;

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return Response.json({ error: "Payload too large" }, { status: 413 });
  let call: VoiceCall | null;
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
    call = read(body as Record<string, unknown>);
  } catch {
    return Response.json({ error: "The body is not a call this address understands. Forward the webhook unchanged, as JSON." }, { status: 422 });
  }
  if (!call) return Response.json({ ok: true, ignored: true });

  return storeSpans(new Request(new URL("/api/otel", url), {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(callToOtlp(call, client)),
  }) as NextRequest);
}

/** Opening the address in a browser says whether it is right and which project its calls go to. */
export async function checkAddress(request: NextRequest) {
  const url = new URL(request.url);
  const key = await keyFrom(request, url);
  if (key instanceof Response) return key;
  const found = await projectForApiKeyRequest(new Request(url, { headers: { authorization: `Bearer ${key}` } }), "runtime");
  if ("error" in found) return found.error;
  return Response.json({ ok: true, project: found.projectName, client: url.searchParams.get("client") ?? undefined, message: "This address works. Paste it in your voice platform, then make a test call." });
}
