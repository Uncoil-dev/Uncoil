// `uncoil rerun`: calls your agent with the request of a failed run, or with every row of a saved test set, and says what gets through now.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { flush, traceAgent, UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";

interface AgentOptions {
  /** `./agent.ts:refundAgent`; without a name, the file's default export. */
  target: string;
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

export interface RerunOptions extends AgentOptions {
  runId: string;
  /** Replaces the recorded input: JSON, or plain text. A JSON list is the function's arguments. */
  input?: string;
  /** When the run kept no request, use the newest message of its first model call without asking. */
  newestMessage?: boolean;
}

export interface RerunSetOptions extends AgentOptions {
  /** The name of a saved test set. */
  set: string;
}

export interface RecordedStep { runId?: string; parentSpanId?: string | null; spanType: string; input?: unknown; output?: unknown; toolName?: string | null; modelId?: string | null; errorType?: string | null; errorMessage?: string | null; createdAt?: string; latencyMs?: number; metadata?: Record<string, unknown> | null }
export interface RerunVerdict { status: "passed" | "still_failing" | "hidden_error" | "other_failure" | "not_reached" | "other_input" | "no_evidence" | "nothing_recorded" | "failed" | "other_answer" | "not_run"; message: string }
export interface RerunSetResult { set: string; passed: number; rows: (RerunVerdict & { input: string; runId: string | null; answerChecked: boolean })[] }
interface FailedRun { run: { status: string; name?: string }; failure: { stepId?: string; stepName: string } | null }
interface StoredStep { spanId?: string; parentSpanId: string | null; type?: string; input?: string; errorMessage?: string | null }
interface SetRow { input: string; expectedOutput: string | null; runId: string | null }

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

/** The newest thing the user said in the first model call, "" when there is none. An older message of the chat would repeat an earlier request. A guess: the agent may take something else. */
function newestRequest(spans: { input?: string }[]): string {
  for (const span of spans) {
    let value: unknown;
    try { value = JSON.parse(span.input ?? ""); } catch { continue; }
    const list = Array.isArray(value) ? value : (value as { messages?: unknown } | null)?.messages;
    const message = Array.isArray(list) ? (list as { role?: string; content?: unknown }[]).filter((item) => item?.role === "user").pop() : undefined;
    if (message) return typeof message.content === "string" ? message.content : "";
  }
  return "";
}

const textOf = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
const inputOf = (step: RecordedStep) => textOf(step.input);
const readable = (input: string) => Boolean(input.trim()) && !HIDDEN.test(input);

/** Spacing and the order of keys don't count. Long numbers are compared as text only: parsing rounds them, so two ids could look the same. */
function sameInput(a: string, b: string) {
  if (a === b) return true;
  if (/\d{16}/.test(`${a} ${b}`)) return false;
  try { return isDeepStrictEqual(JSON.parse(a), JSON.parse(b)); } catch { return false; }
}

/** What the call that failed was given, "" when that is not known. Undefined when it need not match: the agent itself gets the request again, and a fix may change what a model is sent. */
function failedInput(spans: StoredStep[], stepId?: string): string | undefined {
  const step = spans.find((span) => span.spanId && span.spanId === stepId);
  return step && (!step.parentSpanId || /^(llm|llm_call|model|generation)$/i.test(step.type ?? "")) ? undefined : step?.input ?? "";
}

/** Whether a step's answer holds the error of the failed run. A short error, such as "not found", can stand in a good answer too. */
function holdsError(step: RecordedStep, error = "") {
  const text = textOf(step.output), old = error.trim();
  return old.length >= 12 && !HIDDEN.test(old) && (text.includes(old) || text.includes(JSON.stringify(old).slice(1, -1)));
}

/** The agent itself is the last step without a parent. */
const agentStep = (steps: RecordedStep[]) => steps.filter((step) => !step.parentSpanId && !step.metadata?.implicitRoot).pop();

/** One line, without control characters: a model may have written it, and it goes to the terminal. */
const oneLine = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();

const answered = (who: string, answer: unknown) => {
  const text = oneLine(textOf(answer));
  return !text || text === "null" ? `${who} answered nothing that was recorded.` : `${who} answered: ${short(text, 500)}`;
};

const after = (later: RecordedStep, step: RecordedStep) => !failed(later) && nameOf(later) === nameOf(step) && startOf(later) >= startOf(step) + (step.latencyMs ?? 0);

/** Failed steps that no retry made up for. A retry is a later call of the same step with the same input. */
function unrecovered(steps: RecordedStep[]) {
  return steps.filter((step) => failed(step) && !steps.some((later) => after(later, step) && inputOf(later) === inputOf(step)));
}

/**
 * Compares the steps of the new run with the step that failed before. Without such a step, any error that no retry made up for counts.
 * With `wanted`, the input of the call that failed, only a call with that input is proof: the same tool can act on something else.
 * With `error`, the message of the call that failed, a call that gives that message back as its answer is no proof either.
 */
export function judgeRerun(before: string | undefined, steps: RecordedStep[], thrown?: unknown, wanted?: string, error?: string): RerunVerdict {
  // With `failedWhen` the agent can fail without throwing.
  const root = agentStep(steps);
  const returned = thrown === undefined && root && failed(root) ? root : undefined;
  const crash = returned ? errorOf(returned) : thrown === undefined ? "" : thrown instanceof Error ? `${thrown.name}: ${thrown.message}` : String(thrown);
  if (!steps.length) return { status: "nothing_recorded", message: `Not checked: the agent ran, but recorded no steps${crash ? ` and stopped with ${crash}` : ""}.` };
  const open = unrecovered(steps);
  if (before === undefined) {
    const bad = open.find((step) => step.parentSpanId) ?? open[0];
    return bad || crash ? { status: "failed", message: `Failed: ${bad ? `${nameOf(bad)} failed. ${errorOf(bad)}` : crash}` } : { status: "passed", message: "Passed: ran without an error." };
  }
  const again = open.find((step) => nameOf(step) === before);
  if (again && !crash && steps.some((later) => after(later, again))) return { status: "other_input", message: `Not proven: ${before} failed, and only a later call with another input went through.\n${errorOf(again)}` };
  if (again) return { status: "still_failing", message: `Still failing: ${before} failed again.\n${errorOf(again)}` };
  const reached = steps.some((step) => nameOf(step) === before);
  const through = steps.filter((step) => nameOf(step) === before && !failed(step));
  const given = through.map(inputOf).filter(readable);
  const same = wanted === undefined ? through : readable(wanted) ? through.filter((step) => readable(inputOf(step)) && sameInput(inputOf(step), wanted)) : [];
  const hidden = same.length > 0 && same.every((step) => holdsError(step, error));
  const proven = reached && !hidden && (wanted === undefined || same.length > 0);
  if (crash) {
    const other = returned ?? open.find((step) => step.parentSpanId) ?? open[0];
    const where = other ? `${nameOf(other)} failed. ${errorOf(other)}` : crash;
    return { status: "other_failure", message: `${proven ? `${before} works now, but the run failed at another step` : "The run failed at another step"}: ${where}` };
  }
  if (!reached) return { status: "not_reached", message: `Not proven: the run ended without an error, but it never got to ${before}.` };
  const answer = answered(before, (same.length ? same : through).pop()?.output);
  if (hidden) return { status: "hidden_error", message: `Not proven: ${before} no longer fails, but its answer still holds the error of the failed run. The error was caught, not solved. That can be right when the cause is outside your code.\n${answer}` };
  if (!proven && !(readable(wanted!) && given.length)) return { status: "no_evidence", message: `Not proven: ${before} went through, but its input was not recorded in full in ${readable(wanted!) ? "this run" : "the failed run"}, so it may have acted on something else.\n${answer}` };
  if (!proven) return { status: "other_input", message: `Not proven: ${before} went through, but with another input than the call that failed. Check that your fix meant to change it.\nFailed call: ${short(wanted!, 300)}\nThis run: ${short(given[given.length - 1], 300)}\n${answer}` };
  const rest = open.filter((step) => step.parentSpanId).map(nameOf);
  const note = rest.length ? `\nThe agent went on after an error in ${[...new Set(rest)].join(", ")}.` : "";
  return { status: "passed", message: `Passed: ${before} went through this time${wanted === undefined ? "" : " with the same input"}.${note}\n${answer}` };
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
    throw new Error(`Could not load ${file}: ${(error as Error).message}${typescript ? "\nNode cannot run this TypeScript file by itself. Install tsx, set the environment variable NODE_OPTIONS to --import=tsx, and run the same command again." : ""}`);
  }
  // A CommonJS file has all its exports under `default` too.
  const inner = loaded.default as Record<string, unknown> | undefined;
  const agent = name === "default" && typeof inner === "object" ? inner?.default : loaded[name] ?? inner?.[name];
  if (typeof agent !== "function") throw new Error(`${file} exports no function called ${name}.`);
  return agent as (...args: unknown[]) => unknown;
}

