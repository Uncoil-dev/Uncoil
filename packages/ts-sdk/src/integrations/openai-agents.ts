import { currentRunId, currentTraceContext } from "../index";
import { withErrorCode } from "../privacy";
import { openAgentTraces } from "./agents-context";
import { clientFor, errorField, observation, type Observation, type IntegrationOptions } from "./observation";
import { errorName } from "../cause";

type Value = Record<string, any>;

/** A span that has started and not ended yet. */
type LiveSpan = {
  type: string;
  parentId?: string;
  /** Position in the order of starts and failures, to tell a retry from an agent run that was already going. */
  startedAt: number;
  /** Prompts, answers or tool inputs were seen here, so the runner has `traceIncludeSensitiveData` on. */
  hasContent?: boolean;
  /** A model call ended without its prompt or answer, which is how the flag looks when it is off. */
  contentWithheld?: boolean;
};
/** An agent run that failed, with the spans it ran inside. */
type Failure = { error: Error; at: number; inside: Set<string> };
type TraceState = {
  /** The traced function that this trace runs in, whose run its steps belong to. */
  joined?: { runId: string; spanId?: string };
  /** The session, user and name every step of the run carries. */
  identity: { sessionId?: string; endUserId?: string; traceName?: string };
  failures: Failure[];
  /** Error texts already sent for this run. */
  sentErrors: Set<string>;
};

/** What the Agents SDK calls a trace when the app gives no workflow name. */
const UNNAMED_WORKFLOW = "Agent workflow";

/** Without its real cause, every failure of every tool reads the same, so the text cannot show a repeat. */
function hidesCause(failure: Value, shown: string): boolean {
  const cause = failure.data?.error;
  return typeof cause !== "string" || !cause || cause === "Error" || /\bredacted\b/i.test(cause) || !shown.includes(cause);
}

/**
 * Tracing processor for the OpenAI Agents SDK for JavaScript (`@openai/agents`). Register it once:
 *
 *   import { addTraceProcessor } from "@openai/agents";
 *   addTraceProcessor(new UncoilTracingProcessor());
 *
 * Each Agents trace becomes one Uncoil run, or a step of the traced function it runs in. Agent, function-tool, handoff
 * and model-call spans become steps, with token usage on model calls. The trace's groupId becomes the session, and `end_user_id` or `user_id` in its
 * metadata becomes the user. The processor is structural, so the Agents SDK stays an optional dependency.
 */
export class UncoilTracingProcessor {
  private steps = new Map<string, Observation>();
  /** Spans the processor does not record (such as turns) point at their own parent so children stay attached. */
  private aliases = new Map<string, string | undefined>();
  private live = new Map<string, LiveSpan>();
  private traces = new Map<string, TraceState>();
  private clock = 0;
  constructor(private options: IntegrationOptions = {}) {}

  /** The run goes by its workflow name, or by its first agent when the workflow has none. A name from the app wins. */
  private nameRun(runId: string, name: unknown) {
    const identity = this.traces.get(runId)?.identity;
    if (!identity || identity.traceName || !name || name === UNNAMED_WORKFLOW || this.options.name || currentTraceContext()?.traceName) return;
    identity.traceName = String(name);
    const root = this.steps.get(runId);
    if (root) root.data.traceName = identity.traceName;
  }

  /** Whether the client sends the text that versions before 0.9.0 left out. */
  private allText(): boolean {
    return clientFor(this.options).captureAllText;
  }

  private begin(traceId: string, id: string, parent: string | undefined, type: string, name: string, model: string, input?: unknown) {
    const joined = this.traces.get(traceId)?.joined;
    const step = observation("openai-agents", model, input, this.options, { runId: joined?.runId ?? traceId, spanId: id, parentSpanId: parent ?? joined?.spanId, root: parent === undefined && !joined, type, name, reportOnly: true, lateInput: true, ownGuard: openAgentTraces.get(traceId)?.get(this)?.calls.has(id) });
    Object.assign(step.data, this.traces.get(traceId)?.identity);
    this.steps.set(id, step);
  }

