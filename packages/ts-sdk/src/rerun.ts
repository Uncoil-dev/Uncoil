// `uncoil rerun`: calls your agent with the request of a failed run and says whether the step that failed gets through now.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { flush, traceAgent, UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

export interface RerunOptions {
  runId: string;
  /** `./agent.ts:refundAgent`; without a name, the file's default export. */
  target: string;
  /** Replaces the recorded input: JSON, or plain text. A JSON list is the function's arguments. */
  input?: string;
  apiKey?: string;
  region?: UncoilRegion;
  host?: string;
  /** Asked before the agent runs, because it calls its real tools. Without it, the agent runs unasked. */
  confirm?: (question: string) => Promise<boolean>;
  out?: (line: string) => void;
  cwd?: string;
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export interface RecordedStep { runId?: string; parentSpanId?: string | null; spanType: string; input?: unknown; toolName?: string | null; modelId?: string | null; errorType?: string | null; errorMessage?: string | null; createdAt?: string; latencyMs?: number }
export interface RerunVerdict { status: "passed" | "still_failing" | "other_failure" | "not_reached" | "other_input" | "nothing_recorded"; message: string }

const HIDDEN = /\[redacted\]|\[REDACTED[A-Z0-9_ -]*\]|… \[truncated \d+ chars\]|\[[^\[\]\n]{0,60}\bnot sent\]|\[Circular\]/i;
const nameOf = (step: RecordedStep) => step.toolName || step.modelId || step.spanType;
const failed = (step: RecordedStep) => Boolean(step.errorType) || step.spanType === "error";
const startOf = (step: RecordedStep) => Date.parse(step.createdAt ?? "") || 0;
const errorOf = (step: RecordedStep) => [step.errorType, step.errorMessage].filter(Boolean).join(": ") || "no error message";

/** The arguments a recorded input stands for. The SDK records a call as the list of its arguments; anything else is one argument. */
export function argumentsFrom(input: string): unknown[] {
  let value: unknown = input;
  try { value = JSON.parse(input); } catch { /* plain text */ }
  return Array.isArray(value) ? value : [value];
}

/** The newest thing the user said in the first model call. An older message of the chat would repeat an earlier request. A guess: the agent may take something else. */
function newestRequest(spans: { input?: string }[]): string | undefined {
  for (const span of spans) {
    let value: unknown;
    try { value = JSON.parse(span.input ?? ""); } catch { continue; }
    const list = Array.isArray(value) ? value : (value as { messages?: unknown } | null)?.messages;
    const message = Array.isArray(list) ? (list as { role?: string; content?: unknown }[]).filter((item) => item?.role === "user").at(-1) : undefined;
    if (message) return typeof message.content !== "string" || HIDDEN.test(message.content) ? undefined : message.content;
  }
}

const inputOf = (step: RecordedStep) => (typeof step.input === "string" ? step.input : JSON.stringify(step.input ?? ""));
const after = (later: RecordedStep, step: RecordedStep) => !failed(later) && nameOf(later) === nameOf(step) && startOf(later) >= startOf(step) + (step.latencyMs ?? 0);

/** Failed steps that no retry made up for. A retry is a later call of the same step with the same input. */
function unrecovered(steps: RecordedStep[]) {
  return steps.filter((step) => failed(step) && !steps.some((later) => after(later, step) && inputOf(later) === inputOf(step)));
}

/** Compares the steps of the new run with the step that failed before. */
export function judgeRerun(before: string, steps: RecordedStep[], thrown?: unknown): RerunVerdict {
  const crash = thrown === undefined ? "" : thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown);
  if (!steps.length) return { status: "nothing_recorded", message: `Not checked: the agent ran, but recorded no steps${crash ? ` and stopped with ${crash}` : ""}.` };
  const open = unrecovered(steps);
  const again = open.find((step) => nameOf(step) === before);
  if (again && !crash && steps.some((later) => after(later, again))) return { status: "other_input", message: `Not proven: ${before} failed, and only a later call with another input went through.\n${errorOf(again)}` };
  if (again) return { status: "still_failing", message: `Still failing: ${before} failed again.\n${errorOf(again)}` };
  const reached = steps.some((step) => nameOf(step) === before);
  if (crash) {
    const other = open.find((step) => step.parentSpanId) ?? open[0];
    const where = other ? `${nameOf(other)} failed. ${errorOf(other)}` : crash;
    return { status: "other_failure", message: `${reached ? `${before} works now, but the run failed at another step` : "The run failed at another step"}: ${where}` };
  }
  if (!reached) return { status: "not_reached", message: `Not proven: the run ended without an error, but it never got to ${before}.` };
  const rest = open.filter((step) => step.parentSpanId).map(nameOf);
  const note = rest.length ? `\nThe agent went on after an error in ${[...new Set(rest)].join(", ")}.` : "";
  return { status: "passed", message: `Passed: ${before} went through this time.${note}` };
}

/** The file and the function in it. The colon that parts them is the last one, so C:\\agent.ts stays a path. */
function findAgent(target: string, cwd: string) {
  const at = target.lastIndexOf(":");
  const [file, name] = at > 1 ? [target.slice(0, at), target.slice(at + 1)] : [target, "default"];
  const path = resolve(cwd, file);
  if (!existsSync(path)) throw new Error(`No file at ${path}. Name the agent as ./agent.ts:functionName.`);
  return { file, name, path, shown: name === "default" ? file : name };
}

