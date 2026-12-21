import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { validatePayload } from "../../../src/lib/ingest-payload";
import { UncoilClient, flush } from "../src/index";

/** One scripted provider reply. The same script renders as OpenAI chat completions, OpenAI responses or Anthropic messages. */
export type Reply =
  | { kind: "text"; text: string; input?: number; output?: number; cacheRead?: number; delayMs?: number }
  | { kind: "tools"; calls: { id?: string; name: string; args: Record<string, unknown> }[]; input?: number; output?: number }
  | { kind: "error"; status: number; message: string };

export type Span = Record<string, any>;

const KEY = "uncoil_sk_live_eu_labkeylabkeylabkey";

let counter = 0;
const sse = (res: ServerResponse, events: { event?: string; data: unknown }[]) => {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const e of events) res.write(`${e.event ? `event: ${e.event}\n` : ""}data: ${typeof e.data === "string" ? e.data : JSON.stringify(e.data)}\n\n`);
  res.end();
};
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const chunks = (text: string, size = 4) => Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, i * size + size));

function openaiChat(res: ServerResponse, body: any, reply: Reply, finish?: string) {
  if (reply.kind === "error") return json(res, reply.status, { error: { message: reply.message, type: "server_error", code: null } });
  const usage = { prompt_tokens: reply.input ?? 10, completion_tokens: reply.output ?? 5, total_tokens: (reply.input ?? 10) + (reply.output ?? 5) };
  const base = { id: `chatcmpl-lab-${++counter}`, object: "chat.completion.chunk", created: 1, model: body.model };
  if (!body.stream) {
    const message = reply.kind === "text"
      ? { role: "assistant", content: reply.text }
      : { role: "assistant", content: null, tool_calls: reply.calls.map((c, i) => ({ id: c.id ?? `call_${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) };
    return json(res, 200, { ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: finish ?? (reply.kind === "text" ? "stop" : "tool_calls") }], usage });
  }
  const events: { data: unknown }[] = [{ data: { ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] } }];
  if (reply.kind === "text")
    for (const piece of chunks(reply.text)) events.push({ data: { ...base, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] } });
  else
    reply.calls.forEach((c, i) => {
      const args = JSON.stringify(c.args);
      events.push({ data: { ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: c.id ?? `call_${i}`, type: "function", function: { name: c.name, arguments: "" } }] }, finish_reason: null }] } });
      for (const piece of chunks(args, 6)) events.push({ data: { ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: piece } }] }, finish_reason: null }] } });
    });
  events.push({ data: { ...base, choices: [{ index: 0, delta: {}, finish_reason: finish ?? (reply.kind === "text" ? "stop" : "tool_calls") }] } });
  if (body.stream_options?.include_usage) events.push({ data: { ...base, choices: [], usage } });
  events.push({ data: "[DONE]" });
  sse(res, events);
}

function openaiResponses(res: ServerResponse, body: any, reply: Reply) {
  if (reply.kind === "error") return json(res, reply.status, { error: { message: reply.message, type: "server_error", code: null } });
  const usage = { input_tokens: reply.input ?? 10, output_tokens: reply.output ?? 5, total_tokens: (reply.input ?? 10) + (reply.output ?? 5), input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  const output = reply.kind === "text"
    ? [{ type: "message", id: "msg_1", status: "completed", role: "assistant", content: [{ type: "output_text", text: reply.text, annotations: [] }] }]
    : reply.calls.map((c, i) => ({ type: "function_call", id: `fc_${i}`, call_id: c.id ?? `call_${i}`, name: c.name, arguments: JSON.stringify(c.args), status: "completed" }));
  const response = { id: `resp_${++counter}`, object: "response", created_at: 1, status: "completed", model: body.model, output, usage, parallel_tool_calls: true, tools: [], tool_choice: "auto" };
  if (!body.stream) return json(res, 200, response);
  const events: { event: string; data: unknown }[] = [{ event: "response.created", data: { type: "response.created", sequence_number: 0, response: { ...response, status: "in_progress", output: [] } } }];
  let seq = 1;
  const item = (index: number) => output[index];
  if (reply.kind === "text") {
    events.push({ event: "response.output_item.added", data: { type: "response.output_item.added", sequence_number: seq++, output_index: 0, item: { ...item(0), status: "in_progress", content: [] } } });
    events.push({ event: "response.content_part.added", data: { type: "response.content_part.added", sequence_number: seq++, item_id: "msg_1", output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } } });
    for (const piece of chunks(reply.text)) events.push({ event: "response.output_text.delta", data: { type: "response.output_text.delta", sequence_number: seq++, item_id: "msg_1", output_index: 0, content_index: 0, delta: piece, logprobs: [] } });
    events.push({ event: "response.output_text.done", data: { type: "response.output_text.done", sequence_number: seq++, item_id: "msg_1", output_index: 0, content_index: 0, text: reply.text, logprobs: [] } });
    events.push({ event: "response.content_part.done", data: { type: "response.content_part.done", sequence_number: seq++, item_id: "msg_1", output_index: 0, content_index: 0, part: { type: "output_text", text: reply.text, annotations: [] } } });
    events.push({ event: "response.output_item.done", data: { type: "response.output_item.done", sequence_number: seq++, output_index: 0, item: item(0) } });
  }
  events.push({ event: "response.completed", data: { type: "response.completed", sequence_number: seq, response } });
  sse(res, events);
}

function anthropicMessages(res: ServerResponse, body: any, reply: Reply, stopOverride?: string) {
  if (reply.kind === "error") return json(res, reply.status, { type: "error", error: { type: reply.status === 529 ? "overloaded_error" : "api_error", message: reply.message } });
  const input = reply.input ?? 10, output = reply.output ?? 5;
  const cacheRead = reply.kind === "text" ? reply.cacheRead ?? 0 : 0;
  const usage = { input_tokens: input, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: cacheRead };
  const content = reply.kind === "text"
    ? [{ type: "text", text: reply.text }]
    : reply.calls.map((c, i) => ({ type: "tool_use", id: c.id ?? `toolu_${i}`, name: c.name, input: c.args }));
  const stop = stopOverride ?? (reply.kind === "text" ? "end_turn" : "tool_use");
  const message = { id: `msg_lab_${++counter}`, type: "message", role: "assistant", model: body.model, content, stop_reason: stop, stop_sequence: null, usage };
  if (!body.stream) return json(res, 200, message);
  const events: { event: string; data: unknown }[] = [{ event: "message_start", data: { type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } } }];
  content.forEach((block: any, index) => {
    if (block.type === "text") {
      events.push({ event: "content_block_start", data: { type: "content_block_start", index, content_block: { type: "text", text: "" } } });
      for (const piece of chunks(block.text)) events.push({ event: "content_block_delta", data: { type: "content_block_delta", index, delta: { type: "text_delta", text: piece } } });
    } else {
      events.push({ event: "content_block_start", data: { type: "content_block_start", index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } } });
      for (const piece of chunks(JSON.stringify(block.input), 6)) events.push({ event: "content_block_delta", data: { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: piece } } });
    }
    events.push({ event: "content_block_stop", data: { type: "content_block_stop", index } });
  });
  events.push({ event: "message_delta", data: { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: output } } });
  events.push({ event: "message_stop", data: { type: "message_stop" } });
  sse(res, events);
}

/** Local OpenAI and Anthropic stand-in. Replies come from a queue; the request bodies are kept so tests can check what the framework sent. */
export class MockProvider {
  server!: Server;
  url = "";
  queue: Reply[] = [];
  requests: { path: string; body: any }[] = [];
  /** Forces the finish reason of OpenAI chat replies (for example "length"). */
  finishOverride?: string;
  /** Forces the Anthropic stop reason (for example "max_tokens"). */
  stopOverride?: string;
  async start() {
    this.server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = raw ? JSON.parse(raw) : {};
        const path = req.url ?? "";
        this.requests.push({ path, body });
        const reply = this.queue.shift() ?? { kind: "error" as const, status: 500, message: "mock provider queue is empty" };
        const send = () => {
          if (path.endsWith("/chat/completions")) openaiChat(res, body, reply, this.finishOverride);
          else if (path.endsWith("/responses")) openaiResponses(res, body, reply);
          else if (path.endsWith("/messages")) anthropicMessages(res, body, reply, this.stopOverride);
          else json(res, 404, { error: { message: `unknown path ${path}` } });
        };
        if (reply.kind === "text" && reply.delayMs) setTimeout(send, reply.delayMs);
        else send();
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  reset(...replies: Reply[]) { this.queue = [...replies]; this.requests = []; }
  stop() { return new Promise<void>((resolve) => { this.server.closeAllConnections?.(); this.server.close(() => resolve()); }); }
}

/** Local stand-in for POST /api/ingest that applies the app's own payload validation to every span. */
export class MockIngest {
  server!: Server;
  host = "";
  spans: Span[] = [];
  rejected: { error: string; body: unknown }[] = [];
  /** Optional hook to fail ingest requests, for retry and outage tests. */
  failNext = 0;
  async start() {
    this.server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (this.failNext > 0) { this.failNext--; return json(res, 503, { error: "unavailable" }); }
        const result = validatePayload(JSON.parse(raw));
        if (!result.ok) { this.rejected.push({ error: result.error, body: JSON.parse(raw) }); return json(res, 400, { error: result.error }); }
        this.spans.push(result.payload as Span);
        json(res, 200, { ok: true });
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.host = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  reset() { this.spans = []; this.rejected = []; this.failNext = 0; }
  config(extra: NonNullable<ConstructorParameters<typeof UncoilClient>[0]> = {}) {
    return { apiKey: KEY, host: this.host, spool: false as const, failureLinks: false, flushOnExit: false, ...extra };
  }
  client(extra: NonNullable<ConstructorParameters<typeof UncoilClient>[0]> = {}) {
    return new UncoilClient(this.config(extra));
  }
  /** Wait for every span sent so far to arrive, then return them. */
  async collected() { await flush(5000); return this.spans; }
  stop() { return new Promise<void>((resolve) => { this.server.closeAllConnections?.(); this.server.close(() => resolve()); }); }
}

export const byType = (spans: Span[], type: string) => spans.filter((s) => s.spanType === type);
/** True when every span's parent is another span of the same run (or absent for the root), so the trace is one tree. */
export function isOneTree(spans: Span[]) {
  const ids = new Set(spans.map((s) => s.spanId));
  const roots = spans.filter((s) => !s.parentSpanId);
  return roots.length === 1 && spans.every((s) => !s.parentSpanId || ids.has(s.parentSpanId));
}