  /** Yields the live spans around a span, nearest first. */
  private *around(span: Value): Generator<[string, LiveSpan]> {
    for (let id = span.parentId; id; id = this.live.get(id)?.parentId) {
      const live = this.live.get(id);
      if (!live) return;
      yield [id, live];
    }
  }

  /**
   * With `traceIncludeSensitiveData` off, some Agents SDK versions still put private error text under data.error.
   * The flag itself is not on the span, but with it off there are no inputs or outputs either, so content on this
   * step or its agent proves that it is on. An agent called by a tool can have its own setting: stop at tool spans.
   */
  private noteContent(span: Value) {
    const data: Value = span.spanData ?? {};
    const own = this.live.get(span.spanId);
    if (!own || !["function", "generation", "response"].includes(data.type)) return;
    // A tool's output can be the SDK's own error text, so only its input counts.
    const content = data.type === "function" ? [data.input] : [data.input, data._input, data.output, data._response];
    const mark = content.some((value) => value && value.length !== 0) ? "hasContent" : "contentWithheld";
    if (mark === "contentWithheld" && data.type === "function") return;
    own[mark] = true;
    for (const [, live] of this.around(span)) {
      if (live.type === "function") return;
      live[mark] = true;
    }
  }

  private contentAllowed(span: Value): boolean {
    const own = this.live.get(span.spanId);
    if (own?.hasContent) return true;
    if (own?.type === "agent" || own?.type === "task") {
      // Versions with task spans leave private text out of these errors themselves (from 0.14.3; task spans came in
      // 0.14.0), so a run that failed before any model call can still say why.
      if (own.contentWithheld) return false;
      if (own.type === "task") return true;
      for (const [, live] of this.around(span)) {
        if (live.type === "function") return false;
        if (live.type === "task") return true;
      }
      return false;
    }
    for (const [, live] of this.around(span)) {
      if (live.type === "function") return false;
      if (live.type === "agent") return Boolean(live.hasContent);
    }
    return false;
  }

  /** The SDK keeps a generic message ("Error running tool") and puts the real cause under data.error; show both. */
  private failureText(span: Value): string {
    const message = String(span.error.message ?? "Agent step failed");
    const sent = this.traces.get(span.traceId)?.sentErrors;
    sent?.add(message);
    const cause = span.error.data?.error;
    if (typeof cause !== "string" || !cause || cause === "Error" || message.includes(cause) || !this.allText()) return message;
    // "Error: 400 bad request" repeats an inner step's "400 bad request", so nothing new leaves the process.
    if (!this.contentAllowed(span) && !sent?.has(cause.replace(/^\w+: /, ""))) return message;
    sent?.add(cause);
    return `${message}: ${cause}`;
  }

  /**
   * A trace has no error of its own, so its agent runs decide whether it failed. A failure stands until an agent run
   * that started after it, or one that it ran inside, succeeds. One that was already going in parallel does not count,
   * and neither do the handoffs and agents called inside it. Versions without task spans (before 0.14.0) do not tie a
   * handoff to its run, so there it counts as a new agent run.
   */
  private noteOutcome(span: Value, error: Error | undefined) {
    const trace = this.traces.get(span.traceId);
    const own = this.live.get(span.spanId);
    if (!trace || !own || !["task", "agent"].includes(own.type)) return;
    // Older versions leave this bare message on the agent when an errorHandlers.maxTurns handler answered instead.
    const around = [...this.around(span)];
    const runStart = Math.min(own.startedAt, ...around.filter(([, live]) => ["task", "agent"].includes(live.type)).map(([, live]) => live.startedAt));
    const failed = error && span.error.message !== "Max turns exceeded";
    trace.failures = trace.failures.filter((failure) => !failure.inside.has(span.spanId) && (failed || runStart < failure.at));
    if (failed) trace.failures.push({ error, at: ++this.clock, inside: new Set(around.map(([id]) => id)) });
  }

