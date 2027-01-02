#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { formatReport, runDoctor, type DoctorOptions } from "./doctor";
import { runTail } from "./tail";
import { formatCheck, runCheck } from "./check-command";
import type { CheckThresholds } from "./check";
import { fetchRuns, formatRuns } from "./runs";
import { fetchUserCosts, formatUserCosts } from "./users";
import { fetchTopics, formatTopics } from "./topics";
import { fetchCost, formatCost } from "./cost";
import { formatStatus, runStatus } from "./status";
import { detectProject, formatProject } from "./init/detect";
import { formatWrite, writeStarter } from "./init/write";
import { loadUncoilEnv, runLogin, type LoginOptions } from "./login";
import { runOpen } from "./open";
import { formatFix, formatVerify, runFix, runVerify } from "./fix";
import { formatMcpInstall, MCP_CLIENTS, runMcpInstall, type McpClient } from "./mcp-install";
import { runReport } from "./report";
import { runRerun, runRerunSet } from "./rerun";
import { runTestTrace } from "./test-trace";
import { runSetCap } from "./guard-cap";
import { parseHaltTarget, runHalt } from "./guard-halt";
import { formatImportSummary, runImport, type ImportFormat } from "./import";
import { formatSimulation, runGuardSimulate } from "./guard-simulate";

