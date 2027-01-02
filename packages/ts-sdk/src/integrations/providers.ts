import {
  observation,
  type Observation,
  type IntegrationOptions,
} from "./observation";
export type { IntegrationOptions } from "./observation";
import { addText } from "../cut";
import { currentTraceContext } from "../index";
type Value = Record<string, any>; // Provider objects vary across official SDK versions; wrappers retain the caller's generic type.
const wrapped = new WeakSet<object>();
const toolBlockSlots = new WeakMap<object, Map<number, number>>();
// Anthropic tool_use blocks arrive whole in a reply and in pieces (start, then input_json_delta) in a stream.
function captureAnthropicTools(obs: Observation, value: Value, result: Value) {
  const add = (call: Value) => {
    const calls: Value[] = [...(obs.data.metadata?.toolCalls ?? [])];
    calls.push(call);
    obs.data.metadata = { ...obs.data.metadata, toolCalls: calls };
    return calls.length - 1;
  };
  if (Array.isArray(result.content))
    for (const block of result.content)
      if (block?.type === "tool_use")
        add({ id: block.id, name: block.name, arguments: addText("", JSON.stringify(block.input ?? {})) });
  if (value.type === "content_block_start" && value.content_block?.type === "tool_use") {
    obs.token();
    const slots = toolBlockSlots.get(obs) ?? new Map<number, number>();
    toolBlockSlots.set(obs, slots);
    slots.set(value.index, add({ id: value.content_block.id, name: value.content_block.name, arguments: "" }));
  }
  if (value.type === "content_block_delta" && value.delta?.type === "input_json_delta") {
    const slot = toolBlockSlots.get(obs)?.get(value.index);
    if (slot === undefined) return;
    const calls: Value[] = [...(obs.data.metadata?.toolCalls ?? [])];
    calls[slot] = { ...calls[slot], arguments: addText(calls[slot].arguments, value.delta.partial_json ?? "") };
    obs.data.metadata = { ...obs.data.metadata, toolCalls: calls };
  }
}
/**
 * Record a reply or an event of a stream. One that cannot be read is left out, because the app still has to get it.
 * `partial` is the text streamed so far, kept as the output when the stream reports a failure.
 */