  /** The run a new trace joins, by the same rules as a traced agent called inside another one. */
  private runAround(identity: TraceState["identity"]): TraceState["joined"] {
    const context = currentTraceContext(), agent = context?.agent, runId = currentRunId(), own = this.options.client;
    const sameProject = !own || own === context?.client || Boolean(context?.client?.sendsWith(own));
    const someoneElse = (["sessionId", "endUserId"] as const).some((key) => identity[key] && identity[key] !== agent?.fields[key]);
    if (runId === "unknown" || !sameProject || agent?.open === false || someoneElse) return undefined;
    return { runId, spanId: context?.spanId };
  }

  async start() {}

  async onTraceStart(trace: Value) {
    // Versions before 0.9.0 sent no session or user, so those wait for the same setting as the prompts.
    const all = this.allText();
    const meta: Value = (all && trace.metadata) || {};
    const user = meta.end_user_id ?? meta.user_id ?? meta.endUserId ?? meta.userId;
    const identity = { ...(all && trace.groupId ? { sessionId: String(trace.groupId) } : {}), ...(user ? { endUserId: String(user) } : {}) };
    this.traces.set(trace.traceId, {
      joined: this.runAround(identity),
      identity,
      failures: [],
      sentErrors: new Set(),
    });
    const recording = openAgentTraces.get(trace.traceId) ?? new Map();
    openAgentTraces.set(trace.traceId, recording.set(this, { client: clientFor(this.options), calls: new Map(), leaveGuard: (id: string) => this.steps.get(id)?.leaveGuard() }));
    this.nameRun(trace.traceId, trace.name);
    this.begin(trace.traceId, trace.traceId, undefined, "agent", trace.name ?? "agent", "");
  }

  async onTraceEnd(trace: Value) {
    const root = this.steps.get(trace.traceId);
    const failure = this.traces.get(trace.traceId)?.failures.slice(-1)[0];
    this.steps.delete(trace.traceId);
    this.traces.delete(trace.traceId);
    this.leave(trace.traceId);
    root?.finish(undefined, failure?.error);
  }

  async onSpanStart(span: Value) {
    const data: Value = span.spanData ?? {};
    const parent = this.aliases.has(span.parentId) ? this.aliases.get(span.parentId) : span.parentId ?? span.traceId;
    const kind = data.type;
    if (kind === "agent") this.nameRun(span.traceId, data.name);
    this.live.set(span.spanId, { type: kind, parentId: span.parentId ?? undefined, startedAt: ++this.clock });
    if (!["agent", "function", "generation", "response", "handoff"].includes(kind)) {
      this.aliases.set(span.spanId, parent);
      return;
    }
    const model = typeof data.model === "string" ? data.model : "";
    const type = kind === "agent" ? "agent" : kind === "function" || kind === "handoff" ? "tool_call" : "llm_call";
    const name = kind === "handoff" ? `handoff: ${data.from_agent} -> ${data.to_agent}` : type === "llm_call" ? model || kind : data.name ?? kind;
    this.begin(span.traceId, span.spanId, parent, type, name, model, data.input ?? data._input);
  }

