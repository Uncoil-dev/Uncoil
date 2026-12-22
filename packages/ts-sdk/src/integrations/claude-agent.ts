import { observation, type Observation, type IntegrationOptions } from "./observation";

type Value = Record<string, any>;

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
 */
export class UncoilClaudeAgent {
  readonly runId = globalThis.crypto.randomUUID();
  private rootId = globalThis.crypto.randomUUID();
  private root?: Observation;
  private tools = new Map<string, Observation>();
  private latest?: Observation;
  private latestSent = false;
  private watching = false;
  constructor(private options: IntegrationOptions = {}) {}

  private ensureRoot(prompt?: unknown): Observation {
    this.root ??= observation("claude-agent-sdk", "", prompt ?? "", this.options, {
      runId: this.runId, spanId: this.rootId, root: true, type: "agent", name: this.options.name ?? "claude-agent-sdk",
    });
    return this.root;
  }

  /** The `hooks` option for the Agent SDK's query options. */
  hooks() {
    const on = (fn: (input: Value, id?: string) => void) => [{ hooks: [async (input: Value, id?: string) => { try { fn(input, id); } catch { /* Telemetry cannot change agent behavior. */ } return {}; }] }];
    return {
      PreToolUse: on((input, id) => {
        this.ensureRoot();
        const key = id ?? input.tool_use_id;
        this.tools.set(key, observation("claude-agent-sdk", "", input.tool_input, this.options, {
          runId: this.runId, spanId: key, parentSpanId: this.rootId, type: "tool_call", name: input.tool_name,
        }));
      }),
      PostToolUse: on((input, id) => this.take(id ?? input.tool_use_id)?.finish(input.tool_response)),
      PostToolUseFailure: on((input, id) => {
        const step = this.take(id ?? input.tool_use_id);
        // An interrupt is the user stopping the tool, not the tool failing.
        if (input.is_interrupt) step?.finish(undefined, undefined, true);
        else step?.finish(undefined, new Error(input.error || "Tool failed"));
      }),
      Stop: on(() => { if (!this.watching) this.root?.finish(""); }),
    };
  }

  private take(key: string) {
    const step = this.tools.get(key);
    this.tools.delete(key);
    return step;
  }

  /** Yields every message unchanged, recording each assistant turn as a model call and the result as the run. */
  async *watch<T>(messages: AsyncIterable<T>, prompt?: unknown): AsyncGenerator<T, void, undefined> {
    this.watching = true;
    const root = this.ensureRoot(prompt);
    let failure: unknown;
    let failed = false;
    try {
      for await (const message of messages) {
        try {
          const m = message as Value;
          if (m?.type === "assistant" && !m.parent_tool_use_id) this.turn(m);
          else if (m?.type === "result") this.result(m);
        } catch { /* Telemetry cannot change agent behavior. */ }
        yield message;
      }
    } catch (error) {
      failed = true;
      failure = error;
      throw error;
    } finally {
      for (const step of this.tools.values()) step.finish(undefined, undefined, true);
      this.tools.clear();
      this.sendTurn();
      if (!root.data.latencyMs) failed ? root.finish(undefined, failure) : root.finish(undefined, undefined, true);
    }
  }

  /** Records one model call. Its price counts right away, and ingest takes it off the total the run reports at the end. */
  private turn(m: Value) {
    const message: Value = m.message ?? {};
    const model = message.model ?? "";
    const text = (message.content ?? []).filter((block: Value) => block?.type === "text").map((block: Value) => block.text).join("");
    const callsTool = (message.content ?? []).some((block: Value) => block?.type === "tool_use");
    const earlier = this.latest;
    if (earlier && earlier.id === message.id) {
      // The Agent SDK sends one message per content block, all with the id and usage of the same model call.
      if (this.latestSent) return;
      if (this.options.captureOutput !== false) earlier.data.output = `${earlier.data.output}${text}`;
      if (message.stop_reason) earlier.data.metadata = { ...earlier.data.metadata, finishReason: message.stop_reason };
      if (callsTool) this.sendTurn();
      return;
    }
    this.sendTurn();
    const step = observation("claude-agent-sdk", model, "", this.options, {
      runId: this.runId, spanId: message.id ?? globalThis.crypto.randomUUID(), parentSpanId: this.rootId, type: "llm_call", name: model, hold: true,
    });
    step.data.metadata = { ...step.data.metadata, costInRunTotal: true };
    this.latest = step;
    this.latestSent = false;
    if (message.usage) step.usage(message.usage, model);
    if (message.stop_reason) step.data.metadata = { ...step.data.metadata, finishReason: message.stop_reason };
    step.finish(text, m.error ? new Error(String(m.error)) : undefined);
    if (callsTool) this.sendTurn();
  }

  /** Sends the latest model call once it is complete: when it calls a tool (its text comes first), the next call starts or the run ends. */
  private sendTurn() {
    if (!this.latestSent) this.latest?.send();
    this.latestSent = true;
  }

  private result(m: Value) {
    const root = this.ensureRoot();
    this.sendTurn();
    if (typeof m.total_cost_usd === "number") {
      root.data.costUsd = m.total_cost_usd;
      // The total includes the model calls already sent, so ingest stores only the rest of it on this step.
      root.data.metadata = { ...root.data.metadata, costKnown: true, costIncludesSteps: true, reportedCostUsd: m.total_cost_usd };
    }
    root.data.metadata = { ...root.data.metadata, numTurns: m.num_turns, sessionId: m.session_id, subtype: m.subtype };
    if (m.is_error) root.finish(undefined, new Error(m.errors?.length ? m.errors.join("; ") : m.subtype));
    else root.finish(m.result ?? "");
  }
}