export const HELP = `Usage: uncoil init [options]
       uncoil login [options]
       uncoil doctor [options]
       uncoil topics [options]
       uncoil status [options]
       uncoil cost <runId> [options]
       uncoil test-trace [options]
       uncoil open [runId] [--print]
       uncoil mcp install [--client claude-code|cursor|vscode|opencode|codex|claude-desktop] [--dry-run]
       uncoil runs [--failed] [--since 24h] [--limit 20] [options]
       uncoil users costs [--month 2026-11 | --from <day> --to <day>] [--csv] [options]
       uncoil tail [options]
       uncoil check --release <tag> [limits] [options]
       uncoil report <runId> [--include-io] [options]
       uncoil guard simulate [options]
       uncoil rerun <runId> <file>:<function> [--input <json or text>] [--newest-message] [--yes] [options]
       uncoil rerun --set <name> <file>:<function> [--yes] [options]
       uncoil fix <runId> "note" [options]
       uncoil verify <runId> [--since <2h|date|release>] [options]
       uncoil verify --group <id> --since <2h|date|release> [options]
       uncoil guard set-cap <dollars|off> [options]
       uncoil kill --run <runId> | --agent <name> | --project [--reason "why"] [options]
       uncoil resume --run <runId> | --agent <name> | --project [options]
       uncoil import <file> --format gateway-json|portkey-json|langfuse-json|langsmith-json|usage-csv|otlp-json [options]
       uncoil --version

init    Look at this project and say where tracing goes. Changes no files unless you pass --write.
login   Sign in through your browser and save the API key for this folder.
doctor  Check your API key, region and network, send one test trace, then look for a run from your own agent. Exits 1 until one arrived.
topics  List what your traces are about: topic names, counts and sample trace ids.
cost    Show what each step of one run cost and how much repeated identical calls wasted.
status  Show the project, key prefix and host in use, and whether the host accepts the key.
test-trace  Send one small 3-step run (model call, tool call, final answer) and print its dashboard link.
rerun   Run your agent again with the request of a failed run, and say whether the step that failed gets through now. --set runs every row of a saved test set instead. Your agent's real tools are called, so it asks first; --yes skips the question. When the run kept no request, --newest-message uses the newest message of its first model call. A pass shows that the error is gone, not that the result is right. Exit code 1 unless everything passed, 2 on bad usage.
fix     Save a note on what fixed a failed run; later runs that fail the same way show it.
verify  Did the fix work? Runs that failed the same way since the fix (or --since) against before it. Exit code 1 if it still fails, 2 on errors.
open    Open your dashboard (or one run) in the browser. --print shows the address only.
mcp     Add the Uncoil trace MCP server to this project's Claude Code (.mcp.json), Cursor (.cursor/mcp.json), VS Code (.vscode/mcp.json) OpenCode (opencode.json) Codex (.codex/config.toml) or Claude Desktop (your user config, with the key written in) config. The key is referenced by name, never written.
runs    List recent runs, or only failed ones, with cost, duration and the first error.
users   Cost, runs and failed runs per end user for a month or date range, with a total. --csv prints the CSV file.
report  Print a Markdown postmortem of one run (failed step, error, cost, duration, link) to paste into an issue or PR. No payloads unless --include-io.
tail    Print runs from the last hour, then each new run as it arrives. Ctrl+C stops.
check   Pass or fail a release against limits on fail rate, p95 latency and cost. Exit code 1 on fail, 2 on bad usage.
guard   Replay your recent runs against a cost cap or step limit: "guard simulate --max-cost 2". Read-only.
        "guard set-cap <dollars|off>" sets a project-wide cost cap per run that guarded runs apply (Pro and Team).
kill    Stop one run, one agent or the whole project now. Guarded runs with the remote kill switch on stop at their next check (Pro and Team).
resume  Clear the kill switch so new guarded runs can start. Works on every plan.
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
  --json              Progress lines go to stderr; stdout is one JSON result

doctor options:

  --key <key>       API key (default: UNCOIL_API_KEY)
  --region <eu|us>  Data region (default: UNCOIL_REGION, else from the key)
  --host <url>      Custom host (default: UNCOIL_HOST)
  --no-send         Skip the test trace
  --agent <name>    Look for a run with this name. Use it when your agent runs in a container, on a server or in another folder.
  --json            Print the result as JSON

runs options: --failed (only failed runs), --since <30m|24h|7d> (default 24h), --limit <1-20> (default 20), plus --key, --region, --host and --json.

topics and tail options:
  --key <key>       API key (default: UNCOIL_API_KEY)
  --region <eu|us>  Data region (default: from the key)
  --host <url>      Custom host (default: UNCOIL_HOST)
  --json            Print the result as JSON

check options: --release <tag> (or --since), --since <30m|2h|7d> (default 24h), --max-fail-rate <0-1>, --max-p95 <ms>, --max-avg-cost <usd>, --max-cost-per-run <usd>, --allow-empty (pass when no runs are found), --allow-missing (pass a limit when no run reported that value; by default it fails as "no data"), plus --key, --region, --host and --json.

users costs options: --month <YYYY-MM>, or --from and --to as YYYY-MM-DD (both days included, at most 92 days; default last calendar month), --csv, plus --key, --region, --host and --json.

guard simulate options: --max-cost <usd>, --max-steps <n> and/or --max-repeat <n> (at least one; repeat counts identical tool calls and reads up to 100 runs' spans), --last <n> runs (default 100, max 500), plus --key, --region, --host and --json.
report options: --include-io adds the failing step's input and output, each trimmed to 2 KB, plus --key, --region, --host.

import options: --format gateway-json, portkey-json (a Portkey log export), langfuse-json (Langfuse observations), langsmith-json (LangSmith runs), usage-csv or otlp-json (required; otlp-json reads an OTLP/JSON traces export, protobuf files are not supported), --dry-run, plus --key, --region, --host and --json.

status and test-trace options: --key, --region, --host and --json, as for topics. The full key is never printed.

fix options: --key, --region, --host and --json, as for topics. Put the note in quotes.

  -h, --help        Show this help
  -v, --version     Print the SDK version

Exit code is 0 when everything passes, 1 when a check fails.`;

/** The installed SDK version, read from the package's own package.json (one level above src/ and dist/). */
export function sdkVersion(): string {
  return (JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version: string }).version;
}