async function loadAgent({ file, name, path }: ReturnType<typeof findAgent>) {
  let loaded: Record<string, unknown>;
  try { loaded = await import(pathToFileURL(path).href) as Record<string, unknown>; }
  catch (error) {
    const code = (error as { code?: string }).code ?? "";
    const typescript = /\.[cm]?tsx?$/.test(path) && (/^ERR_(UNKNOWN_FILE_EXTENSION|UNSUPPORTED|MODULE_NOT_FOUND|INVALID_TYPESCRIPT)/.test(code) || error instanceof SyntaxError);
    throw new Error(`Could not load ${file}: ${(error as Error).message}${typescript ? "\nNode cannot run this TypeScript file by itself. Add tsx: NODE_OPTIONS=\"--import tsx\" npx @uncoil.dev/sdk rerun ..." : ""}`);
  }
  // A CommonJS file has all its exports under `default` too.
  const inner = loaded.default as Record<string, unknown> | undefined;
  const agent = name === "default" && typeof inner === "object" ? inner?.default : loaded[name] ?? inner?.[name];
  if (typeof agent !== "function") throw new Error(`${file} exports no function called ${name}.`);
  return agent as (...args: unknown[]) => unknown;
}

/** Waits for the agent, and reads a streamed answer to its end, since a stream only runs while it is read. */
async function finish(result: unknown) {
  const value = await result;
  const consume = (value as { consumeStream?: unknown } | undefined)?.consumeStream;
  if (value instanceof Response) await value.text();
  else if (typeof consume === "function") await consume.call(value);
  else if (value && typeof value === "object" && Symbol.asyncIterator in value) for await (const part of value as AsyncIterable<unknown>) void part;
}

export async function runRerun(options: RerunOptions): Promise<RerunVerdict | null> {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key.");
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/+$/, "");
  const load = async (path: string) => {
    let response: Response;
    try { response = await (options.fetch ?? fetch)(`${host}/api/v1/runs/${encodeURIComponent(options.runId)}${path}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) }); }
    catch { throw new Error(`Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`); }
    if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
    if (response.status === 404) throw new Error(`Run ${options.runId} was not found in this project.`);
    if (!response.ok) throw new Error(`Could not load the run (HTTP ${response.status}).`);
    return response.json();
  };
  const { run, failure } = (await load("")) as { run: { status: string; name?: string }; failure: { stepName: string } | null };
  if (run.status !== "failed") throw new Error(`Run ${options.runId} did not fail, so there is nothing to check.`);
  const out = options.out ?? console.error;
  if (!failure) throw new Error("Uncoil could not say which step failed in this run, so a rerun would prove nothing. Try again in a moment.");
  if (/^(1|true|yes|on)$/i.test(env.UNCOIL_DISABLED ?? "")) throw new Error("UNCOIL_DISABLED is on, so the agent would record no steps to check. Unset it for this command.");
  const found = findAgent(options.target, options.cwd ?? process.cwd());
  let input = options.input;
  if (input === undefined) {
    const { spans } = (await load("/spans?limit=500")) as { spans: { parentSpanId: string | null; input?: string }[] };
    input = spans.find((span) => !span.parentSpanId && span.input?.trim())?.input;
    if (!input) {
      const guess = newestRequest(spans);
      if (!guess || !options.confirm) throw new Error(`This run has no recorded request, so say what to call your agent with: --input ${guess ? `${JSON.stringify(guess)}\nThat is the newest message in its first model call. Change it if your function takes something else.` : "'the request'"}\nWith captureAllText: true in traceAgent, later runs keep their request.`);
      out("This run has no recorded request. The newest message in its first model call was:");
      input = JSON.stringify([guess]);
    }
    if (HIDDEN.test(input)) throw new Error("Part of this run's request was hidden or cut before it was saved, so it cannot be repeated as it was. Pass it with --input.");
  }
  const args = argumentsFrom(input);
  const shown = args.map((arg) => JSON.stringify(arg)).join(", ");
  out(`${found.shown}(${shown.length > 300 ? `${shown.slice(0, 300)}…` : shown})`);
  if (options.confirm && !(await options.confirm("This runs your agent for real, with its real tools. Go on? [y/N] "))) return null;

  // The agent's own client reads these when it is made, which can be while its file loads.
  process.env.UNCOIL_API_KEY = apiKey;
  process.env.UNCOIL_HOST = host;
  const loaded = await loadAgent(found);
  // Untraced, every step would become a run of its own.
  const agent = Symbol.for("uncoil.tracedAgent") in loaded ? loaded : traceAgent(loaded as (...args: any[]) => Promise<any>, { name: run.name || found.shown });
  const steps: RecordedStep[] = [];
  const shared = globalThis as { __uncoilRerun?: { of: string; steps: RecordedStep[] } };
  shared.__uncoilRerun = { of: options.runId, steps };
  let thrown: unknown;
  try { await finish(agent(...args)); } catch (error) { thrown = error ?? new Error("The agent stopped without an error message."); }
  await flush();
  delete shared.__uncoilRerun;
  return judgeRerun(failure.stepName, steps, thrown);
}
