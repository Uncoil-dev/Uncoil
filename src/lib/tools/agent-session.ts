/**
 * Coding agents save a session as one JSON object per line, with the real message inside each line.
 * This turns those lines into one list of chat messages, so tool calls and their errors can be read.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A call and its result as single items, the shape of the Responses API. */
const CALL_TYPES = ["function_call", "custom_tool_call"];
const OUTPUT_TYPES = ["function_call_output", "custom_tool_call_output"];

const isWrapped = (o: Obj) => (o.type === "user" || o.type === "assistant") && isObj(o.message) && typeof o.message.role === "string";

/** Reads whether a command failed from the exit code its output starts with or carries as metadata. */
function commandFailed(output: unknown): boolean | undefined {
  let value = output;
  if (typeof value === "string" && value.startsWith("{")) {
    try {
      value = JSON.parse(value);
    } catch {
      // Plain text that happens to start with a brace.
    }
  }
  if (isObj(value) && isObj(value.metadata) && typeof value.metadata.exit_code === "number") return value.metadata.exit_code !== 0;
  const code = typeof value === "string" ? value.slice(0, 400).match(/^(?:Exit code:|Process exited with code) (-?\d+)/m)?.[1] : undefined;
  return code === undefined ? undefined : Number(code) !== 0;
}

/** The chat messages inside a saved agent session, or undefined when the list is something else. */
export function sessionMessages(list: unknown[]): Obj[] | undefined {
  const items = list.filter(isObj).map((o) => (o.type === "response_item" && isObj(o.payload) ? { timestamp: o.timestamp, ...o.payload } : o)) as Obj[];
  const wrapped = items.some(isWrapped);
  if (!wrapped && !items.some((o) => CALL_TYPES.includes(String(o.type)) && o.call_id !== undefined)) return undefined;

  const messages: Obj[] = [];
  const byId = new Map<string, Obj>();
  for (const o of items) {
    if (isWrapped(o)) {
      const message = o.message as Obj;
      const blocks = Array.isArray(message.content) ? message.content : [{ type: "text", text: message.content }];
      // One reply is written as several lines that share an id and repeat its token counts.
      const same = typeof message.id === "string" ? byId.get(message.id) : undefined;
      if (same) {
        for (const block of blocks) (same.content as unknown[]).push(block);
        same.usage = message.usage ?? same.usage;
        continue;
      }
      // These sessions mark every failed tool result, so an unmarked one worked whatever its text says.
      const content = blocks.map((b) => (isObj(b) && b.type === "tool_result" ? { ...b, is_error: b.is_error === true } : b));
      const next = { ...message, content, timestamp: o.timestamp, failed: o.isApiErrorMessage === true };
      messages.push(next);
      if (typeof message.id === "string") byId.set(message.id, next);
    } else if (wrapped && o.type === "result" && o.is_error === true) {
      messages.push({ role: "assistant", name: "run result", content: typeof o.result === "string" && o.result ? o.result : String(o.subtype ?? "The run ended with an error"), timestamp: o.timestamp, failed: true });
    } else if (CALL_TYPES.includes(String(o.type))) {
      messages.push({ role: "assistant", callsOnly: true, timestamp: o.timestamp, tool_calls: [{ id: o.call_id, function: { name: o.name, arguments: o.arguments ?? o.input } }] });
    } else if (OUTPUT_TYPES.includes(String(o.type))) {
      messages.push({ role: "tool", tool_call_id: o.call_id, content: typeof o.output === "string" ? o.output : JSON.stringify(o.output ?? ""), timestamp: o.timestamp, is_error: commandFailed(o.output) });
    } else if (typeof o.role === "string") {
      messages.push(o);
    }
  }
  return messages;
}