/** Picks the command from the first argument. Doctor runs when there is none or only options. */
export function parseCommand(argv: string[]): { command: "init" | "login" | "doctor" | "topics" | "cost" | "status" | "test-trace" | "runs" | "tail" | "check" | "open" | "mcp" | "report" | "import" | "guard" | "users" | "rerun" | "fix" | "verify" | "kill" | "resume" | "version"; args: string[] } | { error: string } {
  const first = argv[0];
  if (first === "--version" || first === "-v") return { command: "version", args: [] };
  if (first === "init" || first === "login" || first === "doctor" || first === "topics" || first === "cost" || first === "status" || first === "test-trace" || first === "runs" || first === "tail" || first === "check" || first === "open" || first === "mcp" || first === "report" || first === "import" || first === "guard" || first === "users" || first === "rerun" || first === "fix" || first === "verify" || first === "kill" || first === "resume") return { command: first, args: argv.slice(1) };
  if (first !== undefined && !first.startsWith("-")) return { error: `Unknown command "${first}". Use "init", "login", "doctor", "topics", "cost", "status", "test-trace", "runs", "tail", "check", "open", "mcp", "report", "import", "guard", "users", "rerun", "fix", "verify", "kill" or "resume".` };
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

/** Reports a failure and returns the exit code: with --json one `{ ok: false, error: { code, message } }` line on stdout, otherwise the message on stderr. Exit codes: 1 failure, 2 usage. */
export function fail(json: boolean, code: string, message: string, exit: 1 | 2 = 1): number {
  if (json) console.log(JSON.stringify({ ok: false, error: { code, message } }));
  else console.error(message);
  return exit;
}

/** Prints a check result as JSON; a failed one also carries the shared `error` object. */
function jsonResult(result: { ok: boolean; message?: string }, code: string, message = result.message): string {
  return JSON.stringify(result.ok ? result : { ...result, error: { code, message: message ?? "Check failed." } }, null, 2);
}

class UsageError extends Error {}

/** Gives the agent its own keys, as its framework would: .env.local, then .env. Values already set win. */
function loadAgentEnv(cwd: string) {
  for (const file of [".env.local", ".env"]) try { process.loadEnvFile?.(join(cwd, file)); } catch { /* no such file */ }
}

/** Asks in the terminal. Without one, as in CI or a coding agent, nobody can answer and it counts as no. */
async function askYes(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try { return /^y(es)?$/i.test((await prompt.question(question)).trim()); } finally { prompt.close(); }
}

export async function main(argv: string[]) {
  const parsed = parseCommand(argv);
  if ("error" in parsed) return fail(argv.includes("--json"), "usage", parsed.error, 2);
  const { command, args } = parsed;
  if (command === "version") { console.log(sdkVersion()); return 0; }
  const options: DoctorOptions & LoginOptions = {};
  if (command === "check" && (args.includes("-h") || args.includes("--help"))) { console.log(HELP); return 0; }
  const json = args.includes("--json");
  let write = false;
  let newProject: string | undefined;
  let print = false;
  let runId: string | undefined;
  let format: string | undefined;
  let dryRun = false;
  let note: string | undefined;
  let client: McpClient | undefined;
  const positional: string[] = [];
  let maxCost: number | undefined;
  let maxSteps: number | undefined;
  let maxRepeat: number | undefined;
  let last: number | undefined;
  let includeIo = false;
  let failed = false;
  let since: string | undefined;
  let limit: number | undefined;
  let month: string | undefined;
  let from: string | undefined;
  let to: string | undefined;
  let csv = false;
  let group: string | undefined;
  let target: string | undefined;
  let input: string | undefined;
  let set: string | undefined;
  let yes = false;
  let newestMessage = false;
  try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      const next = optionValue(args, i);
      i++;
      if (!next) throw new UsageError(`Missing value for ${arg}.\n\n${HELP}`);
      return next;
    };
    if (arg === "-h" || arg === "--help") { console.log(HELP); return 0; }
    else if (arg === "--key" && command !== "login") options.apiKey = value();
    else if (arg === "--region") {
      const region = value().toLowerCase();
      if (region !== "eu" && region !== "us") return fail(json, "usage", '--region must be "eu" or "us".', 2);
      options.region = region;
    }
    else if (arg === "--host") options.host = value();
    else if (arg === "--no-send" && command === "doctor") options.send = false;
    else if (arg === "--agent" && command === "doctor") options.agent = value();
    else if (arg === "--new" && command === "login") newProject = value();
    else if (arg === "--no-browser" && command === "login") options.browser = false;
    else if (arg === "--env-file" && command === "login") options.envFile = value();
    else if (command === "check" && arg.startsWith("--") && !["--key", "--region", "--host", "--json"].includes(arg)) { if (arg !== "--allow-empty" && arg !== "--allow-missing") i++; }
    else if (arg === "--print" && command === "open") print = true;
    else if (arg === "--format" && command === "import") format = value();
    else if (arg === "--max-cost" && command === "guard") { maxCost = Number(value()); if (!Number.isFinite(maxCost) || maxCost < 0) { console.error("--max-cost must be a number of dollars, 0 or more."); return 2; } }
    else if (arg === "--max-steps" && command === "guard") { maxSteps = Number(value()); if (!Number.isInteger(maxSteps) || maxSteps < 1) { console.error("--max-steps must be a whole number, 1 or more."); return 2; } }
    else if (arg === "--max-repeat" && command === "guard") { maxRepeat = Number(value()); if (!Number.isInteger(maxRepeat) || maxRepeat < 1) { console.error("--max-repeat must be a whole number, 1 or more."); return 2; } }
    else if (arg === "--last" && command === "guard") { last = Number(value()); if (!Number.isInteger(last) || last < 1 || last > 500) { console.error("--last must be a whole number from 1 to 500."); return 2; } }
    else if (command === "guard" && arg === "simulate" && runId === undefined) runId = arg;
    else if (arg === "--dry-run" && (command === "import" || command === "mcp")) dryRun = true;
    else if (arg === "--client" && command === "mcp") {
      const picked = value();
      if (!MCP_CLIENTS.includes(picked as McpClient)) { console.error(`--client must be one of: ${MCP_CLIENTS.join(", ")}.`); return 2; }
      client = picked as McpClient;
    }
    else if (command === "mcp" && arg === "install") continue;
    else if (arg === "--include-io" && command === "report") includeIo = true;
    else if (command === "report" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "import" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "guard" && !arg.startsWith("-")) positional.push(arg);
    else if ((command === "open" || command === "cost") && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (arg === "--failed" && command === "runs") failed = true;
    else if (arg === "--since" && command === "runs") since = value();
    else if (arg === "--limit" && command === "runs") limit = Number(value());
    else if (command === "users" && arg === "costs" && runId === undefined) runId = arg;
    else if (arg === "--month" && command === "users") month = value();
    else if (arg === "--from" && command === "users") from = value();
    else if (arg === "--to" && command === "users") to = value();
    else if (arg === "--csv" && command === "users") csv = true;
    else if (command === "rerun" && arg === "--yes") yes = true;
    else if (command === "rerun" && arg === "--newest-message") newestMessage = true;
    // Its value may start with dashes, unlike other values.
    else if (command === "rerun" && arg === "--input") { input = args[++i]; if (input === undefined) throw new UsageError("Missing value for --input."); }
    else if (command === "rerun" && arg === "--set") set = value();
    else if (command === "rerun" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "rerun" && !arg.startsWith("-") && target === undefined) target = arg;
    else if (command === "fix" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (command === "fix" && !arg.startsWith("-") && note === undefined) note = arg;
    else if (command === "verify" && arg === "--since") since = value();
    else if (command === "verify" && arg === "--group") group = value();
    else if (command === "verify" && !arg.startsWith("-") && runId === undefined) runId = arg;
    else if (arg === "--write" && command === "init") write = true;
    else if ((command === "kill" || command === "resume") && ["--run", "--agent", "--reason", "--project"].includes(arg)) { if (arg !== "--project" && args[i + 1] && !args[i + 1].startsWith("--")) i++; }
    else if (arg === "--json") continue;
    else return fail(json, "usage", `Unknown option ${arg}.\n\n${HELP}`, 2);
  }
  } catch (error) {
    if (error instanceof UsageError) return fail(json, "usage", error.message, 2);
    throw error;
  }
  if (command === "init") {
    const result = detectProject(process.cwd());
    if (!result.ok) return fail(json, "no_project", result.message);
    const found = `Found: ${formatProject(result.project)}`;
    if (!write) { console.log(json ? JSON.stringify({ ok: true, ...result.project }) : found); return 0; }
    let done;
    try { done = writeStarter(process.cwd(), result.project); }
    catch (error) { return fail(json, "write_failed", (error as Error).message); }
    console.log(json ? JSON.stringify({ ok: true, ...result.project, ...done }) : `${found}\n${formatWrite(done, result.project)}`);
    return 0;
  }
  if (command === "open") {
    loadUncoilEnv(process.cwd());
    console.log(runOpen({ ...options, runId, print }));
    return 0;
  }
  if (command === "mcp") {
    if (args[0] !== "install") { console.error(`Usage: uncoil mcp install [--client claude-code|cursor|vscode|opencode|codex|claude-desktop] [--dry-run]\n\n${HELP}`); return 2; }
    const result = runMcpInstall({ client, region: options.region, host: options.host, dryRun });
    if (!result.ok) { console.error(json ? JSON.stringify(result) : result.message); return 1; }
    console.log(json ? JSON.stringify(result) : formatMcpInstall(result));
    return 0;
  }
  if (command === "report") {
    if (!runId) { console.error(`Missing run id.\n\n${HELP}`); return 2; }
    loadUncoilEnv(process.cwd());
    try { console.log(await runReport({ ...options, runId, includeIo })); return 0; }
    catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "login") {
    // With --json the progress events go to stderr so stdout holds only the final result.
    const result = await runLogin({ ...options, newProject, json, ...(json ? { out: (line: string) => console.error(line) } : {}) });
    if (!result.ok) return fail(json, "login_failed", result.message);
    if (json) console.log(JSON.stringify(result));
    return 0;
  }
  loadUncoilEnv(process.cwd());
  if (command === "guard") {
    if (positional[0] === "set-cap") {
      const result = await runSetCap(positional[1], options);
      console.log(json ? JSON.stringify(result) : result.message);
      return result.ok ? 0 : 1;
    }
    if (runId !== "simulate") { console.error(`Usage: uncoil guard simulate --max-cost <usd> [--max-steps <n>] [--max-repeat <n>] [--last <n>]\n       uncoil guard set-cap <dollars per run | off>\n\n${HELP}`); return 2; }
    try {
      const result = await runGuardSimulate({ ...options, maxCostUsd: maxCost, maxSteps, maxRepeat, last });
      console.log(json ? JSON.stringify(result, null, 2) : formatSimulation(result));
      return 0;
    } catch (error) { console.error((error as Error).message); return 1; }
  }
  if (command === "kill" || command === "resume") {
    const halt = parseHaltTarget(args);
    if (typeof halt === "string") return fail(json, "usage", halt, 2);
    const result = await runHalt(command, halt, options);
    console.log(json ? JSON.stringify(result) : result.message);
    return result.ok ? 0 : 1;
  }
  if (command === "import") {
    if (!runId || !["gateway-json", "portkey-json", "langfuse-json", "langsmith-json", "usage-csv", "otlp-json"].includes(format ?? "")) return fail(json, "usage", `Usage: uncoil import <file> --format gateway-json|portkey-json|langfuse-json|langsmith-json|usage-csv|otlp-json [--dry-run]\n\n${HELP}`, 2);
    try {
      const summary = await runImport(runId, { ...options, dryRun, format: format as ImportFormat });
      console.log(json ? JSON.stringify(summary) : formatImportSummary(summary));
      return summary.failed ? 1 : 0;
    } catch (error) { return fail(json, "import_failed", (error as Error).message); }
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
  if (command === "rerun") {
    // With --set the agent is the only name left, wherever the options stand.
    if (set !== undefined ? !runId || target || input !== undefined || newestMessage : !runId || !target) return fail(json, "usage", "Usage: uncoil rerun <runId> <file>:<function> [--input <json or text>] [--newest-message] [--yes]\n       uncoil rerun --set <name> <file>:<function> [--yes]", 2);
    loadAgentEnv(process.cwd());
    // An agent can end the program itself, or wait for something that never comes. Neither may look like a pass.
    const ended = () => { process.exitCode = 1; console.error("Not checked: the program ended before the agent was done."); };
    process.once("exit", ended);
    const confirm = yes ? undefined : askYes;
    try {
      if (set !== undefined) {
        const result = await runRerunSet({ ...options, set, target: runId!, confirm });
        if (!result) return fail(json, "not_run", "Not run. Add --yes to run it without this question.");
        const ok = result.passed === result.rows.length;
        const onlyErrors = result.rows.filter((row) => row.status === "passed" && !row.answerChecked).length;
        console.log(json ? JSON.stringify({ ok, ...result }) : `${result.passed} of ${result.rows.length} passed.${onlyErrors ? ` ${onlyErrors} of those had no expected answer, so only errors were checked.` : ""}`);
        return ok ? 0 : 1;
      }
      const verdict = await runRerun({ ...options, runId: runId!, target: target!, input, newestMessage, confirm });
      if (!verdict) return fail(json, "not_run", "Not run. Add --yes to run it without this question.");
      console.log(json ? JSON.stringify({ ok: verdict.status === "passed", ...verdict }) : verdict.message);
      return verdict.status === "passed" ? 0 : 1;
    } catch (error) { return fail(json, "rerun_failed", (error as Error).message); }
    finally { process.removeListener("exit", ended); }
  }
  if (command === "fix") {
    if (!runId || !note) return fail(json, "usage", `Usage: uncoil fix <runId> "what fixed it"\n\n${HELP}`, 2);
    try {
      const result = await runFix(runId, note, options);
      console.log(json ? JSON.stringify(result) : formatFix(result));
      return 0;
    } catch (error) { return fail(json, "fix_failed", (error as Error).message); }
  }
  if (command === "verify") {
    if (!runId && !(group && since)) return fail(json, "usage", `Usage: uncoil verify <runId> [--since 2h] or uncoil verify --group <id> --since <2h|date|release>\n\n${HELP}`, 2);
    try {
      const result = await runVerify({ runId, group, since }, options);
      console.log(json ? JSON.stringify(result) : formatVerify(result));
      return result.status === "still_failing" || result.status === "came_back" ? 1 : 0;
    } catch (error) { return fail(json, "verify_failed", (error as Error).message, 2); }
  }
  if (command === "topics") {
    try {
      const result = await fetchTopics(options);
      console.log(json ? JSON.stringify(result, null, 2) : formatTopics(result));
      return 0;
    } catch (error) { return fail(json, "topics_failed", (error as Error).message); }
  }
  if (command === "cost") {
    if (!runId) return fail(json, "usage", `Usage: uncoil cost <runId> [--json]\n\n${HELP}`, 2);
    try {
      const result = await fetchCost(runId, options);
      console.log(json ? JSON.stringify(result, null, 2) : formatCost(result));
      return 0;
    } catch (error) { return fail(json, "cost_failed", (error as Error).message); }
  }
  if (command === "status") {
    const status = await runStatus(options);
    console.log(json ? jsonResult(status, "status_failed") : formatStatus(status));
    return status.ok ? 0 : 1;
  }

  if (command === "test-trace") {
    const result = await runTestTrace(options);
    console.log(json ? jsonResult(result, "test_trace_failed") : result.message);
    return result.ok ? 0 : 1;
  }

  if (command === "runs") {
    try {
      const runs = await fetchRuns({ ...options, failed, since, limit });
      console.log(json ? JSON.stringify(runs, null, 2) : formatRuns(runs));
      return 0;
    } catch (error) { return fail(json, "runs_failed", (error as Error).message); }
  }
  if (command === "users") {
    if (runId !== "costs") return fail(json, "usage", `Usage: uncoil users costs [--month 2026-11 | --from <day> --to <day>] [--csv]\n\n${HELP}`, 2);
    try {
      if (csv) { process.stdout.write(await fetchUserCosts({ ...options, month, from, to, csv: true })); return 0; }
      const result = await fetchUserCosts({ ...options, month, from, to });
      console.log(json ? JSON.stringify(result, null, 2) : formatUserCosts(result));
      return 0;
    } catch (error) { return fail(json, "users_failed", (error as Error).message); }
  }
  if (command === "tail") {
    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    const sleep = (ms: number) => new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      controller.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    try { await runTail({ ...options, json }, { out: (line) => console.log(line), sleep, signal: controller.signal }); return 0; }
    catch (error) { return fail(json, "tail_failed", (error as Error).message); }
  }
  const report = await runDoctor(options);
  console.log(json ? jsonResult(report, "doctor_failed", report.checks.find((c) => c.status === "fail")?.message) : formatReport(report));
  return report.ok ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
