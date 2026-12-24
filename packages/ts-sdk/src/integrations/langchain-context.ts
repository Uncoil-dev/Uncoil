import type { UncoilClient } from "../index";
/** A LangChain or LangGraph step that has started and not ended. `asked` is the last message of a model step. */
export type ChainStep = { runId: string; spanId: string; traceName?: string; client?: UncoilClient; asked?: string };

/** The open steps by LangChain's own run id, kept by UncoilLangGraphHandler. */
export const openChainSteps = new Map<string, ChainStep>();

/**
 * The LangChain run id of the node, tool or runnable that this code runs in, if a handler of ours records it. LangChain
 * keeps the config of the running step in an AsyncLocalStorage that all its copies share under this symbol.
 */
export function currentChainId(): string | undefined {
  if (!openChainSteps.size) return undefined;
  try {
    const storage = (globalThis as any)[Symbol.for("ls:tracing_async_local_storage")];
    const id = storage?.getStore?.()?.extra?.[Symbol.for("lc:child_config")]?.callbacks?.getParentRunId?.();
    return typeof id === "string" && openChainSteps.has(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** The text of the last message, in LangChain's form or in the form a provider takes. */
export function lastText(messages: unknown): string {
  const text = (value: any): string =>
    typeof value === "string" ? value
      : Array.isArray(value) ? value.map((part) => text(part?.text ?? part?.content)).join("")
        : "";
  const last: any = Array.isArray(messages) ? messages[messages.length - 1] : messages;
  return text(last?.content ?? last?.output ?? last);
}

/**
 * True when a LangChain model that a handler of ours records makes the provider call that `patched` stands for. A call the
 * app makes itself in the same step is not one of these. LangChain does not say which step a streamed model or a model
 * outside a graph runs in, so there the last message tells whether it is one of the open model steps.
 */
export function calledByChainModel(patched: Function, params: any): boolean {
  if (!openChainSteps.size || !Error.captureStackTrace) return false;
  const here: { stack?: string } = {};
  const { stackTraceLimit } = Error;
  Error.stackTraceLimit = 10;
  Error.captureStackTrace(here, patched);
  Error.stackTraceLimit = stackTraceLimit;
  const caller = String(here.stack).split("\n").slice(1).find((line) => !/node_modules[\\/](openai|@anthropic-ai[\\/]sdk)[\\/]/.test(line));
  if (!caller || !/node_modules[\\/]@langchain[\\/]/.test(caller)) return false;
  if (currentChainId()) return true;
  const asked = lastText(params?.messages ?? params?.input);
  return asked !== "" && [...openChainSteps.values()].some((step) => step.asked === asked);
}
