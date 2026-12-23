import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import { MASKED_KEY_FIX, isMaskedKey, whereEnvWasLookedFor } from "./env-file";
import { regionOfHost } from "./region";

export type DoctorStatus = "ok" | "warn" | "fail" | "skip";

export interface DoctorCheck {
  id: "runtime" | "sdk" | "libraries" | "key" | "region" | "otlp" | "network" | "project" | "recent" | "trace";
  title: string;
  status: DoctorStatus;
  message: string;
  /** Plain-language fix, present when the check did not pass. */
  hint?: string;
}

export interface DoctorOptions {
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Skip the test trace; only check the key shape, region and network. */
  send?: boolean;
  /** Project the key is expected to belong to. Defaults to UNCOIL_PROJECT_ID. */
  projectId?: string;
  /** Seconds before a request is given up on. Defaults to 10. */
  timeoutMs?: number;
}

export interface DoctorReport {
  ok: boolean;
  host: string;
  checks: DoctorCheck[];
  /** Set when the test trace was accepted. Search for it in your dashboard. */
  runId?: string;
  /** Dashboard link to the test trace, when the key's project is known. */
  traceUrl?: string;
}

function keyRegion(apiKey: string): UncoilRegion | undefined {
  if (/^(uncoil|tracify)_sk_live_eu_/.test(apiKey)) return "eu";
  if (/^(uncoil|tracify)_sk_live_us_/.test(apiKey)) return "us";
  if (/^(uncoil|tracify)_sk_live_/.test(apiKey)) return "eu";
  return undefined;
}

/** Shows enough of a key to recognise it without leaking it. */
export function maskKey(apiKey: string) {
  if (apiKey.length <= 12) return "***";
  return `${apiKey.slice(0, 16)}…${apiKey.slice(-4)}`;
}

/** Model libraries the SDK can trace automatically. */
const MODEL_LIBRARIES = ["openai", "@anthropic-ai/sdk", "@langchain/core", "ai"];

