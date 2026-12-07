#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatReport, runDoctor, type DoctorOptions } from "./doctor";
import { runTail } from "./tail";
import { fetchRuns, formatRuns } from "./runs";
import { fetchTopics, formatTopics } from "./topics";
import { formatStatus, runStatus } from "./status";
import { detectProject, formatProject } from "./init/detect";
import { formatWrite, writeStarter } from "./init/write";
import { loadUncoilEnv, runLogin, type LoginOptions } from "./login";
import { runOpen } from "./open";
import { runTestTrace } from "./test-trace";
import { formatImportSummary, runImport } from "./import";
import { formatSimulation, runGuardSimulate } from "./guard-simulate";

export const HELP = `Usage: uncoil init [options]
       uncoil login [options]
       uncoil doctor [options]
       uncoil topics [options]
       uncoil status [options]
       uncoil test-trace [options]
       uncoil open [runId] [--print]
       uncoil runs [--failed] [--since 24h] [--limit 20] [options]
       uncoil tail [options]
       uncoil guard simulate [options]
       uncoil import <file> --format gateway-json|usage-csv|otlp-json [options]
       uncoil --version

init    Look at this project and say where tracing goes. Changes no files unless you pass --write.
login   Sign in through your browser and save the API key for this folder.
doctor  Check your API key, region and network, then send one test trace.
topics  List what your traces are about: topic names, counts and sample trace ids.
status  Show the project, key prefix and host in use, and whether the host accepts the key.
test-trace  Send one small 3-step run (model call, tool call, final answer) and print its dashboard link.
open    Open your dashboard (or one run) in the browser. --print shows the address only.
runs    List recent runs, or only failed ones, with cost, duration and the first error.
tail    Print runs from the last hour, then each new run as it arrives. Ctrl+C stops.
guard   Replay your recent runs against a cost cap or step limit: "guard simulate --max-cost 2". Read-only.
import  Send a gateway log export or a usage CSV to Uncoil as runs. --dry-run only counts.

init options:
  --write             Add an empty UNCOIL_API_KEY line to .env.local and a starter uncoil file, only where missing
  --json              Print machine-readable output

login options:
  --region <eu|us>    Data region (default: UNCOIL_REGION, else eu)
  --new <name>        Create a new project with this name
  --no-browser        Only print the address and code; do not open a browser
  --env-file <path>   Where to save the key (default: .env.local)
  --host <url>        Custom host (default: UNCOIL_HOST)
  --json              Print machine-readable lines

doctor options:

  --key <key>       API key (default: UNCOIL_API_KEY)
  --region <eu|us>  Data region (default: UNCOIL_REGION, else from the key)
  --host <url>      Custom host (default: UNCOIL_HOST)
  --no-send         Skip the test trace
  --json            Print the result as JSON

runs options: --failed (only failed runs), --since <30m|24h|7d> (default 24h), --limit <1-20> (default 20), plus --key, --region, --host and --json.

topics and tail options:
  --key <key>       API key (default: UNCOIL_API_KEY)
  --region <eu|us>  Data region (default: from the key)
  --host <url>      Custom host (default: UNCOIL_HOST)
  --json            Print the result as JSON

guard simulate options: --max-cost <usd> and/or --max-steps <n> (at least one), --last <n> runs (default 100, max 500), plus --key, --region, --host and --json.

import options: --format gateway-json, usage-csv or otlp-json (required; otlp-json reads an OTLP/JSON traces export, protobuf files are not supported), --dry-run, plus --key, --region, --host and --json.

status and test-trace options: --key, --region, --host and --json, as for topics. The full key is never printed.

  -h, --help        Show this help
  -v, --version     Print the SDK version

Exit code is 0 when everything passes, 1 when a check fails.`;

/** The installed SDK version, read from the package's own package.json (one level above src/ and dist/). */
export function sdkVersion(): string {
  return (JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version: string }).version;
}

/** Picks the command from the first argument. Doctor runs when there is none or only options. */
export function parseCommand(argv: string[]): { command: "init" | "login" | "doctor" | "topics" | "status" | "test-trace" | "runs" | "tail" | "open" | "import" | "guard" | "version"; args: string[] } | { error: string } {
  const first = argv[0];
  if (first === "--version" || first === "-v") return { command: "version", args: [] };
  if (first === "init" || first === "login" || first === "doctor" || first === "topics" || first === "status" || first === "test-trace" || first === "runs" || first === "tail" || first === "open" || first === "import" || first === "guard") return { command: first, args: argv.slice(1) };
  if (first !== undefined && !first.startsWith("-")) return { error: `Unknown command "${first}". Use "init", "login", "doctor", "topics", "status", "test-trace", "runs", "tail", "open", "import" or "guard".` };
  return { command: "doctor", args: argv };
}

/** Returns the value after an option, or undefined when it is missing or is itself another option. */
export function optionValue(args: string[], index: number): string | undefined {
  const next = args[index + 1];
  return next && !next.startsWith("--") ? next : undefined;
}

