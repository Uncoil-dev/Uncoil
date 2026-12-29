import { currentTraceContext } from "../index";
import { GuardStopError } from "../guard";
import { observation, type Observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>;
/** One model turn. The SDK sends a message per content block, all with the same id. `lastAt` is when the latest one came in. */
type Turn = { step: Observation; lastAt: number; closed?: boolean; text: string; error?: Error; usage: Value; costUsd: number; tokens: number };

/**
 * Tracing for the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`). Pass `hooks()` in the query options and
 * wrap the message stream with `watch()`:
 *
 *   const uncoil = new UncoilClaudeAgent();
 *   for await (const message of uncoil.watch(query({ prompt, options: { hooks: uncoil.hooks() } }), prompt)) { ... }
 *
 * One query is one Uncoil run. Tool calls become steps from the tool hooks, each assistant turn becomes a model
 * call, and the final result records the run's total cost once. The integration is structural, so the Agent SDK
 * stays an optional dependency. Use one instance per query.
 *
 * Inside a guarded `traceAgent` run the hooks also enforce the Spend Guard: once a limit is reached, the next tool
 * call is denied or the next model turn is not started, and the Agent SDK ends the query. After a failed tool the
 * Agent SDK always starts one more model turn, so the query then ends at the tool call after it.
 */
export class UncoilClaudeAgent {
  readonly runId = globalThis.crypto.randomUUID();
  private rootId = globalThis.crypto.randomUUID();
  private root?: Observation;
  private tools = new Map<string, Observation>();
  private watching = false;
  /** The trace the query was made in: the Agent SDK may call the hooks outside it. */
  private context: ReturnType<typeof currentTraceContext>;
  private hooked = false;
  /** A limit was reached and the Agent SDK was told to stop. */
  private refused = false;
  /** A limit was reached, but there are no hooks to tell the Agent SDK. */
  private unheard = false;
  private turns = new Map<string, Turn>();
  private open?: Turn;
  /** The message being streamed, per subagent, when partial messages are on. */
  private streaming = new Map<string, string>();
  /** When Claude last had nothing left to wait for, so when its next turn began: a turn is reported only once it is written. */
  private idleSince = Date.now();
  /** Per tool call, when it ran and when the turn that asked for it began. A hook can come in before that turn's message. */
  private calls = new Map<string, { startedAt: number; turnBegan: number }>();
  constructor(private options: IntegrationOptions = {}) {}

  private get guard() { return this.context?.guard; }

  private ensureRoot(prompt?: unknown): Observation {
    if (!this.root) this.idleSince = Date.now();
    this.root ??= observation("claude-agent-sdk", "", prompt ?? "", this.options, {
      runId: this.runId, spanId: this.rootId, root: true, type: "agent", name: this.options.name ?? "claude-agent-sdk",
    });
    return this.root;
  }

  /** The `hooks` option for the Agent SDK's query options. */
  hooks() {
    this.context ??= currentTraceContext();
    this.hooked = true;
    const on = (event: string, fn: (input: Value, id?: string) => void) => [{ hooks: [async (input: Value, id?: string): Promise<Value> => {
      try {
        // Lets watch() take in the turn that made this call, so its cost counts before the check.
        if (this.guard) await new Promise((resolve) => setTimeout(resolve, 0));
        fn(input, id);
      } catch (error) {
        // Telemetry cannot change agent behavior; only a guard stop does.
        if (error instanceof GuardStopError) return this.refuse(event, input, error);
      }
      return {};
    }] }];
    return {
      UserPromptSubmit: on("UserPromptSubmit", () => this.checkNextTurn()),
      PreToolUse: on("PreToolUse", (input, id) => {
        this.ensureRoot();
        const key = id ?? input.tool_use_id;
        this.calls.set(key, { startedAt: Date.now(), turnBegan: this.idleSince });
        this.tools.set(key, observation("claude-agent-sdk", "", input.tool_input, this.options, {
          runId: this.runId, spanId: key, parentSpanId: this.rootId, type: "tool_call", name: input.tool_name, context: this.context,
        }));
      }),
      PostToolUse: on("PostToolUse", (input, id) => {
        this.take(id ?? input.tool_use_id)?.finish(input.tool_response);
        this.checkNextTurn();
      }),
      PostToolUseFailure: on("PostToolUseFailure", (input, id) => {
        const step = this.take(id ?? input.tool_use_id);
        // Many failures read the same whatever the cause ("Exit code 1", "File does not exist"), so only the same call
        // failing again counts as a repeat. An interrupt is the user stopping the tool, not the tool failing.
        if (input.is_interrupt) step?.finish(undefined, undefined, true);
        else step?.finish(undefined, new Error(input.error || "Tool failed"), false, { vagueError: true });
        // Nothing is checked here: the Agent SDK ignores `continue: false` after a failure. The next tool call is checked.
      }),
      Stop: on("Stop", () => { if (!this.watching) this.root?.finish(""); }),
    };
  }

  /** `continue: false` ends the query, but a tool about to run is only skipped when it is denied as well. */
  private refuse(event: string, input: Value, stop: GuardStopError): Value {
    // In a subagent this only ends the subagent: the main agent is stopped at its own next hook.
    if (!input.agent_id) {
      this.refused = true;
      this.guard?.noteObeyed();
    }
    const deny = { hookEventName: event, permissionDecision: "deny", permissionDecisionReason: stop.message };
    return { continue: false, stopReason: stop.message, ...(event === "PreToolUse" ? { hookSpecificOutput: deny } : {}) };
  }

  /** Turns repeat with an empty input, so each gets its own: only its tool calls can show a loop. */
  private checkNextTurn() {
    this.guard?.check({ name: "claude-agent-sdk", type: "llm", input: `turn ${this.turns.size + 1}` });
  }

  private take(key: string) {
    const step = this.tools.get(key);
    this.tools.delete(key);
    if (!this.tools.size) this.idleSince = Date.now();
    return step;
  }

  /** Yields every message unchanged, recording each assistant turn as a model call and the result as the run. */
  async *watch<T>(messages: AsyncIterable<T>, prompt?: unknown): AsyncGenerator<T, void, undefined> {
    this.watching = true;
    this.context ??= currentTraceContext();
    const root = this.ensureRoot(prompt);
    let failure: unknown;
    let failed = false;
    try {
      for await (const message of messages) {
        const m = message as Value;
        try {
          if (m?.type === "assistant") this.turn(m);
          // Claude starts on a prompt: its process is up, and the wait for the user's next message is over.
          else if (m?.type === "system" && m.subtype === "init" && !this.open && !this.tools.size) this.idleSince = Date.now();
          else if (m?.type === "stream_event") this.partial(m);
          else if (m?.type === "result") this.result(m);
        } catch { /* Telemetry cannot change agent behavior. */ }
        // Without hooks() nothing can stop the query. The limit is still noted, and the next turn prints a warning.
        if (!this.hooked && m?.type === "user" && !m.parent_tool_use_id) {
          try { this.checkNextTurn(); } catch { this.unheard = true; }
        }
        yield message;
      }
    } catch (error) {
      failed = true;
      failure = error;
      throw error;
    } finally {
      this.closeTurn();
      for (const step of this.tools.values()) step.finish(undefined, undefined, true);
      this.tools.clear();
      if (!root.data.latencyMs) failed ? root.finish(undefined, failure) : root.finish(undefined, undefined, true);
    }
  }

  private turn(m: Value) {
    const message: Value = m.message ?? {};
    const model = message.model ?? "";
    const id: string = message.id ?? globalThis.crypto.randomUUID();
    let turn = this.turns.get(id);
    const isNew = !turn;
    const calls = (message.content ?? []).flatMap((block: Value) => (block?.type === "tool_use" && this.calls.get(block.id)) || []);
    if (!turn) {
      const step = observation("claude-agent-sdk", model, "", this.options, {
        runId: this.runId, spanId: id, parentSpanId: this.rootId, type: "llm_call", name: model, context: this.context, ownGuard: true,
        // A subagent's turns count toward the limits, but only the main agent's turns are recorded as steps.
        unsent: Boolean(m.parent_tool_use_id),
        startedAt: Math.min(...calls.map((call: { turnBegan: number }) => call.turnBegan), Math.max(this.idleSince, this.open?.lastAt ?? 0)),
      });
      if (!m.parent_tool_use_id) step.data.metadata = { ...step.data.metadata, costInRunTotal: true };
      turn = { step, lastAt: 0, text: "", usage: {}, costUsd: 0, tokens: 0 };
      this.turns.set(id, turn);
      if (!m.parent_tool_use_id) {
        this.closeTurn();
        this.open = turn;
        if (this.unheard) this.guard?.noteOutran("llm", "Pass hooks: uncoil.hooks() in the options of query(), so the Claude agent can be stopped.");
      }
    }
    // Already sent. The rest of its messages only repeat the same usage.
    if (turn.closed) return;
    turn.lastAt = Math.min(Date.now(), ...calls.map((call: { startedAt: number }) => call.startedAt));
    turn.text += (message.content ?? []).filter((block: Value) => block?.type === "text").map((block: Value) => block.text).join("");
    if (m.error) turn.error = new Error(String(m.error));
    this.addUsage(turn, message.usage, model, message.stop_reason, isNew);
    // Sent now, so a run killed inside a slow tool still shows the call that asked for it. Text comes before tool calls,
    // but partial messages bring the final token counts later: then the turn is sent at its message_stop.
    const callsTool = (message.content ?? []).some((block: Value) => block?.type === "tool_use");
    if (callsTool && turn === this.open && this.streaming.get("") !== id) this.closeTurn();
  }

  /** With partial messages on, the final token counts arrive after the message itself. */
  private partial(m: Value) {
    const agent = m.parent_tool_use_id ?? "";
    if (m.event?.type === "message_start") this.streaming.set(agent, m.event.message?.id);
    const turn = this.turns.get(this.streaming.get(agent) ?? "");
    if (!turn || turn.closed) return;
    if (m.event?.type === "message_delta") this.addUsage(turn, m.event.usage, turn.step.data.modelId ?? "", m.event.delta?.stop_reason);
    if (m.event?.type === "message_stop" && turn === this.open) this.closeTurn();
  }

  private addUsage(turn: Turn, usage: Value | undefined, model: string, stopReason?: string, isNew = false) {
    const { step } = turn;
    if (usage) {
      turn.usage = { ...turn.usage, ...Object.fromEntries(Object.entries(usage).filter(([, value]) => value !== null)) };
      step.usage(turn.usage, model);
    }
    if (stopReason) step.data.metadata = { ...step.data.metadata, finishReason: stopReason };
    const costUsd = step.data.costUsd ?? 0;
    const tokens = (step.data.inputTokens ?? 0) + (step.data.outputTokens ?? 0);
    if (isNew) this.guard?.record({ name: "claude-agent-sdk", type: "llm", input: `turn ${this.turns.size}` }, { costUsd: step.data.costUsd, inputTokens: tokens, error: turn.error });
    else this.guard?.addSpend(costUsd - turn.costUsd, tokens - turn.tokens, costUsd);
    turn.costUsd = costUsd;
    turn.tokens = tokens;
  }

  /** Sends the open turn. Its latency ends at its last message, so it leaves out the tools that ran after it. */
  private closeTurn() {
    if (!this.open) return;
    this.open.closed = true;
    this.idleSince = Math.max(this.idleSince, this.open.lastAt);
    // A server that does not know costInRunTotal would add the turn's cost to the run's total. A known zero stops that.
    // A server that knows the mark uses turnCostUsd, or prices the turn, and takes it off the total.
    const { data } = this.open.step;
    data.metadata = { ...data.metadata, costKnown: true, ...(data.costUsd === undefined ? {} : { turnCostUsd: data.costUsd }) };
    data.costUsd = 0;
    // An app that reads its messages late can get a turn's text after the turn's tools have run.
    this.open.step.finish(this.open.text, this.open.error, false, { endedAt: Math.max(this.open.lastAt, this.open.step.started) });
    this.open = undefined;
  }

  /** Why the query failed. A failed API call comes with the subtype "success" and its reason in the result text. */
  private reason(m: Value): string {
    if (m.errors?.length) return m.errors.join("; ");
    if (m.subtype !== "success") return m.subtype;
    return (this.root?.allText && this.options.captureOutput !== false && m.result) || "Claude API error";
  }

  private result(m: Value) {
    this.closeTurn();
    const root = this.ensureRoot();
    // The total includes the turns already sent, so ingest stores only the rest of it on this step.
    if (typeof m.total_cost_usd === "number") {
      root.data.costUsd = m.total_cost_usd;
      root.data.metadata = { ...root.data.metadata, costKnown: true, costIncludesSteps: true, reportedCostUsd: m.total_cost_usd };
    }
    root.data.metadata = { ...root.data.metadata, numTurns: m.num_turns, sessionId: m.session_id, subtype: m.subtype };
    const guard = this.guard;
    // A limit that passed while the last turn was finishing (the time limit) refused nothing, so the answer stands.
    if (guard?.stopped && !this.refused && !m.is_error) guard.noteOutran("llm", null);
    if (guard?.stopped && this.refused) root.finish(undefined, new GuardStopError(guard.stopped));
    else if (m.is_error) root.finish(undefined, new Error(this.reason(m)));
    else root.finish(m.result ?? "");
  }
}