  async onSpanEnd(span: Value) {
    this.aliases.delete(span.spanId);
    this.noteContent(span);
    let failure = span.error ? new Error(this.failureText(span)) : undefined;
    this.noteOutcome(span, failure);
    const allowed = this.contentAllowed(span);
    this.live.delete(span.spanId);
    const step = this.steps.get(span.spanId);
    if (!step) return;
    this.steps.delete(span.spanId);
    const data: Value = span.spanData ?? {};
    // The SDK fills in tool arguments, prompts and the handoff target after the span starts, so read them when it ends.
    const input = data.input ?? data._input;
    if (this.options.captureInput !== false && input?.length) {
      const known = step.data.input as { length?: number } | undefined;
      if (step.allText || !known?.length) step.data.input = input;
      // Versions before 0.9.0 did not read the input again here.
      if (!known?.length) step.hold("input");
    }
    if (data.type === "handoff" && data.to_agent) step.data.toolName = `handoff: ${data.from_agent} -> ${data.to_agent}`;
    // Chat Completions models put the raw completion, with its usage, in the span output.
    const response: Value | undefined = data._response ?? (data.type === "generation" ? data.output?.[0] : undefined);
    const calls = openAgentTraces.get(span.traceId)?.get(this)?.calls;
    const call = calls?.get(span.spanId);
    calls?.delete(span.spanId);
    const usage = (call?.data.metadata?.usage as Value | undefined) ?? data.usage ?? response?.usage;
    if (usage) step.usage(usage, response?.model ?? data.model ?? call?.data.modelId);
    else if (response?.model) step.data.modelId = response.model;
    if (data.type === "agent") {
      const extra = Object.fromEntries(["handoffs", "tools", "output_type"].filter((key) => data[key]?.length).map((key) => [key, data[key]]));
      step.data.metadata = { ...step.data.metadata, ...extra };
    }
    let vagueError = failure && hidesCause(span.error, failure.message);
    if (call) {
      const text = errorField(call.outcome.error, "message");
      const named = Boolean(text && span.error?.message?.includes?.(text));
      // A failed Responses call leaves no prompt on its span. In versions with task spans, the provider's text in the SDK's
      // message shows that sensitive data is on.
      const inTask = data.type === "response" && [...this.around(span)].some(([, live]) => live.type === "task");
      this.addCall(step, call, allowed || (named && inTask));
      const shown = allowed || named;
      if (failure && call.outcome.error !== undefined) {
        // The SDK often keeps only "Error getting response". The call has the error itself.
        step.data.metadata = withErrorCode(step.data.metadata, call.outcome.error);
        if (shown) vagueError = false;
        failure = Object.assign(new Error(shown ? text ?? String(call.outcome.error) : failure.message), { name: errorName(call.outcome.error) });
      }
    }
    // The SDK leaves the input empty when sensitive data is off; a call without arguments has "{}".
    const output = data.output ?? response?.output ?? (allowed && !call?.keeps("output") ? call?.data.output : undefined);
    call?.count({ output, error: call.outcome.error }, step.data);
    step.finish(output, failure, !failure && Boolean(call?.outcome.cancelled), { input: input?.length ? input : undefined, vagueError });
  }

  /** Fill in what the span leaves out from the model call that `init()` saw. */
  private addCall(step: Observation, { data }: Observation, shown: boolean) {
    if (step.data.costUsd === undefined && data.costUsd !== undefined) {
      step.data.costUsd = data.costUsd;
      step.data.metadata = { ...step.data.metadata, costKnown: true };
    }
    if (data.ttftMs !== undefined) step.data.ttftMs = data.ttftMs;
    if (data.tags) step.data.tags = data.tags;
    if (data.metadata?.finishReason) step.data.metadata = { ...step.data.metadata, finishReason: data.metadata.finishReason };
    if (shown && this.options.captureInput !== false) {
      step.data.input = data.input;
      step.release("input"); // init() sent the prompt before 0.9.0 as well
    }
  }

  /** Stop taking the model calls of this trace from `init()`. */
  private leave(traceId: string) {
    const recording = openAgentTraces.get(traceId);
    recording?.delete(this);
    if (!recording?.size) openAgentTraces.delete(traceId);
  }

  async shutdown() {
    for (const id of this.traces.keys()) this.leave(id);
    this.steps.clear();
    this.aliases.clear();
    this.live.clear();
    this.traces.clear();
  }

  async forceFlush() {}
}
