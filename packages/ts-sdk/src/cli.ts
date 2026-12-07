#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatReport, runDoctor, type DoctorOptions } from "./doctor";
import { runTail } from "./tail";
import { formatCheck, runCheck } from "./check-command";
import type { CheckThresholds } from "./check";
import { fetchTopics, formatTopics } from "./topics";
import { formatStatus, runStatus } from "./status";
import { detectProject, formatProject } from "./init/detect";
import { formatWrite, writeStarter } from "./init/write";
import { loadUncoilEnv, runLogin, type LoginOptions } from "./login";
import { runOpen } from "./open";
import { runTestTrace } from "./test-trace";
import { formatImportSummary, runImport } from "./import";

export const HELP = `Usage: uncoil init [options]
       uncoil login [options]
       uncoil doctor [options]
       uncoil topics [options]
       uncoil status [options]
       uncoil test-trace [options]
       uncoil open [runId] [--print]
       uncoil tail [options]
       uncoil check --release <tag> [limits] [options]
       uncoil import <file> --format gateway-json|usage-csv [options]
       uncoil --version

init    Look at this project and say where tracing goes. Changes no files unless you pass --write.
login   Sign in through your browser and save the API key for this folder.
doctor  Check your API key, region and network, then send one test trace.
topics  List what your traces are about: topic names, counts and sample trace ids.
status  Show the project, key prefix and host in use, and whether the host accepts the key.
test-trace  Send one small 3-step run (model call, tool call, final answer) and print its dashboard link.
open    Open your dashboard (or one run) in the browser. --print shows the address only.
tail    Print runs from the last hour, then each new run as it arrives. Ctrl+C stops.
check   Pass or fail a release against limits on fail rate, p95 latency and cost. Exit code 1 on fail, 2 on bad usage.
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

topics and tail options:
  --key <key>       API key (default: UNCOIL_API_KEY)
  --region <eu|us>  Data region (default: from the key)
  --host <url>      Custom host (default: UNCOIL_HOST)
  --json            Print the result as JSON

check options: --release <tag> (or --since), --since <30m|2h|7d> (default 24h), --max-fail-rate <0-1>, --max-p95 <ms>, --max-avg-cost <usd>, --max-cost-per-run <usd>, --allow-empty (pass when no runs are found), --allow-missing (pass a limit when no run reported that value; by default it fails as "no data"), plus --key, --region, --host and --json.

import options: --format gateway-json or usage-csv (required), --dry-run, plus --key, --region, --host and --json.

status and test-trace options: --key, --region, --host and --json, as for topics. The full key is never printed.

  -h, --help        Show this help
  -v, --version     Print the SDK version

Exit code is 0 when everything passes, 1 when a check fails.`;

/** The installed SDK version, read from the package's own package.json (one level above src/ and dist/). */
export function sdkVersion(): string {
  return (JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version: string }).version;
}

/** Picks the command from the first argument. Doctor runs when there is none or only options. */
export function parseCommand(argv: string[]): { command: "init" | "login" | "doctor" | "topics" | "status" | "test-trace" | "tail" | "check" | "open" | "import" | "version"; args: string[] } | { error: string } {
  const first = argv[0];
  if (first === "--version" || first === "-v") return { command: "version", args: [] };
  if (first === "init" || first === "login" || first === "doctor" || first === "topics" || first === "status" || first === "test-trace" || first === "tail" || first === "check" || first === "open" || first === "import") return { command: first, args: argv.slice(1) };
  if (first !== undefined && !first.startsWith("-")) return { error: `Unknown command "${first}". Use "init", "login", "doctor", "topics", "status", "test-trace", "tail", "check", "open" or "import".` };
  return { command: "doctor", args: argv };
}

/** Returns the value after an option, or undefined when it is missing or is itself another option. */
export function optionValue(args: string[], index: number): string | undefined {
  const next = args[index + 1];
  return next && !next.startsWith("--") ? next : undefined;
}

