import { builtin } from "./builtin";
import { proxyAnswer, proxyFor } from "./proxy-check";
import { recentRuns } from "./recent-runs";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import { MASKED_KEY_FIX, ODD_KEY_FIX, isMaskedKey, keyUnderAnotherName, whereEnvWasLookedFor } from "./env-file";
import { regionOfHost } from "./region";

const { readFileSync } = builtin("node:fs", () => require("node:fs") as typeof import("node:fs"));
const { join } = builtin("node:path", () => require("node:path") as typeof import("node:path"));

export type DoctorStatus = "ok" | "warn" | "fail" | "skip";

export interface DoctorCheck {
  id: "runtime" | "sdk" | "libraries" | "key" | "region" | "otlp" | "network" | "project" | "trace" | "agent";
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
  /** Name of your agent's run. Needed only when the agent runs in another folder or on another machine, such as a container. */
  agent?: string;
  /** Project the key is expected to belong to. Defaults to UNCOIL_PROJECT_ID. */
  projectId?: string;
  /** Seconds before a request is given up on. Defaults to 10. */
  timeoutMs?: number;
}

export interface DoctorReport {
  /** True only when no check failed, including the one that a run from your own agent arrived. */
  ok: boolean;
  host: string;
  checks: DoctorCheck[];
  /** Set when the test trace was accepted. Search for it in your dashboard. */
  runId?: string;
  /** Dashboard link to the test trace, when the key's project is known. */
  traceUrl?: string;
}

function keyRegion(apiKey: string): UncoilRegion | undefined {
  if (/^uncoil_sk_live_eu_/.test(apiKey)) return "eu";
  if (/^uncoil_sk_live_us_/.test(apiKey)) return "us";
  if (/^uncoil_sk_live_/.test(apiKey)) return "eu";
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

export function errorText(error: unknown) {
  const err = error as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "the request timed out";
  return err?.cause?.code || err?.cause?.message || err?.message || String(error);
}

/** The newest run from this agent, as `/api/sdk/whoami?agentRun=1` returns it. Setup checks, test traces and other agents never count. The last three are missing on a run read from the runs list. */
interface AgentRun { runId: string; name: string; startedAt: string; endedAt: string; steps: number; modelSteps?: number; bareCall?: boolean; missingTools?: boolean }

interface WhoAmI { projectId?: string; projectName?: string; agentRun?: AgentRun | null; otherRun?: { name: string; startedAt: string } | null }

const GUIDE_URL = "https://uncoil.dev/docs/provider-integrations";
/** An older run may be from before the setup was changed. */
const MAX_AGE_MS = 60 * 60 * 1000;
/** Room for the run ids in one request header; servers cap all headers together at 8 to 16 KB. */
const MAX_IDS_LENGTH = 4000;
const HOW_TO_RECORD_MODEL = `Call init() once at startup, before the OpenAI or Anthropic client is used. For the Vercel AI SDK wrap the model with uncoilMiddleware(), since init() does not see its calls. Other libraries: ${GUIDE_URL}. Then run your agent and this check again.`;
const HOW_TO_GROUP = `Wrap the function that runs your agent with traceAgent(), and each tool call with span(name, fn, { type: "tool" }). For the Vercel AI SDK use uncoilMiddleware(), traceTools() and traceAgent(). Other frameworks: ${GUIDE_URL}. Then run your agent and this check again.`;

function ago(ms: number) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes === 0) return "just now";
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 2880 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

/** Runs of setup checks, test traces and the dashboard's sample data, which are not from the user's agent. */
const CHECK_RUN = /^(onboarding-|doctor_|test_trace_|sample_)/;
/** An agent run with a tool holds at least its root, a model call and the tool. A lone model call holds two steps. */
const MIN_AGENT_STEPS = 3;

/**
 * Looks in the project's 20 newest runs, for a server that does not know `agentRun` yet. The list says that a run arrived and
 * how many steps it has, not what they are. Returns nothing when the list cannot be read, for example with a send-only key.
 */