function sdkVersion() {
  try {
    return (JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Supported model libraries that resolve from the folder the check runs in. */
function foundLibraries() {
  return MODEL_LIBRARIES.filter((name) => {
    // Packages with an exports map often hide package.json, so fall back to the package's own entry point.
    for (const request of [`${name}/package.json`, name]) {
      try { require.resolve(request, { paths: [process.cwd()] }); return true; } catch { /* try the next form */ }
    }
    return false;
  });
}

function id() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function errorText(error: unknown) {
  const err = error as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "the request timed out";
  return err?.cause?.code || err?.cause?.message || err?.message || String(error);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SILENT_HINT = "Likely causes: the agent code never calls the SDK (or exits before it flushes), the app runs with a different UNCOIL_API_KEY than this one, the key points at another region or host, tracing is switched off in this environment, or the library you call is not one the SDK instruments.";

/** Warns when the key has never been used, or not within the last 24 hours. Runs before the test trace so the doctor's own trace cannot hide a silent app. */
function recentUse(lastUsedAt: number | null | undefined, now = Date.now()): DoctorCheck | undefined {
  if (lastUsedAt === undefined) return undefined; // older servers do not report it
  if (lastUsedAt === null) return { id: "recent", title: "Recent traces", status: "warn", message: "No trace has arrived with this key yet.", hint: SILENT_HINT };
  const age = now - lastUsedAt;
  if (age <= DAY_MS) return { id: "recent", title: "Recent traces", status: "ok", message: "A trace arrived with this key in the last 24 hours." };
  const days = Math.floor(age / DAY_MS);
  return { id: "recent", title: "Recent traces", status: "warn", message: `No trace has arrived with this key for ${days} day${days === 1 ? "" : "s"}.`, hint: SILENT_HINT };
}

/** True when OTEL_EXPORTER_OTLP_HEADERS carries an Authorization bearer token (header names are case-insensitive, values may be URL-encoded). */
function hasBearerHeader(raw: string) {
  return raw.split(",").some((pair) => {
    const eq = pair.indexOf("=");
    if (eq < 0 || pair.slice(0, eq).trim().toLowerCase() !== "authorization") return false;
    let value = pair.slice(eq + 1).trim();
    try { value = decodeURIComponent(value); } catch { /* use the raw value */ }
    return /^bearer\s+\S/i.test(value);
  });
}

/** Warnings for OpenTelemetry exporter settings that Uncoil's /api/otel route cannot accept. Empty when none are set or all look fine. */
function otlpProblems(host: string) {
  const env = process.env;
  const protocol = (env.OTEL_EXPORTER_OTLP_TRACES_PROTOCOL || env.OTEL_EXPORTER_OTLP_PROTOCOL || "").trim().toLowerCase();
  const endpoint = (env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || env.OTEL_EXPORTER_OTLP_ENDPOINT || "").trim();
  const headers = env.OTEL_EXPORTER_OTLP_TRACES_HEADERS || env.OTEL_EXPORTER_OTLP_HEADERS || "";
  const problems: string[] = [];
  if (protocol === "http/protobuf" || protocol === "grpc") {
    problems.push(`OTEL_EXPORTER_OTLP_PROTOCOL is "${protocol}", but Uncoil only accepts OTLP JSON and answers protobuf with HTTP 415. Set OTEL_EXPORTER_OTLP_PROTOCOL=http/json.`);
  }
  let endpointHost: string | undefined;
  try { endpointHost = endpoint ? new URL(endpoint).origin : undefined; } catch { /* not a URL; the exporter will complain on its own */ }
  if (endpointHost && endpointHost !== new URL(host).origin && !hasBearerHeader(headers)) {
    problems.push(`OTEL_EXPORTER_OTLP_ENDPOINT points at ${endpointHost}, not ${host}, and OTEL_EXPORTER_OTLP_HEADERS has no Authorization bearer. To send to Uncoil, set OTEL_EXPORTER_OTLP_ENDPOINT=${host}/api/otel and OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <your Uncoil API key>".`);
  }
  return problems;
}

/** Runs every setup check in order and never throws. */
export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const add = (check: DoctorCheck) => { checks.push(check); return check; };
  const timeoutMs = options.timeoutMs ?? 10_000;
  const apiKey = (options.apiKey || (process.env.UNCOIL_API_KEY ?? process.env.TRACIFY_API_KEY) || "").trim();
  const envRegion = (process.env.UNCOIL_REGION ?? process.env.TRACIFY_REGION)?.trim().toLowerCase();
  const wanted = (options.region || (envRegion === "eu" || envRegion === "us" ? envRegion : undefined)) as UncoilRegion | undefined;
  const found = keyRegion(apiKey);
  const host = (options.host || (process.env.UNCOIL_HOST ?? process.env.TRACIFY_HOST) || UNCOIL_REGION_HOSTS[wanted ?? found ?? "eu"]).replace(/\/$/, "");
  const report = (): DoctorReport => ({ ok: !checks.some((c) => c.status === "fail"), host, checks, runId, traceUrl });
  let runId: string | undefined;
  let traceUrl: string | undefined;
  let projectId: string | undefined;

  const nodeMajor = Number(process.versions?.node?.split(".")[0]);
  if (typeof fetch !== "function" || nodeMajor < 18) {
    add({ id: "runtime", title: "Runtime", status: "fail", message: `This runtime has no built-in fetch (Node ${process.versions?.node ?? "unknown"}).`, hint: "Use Node 18 or newer." });
    return report();
  }
  add({ id: "runtime", title: "Runtime", status: "ok", message: `Node ${process.versions.node}` });
  add({ id: "sdk", title: "SDK", status: "ok", message: `@uncoil.dev/sdk ${sdkVersion()}` });
  const libraries = foundLibraries();
  add(libraries.length
    ? { id: "libraries", title: "Model libraries", status: "ok", message: `Found ${libraries.join(", ")}; not found: ${MODEL_LIBRARIES.filter((n) => !libraries.includes(n)).join(", ") || "none"}.` }
    : { id: "libraries", title: "Model libraries", status: "warn", message: `None found (looked for ${MODEL_LIBRARIES.join(", ")}).`, hint: "Run the check from your project folder, or install the library your agent calls (for example `npm install openai`)." });

  if (!apiKey) {
    add({ id: "key", title: "API key", status: "fail", message: "No API key was found.", hint: `Run \`npx @uncoil.dev/sdk login\` in this folder to save your key, or set the UNCOIL_API_KEY environment variable, or run with --key. Create a key on the API keys page of your dashboard.${whereEnvWasLookedFor(process.cwd())}` });
    return report();
  }
  if (!/^(uncoil|tracify)_sk_/.test(apiKey)) {
    add({ id: "key", title: "API key", status: "fail", message: `${maskKey(apiKey)} does not look like an Uncoil key (they start with uncoil_sk_).`, hint: "Copy the key again from the API keys page; make sure no other service's key was pasted by mistake." });
    return report();
  }
  if (isMaskedKey(apiKey)) {
    add({ id: "key", title: "API key", status: "fail", message: "That is a shortened copy of an Uncoil API key.", hint: MASKED_KEY_FIX });
    return report();
  }
  add({ id: "key", title: "API key", status: "ok", message: `Found ${maskKey(apiKey)}` });

  let webAddress = false;
  try { webAddress = ["http:", "https:"].includes(new URL(host).protocol); } catch { /* handled below */ }
  if (!webAddress) {
    add({ id: "region", title: "Region and host", status: "fail", message: `The host "${host}" is not a valid web address.`, hint: 'Use a full address such as "https://eu.cloud.uncoil.dev", or drop the host option and use --region eu or us.' });
    return report();
  }
  const hostRegion = regionOfHost(host, UNCOIL_REGION_HOSTS);
  if (found && hostRegion && found !== hostRegion) {
    add({ id: "region", title: "Region and host", status: "fail", message: `This key belongs to ${found.toUpperCase()}, but you are pointing at ${hostRegion.toUpperCase()}.`, hint: `Set UNCOIL_REGION=${found} (or run with --region ${found}), or create a key in the ${hostRegion.toUpperCase()} region.` });
    return report();
  }
  const regionMessage = hostRegion ? `${hostRegion.toUpperCase()} · ${host}` : `Custom host · ${host}`;
  if (!options.region && envRegion && !wanted) {
    add({ id: "region", title: "Region and host", status: "fail", message: `UNCOIL_REGION is "${envRegion}", which is not a region, so the SDK records nothing.`, hint: "Set UNCOIL_REGION to eu or us, or remove it to use the region your key belongs to." });
    return report();
  }
  add({ id: "region", title: "Region and host", status: "ok", message: regionMessage });

  const otlp = otlpProblems(host);
  if (otlp.length) {
    add({ id: "otlp", title: "OpenTelemetry exporter", status: "warn", message: otlp.join(" "), hint: "Only matters if you send traces through an OpenTelemetry exporter. Fix the variables named above, or unset them to use the Uncoil SDK directly." });
  }

  const proxyNote = process.env.HTTPS_PROXY || process.env.https_proxy ? " A proxy is set in your environment, and Node's fetch does not use it automatically; allow this host or route the request through your proxy." : "";
  try {
    const response = await fetch(host, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    add({ id: "network", title: "Network", status: "ok", message: `Reached ${host} (HTTP ${response.status}).` });
  } catch (error) {
    add({ id: "network", title: "Network", status: "fail", message: `Could not reach ${host} (${errorText(error)}).`, hint: `Check your internet connection, firewall and the host setting.${proxyNote}` });
    return report();
  }

  // Which project does this key send to? Older servers have no such route, so anything unexpected is skipped quietly.
  const expectedProject = (options.projectId || (process.env.UNCOIL_PROJECT_ID ?? process.env.TRACIFY_PROJECT_ID) || "").trim();
  try {
    const response = await fetch(`${host}/api/sdk/whoami`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(timeoutMs) });
    const data = response.ok ? await response.json() as { projectId?: string; projectName?: string; lastUsedAt?: number | null } : null;
    if (data?.projectId) {
      if (expectedProject && expectedProject !== data.projectId) {
        add({ id: "project", title: "Project", status: "fail", message: `UNCOIL_PROJECT_ID points at a different project than this key ("${data.projectName ?? data.projectId}").`, hint: "Run `npx @uncoil.dev/sdk login` in this folder again so the key and project are saved together." });
        return report();
      }
      projectId = data.projectId;
      add({ id: "project", title: "Project", status: "ok", message: `Traces will land in: ${data.projectName ?? data.projectId}` });
      const recent = recentUse(data.lastUsedAt);
      if (recent) add(recent);
    }
  } catch { /* the trace check below reports connection problems */ }

  if (options.send === false) {
    add({ id: "trace", title: "Test trace", status: "skip", message: "Skipped (--no-send)." });
    return report();
  }

  const spanRunId = `doctor_${id()}`;
  const started = Date.now();
  const span = {
    spanId: `doctor_span_${id()}`,
    runId: spanRunId,
    traceName: "Uncoil setup check",
    spanType: "llm_call",
    modelId: "uncoil-doctor",
    createdAt: new Date(started).toISOString(),
    latencyMs: 1,
    input: "Setup check from uncoil doctor",
    output: "If you can see this trace in your dashboard, the SDK is set up correctly.",
    tags: ["uncoil-doctor"],
    metadata: { source: "uncoil doctor", sdk: "ts" },
  };
  try {
    const response = await fetch(`${host}/api/ingest`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(span),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const status = response.status;
    if (response.ok) {
      runId = spanRunId;
      if (projectId) traceUrl = `${host}/dashboard/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(spanRunId)}`;
      add({ id: "trace", title: "Test trace", status: "ok", message: traceUrl ? `Accepted. Open it: ${traceUrl}` : `Accepted. Look for "Uncoil setup check" (run ${spanRunId}) in your dashboard.` });
    } else if (status === 401) {
      add({ id: "trace", title: "Test trace", status: "fail", message: "Uncoil rejected the API key (401).", hint: "The key is wrong, was revoked, or belongs to another region. Create a fresh one on the API keys page." });
    } else if (status === 403) {
      add({ id: "trace", title: "Test trace", status: "fail", message: "This key is not allowed to send data (403).", hint: "The key may be paused, read-only or from another project. The API keys page of your dashboard shows which." });
    } else if (status === 402 || status === 429) {
      add({ id: "trace", title: "Test trace", status: "fail", message: `Uncoil is not taking data right now (${status}).`, hint: "You may be over your plan's limit or sending too fast. Check usage on the billing page, then try again." });
    } else if (status >= 500) {
      add({ id: "trace", title: "Test trace", status: "fail", message: `Uncoil had a problem on its side (${status}).`, hint: "Your app is not affected. Check the status page and try again in a minute." });
    } else {
      add({ id: "trace", title: "Test trace", status: "fail", message: `Uncoil did not accept the test trace (${status}).`, hint: "Update @uncoil.dev/sdk to the latest version; if it still happens, contact support." });
    }
  } catch (error) {
    add({ id: "trace", title: "Test trace", status: "fail", message: `The test trace could not be sent (${errorText(error)}).`, hint: `Check your connection and try again.${proxyNote}` });
  }
  return report();
}

/** Checklist for runs that do not show up in the dashboard. */
const TROUBLESHOOTING_URL = "https://uncoil.dev/docs/troubleshooting";

const MARKS: Record<DoctorStatus, string> = { ok: "✓", warn: "!", fail: "✗", skip: "-" };

export function formatReport(report: DoctorReport) {
  const lines = ["Uncoil setup check", ""];
  for (const check of report.checks) {
    lines.push(`${MARKS[check.status]} ${check.title}: ${check.message}`);
    if (check.hint && check.status !== "ok") lines.push(`    Fix: ${check.hint}`);
  }
  lines.push("", report.ok ? "All good. Your setup is ready to send traces." : "Something needs fixing; see the Fix lines above.");
  lines.push("", `Not seeing your traces? Work through the checklist: ${TROUBLESHOOTING_URL}`);
  return lines.join("\n");
}