/** Reads the check command's own options; anything else is a usage error. */
export function parseCheckArgs(args: string[]): { release?: string; sinceMinutes: number; thresholds: CheckThresholds } | { error: string } {
  let release: string | undefined;
  let sinceMinutes: number | undefined;
  const thresholds: CheckThresholds = {};
  const numbers: Record<string, [keyof CheckThresholds, number]> = { "--max-fail-rate": ["maxFailRate", 1], "--max-p95": ["maxP95Latency", Infinity], "--max-avg-cost": ["maxAvgCost", Infinity], "--max-cost-per-run": ["maxCostPerRun", Infinity] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json" || arg === "--key" || arg === "--region" || arg === "--host") { if (arg !== "--json") i++; continue; }
    if (arg === "--allow-empty") { thresholds.passWhenNoRuns = true; continue; }
    if (arg === "--allow-missing") { thresholds.allowMissing = true; continue; }
    const value = args[++i];
    if (value === undefined || value.startsWith("--")) return { error: `Missing value for ${arg}.` };
    if (arg === "--release") release = value;
    else if (arg === "--since") {
      const match = /^(\d+)([mhd])$/.exec(value);
      const minutes = match ? Number(match[1]) * { m: 1, h: 60, d: 1440 }[match[2] as "m" | "h" | "d"] : 0;
      if (!minutes || minutes > 10080) return { error: "--since must look like 30m, 2h or 7d, and be at most 7d." };
      sinceMinutes = minutes;
    } else if (numbers[arg]) {
      const [key, max] = numbers[arg];
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > max) return { error: `${arg} must be a number${max === 1 ? " from 0 to 1" : " of 0 or more"}.` };
      (thresholds as Record<string, number>)[key] = n;
    } else return { error: `Unknown option ${arg}.` };
  }
  if (!release && sinceMinutes === undefined) return { error: "Pass --release <tag> or --since <window>." };
  return { release, sinceMinutes: sinceMinutes ?? 1440, thresholds };
}

async function main(argv: string[]) {
  const parsed = parseCommand(argv);
  if ("error" in parsed) { console.error(parsed.error); return 2; }
  const { command, args } = parsed;
  if (command === "version") { console.log(sdkVersion()); return 0; }
  const options: DoctorOptions & LoginOptions = {};
  if (command === "check" && (args.includes("-h") || args.includes("--help"))) { console.log(HELP); return 0; }
  let json = false;
  let write = false;
  let newProject: string | undefined;
  let print = false;
  let runId: string | undefined;
  let format: string | undefined;
  let dryRun = false;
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
    else if (command === "check" && arg.startsWith("--") && !["--key", "--region", "--host", "--json"].includes(arg)) { if (arg !== "--allow-empty" && arg !== "--allow-missing") i++; }
    else if (arg === "--print" && command === "open") print = true;
    else if (arg === "--format" && command === "import") format = value();
    else if (arg === "--dry-run" && command === "import") dryRun = true;
    else if (command === "import" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "open" && !arg.startsWith("-") && runId === undefined) runId = arg;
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
  if (command === "import") {
    if (!runId || (format !== "gateway-json" && format !== "usage-csv")) { console.error(`Usage: uncoil import <file> --format gateway-json|usage-csv [--dry-run]\n\n${HELP}`); return 2; }
    try {
      const summary = await runImport(runId, { ...options, dryRun, format });
      console.log(json ? JSON.stringify(summary) : formatImportSummary(summary));
      return summary.failed ? 1 : 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "check") {
    const parsedCheck = parseCheckArgs(args);
    if ("error" in parsedCheck) { console.error(`${parsedCheck.error}\n\n${HELP}`); return 2; }
    try {
      const result = await runCheck({ ...options, ...parsedCheck });
      console.log(json ? JSON.stringify(result, null, 2) : formatCheck(result));
      return result.pass ? 0 : 1;
    } catch (error) { console.error((error as Error).message); return 2; }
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
