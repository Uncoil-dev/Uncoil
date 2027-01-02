/**
 * Finds a model call that asked for a tool its agent does not have. Most frameworks refuse such a call before any tool
 * code runs, so there is no step and no error for it. Two things in the recorded steps show it: the refusal that went
 * back to the model under the id of the call, and the list of tools that was sent with the request. When neither was
 * recorded in full, nothing is reported.
 */
import { MODEL_TYPES, partialChunk, startTime, TOOL_TYPES } from "./answer-grounding.ts";
import { isMaskedText } from "./masked-text.ts";

export type ToolSpan = {
  spanId: string; parentSpanId?: string; spanType?: string; toolName?: string; createdAt?: string; input?: string | null; output?: string | null;
  metadata?: unknown; errorType?: string; errorMessage?: string; isStreamChunk?: boolean | number; streamFinal?: boolean | number;
};
/** `spanId` is the model call that asked. `offered` holds the tools it could use, when the run recorded them. */
export type UnknownTool = { spanId: string; tool: string; offered: string[] | null };

type Value = Record<string, unknown>;
type Call = { name: string; id?: string; brokenInput?: boolean };
type Result = { id?: string; name?: string; text: string };

const isObject = (value: unknown): value is Value => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
/** A masked id can stand for several calls, so it identifies none. */
const idOf = (value: unknown) => (text(value) && !isMaskedText(String(value)) ? String(value) : undefined);

function parsed(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
}

/** Visits every object and string in a payload. `visit` returns true to leave out what is inside. */
function walk(value: unknown, visit: (item: Value | string) => boolean, depth = 0) {
  if (depth > 12) return;
  if (Array.isArray(value)) for (const item of value) walk(item, visit, depth + 1);
  else if (typeof value === "string") visit(value);
  else if (isObject(value) && !visit(value)) for (const item of Object.values(value)) walk(item, visit, depth + 1);
}

const CALL = /^(?:tool_use|tool_call|tool-call|function_call|custom_tool_call)$/;
// Tools that the model's provider runs itself: server_tool_use, mcp_tool_use, mcp_call, web_search_call and the like.
const PROVIDER_CALL = /^(?:server_tool_use|mcp_\w+|(?!function|custom_tool)\w+_call)$/;
// OpenAI models sometimes wrap several calls in this name, and some libraries unpack it.
const WRAPPER = /^multi_tool_use/;

/** The calls in a model's reply, in the shapes of OpenAI, Anthropic, Gemini, LangChain, the AI SDK and OpenTelemetry. */
function callsIn(span: ToolSpan): Call[] {
  const calls = new Map<string, Call>();
  const add = (name: unknown, id?: unknown, input?: unknown) => {
    const tool = text(name);
    if (!tool || WRAPPER.test(tool) || isMaskedText(tool)) return;
    calls.set(idOf(id) ?? tool, { name: tool, id: idOf(id), brokenInput: typeof input === "string" && parsed(input) === null });
  };
  walk(parsed(span.output), (item) => {
    if (typeof item === "string") return false;
    const type = text(item.type) ?? "";
    if (item.providerExecuted === true || (PROVIDER_CALL.test(type) && !CALL.test(type))) return true;
    const call = isObject(item.function) ? item.function : isObject(item.functionCall) ? item.functionCall : undefined;
    if (call) add(call.name, item.id ?? call.id, call.arguments);
    else if (CALL.test(type)) add(item.name ?? item.toolName, item.call_id ?? item.toolCallId ?? item.id, item.arguments);
    else return false;
    return true;
  });
  const listed = (parsed(span.metadata) as Value | null)?.toolCalls;
  if (!calls.size && Array.isArray(listed)) for (const item of listed) { if (isObject(item)) add(item.name, item.id); else add(item); }
  return [...calls.values()];
}

const RESULT = /^(?:tool_result|function_call_output|custom_tool_call_output|tool-result|tool_call_response)$/;
// A LangChain message in Python is stored as its printed form: content='...' name='...' tool_call_id='...'.
function printedResult(item: string): Result | null {
  const id = item.startsWith("content=") ? / tool_call_id='([^']+)'/.exec(item.slice(item.lastIndexOf(" tool_call_id='")))?.[1] : undefined;
  if (!id) return null;
  const end = [" name='", " id='", " tool_call_id='"].map((field) => item.lastIndexOf(`${item[8]}${field}`)).find((at) => at > 8);
  return { id, text: item.slice(9, end) };
}

