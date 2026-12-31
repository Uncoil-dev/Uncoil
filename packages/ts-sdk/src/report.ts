import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import { dashboardUrl } from "./open";

export interface ReportOptions {
  runId: string;
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  projectId?: string;
  /** Add the failing step's input and output, each trimmed to 2 KB. Off by default so no payload text is printed. */
  includeIo?: boolean;
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export interface ReportRun {
  runId: string;
  name: string;
  status: "failed" | "succeeded";
  durationMs: number;
  spanCount: number;
  totalCostUsd: number;
  firstError: string | null;
}

export interface ReportFailure {
  stepId: string;
  stepName: string;
  stepType: string;
  stepIndex: number;
  errorType: string | null;
  errorMessage: string | null;
  parentChain: string[];
  knownFix?: string | null;
  known_fix?: string | null;
}

export interface ReportIo { input: string; output: string }

const ERROR_LIMIT = 500;
const IO_LIMIT = 2048;

function trim(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}… (trimmed)` : text;
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks}\n${text}\n${ticks}`;
}

function duration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** Turns one run (and its first failing step, when there is one) into a Markdown postmortem to paste into an issue or PR. */
export function formatReport(run: ReportRun, failure: ReportFailure | null, link: string, io?: ReportIo | null): string {
  const lines = [`# Postmortem: ${run.name}`, ""];
  lines.push(`- **Run:** [${run.runId}](${link})`);
  lines.push(`- **Status:** ${run.status}`);
  lines.push(`- **Duration:** ${duration(run.durationMs)}`);
  lines.push(`- **Cost:** $${run.totalCostUsd.toFixed(4)}`);
  lines.push(`- **Steps:** ${run.spanCount}`);
  if (run.status !== "failed") return `${lines.join("\n")}\n\nThis run did not fail.\n`;

  lines.push("", "## What failed", "");
  if (failure) {
    const path = [...failure.parentChain, failure.stepName].join(" › ");
    lines.push(`Step ${failure.stepIndex + 1} (${failure.stepType}): \`${path}\``);
  } else {
    lines.push("The run recorded an error; the failing step was not reported by this host.");
  }
  const message = failure?.errorMessage ?? run.firstError;
  lines.push("", "## Error", "");
  const heading = failure?.errorType ? `${failure.errorType}\n` : "";
  lines.push(message || failure?.errorType ? fence(trim(`${heading}${message ?? ""}`.trim(), ERROR_LIMIT)) : "No error message was recorded.");
  const fix = failure?.knownFix ?? failure?.known_fix;
  if (fix) lines.push("", "## Known fix", "", fix);
  if (io) {
    lines.push("", "## Failing step input", "", fence(trim(io.input, IO_LIMIT)), "", "## Failing step output", "", fence(trim(io.output, IO_LIMIT)));
  }
  return `${lines.join("\n")}\n`;
}

/** Fetches a run from the API and returns its Markdown postmortem. Throws an Error with a plain message on failure. */
export async function runReport(options: ReportOptions): Promise<string> {
  const env = options.env ?? process.env;
  const doFetch = options.fetch ?? fetch;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/+$/, "");
  const headers = { Authorization: `Bearer ${apiKey}` };
  const id = encodeURIComponent(options.runId);
  const response = await doFetch(`${host}/api/v1/runs/${id}`, { headers, signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) throw new Error(`Run ${options.runId} was not found in this project.`);
  if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
  if (!response.ok) throw new Error(`Could not load the run (HTTP ${response.status}).`);
  const body = (await response.json()) as { run: ReportRun; failure?: ReportFailure | null };
  let io: ReportIo | null = null;
  if (options.includeIo && body.run.status === "failed") {
    const spans = await doFetch(`${host}/api/v1/runs/${id}/spans?limit=500`, { headers, signal: AbortSignal.timeout(15_000) });
    if (spans.ok) {
      const list = ((await spans.json()) as { spans?: { spanId: string; errorType: string | null; input?: string; output?: string }[] }).spans ?? [];
      const bad = list.find((span) => span.spanId === body.failure?.stepId) ?? list.find((span) => span.errorType);
      if (bad) io = { input: bad.input ?? "", output: bad.output ?? "" };
    }
  }
  const link = dashboardUrl({ runId: options.runId, region, host, projectId: options.projectId }, env);
  return formatReport(body.run, body.failure ?? null, link, io);
}
