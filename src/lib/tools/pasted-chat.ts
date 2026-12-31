/**
 * Reads the shapes a chat with an agent has when it is copied from a terminal or a framework,
 * and turns each into the plain message list the checker already understands.
 */

import { sessionMessages } from "./agent-session.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const ROLES: Record<string, string> = { human: "user", humanmessage: "user", ai: "assistant", aimessage: "assistant", aimessagechunk: "assistant", tool: "tool", toolmessage: "tool", system: "system", systemmessage: "system" };

/** LangChain and LangGraph messages, as they are saved: a type in place of a role. */
export function langChainMessages(list: unknown[]): Obj[] | undefined {
  const messages = list.filter(isObj).map((o) => {
    // LangChain's own serializer puts the class name in a path and the message under kwargs.
    const path = Array.isArray(o.id) ? o.id : undefined;
    const body: Obj = path && isObj(o.kwargs) ? o.kwargs : isObj(o.data) ? o.data : o;
    const type = String(path ? path[path.length - 1] : o.type).toLowerCase();
    const role = Object.hasOwn(ROLES, type) ? ROLES[type] : undefined;
    if (!role || body.content === undefined) return undefined;
    const calls = Array.isArray(body.tool_calls) ? body.tool_calls.filter(isObj).map((c) => ({ id: c.id, name: c.name, arguments: c.args })) : undefined;
    const failed = body.status === "error" ? true : undefined;
    return { ...body, role, name: role === "assistant" ? undefined : body.name, tool_calls: calls, usage: body.usage_metadata, is_error: failed } as Obj;
  });
  return messages.some((m) => m?.role === "assistant") && messages.every((m) => m !== undefined) ? (messages as Obj[]) : undefined;
}

