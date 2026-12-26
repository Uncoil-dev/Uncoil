import { currentTraceContext } from "../index";
import { GuardStopError } from "../guard";
import { lastText, openChainSteps } from "./langchain-context";
import {
  observation,
  type Observation,
  type IntegrationOptions,
} from "./observation";
/** Structural LangChain/LangGraph callback handler; no mandatory framework dependency for SDK users. */
export class UncoilLangGraphHandler {
  name = "uncoil";
  lc_serializable = false;
  /** LangChain swallows handler errors unless this is set; inside a guarded run a stop must reach the caller. */
  get raiseError() { return currentTraceContext()?.guard !== undefined; }
  awaitHandlers = true;
  private runs = new Map<string, Observation>();
  constructor(private options: IntegrationOptions = {}) {
    // raiseError makes LangChain rethrow every handler error, so only guard stops may escape; any other error is logged and dropped.
    for (const key of Object.getOwnPropertyNames(UncoilLangGraphHandler.prototype)) {
      const self = this as unknown as Record<string, (...args: unknown[]) => unknown>;
      const original = self[key];
      if (!key.startsWith("handle") || typeof original !== "function") continue;
      self[key] = (...args: unknown[]) => {
        try {
          return original.apply(this, args);
        } catch (error) {
          if (error instanceof GuardStopError) throw error;
          console.warn(`[uncoil] ${key} failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      };
    }
  }
  private start(
    type: string,
    name: string,
    input: unknown,
    id: string,
    parent?: string,
    model = "",
  ) {
    if (this.runs.has(id)) return;
    const ancestor = parent ? this.runs.get(parent) : undefined;
    const context = currentTraceContext();
    const outer = !ancestor && context?.runId && context.runId !== "unknown" ? context : undefined;
    const step = observation("langgraph", model, input, this.options, {
      runId: ancestor?.runId ?? outer?.runId ?? id,
      parentSpanId: ancestor?.id ?? outer?.spanId,
      spanId: id,
      root: !ancestor && !outer,
      type,
      name,
    });
    this.runs.set(id, step);
    openChainSteps.set(id, { runId: step.runId, spanId: step.id, traceName: step.data.traceName, client: this.options.client ?? context?.client, ...(type === "llm_call" ? { asked: lastText(input) } : {}) });
  }
  private end(id: string, output?: unknown, error?: unknown) {
    const run = this.runs.get(id);
    if (!run) return;
    run.finish(output, error);
    this.runs.delete(id);
    openChainSteps.delete(id);
  }
  handleChainStart(
    chain: any,
    input: unknown,
    id: string,
    parent?: string,
    _tags?: string[],
    _metadata?: any,
    _type?: string,
    name?: string,
  ) {
    this.start(
      "agent",
      name ?? chain?.name ?? chain?.id?.at(-1) ?? "graph",
      input,
      id,
      parent,
    );
  }
  handleChainEnd(output: unknown, id: string) {
    this.end(id, output);
  }
  handleChainError(error: unknown, id: string) {
    this.end(id, undefined, error);
  }
  handleToolStart(
    tool: any,
    input: unknown,
    id: string,
    parent?: string,
    _tags?: string[],
    _metadata?: any,
    name?: string,
  ) {
    this.start(
      "tool_call",
      name ?? tool?.name ?? tool?.id?.at(-1) ?? "tool",
      input,
      id,
      parent,
    );
  }
  handleToolEnd(output: any, id: string) {
    // A tool called by a model returns a ToolMessage; its content is the result, unless it also carries an error or an artifact.
    const onlyContent = output?.lc_serializable && output.tool_call_id && output.status !== "error" && output.artifact === undefined;
    this.end(id, onlyContent ? output.content : output);
  }
  handleToolError(error: unknown, id: string) {
    this.end(id, undefined, error);
  }
  handleRetrieverStart(
    retriever: any,
    query: string,
    id: string,
    parent?: string,
    _tags?: string[],
    _metadata?: any,
    name?: string,
  ) {
    this.start(
      "retrieval",
      name ?? retriever?.name ?? retriever?.id?.at(-1) ?? "retriever",
      query,
      id,
      parent,
    );
  }
  handleRetrieverEnd(documents: unknown, id: string) {
    this.end(id, documents);
  }
  handleRetrieverError(error: unknown, id: string) {
    this.end(id, undefined, error);
  }
  handleLLMStart(
    llm: any,
    input: unknown,
    id: string,
    parent?: string,
    extra?: any,
  ) {
    this.start(
      "llm_call",
      extra?.invocation_params?.model ?? llm?.name ?? "model",
      input,
      id,
      parent,
      extra?.invocation_params?.model ?? "",
    );
  }
  handleChatModelStart(
    llm: any,
    messages: unknown,
    id: string,
    parent?: string,
    extra?: any,
  ) {
    // LangChain passes a list of conversations, and a normal call has one.
    this.handleLLMStart(llm, Array.isArray(messages) && messages.length === 1 ? messages[0] : messages, id, parent, extra);
  }
  handleLLMNewToken(_token: string, _idx: unknown, id: string) {
    this.runs.get(id)?.token();
  }
  handleLLMEnd(output: any, id: string) {
    const run = this.runs.get(id);
    const generation = output?.generations?.[0]?.[0];
    // Streaming providers can report an empty tokenUsage object; use the first source that has counts.
    const hasCounts = (u?: Record<string, unknown>) =>
      u && (u.input_tokens ?? u.promptTokens) !== undefined;
    // usage_metadata comes first: tokenUsage has no cached token counts.
    const usage = [
      generation?.message?.usage_metadata,
      output?.llmOutput?.tokenUsage,
    ].find(hasCounts);
    if (usage)
      // Keep the whole usage object (total_tokens, input_token_details.cache_read, ...) in metadata.
      run?.usage({
        ...output?.llmOutput?.tokenUsage,
        ...usage,
        input_tokens: usage.input_tokens ?? usage.promptTokens,
        output_tokens: usage.output_tokens ?? usage.completionTokens,
      });
    const details = generation?.message?.response_metadata;
    const finishReason = details?.finish_reason ?? details?.stop_reason ?? generation?.generationInfo?.finish_reason;
    if (run && typeof finishReason === "string") {
      run.data.metadata = { ...run.data.metadata, finishReason };
      if (/^(length|max_tokens|max_output_tokens)$/.test(finishReason)) run.data.tags = [...(run.data.tags ?? []), "truncated"];
    }
    // The shape of an OpenAI reply, which the trace viewer shows as chat. The usage is recorded above.
    const replies = output?.generations?.[0]?.filter((reply: any) => reply?.message?.content !== undefined);
    this.end(id, replies?.length ? replies.map(({ message }: any) => ({ message })) : output);
  }
  handleLLMError(error: unknown, id: string) {
    this.end(id, undefined, error);
  }
}