/** Waits for the agent and gives its answer. A streamed one is read to its end, since a stream only runs while it is read, and gives none. */
async function finish(result: unknown): Promise<unknown> {
  const value = await result;
  const consume = (value as { consumeStream?: unknown } | undefined)?.consumeStream;
  if (value instanceof Response) return value.text();
  if (typeof consume === "function") return void (await consume.call(value));
  if (value && typeof value === "object" && Symbol.asyncIterator in value) { for await (const part of value as AsyncIterable<unknown>) void part; return undefined; }
  return value;
}

/** The key, the host and a reader for its API. */
function connect(options: AgentOptions) {
  const env = options.env ?? process.env;
  const apiKey = (options.apiKey || env.UNCOIL_API_KEY || "").trim();
  if (!apiKey) throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx \"@uncoil.dev/sdk\" login`, or pass --key.");
  const region: UncoilRegion = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : env.UNCOIL_REGION?.toLowerCase() === "us" ? "us" : "eu");
  const host = (options.host || env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/+$/, "");
  /** Reads one path. `missing` is the error for a 404, or null to get null back. */
  const load = async <T>(path: string, missing: string | null): Promise<T | null> => {
    let response: Response;
    for (let tries = 0; ; tries++) {
      try { response = await (options.fetch ?? fetch)(`${host}/api/v1/${path}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) }); }
      catch { throw new Error(`Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`); }
      if (response.status !== 429 || tries === 2) break;
      // A long set reads more than the host allows in a minute.
      await new Promise((done) => setTimeout(done, Math.min(Number(response.headers.get("retry-after")) || 1, 60) * 1000));
    }
    if (response.status === 401 || response.status === 403) throw new Error("The host rejected this API key. Check the key and region.");
    if (response.status === 404) { if (missing === null) return null; throw new Error(missing); }
    if (!response.ok) throw new Error(`Could not load the ${path.startsWith("runs/") ? "run" : "test set"} (HTTP ${response.status}).`);
    return response.json() as Promise<T>;
  };
  return { env, apiKey, host, load };
}

function refuseWhenDisabled(env: NodeJS.ProcessEnv) {
  if (/^(1|true|yes|on)$/i.test(env.UNCOIL_DISABLED ?? "")) throw new Error("UNCOIL_DISABLED is on, so the agent would record no steps to check. Unset it for this command.");
}

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);
const showCall = (name: string, args: unknown[], max = 300) => `${name}(${short(args.map((arg) => JSON.stringify(arg)).join(", "), max)})`;

async function prepareAgent(found: ReturnType<typeof findAgent>, apiKey: string, host: string) {
  // The agent's own client reads these when it is made, which can be while its file loads.
  process.env.UNCOIL_API_KEY = apiKey;
  process.env.UNCOIL_HOST = host;
  return loadAgent(found);
}

/** Calls the agent once and gives back the steps it recorded. `of` is the run it repeats. */
async function callAgent(loaded: (...args: unknown[]) => unknown, name: string, args: unknown[], of?: string) {
  // Untraced, every step would become a run of its own.
  const agent = Symbol.for("uncoil.tracedAgent") in loaded ? loaded : traceAgent(loaded as (...args: any[]) => Promise<any>, { name });
  const steps: RecordedStep[] = [];
  const shared = globalThis as { __uncoilRerun?: { of?: string; steps: RecordedStep[] } };
  shared.__uncoilRerun = { of, steps };
  let thrown: unknown, answer: unknown;
  try { answer = await finish(agent(...args)); } catch (error) { thrown = error ?? new Error("The agent stopped without an error message."); }
  await flush();
  delete shared.__uncoilRerun;
  return { steps, thrown, answer };
}

export async function runRerun(options: RerunOptions): Promise<RerunVerdict | null> {
  const { env, apiKey, host, load } = connect(options);
  const path = `runs/${encodeURIComponent(options.runId)}`;
  const missing = `Run ${options.runId} was not found in this project.`;
  const { run, failure } = (await load<FailedRun>(path, missing))!;
  if (run.status !== "failed") throw new Error(`Run ${options.runId} did not fail, so there is nothing to check.`);
  const out = options.out ?? console.error;
  if (!failure) throw new Error("Uncoil could not say which step failed in this run, so a rerun would prove nothing. Try again in a moment.");
  refuseWhenDisabled(env);
  const found = findAgent(options.target, options.cwd ?? process.cwd());
  const { spans } = (await load<{ spans: StoredStep[] }>(`${path}/spans?limit=500`, missing))!;
  const wanted = failedInput(spans, failure.stepId);
  const error = spans.find((span) => span.spanId && span.spanId === failure.stepId)?.errorMessage ?? undefined;
  let input = options.input;
  const command = `npx "@uncoil.dev/sdk" rerun ${options.runId} ${/\s/.test(options.target) ? `"${options.target}"` : options.target}${options.region ? ` --region ${options.region}` : ""}${options.host ? ` --host ${options.host}` : ""}${options.apiKey ? ' --key "your key"' : ""}`;
  if (input === undefined) {
    input = spans.find((span) => !span.parentSpanId && span.input?.trim())?.input;
    if (!input) {
      const guess = newestRequest(spans);
      const own = `${command} --input "the request"\nWith captureAllText: true in traceAgent, later runs keep their request.`;
      if (!guess || HIDDEN.test(guess)) throw new Error(`This run has no recorded request${guess ? ", and part of the newest message in its first model call was hidden or cut" : ""}. Say what to call your agent with:\n${guess ? `${JSON.stringify(guess)}\n` : ""}${own}`);
      if (!options.confirm && !options.newestMessage) throw new Error(`This run has no recorded request. The newest message in its first model call was:\n${JSON.stringify(guess)}\nIf that is what your function takes, run this:\n${command} --newest-message --yes\nIf not, pass the request yourself:\n${own}`);
      out(`This run has no recorded request, so this uses the newest message in its first model call${options.newestMessage ? "" : " (--newest-message does that without asking)"}:`);
      input = JSON.stringify([guess]);
    }
    if (HIDDEN.test(input)) throw new Error(`Part of this run's request was hidden or cut before it was saved, so it cannot be repeated as it was. Pass it yourself:\n${command} --input "the request"`);
  }
  const args = argumentsFrom(input);
  out(showCall(found.shown, args));
  if (wanted !== undefined && !readable(wanted)) out(`The input of the ${failure.stepName} call that failed was not recorded in full, so this can show that it still fails, but not that it is fixed.`);
  if (options.confirm && !(await options.confirm("This runs your agent for real, with its real tools. Go on? [y/N] "))) return null;

  const { steps, thrown } = await callAgent(await prepareAgent(found, apiKey, host), run.name || found.shown, args, options.runId);
  return withAnswer(judgeRerun(failure.stepName, steps, thrown, wanted, error), steps);
}

/**
 * Adds what the agent gave back, and what a pass leaves open: a fix that puts a made-up value in place of an error gets through too.
 * The answer is the recorded one, so text that your settings hide or mask is not printed either.
 */
function withAnswer(verdict: RerunVerdict, steps: RecordedStep[], inSet = false): RerunVerdict {
  if (!["passed", "hidden_error", "other_input", "no_evidence"].includes(verdict.status)) return verdict;
  const open = verdict.status !== "passed" ? "" : inSet ? "\nThis shows that no error is left, not that the answer is right. Give this row an expected answer to check that too." : "\nThis shows that the error is gone, not that the result is right. Check the answers above before you call it fixed.";
  return { ...verdict, message: `${verdict.message}\n${answered("Your agent", agentStep(steps)?.output)}${open}` };
}

const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** The dashboard's rule for a matching answer: letter case and spacing don't count. An answer that is not text is compared as JSON. */
function sameAnswer(answer: unknown, expected: string) {
  if (typeof answer === "string") return plain(answer) === plain(expected);
  try { return isDeepStrictEqual(JSON.parse(JSON.stringify(answer)), JSON.parse(expected)); } catch { return false; }
}

/** Runs the agent once per row of a saved test set, one after the other, and judges each. Null when `confirm` said no. */
export async function runRerunSet(options: RerunSetOptions): Promise<RerunSetResult | null> {
  const { env, apiKey, host, load } = connect(options);
  const rows: SetRow[] = [];
  for (let cursor: string | null = ""; cursor !== null;) {
    const page: { items: SetRow[]; next_cursor: string | null } = (await load<{ items: SetRow[]; next_cursor: string | null }>(`datasets?name=${encodeURIComponent(options.set)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, `No test set called "${options.set}" that this key can read. A restricted set can't be read with a key.`))!;
    rows.push(...page.items);
    cursor = page.next_cursor;
  }
  if (!rows.length) throw new Error(`The test set "${options.set}" is empty.`);
  refuseWhenDisabled(env);
  const found = findAgent(options.target, options.cwd ?? process.cwd());
  const out = options.out ?? console.error;
  const calls = rows.map((row) => (HIDDEN.test(row.input) || HIDDEN.test(row.expectedOutput ?? "") ? null : argumentsFrom(row.input)));
  const count = calls.filter(Boolean).length;
  if (count && options.confirm) {
    for (const args of calls) if (args) out(showCall(found.shown, args, 100));
    if (!(await options.confirm(`This runs your agent ${count === 1 ? "once" : `${count} times`} for real, with its real tools. Go on? [y/N] `))) return null;
  }
  const loaded = count ? await prepareAgent(found, apiKey, host) : undefined;
  const result: RerunSetResult = { set: options.set, passed: 0, rows: [] };
  const earlier = new Set<string | undefined>();
  for (const [index, row] of rows.entries()) {
    const args = calls[index];
    let verdict: RerunVerdict, answerChecked = false;
    if (!args) verdict = { status: "not_run", message: "Not run: part of this request or its expected answer is hidden or cut." };
    else {
      try {
        const old = row.runId ? await load<FailedRun>(`runs/${encodeURIComponent(row.runId)}`, null) : null;
        if (old?.run.status === "failed" && !old.failure) throw new Error("Uncoil could not say which step failed in the run this came from. Try again in a moment.");
        const stored = old?.failure ? await load<{ spans: StoredStep[] }>(`runs/${encodeURIComponent(row.runId!)}/spans?limit=500`, null) : null;
        const { steps, thrown, answer } = await callAgent(loaded!, old?.run.name || found.shown, args, old ? row.runId! : undefined);
        // Work an earlier row left running can still record steps while this one runs.
        const root = steps.filter((step) => !step.parentSpanId && step.spanType === "run_end").pop()?.runId ?? steps.filter((step) => !step.parentSpanId).pop()?.runId;
        const own = steps.filter((step) => step.runId === root || !earlier.has(step.runId));
        earlier.add(root);
        verdict = judgeRerun(old?.failure?.stepName, own, thrown, old?.failure ? failedInput(stored?.spans ?? [], old.failure.stepId) : undefined, stored?.spans.find((span) => span.spanId && span.spanId === old?.failure?.stepId)?.errorMessage ?? undefined);
        if (verdict.status === "passed" && row.expectedOutput !== null && !sameAnswer(answer, row.expectedOutput)) {
          verdict = { status: "other_answer", message: answer === undefined ? "Not proven: no error, but the agent returned no answer to compare with the expected one." : `Another answer: no error, but not the expected answer.\nExpected: ${short(row.expectedOutput, 300)}\nGot: ${short(typeof answer === "string" ? answer : String(JSON.stringify(answer)), 300)}` };
        }
        if (verdict.status === "passed" && row.runId && !old) {
          const gone = "the run it came from is no longer stored, so the step that failed there could not be looked for.";
          verdict = row.expectedOutput !== null ? { status: "passed", message: `Passed: the answer is the expected one, but ${gone}` } : { status: "no_evidence", message: `Not proven: no error, but ${gone} Give this row an expected answer to check instead.` };
        }
        answerChecked = row.expectedOutput !== null && (verdict.status === "passed" || verdict.status === "other_answer");
        if (!answerChecked) verdict = withAnswer(verdict, own, true);
      } catch (error) { verdict = { status: "not_run", message: `Not run: ${(error as Error).message}` }; }
    }
    if (verdict.status === "passed") result.passed++;
    result.rows.push({ ...verdict, input: row.input, runId: row.runId, answerChecked });
    out(`${index + 1}/${rows.length} ${args ? showCall(found.shown, args, 100) : short(row.input, 100)}\n${verdict.message.replace(/^/gm, "    ")}`);
  }
  return result;
}