/** A list printed by Python has single quotes and None, True and False. Text that is not one comes back unchanged. */
export function jsonFromPython(text: string): string {
  if (!/^[[{]\s*[{']/.test(text)) return text;
  const words: Record<string, string> = { None: "null", True: "true", False: "false" };
  const escapes: Record<string, string> = { n: "\n", t: "\t", r: "\r" };
  return text.replace(/'(?:\\[^]|[^'\\])*(?:'|$)|"(?:\\[^]|[^"\\])*(?:"|$)|\b(?:None|True|False)\b/g, (part) =>
    words[part] ?? JSON.stringify(part.slice(1, -1).replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|([^]))/gi, (_, x, u, c) => (x || u ? String.fromCharCode(parseInt(x ?? u, 16)) : escapes[c] ?? c))));
}

/** One saved reply from the OpenAI chat API or Responses API. */
export function completionMessages(value: unknown): Obj[] | undefined {
  if (!isObj(value)) return undefined;
  if (value.object === "response" && Array.isArray(value.output)) return sessionMessages(value.output) ?? (value.output.filter(isObj).filter((o) => typeof o.role === "string"));
  if (!Array.isArray(value.choices)) return undefined;
  const messages = value.choices.filter(isObj).flatMap((c): Obj[] => {
    if (!isObj(c.message)) return [];
    const cut = c.finish_reason === "length" ? "The reply was cut off at the output token limit (finish_reason: length)" : c.finish_reason === "content_filter" ? "The reply was blocked by a content filter (finish_reason: content_filter)" : undefined;
    return [{ ...c.message, model: value.model, usage: value.usage, failure: cut }];
  });
  return messages.length > 0 ? messages : undefined;
}

const PRETTY = /^=+ (Human|Ai|Tool|System) Message =+$/;

/** What LangGraph's pretty_print() writes. `rest` is a crash that was printed below it. */
export function prettyPrinted(text: string): { messages: Obj[]; rest: string } | undefined {
  const crash = text.search(/^Traceback \(most recent call last\)/m);
  const lines = (crash >= 0 ? text.slice(0, crash) : text).split(/\r?\n/);
  if (!lines.some((l) => PRETTY.test(l.trim()))) return undefined;
  const messages: Obj[] = [];
  const waiting: Array<{ id: string; name: string }> = [];
  let role = "";
  let body: string[] = [];
  const close = () => {
    if (role === "Ai") {
      const at = body.findIndex((l) => /^Tool Calls:\s*$/.test(l));
      const calls: Array<{ id: string; name: string; arguments: string }> = [];
      for (const line of at >= 0 ? body.slice(at + 1) : []) {
        const head = line.match(/^ {2}(\S+) \((\S+)\)\s*$/);
        if (head) calls.push({ name: head[1], id: head[2], arguments: "" });
        else if (calls.length > 0 && !/^\s*(?:Call ID:|Args:)/.test(line)) calls[calls.length - 1].arguments += `${line.trim()}\n`;
      }
      waiting.push(...calls);
      messages.push({ role: "assistant", content: (at >= 0 ? body.slice(0, at) : body).join("\n").trim(), tool_calls: calls });
    } else if (role === "Tool") {
      const name = body.find((l) => /^Name: /.test(l))?.slice(6).trim();
      const found = waiting.findIndex((c) => c.name === name);
      const id = found >= 0 ? waiting.splice(found, 1)[0].id : undefined;
      messages.push({ role: "tool", tool_call_id: id, name, content: body.filter((l) => !/^Name: /.test(l)).join("\n").trim() });
    } else if (role) messages.push({ role: role === "Human" ? "user" : "system", content: body.join("\n").trim() });
    body = [];
  };
  for (const line of lines) {
    const head = line.trim().match(PRETTY);
    if (head) {
      close();
      role = head[1];
    } else body.push(line);
  }
  close();
  return { messages, rest: crash >= 0 ? text.slice(crash) : "" };
}

/** What a short answer says when a call failed. The same words can be part of a file name, so those next to a dot, dash or slash are left out. */
const SHORT_FAILURE = /(?<![\w./-])(?:timed? ?out|rate limit|not found|unauthori[sz]ed|forbidden|exceeded|(?:failed with|returned) (?:status )?(?:code )?[45]\d\d|[\w-]+ failed\W*$)(?![\w/-]|\.\w)/i;

/** Whether the first line of a tool's answer is a short error message. The same words inside a sentence of a document are not one. */
export function saysItFailed(text: string): boolean {
  const line = text.replace(/<[^>]{0,200}>/g, " ").trim().split("\n", 1)[0].slice(0, 200);
  return (line.length <= 60 && SHORT_FAILURE.test(line) && !/\bno\b.{0,30}\b(?:found|exceeded)\b/i.test(line)) || /^(?:invalid|unauthori[sz]ed|forbidden|(?:permission|access) denied|rate limit|too many requests|not found|(?:request |connection )?timed? ?out|cannot |could not |unable to )/i.test(line)
    || /\b(?:not found|timed out|limit exceeded|denied|unauthori[sz]ed|does not exist|no such file or directory)(?: in file)?\W*$/i.test(line);
}

/** A coding agent's screen, copied from the terminal: "● Bash(npm test)" with its result under "⎿". */
export function copiedScreen(text: string): Obj[] | undefined {
  if (!/^\s*[●⏺] /m.test(text) || !/^\s*⎿/m.test(text)) return undefined;
  const messages: Obj[] = [];
  let into: Obj | undefined;
  let calls = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const call = line.match(/^[●⏺] ([A-Z][\w-]*(?: [A-Z][\w-]*)?|[\w-]+ - [\w-]+ \(MCP\))\((.*)$/);
    if (call) {
      messages.push({ role: "assistant", callsOnly: true, tool_calls: [{ id: `call_${++calls}`, name: call[1], arguments: call[2].replace(/\)$/, "") }] });
      into = undefined;
    } else if (/^[●⏺] /.test(line)) {
      into = { role: "assistant", content: line.slice(2), failed: /^API Error\b/.test(line.slice(2)) };
      messages.push(into);
    } else if (/^[>❯] /.test(line)) {
      into = { role: "user", content: line.slice(2) };
      messages.push(into);
    } else if (line.startsWith("⎿")) {
      const said = line.slice(1).trim();
      into = { role: "tool", tool_call_id: `call_${calls}`, content: said, is_error: /^(?:Error\b|API Error\b|Failed to\b|Exit code [1-9]|Interrupted|\(?timeout)/i.test(said) || saysItFailed(said) };
      messages.push(into);
    } else if (into && line) into.content += `\n${line}`;
  }
  return messages;
}