async function main(argv: string[]) {
  const parsed = parseCommand(argv);
  if ("error" in parsed) { console.error(parsed.error); return 2; }
  const { command, args } = parsed;
  if (command === "version") { console.log(sdkVersion()); return 0; }
  const options: DoctorOptions & LoginOptions = {};
  let json = false;
  let write = false;
  let newProject: string | undefined;
  let print = false;
  let runId: string | undefined;
  let format: string | undefined;
  let dryRun = false;
  let maxCost: number | undefined;
  let maxSteps: number | undefined;
  let last: number | undefined;
  let failed = false;
  let since: string | undefined;
  let limit: number | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      const next = optionValue(args, i);
      i++;
      if (!next) { console.error(`Missing value for ${arg}.\n\n${HELP}`); process.exit(2); }
      return next;
    };
    if (arg === "-h" || arg === "--help") { console.log(HELP); return 0; }
    else if (arg === "--key" && command !== "login") options.apiKey = value();
    else if (arg === "--region") {
      const region = value().toLowerCase();
      if (region !== "eu" && region !== "us") { console.error('--region must be "eu" or "us".'); return 2; }
      options.region = region;
    }
    else if (arg === "--host") options.host = value();
    else if (arg === "--no-send" && command === "doctor") options.send = false;
    else if (arg === "--new" && command === "login") newProject = value();
    else if (arg === "--no-browser" && command === "login") options.browser = false;
    else if (arg === "--env-file" && command === "login") options.envFile = value();
    else if (arg === "--print" && command === "open") print = true;
    else if (arg === "--format" && command === "import") format = value();
    else if (arg === "--max-cost" && command === "guard") { maxCost = Number(value()); if (!Number.isFinite(maxCost) || maxCost < 0) { console.error("--max-cost must be a number of dollars, 0 or more."); return 2; } }
    else if (arg === "--max-steps" && command === "guard") { maxSteps = Number(value()); if (!Number.isInteger(maxSteps) || maxSteps < 1) { console.error("--max-steps must be a whole number, 1 or more."); return 2; } }
    else if (arg === "--last" && command === "guard") { last = Number(value()); if (!Number.isInteger(last) || last < 1 || last > 500) { console.error("--last must be a whole number from 1 to 500."); return 2; } }
    else if (command === "guard" && arg === "simulate" && runId === undefined) runId = arg;
    else if (arg === "--dry-run" && command === "import") dryRun = true;
    else if (command === "import" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "open" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (arg === "--failed" && command === "runs") failed = true;
    else if (arg === "--since" && command === "runs") since = value();
    else if (arg === "--limit" && command === "runs") limit = Number(value());
    else if (arg === "--write" && command === "init") write = true;
    else if (arg === "--json") json = true;
    else { console.error(`Unknown option ${arg}.\n\n${HELP}`); return 2; }
  }
  if (command === "init") {
    const result = detectProject(process.cwd());
    if (!result.ok) { console.error(json ? JSON.stringify({ ok: false, message: result.message }) : result.message); return 1; }
    const found = `Found: ${formatProject(result.project)}`;
    if (!write) { console.log(json ? JSON.stringify({ ok: true, ...result.project }) : found); return 0; }
    let done;
    try { done = writeStarter(process.cwd(), result.project); }
    catch (error) { console.error(json ? JSON.stringify({ ok: false, message: (error as Error).message }) : (error as Error).message); return 1; }
    console.log(json ? JSON.stringify({ ok: true, ...result.project, ...done }) : `${found}\n${formatWrite(done, result.project)}`);
    return 0;
  }
  if (command === "open") {
    loadUncoilEnv(process.cwd());
    console.log(runOpen({ ...options, runId, print }));
    return 0;
  }
  if (command === "login") {
    const result = await runLogin({ ...options, newProject, json });
    if (!result.ok) console.error(json ? JSON.stringify({ event: "error", message: result.message }) : result.message);
    return result.ok ? 0 : 1;
  }
  loadUncoilEnv(process.cwd());
  if (command === "guard") {
    if (runId !== "simulate") { console.error(`Usage: uncoil guard simulate --max-cost <usd> [--max-steps <n>] [--last <n>]\n\n${HELP}`); return 2; }
    try {
      const result = await runGuardSimulate({ ...options, maxCostUsd: maxCost, maxSteps, last });
      console.log(json ? JSON.stringify(result, null, 2) : formatSimulation(result));
      return 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "import") {
    if (!runId || (format !== "gateway-json" && format !== "usage-csv" && format !== "otlp-json")) { console.error(`Usage: uncoil import <file> --format gateway-json|usage-csv|otlp-json [--dry-run]\n\n${HELP}`); return 2; }
    try {
      const summary = await runImport(runId, { ...options, dryRun, format });
      console.log(json ? JSON.stringify(summary) : formatImportSummary(summary));
      return summary.failed ? 1 : 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "topics") {
    try {
      const result = await fetchTopics(options);
      console.log(json ? JSON.stringify(result, null, 2) : formatTopics(result));
      return 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "status") {
    const status = await runStatus(options);
    console.log(json ? JSON.stringify(status, null, 2) : formatStatus(status));
    return status.ok ? 0 : 1;
  }

  if (command === "test-trace") {
    const result = await runTestTrace(options);
    console.log(json ? JSON.stringify(result, null, 2) : result.message);
    return result.ok ? 0 : 1;
  }

  if (command === "runs") {
    try {
      const runs = await fetchRuns({ ...options, failed, since, limit });
      console.log(json ? JSON.stringify(runs, null, 2) : formatRuns(runs));
      return 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "tail") {
    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    const sleep = (ms: number) => new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      controller.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    try { await runTail({ ...options, json }, { out: (line) => console.log(line), sleep, signal: controller.signal }); return 0; }
    catch (error) { console.error((error as Error).message); return 1; }
  }
  const report = await runDoctor(options);
  console.log(json ? JSON.stringify(report, null, 2) : formatReport(report));
  return report.ok ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