function words(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(words).join("\n");
  if (!isObject(value)) return "";
  return words(value.text ?? value.value ?? value.error ?? value.content ?? value.output ?? value.result ?? "");
}

/** What the tools answered, as the next request passed it to the model. */
function resultsIn(input: unknown): Result[] {
  const results: Result[] = [];
  walk(parsed(input), (item) => {
    if (typeof item === "string") {
      const printed = printedResult(item);
      if (printed) results.push(printed);
      return true;
    }
    if (isObject(item.functionResponse)) {
      const { id, name, response } = item.functionResponse;
      results.push({ id: idOf(id), name: text(name), text: words(response) });
      return true;
    }
    const isResult = RESULT.test(text(item.type) ?? "");
    if (!isResult && !text(item.tool_call_id)) return false;
    const id = item.tool_call_id ?? item.tool_use_id ?? item.call_id ?? item.toolCallId ?? (isResult ? item.id : undefined);
    results.push({ id: idOf(id), name: text(item.name ?? item.toolName), text: words(item.content ?? item.output ?? item.result ?? item.response) });
    return true;
  });
  return results;
}

const QUOTE = "[\"'`<\\\\]*";
const KIND = "(?:tool|function|action)";
const LISTS_TOOLS = /\b(?:available|valid|registered) (?:tools|functions|actions)\b|\bone of\b/i;
const shortName = (name: string) => name.split(/__|[.:/]/).at(-1)!;

// What may stand in front of a refusal: brackets, "Error:", {"error":" and the name of an error class.
const LEAD = "^\\W*(?:(?:error|message|[\\w.]*(?:error|exception))\\W+){0,3}(?:model tried to call )?(?:the )?";

/**
 * True when a tool's answer opens by saying that there is no tool called `name`. "Order not found" and "Tool x failed"
 * do not, and neither does a file or a log that holds such a line further on.
 */
function saysUnknown(said: string, name: string): boolean {
  const start = said.slice(0, 300);
  // Said without a name, it can also be the normal answer of a tool that looks up tools or functions.
  if (/^\W*(?:error\W+)?(?:tool|function) not found\W*$/i.test(said)) return !/tool|function/i.test(name);
  // A tool server knows its tools without the prefix a framework puts in front.
  const names = [name, shortName(name)].filter((part) => part.length > 2).map((part) => part.replace(/[^\w\s]/g, "\\$&"));
  if (!names.length) return false;
  const tool = `${QUOTE}(?:${names.join("|")})(?![\\w-])${QUOTE}`;
  const says = (pattern: string) => new RegExp(LEAD + pattern, "i").test(start);
  return says(`(?:unknown|unavailable|no such|unrecogni[sz]ed|non-?existent|invalid(?= \\w+ name)) ${KIND}(?: (?:name|named|available|call))*\\s*[:=(]?\\s*${tool}`)
    || says(`${KIND}(?: (?:named|called|name))?\\s*:?\\s*${tool} (?:(?:was|is|does|do|could) )?(?:not (?:be )?found|not exist|doesn't exist|don't exist|not (?:registered|defined|recogni[sz]ed))`)
    || says(`${tool} is not an? (?:valid|known|registered|recogni[sz]ed|available|existing) ${KIND}`)
    || says(`${KIND} not found\\s*[:=(]\\s*${tool}`)
    || says(`(?:could not|couldn't|cannot|can't|unable to) find (?:a |the )?${KIND}(?: named| called)?\\s*:?\\s*${tool}`)
    // "Not available" alone can also mean a plan or a permission.
    || (says(`${KIND}\\s*:?\\s*${tool} (?:is )?(?:not available|unavailable)`) && LISTS_TOOLS.test(said.slice(0, 2_000)));
}

const LOOKS_FAILED = /^\W*(?:\w*(?:error|exception)\b|invalid|failed)/i;
/** Entries that stand for tools with names of their own. */
const OPENS_MORE = /mcp|namespace|tool_search/i;

/** The names in a list of tool definitions, or null when one of them cannot be read. */
function toolNames(list: unknown): string[] | null {
  if (!Array.isArray(list) || !list.length) return null;
  const names: string[] = [];
  for (const item of list) {
    const tool = parsed(item);
    if (!isObject(tool) || OPENS_MORE.test(text(tool.type) ?? "")) return null;
    const inner = Array.isArray(tool.functionDeclarations) ? toolNames(tool.functionDeclarations) : [text(isObject(tool.function) ? tool.function.name : tool.name) ?? ""];
    if (!inner || inner.some((name) => !name || isMaskedText(name))) return null;
    names.push(...inner);
  }
  return names;
}

