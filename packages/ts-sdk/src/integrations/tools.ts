import { lookLike } from "../look-like";
import { observation, type IntegrationOptions } from "./observation";

type AnyFunction = (...args: any[]) => any;

/**
 * Trace any set of tools. Works with plain functions and with tool objects that carry an `execute`
 * function (the Vercel AI SDK, OpenAI Agents and most agent frameworks use that shape):
 *
 *   const tools = traceTools({ searchDocs, sendEmail });
 *
 * The returned object has the same keys and behaves the same; each call is recorded as a tool step.
 */
export function traceTools<T extends Record<string, any>>(tools: T, options: IntegrationOptions = {}): T {
  const traced: Record<string, any> = {};
  for (const [name, tool] of Object.entries(tools)) {
    if (typeof tool === "function") traced[name] = wrapTool(name, tool as AnyFunction, options);
    else if (tool && typeof tool.execute === "function") traced[name] = wrapToolObject(name, tool, options);
    else traced[name] = tool;
  }
  return traced as T;
}

/** How a class that keeps state out of reach of a copy looks in its source, also after a compiler rewrote its `#private` fields. */
const PRIVATE_STATE = /#[\w$]|__private|classPrivate/;

/** A copy of the tool with a traced `execute`. Its other fields are read from and written to the tool itself, so both show the same state. */
function wrapToolObject(name: string, tool: any, options: IntegrationOptions): object {
  const { execute } = tool;
  const fields: PropertyDescriptorMap = {};
  const forward = (key: PropertyKey, enumerable: boolean | undefined) => {
    fields[key as string] = { get: () => tool[key], set: (value) => { tool[key] = value; }, enumerable, configurable: true };
  };
  for (const key of Reflect.ownKeys(tool)) forward(key, Object.getOwnPropertyDescriptor(tool, key)?.enumerable);
  for (let proto = Object.getPrototypeOf(tool); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    if (typeof proto.constructor !== "function" || !PRIVATE_STATE.test(Function.prototype.toString.call(proto.constructor))) continue;
    // Methods and getters that use a `#private` field only work on the tool itself.
    for (const key of Reflect.ownKeys(proto)) {
      if (key === "constructor" || Object.prototype.hasOwnProperty.call(fields, key)) continue;
      forward(key, false);
      const method = Object.getOwnPropertyDescriptor(proto, key)?.value;
      if (typeof method === "function") fields[key as string] = { value: lookLike(function (...args: unknown[]) { return method.apply(tool, args); }, method), writable: true, enumerable: false, configurable: true };
    }
  }
  const traced = wrapTool(name, execute.bind(tool), options, true);
  fields.execute = { value: lookLike(traced, execute), writable: true, enumerable: fields.execute?.enumerable ?? true, configurable: true };
  return Object.create(Object.getPrototypeOf(tool), fields);
}

/** An MCP tool reports failure by returning `{ isError: true, content: [...] }` rather than throwing. */
function mcpToolError(value: unknown): Error | undefined {
  try { return readToolError(value); } catch { return undefined; } // a result that cannot be read
}

function readToolError(value: unknown): Error | undefined {
  if (!value || typeof value !== "object" || (value as { isError?: unknown }).isError !== true) return undefined;
  const content = (value as { content?: unknown }).content;
  const text = Array.isArray(content)
    ? content.map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "")).filter(Boolean).join("\n")
    : "";
  return new Error(text || "Tool returned an error result");
}

function finishTool(obs: ReturnType<typeof observation>, value: unknown) {
  obs.finish(value, mcpToolError(value));
}

/**
 * Frameworks call `execute(input, context)`. The context (call id, abort signal, the whole conversation so far) is not
 * what the model asked the tool to do, and would be stored again with every call. Known by the keys the Vercel AI SDK,
 * Mastra and the OpenAI Agents SDK put in it, so arguments of the app's own tools stay.
 */
function isCallContext(value: unknown) {
  if (value === undefined) return true;
  if (typeof value !== "object" || value === null) return false;
  return ["toolCallId", "toolCall", "runtimeContext", "requestContext"].some((key) => key in value) || ("context" in value && "usage" in value);
}

function wrapTool(name: string, fn: AnyFunction, options: IntegrationOptions, framework = false): AnyFunction {
  return lookLike(function (this: unknown, ...args: any[]) {
    const inputs = framework ? args.filter((arg, place) => place === 0 || !isCallContext(arg)) : args;
    const obs = observation("tool", name, inputs.length > 1 ? inputs : inputs[0], options);
    obs.data.spanType = "tool_call";
    obs.data.toolName = name;
    obs.data.modelId = undefined;
    let outcome: unknown;
    try {
      outcome = fn.apply(this, args);
    } catch (error) {
      obs.finish(undefined, error);
      throw error;
    }
    let then: unknown;
    try { then = (outcome as Promise<unknown> | undefined)?.then; } catch { /* a result that cannot be read */ }
    if (typeof then !== "function") {
      finishTool(obs, outcome);
      return outcome;
    }
    const before = watched.get(outcome as object);
    if (before) {
      before.push(obs);
      return outcome;
    }
    const calls = [obs];
    const watchedThen = (onValue?: ((value: unknown) => unknown) | null, onError?: ((error: unknown) => unknown) | null) => then.call(outcome,
      (value: unknown) => { for (const call of calls.splice(0)) finishTool(call, value); return typeof onValue === "function" ? onValue(value) : value; },
      (error: unknown) => { for (const call of calls.splice(0)) call.finish(undefined, error); if (typeof onError === "function") return onError(error); throw error; },
    );
    if (Object.getPrototypeOf(outcome) === Promise.prototype) {
      const recorded = watchedThen() as Promise<unknown>;
      if (Object.keys(outcome as object).length === 0) return recorded;
      // `await` does not call a `then` that is set on such a promise, and the caller may need what the tool added to it.
      recorded.catch(() => {});
      return outcome;
    }
    // A query builder, a child process or a lazy query has more to it than its result, and some only run when they are awaited.
    try {
      Object.defineProperty(outcome, "then", { value: watchedThen, writable: true, enumerable: false, configurable: true });
      watched.set(outcome as object, calls);
    } catch { finishTool(obs, undefined); }
    return outcome;
  }, fn);
}

/** The recorded calls that wait for a result object, which a tool may give out more than once. */
const watched = new WeakMap<object, Array<ReturnType<typeof observation>>>();