function capture(obs: Observation, value: Value, partial = "") {
  try {
    return read(obs, value, partial);
  } catch {
    return "";
  }
}
function read(obs: Observation, value: Value, partial: string) {
  const result = value.response ?? value.message ?? value;
  if (result.usage && value.type !== "message_delta")
    obs.usage(result.usage, result.model ?? obs.data.modelId);
  if (result.model) obs.data.modelId = result.model;
  const delta =
    value.choices?.[0]?.delta?.content ??
    value.delta?.text ??
    (value.type === "response.output_text.delta" ? value.delta : undefined);
  if (typeof delta === "string" && delta) obs.token();
  const toolDeltas = value.choices?.[0]?.delta?.tool_calls;
  if (Array.isArray(toolDeltas)) {
    obs.token();
    const calls: Value[] = [...(obs.data.metadata?.toolCalls ?? [])];
    for (const part of toolDeltas) {
      if (!part) continue;
      const index = part.index ?? 0;
      const call = (calls[index] ??= { name: "", arguments: "" });
      if (part.id) call.id = part.id;
      if (part.function?.name) call.name += part.function.name;
      if (part.function?.arguments)
        call.arguments = addText(call.arguments, part.function.arguments);
    }
    obs.data.metadata = { ...obs.data.metadata, toolCalls: calls };
  }
  captureAnthropicTools(obs, value, result);
  // The Responses API repeats the whole reply at the end of a stream. Without it a reply that only calls tools looks empty.
  // Versions before 0.9.0 did not send these arguments.
  if (value.type === "response.completed" && Array.isArray(result.output)) {
    const calls = result.output.filter((item: Value) => item?.type === "function_call");
    if (calls.length)
      obs.data.metadata = { ...obs.data.metadata, toolCalls: calls.map((item: Value) => ({ id: item.call_id, name: item.name, ...(obs.allText && { arguments: addText("", String(item.arguments ?? "")) }) })) };
  }
  if (value.type === "message_start")
    obs.usage(value.message?.usage, value.message?.model);
  if (value.type === "message_delta" && value.usage)
    obs.usage({ ...(obs.data.metadata?.usage ?? {}), ...Object.fromEntries(Object.entries(value.usage).filter(([,value])=>value != null)) }, obs.data.modelId);
  const finishReason =
    value.choices?.[0]?.finish_reason ??
    value.delta?.stop_reason ??
    result.stop_reason ??
    (value.type === "response.completed" ? "completed" : undefined);
  if (finishReason) {
    obs.data.metadata = { ...obs.data.metadata, finishReason };
    // A reply that hit the token limit is cut off; the tag makes those easy to filter for.
    if (
      (finishReason === "length" || finishReason === "max_tokens") &&
      !obs.data.tags?.includes("truncated")
    )
      obs.data.tags = [...(obs.data.tags ?? []), "truncated"];
  }
  if (value.type === "response.failed" || value.type === "error") {
    const e = new Error(
      value.error?.message ??
        value.response?.error?.message ??
        "Provider stream failed",
    );
    e.name = value.error?.type ?? "ProviderError";
    obs.finish(partial, e);
  }
  return delta ?? "";
}
/** Settings of one observed call. */
type CallSettings = {
  /** Keep the usage that only Uncoil asked for, to count tokens, away from the app. An app that reads `choices[0]` of every chunk would crash on it. */
  hideUsage?: boolean;
  /** Aborted when the caller stopped the request, so its rejection counts as cancelled and not as a failure. */
  signal?: AbortSignal;
  /** The call was seen by `init()` and not by a wrapped client. */
  viaInit?: boolean;
  streamed?: boolean;
};
function observeStream<T extends object>(
  stream: T,
  obs: Observation,
  provider: string,
  settings: CallSettings = {},
): T {
  let text = "";
  const collect = (event: Value) => {
    const delta = capture(obs, event, text);
    if (typeof delta === "string") text = addText(text, delta);
  };
  // SDK event-emitter helpers consume their own stream. Observe events without iterating it twice.
  if (typeof (stream as Value).on === "function") {
    const emitter = stream as Value;
    emitter.on(provider === "anthropic" ? "streamEvent" : "chunk", collect);
    if (provider === "openai") emitter.on("event", collect);
    emitter.on("end", () => obs.finish(text));
    emitter.on("error", (error: unknown) => obs.finish(text, error));
    emitter.on("abort", () => obs.finish(text, undefined, true));
    return stream;
  }
  // Not a generator: `return()` on one waits for the read in progress, and does nothing before the first read.
  const follow = (source: AsyncIterator<Value>): AsyncIterableIterator<Value> => ({
    async throw(error) {
      obs.finish(text, error);
      if (source.throw) return source.throw(error);
      await source.return?.();
      throw error;
    },
    async next() {
      try {
        for (;;) {
          const read = await source.next();
          if (read.done) {
            // The OpenAI SDK ends iteration quietly when the request is aborted.
            obs.finish(text, undefined, Boolean((stream as Value).controller?.signal?.aborted));
            return read;
          }
          collect(read.value);
          if (!settings.hideUsage || !onlyAskedByUs(read.value)) return read;
        }
      } catch (error) {
        if (settings.signal?.aborted) obs.finish(text, undefined, true);
        else obs.finish(text, error);
        throw error;
      }
    },
    async return(value) {
      obs.finish(text, undefined, true);
      return source.return ? source.return(value) : { value, done: true };
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  });
  const start = () => (stream as AsyncIterable<Value>)[Symbol.asyncIterator]();
  // The stream of both provider SDKs is read through one of these, also by `tee()` and `toReadableStream()`. Which one depends
  // on the version, and one can call the other, so the first that is used follows the stream.
  const { iterator } = stream as Value;
  if (typeof iterator === "function" && Object.isExtensible(stream)) {
    const iterate = (stream as AsyncIterable<Value>)[Symbol.asyncIterator];
    let followed = false;
    const once = (read: () => AsyncIterator<Value>) => () => {
      if (followed) return read.call(stream);
      followed = true;
      return follow(read.call(stream));
    };
    (stream as Value).iterator = once(iterator);
    Object.defineProperty(stream, Symbol.asyncIterator, { value: once(iterate), configurable: true, writable: true });
    // Versions before 0.9.0 did not record a stream that is read in one of these ways.
    for (const key of ["tee", "toReadableStream"]) {
      const read = (stream as Value)[key];
      if (typeof read !== "function") continue;
      const value = (...args: unknown[]) => {
        obs.hold();
        return read.apply(stream, args);
      };
      Object.defineProperty(stream, key, { value, configurable: true, writable: true });
    }
    return stream;
  }
  return new Proxy(stream, {
    get(target, key) {
      if (key === Symbol.asyncIterator) return () => follow(start());
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
/**
 * True for a chunk that is only there because Uncoil asked OpenAI for the token counts: it has the counts and no choices.
 * With that option every other chunk says `usage: null`, which is taken out, so the app gets what it would get without Uncoil.
 */
function onlyAskedByUs(event: Value): boolean {
  if (event?.usage === null) delete event.usage;
  return Boolean(event?.usage) && Array.isArray(event.choices) && event.choices.length === 0;
}
/**
 * The raw reply of a streamed chat call, without what is only there because Uncoil asked for the token counts. The body is not
 * touched before the app reads it, because the same call can also give the app its parsed stream.
 */
function withoutAskedUsage(response: Response): Response {
  const original = response?.body as Value | null | undefined;
  if (!original) return response;
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = "";
  const cleanMessage = (message: string) => {
    const data = /^data:(.*)$/m.exec(message)?.[1];
    if (!data?.includes('"usage"')) return message;
    try {
      const event: Value = JSON.parse(data);
      const hadNull = event.usage === null;
      if (onlyAskedByUs(event)) return "";
      return hadNull ? message.replace(data, () => ` ${JSON.stringify(event)}`) : message;
    } catch {
      return message;
    }
  };
  /** The complete messages so far, cleaned. Without a chunk, whatever is left. */
  const clean = (chunk?: Uint8Array): Uint8Array | undefined => {
    pending += chunk ? decoder.decode(chunk, { stream: true }) : decoder.decode();
    // Messages end with an empty line. A last part without one may still be growing.
    const parts = pending.split(/(?<=\r?\n\r?\n|\r\r)/);
    pending = chunk && !/(\r?\n\r?\n|\r\r)$/.test(pending) ? parts.pop()! : "";
    const out = parts.map(cleanMessage).join("");
    return out ? encoder.encode(out) : undefined;
  };
  if (typeof original.getReader !== "function") {
    // A custom fetch can answer with a Node stream. The app gets another one of the same kind.
    const from = (original.constructor as Value | undefined)?.from;
    if (typeof from !== "function") return response;
    const body = from.call(original.constructor, (async function* () {
      for await (const chunk of original as AsyncIterable<Uint8Array>) {
        const out = clean(chunk);
        if (out) yield out;
      }
      const rest = clean();
      if (rest) yield rest;
    })(), { objectMode: false });
    return withProperty(response, "body", body);
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const source = () => (reader ??= (original as ReadableStream<Uint8Array>).getReader());
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await source().read();
        const out = clean(done ? undefined : value);
        if (out) controller.enqueue(out);
        if (done) return controller.close();
        if (out) return;
      }
    },
    cancel: (reason) => source().cancel(reason),
  }, { highWaterMark: 0 });
  const cleaned = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  // It counted the bytes that are now left out.
  cleaned.headers.delete("content-length");
  Object.defineProperty(cleaned, "url", { value: response.url, configurable: true });
  return cleaned;
}
/**
 * Anthropic's message threads, and its tool runner on top of them, read a streamed reply from the raw response and not from
 * the stream the request returns. This follows the events in the body while they pass, at the reader's own pace.
 */
function observeBody(response: Response, obs: Observation) {
  const original: Value = response.body!;
  const decoder = new TextDecoder();
  let pending = "";
  let text = "";
  const follow = (chunk: Uint8Array) => {
    try {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split(/\r\n|\r|\n/);
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const event: Value = JSON.parse(line.slice(5));
        text = addText(text, capture(obs, event, text));
        // Readers may let go of the body here, which is not a cancelled call.
        if (event.type === "message_stop") obs.finish(text);
      }
    } catch { /* An event this code cannot read must not break the reader. */ }
  };
  const ended = () => obs.finish(text, new Error("The stream ended before the reply was complete"));
  const cancelled = () => obs.finish(text, undefined, true);
  const broke = (error: unknown) => ((error as Value)?.name === "AbortError" ? cancelled() : obs.finish(text, error));
  // A custom fetch can answer with a Node stream, which is read by iterating it.
  if (typeof original.getReader !== "function") {
    const iterate = Symbol.asyncIterator as unknown as string;
    const read = original[iterate].bind(original);
    Object.defineProperty(original, Symbol.asyncIterator, {
      configurable: true,
      value: async function* () {
        try {
          for await (const chunk of { [Symbol.asyncIterator]: read }) {
            follow(chunk);
            yield chunk;
          }
          ended();
        } catch (error) {
          broke(error);
          throw error;
        } finally {
          cancelled();
        }
      },
    });
    return;
  }
  const reader = original.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let read;
      try {
        read = await reader.read();
      } catch (error) {
        broke(error);
        return controller.error(error);
      }
      if (read.done) {
        ended();
        return controller.close();
      }
      follow(read.value);
      controller.enqueue(read.value);
    },
    cancel(reason) {
      cancelled();
      return reader.cancel(reason);
    },
  }, { highWaterMark: 0 });
  Object.defineProperty(response, "body", { value: body, configurable: true });
}
/** Preserve APIPromise helpers and stream/controller identity. Do not eagerly parse raw HTTP responses. */
function observeResult(result: any, obs: Observation, provider: string, settings: CallSettings = {}): any {
  const consume = (value: any) => {
    if (value && typeof value[Symbol.asyncIterator] === "function")
      return observeStream(value, obs, provider, settings);
    capture(obs, value ?? {});
    obs.finish(value?.choices ?? value?.output ?? value?.content ?? value);
    return value;
  };
  if (result && typeof result.then === "function")
    return observePromise(result, obs, consume, settings);
  if (result && typeof result[Symbol.asyncIterator] === "function")
    return observeStream(result, obs, provider, settings);
  return consume(result);
}
function observePromise(promise: any, obs: Observation, consume: (value: any) => any, settings: CallSettings): any {
  let parsed: Promise<any> | undefined;
  let raw: Response | undefined;
  /** The raw reply for the app: the same object each time, as the provider's SDK does. */
  const rawReply = (response: Response) => (settings.hideUsage ? (raw ??= withoutAskedUsage(response)) : response);
  const fail = (error: unknown) => {
    // Both provider SDKs reject with this error when the app stopped the request.
    const stopped = settings.signal?.aborted || (error as Value)?.constructor?.name === "APIUserAbortError";
    if (stopped) obs.finish(undefined, undefined, true);
    else obs.finish(undefined, error);
  };
  // Datadog replaces helpers of this promise on every call, with functions that call the ones they found here. So ours call the
  // promise's own, read before that, and a replaced helper is the one the app gets.
  const { asResponse, withResponse, _thenUnwrap, _responseProps } = promise;
  const replaced = new Set<PropertyKey>();
  let withParsed = 0; // `withResponse()` runs, and it calls `asResponse()` itself
  return new Proxy(promise, {
      defineProperty(target, key, descriptor) {
        if (["asResponse", "withResponse", "_thenUnwrap", "_responseProps"].includes(key as string)) replaced.add(key);
        return Reflect.defineProperty(target, key, descriptor);
      },
      get(target, key) {
        if (replaced.has(key)) return target[key].bind(target);
        const parse = () =>
          (parsed ??= Promise.resolve(target)
            .then(consume)
            .catch((error) => {
              fail(error);
              throw error;
            }));
        // OpenAI's `.parse()` and `responses.stream()` read the reply through this method of its promise.
        if (key === "_thenUnwrap" && typeof _thenUnwrap === "function")
          return (transform: (value: any, ...rest: any[]) => any) => {
            // Versions before 0.9.0 lost sight of the call here when it was seen by `init()`.
            if (settings.viaInit) obs.hold();
            return observePromise(
              _thenUnwrap.call(target, (value: any, ...rest: any[]) => transform(consume(value), ...rest)),
              obs,
              (value) => value,
              settings,
            );
          };
        if (key === "then")
          return (ok: any, fail: any) => parse().then(ok, fail);
        if (key === "catch") return (fail: any) => parse().catch(fail);
        if (key === "finally") return (done: any) => parse().finally(done);
        if (key === "withResponse")
          return async (...args: any[]) => {
            withParsed++;
            try {
              const full = await withResponse.apply(target, args);
              return { ...full, response: rawReply(full.response), data: await parse() };
            } catch (error) {
              fail(error);
              throw error;
            } finally {
              withParsed--;
            }
          };
        if (key === "asResponse")
          return async (...args: any[]) => {
            try {
              const response = await asResponse.apply(target, args);
              if (!withParsed) obs.finish("[raw response not consumed]");
              return rawReply(response);
            } catch (error) {
              fail(error);
              throw error;
            }
          };
        if (key === "_responseProps" && typeof _responseProps === "function")
          return async () => {
            // Read by Anthropic's message threads and tool runner. Versions before 0.9.0 did not follow their streams.
            if (settings.streamed) obs.hold();
            let props;
            try {
              props = await _responseProps.call(target);
            } catch (error) {
              fail(error);
              throw error;
            }
            try {
              if (props?.options?.stream && props.response?.body) observeBody(props.response, obs);
            } catch { obs.finish("[streamed reply not followed]"); }
            return props;
          };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
  });
}
/** Aborts when either signal aborts; built by hand where AbortSignal.any is missing (Node before 20.3). */
function anySignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any([a, b]);
  const controller = new AbortController();
  for (const s of [a, b]) {
    if (s.aborted) { controller.abort(s.reason); break; }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}
/** Add the run guard's abort signal to a provider call's request options, so a stopped run cancels the call in flight. */
export function withGuardSignal(rest: any[]): any[] {
  const guard = currentTraceContext()?.guard;
  const [options, ...others] = rest;
  if (!guard || (options !== undefined && (typeof options !== "object" || options === null))) return rest;
  const own: AbortSignal | undefined = options?.signal;
  const signal = own ? anySignal(own, guard.signal) : guard.signal;
  return [{ ...options, signal }, ...others];
}
/** True while a wrapped client is calling the provider, so auto-instrumentation does not record the call twice. */
let insideWrapped = false;
export const isInsideWrapped = () => insideWrapped;
/**
 * Record one provider call. `call` receives the (possibly adjusted) params and returns the provider's result. `hold` is for
 * calls that versions before 0.9.0 did not record: their text is only sent with `captureAllText` on.
 */
export function traced(
  provider: string,
  endpoint: string,
  call: (params: any) => any,
  rawParams: any,
  options: IntegrationOptions,
  markWrapped = true,
  label = provider,
  requestOptions?: any,
  client?: any,
  hold = false,
): any {
  const params = rawParams ?? {};
  return observeCall(provider, endpoint, call, params, start(params, options, label, hold), markWrapped, requestOptions, client);
}
/**
 * Run a provider call that the OpenAI Agents processor records, and hand it what was seen. Nothing is sent here. The
 * run's guard hears of the call from here, because its input is known before it starts and it can be refused.
 */
export function tracedForProcessor(provider: string, endpoint: string, call: (params: any) => any, params: any, options: IntegrationOptions, report: (call: Observation) => void, requestOptions?: any, client?: any): any {
  const obs = start(params ?? {}, options, provider === "openai" ? providerFromBaseURL(client?.baseURL) : provider, false, { runId: "", type: "llm_call", unsent: true });
  report(obs); // At the start, because the Agents SDK can end its span before the stream is closed.
  return observeCall(provider, endpoint, call, params ?? {}, obs, false, requestOptions, client);
}
function start(params: any, options: IntegrationOptions, label: string, hold = false, scope?: Parameters<typeof observation>[4]): Observation {
  const obs = observation(
    label,
    params.model ?? "",
    params.system
      ? [{ role: "system", content: params.system }, ...(params.messages ?? [])]
      : params.instructions
        ? { instructions: params.instructions, input: params.input }
        : (params.messages ?? params.input ?? params.prompt ?? ""),
    options,
    scope,
  );
  if (hold) obs.hold();
  return obs;
}
/** True when one of OpenAI's own helpers (`.stream()`, `runTools`) sends the request. */
function sentByHelper(requestOptions: any): boolean {
  return requestOptions?.__metadata?.helperMethod !== undefined
    || requestOptions?.headers?.["X-Stainless-Helper-Method"] !== undefined;
}
/** Address and model pairs that refused `stream_options`. Kept by address because many apps make a client per request. */
const refusesUsage = new Set<string>();
/** True when the provider turned the request down because of the usage option, which some do not know. */
function refusedUsage(error: any): boolean {
  if (error?.status !== 400 && error?.status !== 422) return false;
  const reason = `${error.message} ${JSON.stringify(error.error)}`;
  // OpenAI's package before version 7 reports a body it does not know, such as {"detail": [...]}, as "(no body)".
  return /stream_options|include_usage|\(no body\)/.test(reason);
}
/** The first reply, or the one to `resend()` when the first was refused because of the usage option. */
function acceptedReply(first: any, resend: () => any, onAccepted: () => void): any {
  if (typeof first?.then !== "function") return first;
  // Decided at once and not when the caller reads the reply, so a refusal never becomes an unhandled rejection of its own.
  // The reply is kept in an object because returning a promise from `then` would unwrap it and lose its helper methods.
  const chosen: Promise<{ reply: any }> = first.then(
    () => ({ reply: first }),
    async (error: unknown) => {
      if (!refusedUsage(error)) throw error;
      const reply = resend();
      await reply;
      onAccepted();
      return { reply };
    },
  );
  return replyOf(first, chosen);
}
/** A promise with the helper methods of OpenAI's own (`first`), answered by the chosen reply. */
function replyOf(first: any, chosen: Promise<{ reply: any }>): any {
  return new Proxy(first, {
    get(target, key) {
      if (key === "then" || key === "catch" || key === "finally")
        return (...args: any[]) => (chosen.then(({ reply }) => reply) as Value)[key](...args);
      const method = Reflect.get(target, key, target);
      if (typeof method !== "function") return method;
      if (key === "_thenUnwrap")
        return (transform: any) => replyOf(target, chosen.then(({ reply }) => ({ reply: reply._thenUnwrap(transform) })));
      if (key === "asResponse" || key === "withResponse") return () => chosen.then(({ reply }) => reply[key]());
      return method.bind(target);
    },
  });
}
function observeCall(
  provider: string,
  endpoint: string,
  call: (params: any) => any,
  rawParams: any,
  obs: Observation,
  markWrapped: boolean,
  requestOptions?: any,
  client?: any,
): any {
  const params = { ...rawParams };
  const helper = provider === "openai" && sentByHelper(requestOptions);
  const settings: CallSettings = { viaInit: !markWrapped, streamed: Boolean(params.stream), ...(helper ? { signal: requestOptions.signal } : {}) };
  const usageKey = `${client?.baseURL} ${params.model}`;
  let resendable = false;
  if (
    provider === "openai" &&
    endpoint.startsWith("chat.") &&
    params.stream &&
    params.stream_options?.include_usage === undefined &&
    !refusesUsage.has(usageKey) &&
    // OpenRouter always sends the usage, so it is the app's own and stays in the stream.
    providerFromBaseURL(client?.baseURL) !== "openrouter"
  ) {
    // A refusal of an option the caller set as well is the caller's own error.
    resendable = !params.stream_options;
    params.stream_options = { ...params.stream_options, include_usage: true };
    settings.hideUsage = true;
  }
  const before = insideWrapped;
  if (markWrapped) insideWrapped = true;
  const resend = () => {
    const outer = insideWrapped;
    insideWrapped = true;
    try {
      return call({ ...rawParams });
    } finally {
      insideWrapped = outer;
    }
  };
  const onAccepted = () => {
    settings.hideUsage = false;
    if (client?.baseURL) refusesUsage.add(usageKey);
  };
  try {
    const result = call(params);
    return observeResult(resendable ? acceptedReply(result, resend, onAccepted) : result, obs, provider, settings);
  } catch (error) {
    obs.finish(undefined, error);
    throw error;
  } finally {
    insideWrapped = before;
  }
}
/** The same object with one property replaced. Methods still run on the original, which may hold private fields. */
function withProperty(target: any, name: string, replacement: unknown): any {
  return new Proxy(target, {
    get(obj, key) {
      if (key === name) return replacement;
      const value = Reflect.get(obj, key, obj);
      return typeof value === "function" ? value.bind(obj) : value;
    },
  });
}
/**
 * Run an OpenAI helper (`.stream()` or `runTools`) and record the `create` requests it makes. The helper works on a view
 * of its resource whose client has a recorded `create`, so each request is counted once, with its tokens, and the
 * caller gets OpenAI's own helper object back without extra listeners on it.
 */
function tracedHelper(resource: any, helper: (...args: any[]) => any, endpoint: string, args: any[], options: IntegrationOptions, label: string, hold = false): any {
  const [area] = endpoint.split(".");
  const createEndpoint = endpoint.replace(/\.\w+$/, ".create");
  const client = resource._client;
  const creator = area === "chat" ? client.chat.completions : client.responses;
  // `.stream()` makes one request and starts its step here, so a guard stop still throws from the call itself.
  let first: Observation | undefined = endpoint.endsWith(".stream") ? start(args[0] ?? {}, options, label, hold) : undefined;
  const single = first;
  const create = (params: any, ...rest: any[]) => {
    const obs = first ?? start(params ?? {}, options, label, hold);
    first = undefined;
    return observeCall("openai", createEndpoint, (sent) => creator.create(sent, ...withGuardSignal(rest)), params, obs, true, rest[0], client);
  };
  const recorded = withProperty(creator, "create", create);
  const view = area === "chat"
    ? withProperty(client, "chat", withProperty(client.chat, "completions", recorded))
    : withProperty(client, "responses", recorded);
  const runner = helper.apply(withProperty(resource, "_client", view), args);
  // A request the helper refused to send never reaches `create`; its step still ends.
  if (single && typeof runner?.on === "function")
    runner.on("end", () => {
      if (first) single.finish("", runner.aborted ? undefined : new Error("The request was not sent"), Boolean(runner.aborted));
    });
  return runner;
}
const OPENAI_COMPATIBLE_HOSTS: [string, string][] = [
  ["api.groq.com", "groq"],
  ["api.mistral.ai", "mistral"],
  ["together.ai", "together"],
  ["together.xyz", "together"],
  ["openrouter.ai", "openrouter"],
  ["api.fireworks.ai", "fireworks"],
  ["api.deepseek.com", "deepseek"],
  ["api.x.ai", "xai"],
  ["api.perplexity.ai", "perplexity"],
];
/** Name the service an OpenAI client talks to from its base URL, so Groq, Mistral, Together, OpenRouter, Fireworks, DeepSeek, xAI, Perplexity and local Ollama calls are not recorded as OpenAI. */
export function providerFromBaseURL(baseURL: unknown): string {
  if (typeof baseURL !== "string") return "openai";
  let host: string;
  try {
    const url = new URL(baseURL);
    host = url.hostname.toLowerCase();
    // Ollama serves its OpenAI-compatible API on port 11434 of the local machine.
    if (url.port === "11434" && ["localhost", "127.0.0.1", "[::1]"].includes(host)) return "ollama";
  } catch {
    return "openai";
  }
  const match = OPENAI_COMPATIBLE_HOSTS.find(([suffix]) => host === suffix || host.endsWith(`.${suffix}`));
  return match?.[1] ?? "openai";
}
/** Anthropic helpers that hold a conversation: the tool runner, message threads, and how the runner starts its thread. */
const ANTHROPIC_LOOPS = ["beta.messages.toolRunner", "beta.messages.thread", "beta.messages._toolRunnerThread"];
/**
 * Whether `init()` is on and recorded this call before 0.9.0 too, when a wrapped client passed it on unrecorded. It lost
 * sight of the calls that OpenAI reads through `_thenUnwrap`.
 */
function recordedByInit(resource: Value, provider: string, endpoint: string): boolean {
  return Boolean(resource?.create?.__uncoil) && !(provider === "openai" && (endpoint.endsWith(".parse") || endpoint === "responses.stream"));
}
/** Calls that wrapped clients did not record before 0.9.0. */
const HELD_ENDPOINTS = ["chat.completions.runTools", "messages.parse", "beta.messages.parse"];
function wrap<T extends object>(
  client: T,
  provider: string,
  options: IntegrationOptions,
  label = provider,
  holdAll = false,
): T {
  if (wrapped.has(client)) return client;
  const cache = new WeakMap<object, object>();
  const proxy = (target: object, path: string[]): any => {
    const existing = cache.get(target);
    if (existing) return existing;
    const result = new Proxy(target, {
      get(obj, key) {
        const value = Reflect.get(obj, key, obj);
        const next = [...path, String(key)];
        // Older OpenAI versions offer the chat helpers under `client.beta.chat`.
        const endpoint = next.join(".").replace(provider === "openai" ? /^beta\.(?=chat(\.|$))/ : /^$/, "");
        const hold = (holdAll || endpoint !== next.join(".") || HELD_ENDPOINTS.includes(endpoint)) && !recordedByInit(obj as Value, provider, endpoint);
        const allowed =
          provider === "openai"
            ? [
                "chat.completions.create",
                "chat.completions.parse",
                "chat.completions.stream",
                "chat.completions.runTools",
                "responses.create",
                "responses.parse",
                "responses.stream",
              ]
            : [
                "messages.create",
                "messages.parse",
                "messages.stream",
                "beta.messages.create",
                "beta.messages.parse",
                "beta.messages.stream",
              ];
        if (
          typeof value === "function" && provider === "openai" && obj && (obj as Value)._client &&
          (endpoint === "chat.completions.runTools" || endpoint.endsWith(".stream") && allowed.includes(endpoint))
        )
          return (...args: any[]) =>
            // Reading a stored response again is not a new request, so it keeps the plain path below.
            args[0]?.response_id === undefined
              ? tracedHelper(obj, value, endpoint, args, options, label, hold)
              : traced(provider, endpoint, (params) => value.apply(obj, [params, ...withGuardSignal(args.slice(1))]), args[0], options, true, label, undefined, undefined, hold);
        // These send one request for each turn through the client they are given, so they get the recorded one.
        if (typeof value === "function" && provider === "anthropic" && ANTHROPIC_LOOPS.includes(endpoint))
          return (...args: any[]) => value.apply(withProperty(obj, "_client", wrap(client, provider, options, label, true)), args);
        // A copy of the client with other settings is recorded like the client itself.
        if (typeof value === "function" && endpoint === "withOptions")
          return (...args: any[]) => {
            const copy = value.apply(obj, args);
            return wrap(copy, provider, options, provider === "openai" ? providerFromBaseURL(copy?.baseURL) : label, true);
          };
        if (typeof value === "function" && allowed.includes(endpoint))
          return (...args: any[]) =>
            traced(provider, endpoint, (params) => value.apply(obj, [params, ...withGuardSignal(args.slice(1))]), args[0], options, true, label, args[1], (obj as Value)._client, hold);
        if (
          value &&
          typeof value === "object" &&
          (path.length === 0 ||
            [
              "chat",
              "chat.completions",
              "responses",
              "messages",
              "beta",
              "beta.messages",
            ].includes(endpoint))
        )
          return proxy(value, next);
        return typeof value === "function" ? value.bind(obj) : value;
      },
    });
    cache.set(target, result);
    return result;
  };
  const result = proxy(client, []) as T;
  wrapped.add(result);
  return result;
}
export function wrapOpenAI<T extends object>(
  client: T,
  options: IntegrationOptions = {},
): T {
  return wrap(client, "openai", options, providerFromBaseURL((client as any).baseURL));
}
export function wrapAnthropic<T extends object>(
  client: T,
  options: IntegrationOptions = {},
): T {
  return wrap(client, "anthropic", options);
}