/** The tools sent with a model request. Null when they were not recorded, or not all of them. */
function offeredTools(span: ToolSpan): string[] | null {
  const input = parsed(span.input), metadata = parsed(span.metadata);
  if (isObject(input) && input.tools !== undefined) return toolNames(input.tools);
  if (!isObject(metadata) || "uncoil.metadata_truncated" in metadata) return null;
  if (metadata["gen_ai.tool.definitions"] !== undefined) return toolNames(parsed(metadata["gen_ai.tool.definitions"]));
  const numbered = (key: (index: number) => string) => { const list: unknown[] = []; while (metadata[key(list.length)] !== undefined) list.push(metadata[key(list.length)]); return list; };
  const schemas = numbered((index) => `llm.tools.${index}.tool.json_schema`);
  return toolNames(schemas.length ? schemas : numbered((index) => `llm.request.functions.${index}.name`).map((name) => ({ name })));
}

const folded = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
/** The same tool, also when one name has a prefix or is written in another style. */
function sameTool(a: string, b: string) {
  const [x, y] = [folded(a), folded(b)];
  return x === y || (Boolean(x && y) && (x.endsWith(y) || y.endsWith(x)));
}

const time = (span: ToolSpan) => startTime(span) ?? 0;
const isModel = (span: ToolSpan) => MODEL_TYPES.test(span.spanType ?? "") && !partialChunk(span);
const inOrder = <S extends ToolSpan>(spans: S[]) => [...spans].sort((a, b) => time(a) - time(b));

/** The first model call in a run that asked for a tool its agent does not have, or null. */
export function findUnknownTool(spans: ToolSpan[]): UnknownTool | null {
  const ordered = inOrder(spans);
  const models = ordered.filter(isModel);
  const results = new Map<string, Result[]>();
  const answeredIn = (span: ToolSpan) => results.get(span.spanId) ?? results.set(span.spanId, resultsIn(span.input)).get(span.spanId)!;
  for (const [index, asking] of models.entries()) {
    for (const call of callsIn(asking)) {
      let result: Result | undefined, until = Infinity;
      for (const later of models.slice(index + 1)) {
        if (!later.input?.includes(call.id ?? call.name)) continue;
        result = answeredIn(later).findLast((item) => (call.id ? item.id === call.id : item.name === call.name));
        if (result) { until = time(later); break; }
      }
      // A step for the call says itself how it went. Some libraries write more around the name, as in tool: 'search'.
      if (ordered.some((span) => span.toolName && TOOL_TYPES.test(span.spanType ?? "") && time(span) >= time(asking) && time(span) <= until && sameTool(span.toolName, call.name))) continue;
      const offered = offeredTools(asking);
      if (offered?.includes(call.name)) continue;
      const refused = result !== undefined && saysUnknown(result.text, call.name);
      // Without a refusal, the call has to be missing from the whole list, and nothing may show that it went through.
      const missing = offered !== null && !offered.some((name) => sameTool(name, call.name)) && (result ? LOOKS_FAILED.test(result.text) : Boolean(call.id));
      if (refused || missing) return { spanId: asking.spanId, tool: call.name, offered };
    }
  }
  return null;
}

/**
 * The unknown tool that made an agent fail, for libraries that stop the run on it. The error has to say so. The OpenAI
 * Agents SDK raises the same error for other faults and its text can be withheld, so there the agent's own list decides.
 */
export function unknownToolBehind(spans: ToolSpan[], failing: ToolSpan): UnknownTool | null {
  if (isModel(failing) || TOOL_TYPES.test(failing.spanType ?? "")) return null;
  const asking = inOrder(spans).filter((span) => isModel(span) && !span.errorType).at(-1);
  if (!asking) return null;
  const agent = spans.find((span) => span.spanId === asking.parentSpanId);
  const listed = (parsed(agent?.metadata) as Value | null)?.tools;
  const tools = Array.isArray(listed) && listed.every((name) => text(name) && !isMaskedText(String(name))) ? (listed as string[]) : null;
  for (const call of callsIn(asking)) {
    const message = failing.errorMessage ?? "";
    const withheld = failing.errorType === "ModelBehaviorError" && tools !== null && !call.brokenInput
      && !/^transfer_to_/.test(call.name) && !tools.some((name) => sameTool(name, call.name));
    if (withheld || saysUnknown(message, call.name)) return { spanId: asking.spanId, tool: call.name, offered: offeredTools(asking) ?? tools };
  }
  return null;
}