async function fromRunsList(host: string, apiKey: string, timeoutMs: number, runIds: string[], agent?: string): Promise<Pick<WhoAmI, "agentRun" | "otherRun">> {
  try {
    const query = new URLSearchParams({ limit: "20", sinceMinutes: "10080", ...(agent && { agentName: agent }) });
    const response = await fetch(`${host}/api/v1/runs?${query}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return {};
    const { runs } = await response.json() as { runs: { runId: string; name: string; startedAt: string; durationMs: number; spanCount: number }[] };
    const found = runs.filter((run) => !CHECK_RUN.test(run.runId)).map((run): AgentRun => {
      const start = Date.parse(/Z$|[+-]\d\d:\d\d$/.test(run.startedAt) ? run.startedAt : `${run.startedAt.replace(" ", "T")}Z`);
      return { runId: run.runId, name: run.name, startedAt: new Date(start).toISOString(), endedAt: new Date(start + run.durationMs).toISOString(), steps: run.spanCount };
    });
    const own = agent ? found : found.filter((run) => runIds.includes(run.runId));
    if (!own.length && !agent && runs.length === 20) return {}; // the run may be further down the list
    // A chat title written after the agent run is a lone call, and does not take its place.
    const whole = own.find((run) => run.steps >= MIN_AGENT_STEPS);
    const newest = whole && Date.parse(own[0].startedAt) - Date.parse(whole.endedAt) <= MAX_AGE_MS ? whole : own[0];
    return { agentRun: newest ?? null, otherRun: newest || agent ? null : found[0] ?? null };
  } catch {
    return {};
  }
}

/**
 * Passes only on a run from the user's own agent, recorded as one run with its tools. The checks before it only prove the
 * key and the connection. `run` is null when none arrived and undefined when the server could not say.
 */
function agentCheck({ agentRun: run, otherRun }: WhoAmI, libraries: string[], agent?: string, silent = false, now = Date.now()): DoctorCheck {
  const fail = (message: string, hint: string): DoctorCheck => ({ id: "agent", title: "Your agent", status: "fail", message, hint });
  if (run === undefined) return fail("Couldn't confirm it: this server could not say whether a run from it has arrived.", "Run your agent once, then `npx \"@uncoil.dev/sdk\" runs --since 30m --json`: it should list that run once, with its model and tool calls counted in spanCount. A send-only key cannot read runs: look at the Tracing page instead. If you host Uncoil yourself, your server may be too old for this check; update it.");
  const vercel = libraries.includes("ai") ? "You have the Vercel AI SDK installed, and init() does not see its calls: wrap the model with uncoilMiddleware(), the tools with traceTools() and the agent function with traceAgent(). " : "";
  if (run === null && silent) return fail("Couldn't confirm it: the SDK started in this folder and has recorded no run since.", `Run your agent once, then run this check again. ${vercel}If it still finds nothing, the SDK does not see your agent's model calls: ${GUIDE_URL}. If the run was made in another process, name it: \`npx "@uncoil.dev/sdk" doctor --agent "my-agent"\`.`);
  if (run === null && otherRun) {
    const other = `${otherRun.name ? `"${otherRun.name}"` : "a run"}, ${ago(now - Date.parse(otherRun.startedAt))}`;
    return agent
      ? fail(`Couldn't confirm it: no run named "${agent}" has arrived in the last 7 days. The newest run in this project is ${other}.`, "Run your agent once, then run this check again with the name its run has on the Tracing page.")
      : fail(`Couldn't confirm it: no run made from this folder has arrived in the last 7 days. The newest run in this project is ${other}, and it may be from another agent.`, 'Run your agent once from this folder, then run this check again. If your agent runs in a container, on a server, in another folder, with UNCOIL_SPOOL=off or on Node.js before 20.16, name its run: `npx "@uncoil.dev/sdk" doctor --agent "my-agent"`.');
  }
  if (run === null) {
    return fail("Couldn't confirm it: no run from it has arrived in the last 7 days. The test trace does not count.", `Run your agent once, then run this check again. ${vercel}If it still finds nothing: the agent never calls the SDK or exits before it flushes, it runs with a different UNCOIL_API_KEY, tracing is switched off, or the library you call needs its own setup (${GUIDE_URL}).`);
  }
  const age = now - Date.parse(run.startedAt);
  const seen = `${run.name ? `"${run.name}"` : "a run without a name"}, ${ago(age)}, ${run.steps} step${run.steps === 1 ? "" : "s"}`;
  if (!(now - Date.parse(run.endedAt) <= MAX_AGE_MS)) return fail(`Couldn't confirm it: its newest run ended more than an hour ago (${seen}), so it may be from before your last change.`, "Run your agent once, then run this check again.");
  if (run.modelSteps === undefined) {
    if (run.steps < MIN_AGENT_STEPS) return fail(`Couldn't confirm it: its newest run is too small to hold a model call and a tool (${seen}). If your agent makes one model call and no tool call, its run arrived and nothing is missing. Otherwise it is split into several runs or its tools are missing.`, HOW_TO_GROUP);
    return { id: "agent", title: "Your agent", status: "warn", message: `Newest run: ${seen}. It arrived, but this server cannot say yet which steps it holds.`, hint: "Open the run on the Tracing page and check that its model calls and tool calls are there." };
  }
  if (run.bareCall) return fail(`Couldn't confirm it: its newest run is a single model call outside an agent run (${seen}). If your app makes one call per run, that call arrived and nothing is missing. An agent that makes several calls is split into several runs this way, and its tools are missing.`, HOW_TO_GROUP);
  if (run.modelSteps === 0) return fail(`Couldn't confirm it: its newest run holds no model call (${seen}), so prompts, costs and model errors may be missing.`, HOW_TO_RECORD_MODEL);
  if (run.missingTools) return fail(`Couldn't confirm it: its newest run holds a tool result but no tool step (${seen}), so a failing tool may not show.`, HOW_TO_GROUP);
  return { id: "agent", title: "Your agent", status: "ok", message: `Newest run: ${seen}. Check that this is the run you just made.` };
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

/** Why the host cannot be reached. Behind a proxy the direct error says little, so the proxy is asked for the host too. */
export async function unreachable(host: string, reason: string, timeoutMs: number): Promise<{ message: string; hint: string }> {
  const { hostname, host: name } = new URL(host);
  // Companies that inspect traffic sign it with their own certificate. It is in the system's store, which Node does not read by itself.
  if (/SELF_SIGNED|UNABLE_TO_(GET|VERIFY)/.test(reason)) return { message: `Could not reach ${host}: Node does not know the certificate it got (${reason}).`, hint: "Your network probably uses a certificate of its own. Set NODE_USE_SYSTEM_CA=1 where your agent runs and here (Node 22.19 or later), or set NODE_EXTRA_CA_CERTS to the certificate file." };
  const proxy = proxyFor(host);
  const answer = proxy && await proxyAnswer(proxy, host, timeoutMs);
  if (proxy && answer) {
    if (answer.status === 407) return { message: `Your proxy (${proxy.host}) wants a sign-in before it lets ${name} through (HTTP 407).`, hint: "Put the proxy's user name and password in HTTPS_PROXY, or ask who runs the network." };
    if (answer.status === 403 || answer.status === 451) return { message: `Your network or sandbox blocks this host: the proxy (${proxy.host}) refused ${name} (HTTP ${answer.status}).`, hint: `Allow ${hostname} in the network settings of your sandbox or proxy, or run this on a machine that can reach it.` };
    if (answer.status !== undefined && answer.status < 300) {
      return process.env.NODE_USE_ENV_PROXY === "1"
        ? { message: `Could not reach ${host} (${reason}), though your proxy (${proxy.host}) lets it through.`, hint: "Check that this is Node 22.21 or later: an older one ignores NODE_USE_ENV_PROXY." }
        : { message: `Could not reach ${host} directly (${reason}). Your proxy (${proxy.host}) lets it through, but Node does not use it.`, hint: "Set NODE_USE_ENV_PROXY=1 where your agent runs and here (Node 22.21 or later)." };
    }
    return { message: `Could not reach ${host} directly (${reason}), and your proxy (${proxy.host}) did not get through either (${answer.status ? `HTTP ${answer.status}` : answer.error}).`, hint: "Check that the proxy address in HTTPS_PROXY is right and that the proxy is running." };
  }
  if (/^(ENOTFOUND|EAI_AGAIN)$/.test(reason)) return { message: `Could not look up the address of ${host} (${reason}).`, hint: `Check the host setting, your internet connection and DNS. Many sandboxes answer like this for a host they block: allow ${hostname} there, or run this on your own machine.` };
  return { message: `Could not reach ${host} (${reason}).`, hint: "Check your internet connection, firewall and the host setting." };
}

/** Runs every setup check in order and never throws. */
export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const add = (check: DoctorCheck) => { checks.push(check); return check; };
  const timeoutMs = options.timeoutMs ?? 10_000;
  const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
  const envRegion = process.env.UNCOIL_REGION?.trim().toLowerCase();
  const wanted = (options.region || (envRegion === "eu" || envRegion === "us" ? envRegion : undefined)) as UncoilRegion | undefined;
  const found = keyRegion(apiKey);
  const host = (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[wanted ?? found ?? "eu"]).replace(/\/$/, "");
  const report = (): DoctorReport => ({ ok: !checks.some((c) => c.status === "fail"), host, checks, runId, traceUrl });
  let runId: string | undefined;
  let traceUrl: string | undefined;
  let projectId: string | undefined;
  let who: WhoAmI = {};
  const recent = recentRuns();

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
    add({ id: "key", title: "API key", status: "fail", message: "No API key was found.", hint: `Run \`npx "@uncoil.dev/sdk" login\` in this folder to save your key, or set the UNCOIL_API_KEY environment variable, or run with --key. Create a key on the API keys page of your dashboard.${whereEnvWasLookedFor(process.cwd())}${keyUnderAnotherName()}` });
    return report();
  }
  if (!/^uncoil_sk_/.test(apiKey)) {
    add({ id: "key", title: "API key", status: "fail", message: "This does not look like an Uncoil key (they start with uncoil_sk_).", hint: ODD_KEY_FIX });
    return report();
  }
  if (isMaskedKey(apiKey)) {
    add({ id: "key", title: "API key", status: "fail", message: "That is a shortened copy of an Uncoil API key.", hint: MASKED_KEY_FIX });
    return report();
  }
  add({ id: "key", title: "API key", status: "ok", message: found ? `Found a key for the ${found.toUpperCase()} region.` : "Found." });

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

  try {
    const response = await fetch(host, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    add({ id: "network", title: "Network", status: "ok", message: `Reached ${host} (HTTP ${response.status}).` });
  } catch (error) {
    add({ id: "network", title: "Network", status: "fail", ...await unreachable(host, errorText(error), timeoutMs) });
    return report();
  }

  // Which project does this key send to? Older servers have no such route, so anything unexpected is skipped quietly.
  const expectedProject = (options.projectId || process.env.UNCOIL_PROJECT_ID || "").trim();
  try {
    const query = new URLSearchParams({ agentRun: "1" });
    if (options.agent) query.set("agent", options.agent);
    // The ids go in a header, because web servers and proxies log addresses.
    let ids = "";
    for (const id of options.agent ? [] : recent.runs.map(encodeURIComponent)) if (ids.length + id.length < MAX_IDS_LENGTH) ids += `${ids && ","}${id}`;
    const response = await fetch(`${host}/api/sdk/whoami?${query}`, { headers: { Authorization: `Bearer ${apiKey}`, ...(ids && { "X-Uncoil-Runs": ids }) }, signal: AbortSignal.timeout(timeoutMs) });
    const data = response.ok ? await response.json() as WhoAmI : null;
    who = data ?? {};
    if (data?.projectId) {
      if (expectedProject && expectedProject !== data.projectId) {
        add({ id: "project", title: "Project", status: "fail", message: `UNCOIL_PROJECT_ID points at a different project than this key ("${data.projectName ?? data.projectId}").`, hint: "Run `npx \"@uncoil.dev/sdk\" login` in this folder again so the key and project are saved together." });
        return report();
      }
      projectId = data.projectId;
      add({ id: "project", title: "Project", status: "ok", message: `Traces will land in: ${data.projectName ?? data.projectId}` });
    }
  } catch { /* the trace check below reports connection problems */ }

  if (who.agentRun === undefined) who = { ...who, ...await fromRunsList(host, apiKey, timeoutMs, recent.runs, options.agent) };

  if (options.send === false) {
    add({ id: "trace", title: "Test trace", status: "skip", message: "Skipped (--no-send)." });
    add(agentCheck(who, libraries, options.agent, !options.agent && recent.silent));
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
    output: "Your key and connection work. This trace is from the setup check: it does not show that your own agent is traced.",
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
    add({ id: "trace", title: "Test trace", status: "fail", message: `The test trace could not be sent (${errorText(error)}).`, hint: "Check your connection and try again." });
  }
  if (runId) add(agentCheck(who, libraries, options.agent, !options.agent && recent.silent));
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
  const failed = report.checks.filter((check) => check.status === "fail").map((check) => check.id);
  const connected = failed.length === 1 && failed[0] === "agent";
  const unread = report.checks.some((check) => check.id === "agent" && check.status === "warn");
  lines.push("", report.ok && unread ? "Your agent's run arrived. Its steps are not checked yet; see the Fix line above." : report.ok ? 'Confirmed for the run named above, and only for that run. If your agent has another name, check it with `npx "@uncoil.dev/sdk" doctor --agent "my-agent"`.' : connected ? "Not confirmed yet. The key and connection work, but this check couldn't confirm your agent; see the Fix line above." : "Something needs fixing; see the Fix lines above.");
  lines.push("", `Not seeing your traces? Work through the checklist: ${TROUBLESHOOTING_URL}`);
  return lines.join("\n");
}
