/**
 * Reads a Claude Code or Codex session file (one JSON object per line) and
 * works out what each prompt cost at API list prices. Runs in the browser.
 */

import { cacheWritePrices, costFromTokens, fastModeRates, longPromptRates } from "../../../convex/modelPricing.ts";
import { models, money, type Model } from "./models.ts";

export type Agent = "claude-code" | "codex" | "unknown";

export type Call = {
  id: string;
  model?: string;
  /** Input tokens read at the full rate (not from cache). */
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  /** The part of cacheWrite that Claude keeps for an hour, which costs more. */
  cacheWriteLong?: number;
  output: number;
  subagent: boolean;
  /** Ran in fast mode, which costs more. */
  fast?: boolean;
  at?: number;
};

export type Turn = {
  index: number;
  prompt: string;
  startedAt?: number;
  endedAt?: number;
  calls: Call[];
  tools: string[];
  failedTools: number;
};

export type PricedTurn = Turn & {
  cost: number;
  unpriced: number;
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  biggestContext: number;
};

export type ModelUse = { model: string; pricedAs?: string; calls: number; cost: number; tokens: number };

export type Finding = { id: string; title: string; detail: string };

export type SessionReport = {
  agent: Agent;
  turns: PricedTurn[];
  totals: { cost: number; calls: number; tools: number; failedTools: number; freshInput: number; cacheRead: number; cacheWrite: number; output: number; unpricedCalls: number; subagentCost: number; startedAt?: number; endedAt?: number };
  models: ModelUse[];
  toolCounts: { name: string; count: number }[];
  findings: Finding[];
  skippedLines: number;
};

function ms(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const n = Date.parse(value);
  return Number.isNaN(n) ? undefined : n;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).filter(Boolean).join("\n");
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

type ClaudeUsage = Record<string, unknown>;

type Line = Record<string, unknown> & { type?: string };

function readLines(text: string): { lines: Line[]; skipped: number } {
  const lines: Line[] = [];
  let skipped = 0;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const value = JSON.parse(raw);
      if (value && typeof value === "object" && !Array.isArray(value)) lines.push(value);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { lines, skipped };
}

const sessionIdOf = (text: string) => /"sessionId"\s*:\s*"([^"]+)"/.exec(text)?.[1];

/**
 * Files of the session that is already open, such as its subagents or a newer copy of it, are added to it, without the lines
 * that are there already. When none of the files belong to that session, they replace it.
 */
export function addFiles(open: string, files: string[]): string {
  const id = sessionIdOf(open);
  const kept = files.some((file) => id !== undefined && sessionIdOf(file) === id) || files.every((file) => !file.trim()) ? [open] : [];
  const known = new Set(kept.flatMap((text) => text.split("\n")));
  for (const file of files) {
    const lines = file.split("\n");
    const added = lines.filter((line) => line.trim() && !known.has(line));
    if (added.length) kept.push(added.join("\n"));
    for (const line of lines) known.add(line);
  }
  return kept.join("\n");
}

export function detectAgent(lines: Line[]): Agent {
  for (const line of lines.slice(0, 50)) {
    if (line.type === "session_meta" || line.type === "turn_context" || line.type === "response_item" || line.type === "event_msg") return "codex";
    if ((line.type === "user" || line.type === "assistant") && typeof line.message === "object") return "claude-code";
  }
  return "unknown";
}

function isClaudePrompt(line: Line): boolean {
  if (line.type !== "user" || line.isMeta || line.isCompactSummary || line.isSidechain) return false;
  const content = (line.message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string") return !content.startsWith("<command-") && !content.startsWith("<local-command");
  return Array.isArray(content) && content.length > 0 && !content.some((p) => p?.type === "tool_result");
}

function newTurn(turns: Turn[], prompt: string, at?: number): Turn {
  const turn: Turn = { index: turns.length, prompt: prompt.trim(), startedAt: at, endedAt: at, calls: [], tools: [], failedTools: 0 };
  turns.push(turn);
  return turn;
}

function setUsage(call: Call, usage: ClaudeUsage) {
  call.freshInput = num(usage.input_tokens);
  call.cacheRead = num(usage.cache_read_input_tokens);
  call.cacheWrite = num(usage.cache_creation_input_tokens);
  call.cacheWriteLong = num((usage.cache_creation as Record<string, unknown> | undefined)?.ephemeral_1h_input_tokens);
  call.output = num(usage.output_tokens);
  call.fast = usage.speed === "fast";
}

/** The prompt that was being worked on at this time. */
const turnAt = (turns: Turn[], at = 0) => turns.findLast((turn) => (turn.startedAt ?? 0) <= at);

type ModelCallRecord = { type?: string; sent?: { model?: string; from?: { runs?: { agentId?: string }[] } }; came?: { usage?: ClaudeUsage | null } };

/**
 * The calls that summarize a conversation are in a file apart (subagents/model-calls/calls.jsonl.record), as a line with what
 * was sent, the request, and a line with the usage that came back. Each line names the one before it.
 */
function addSummaries(turns: Turn[], lines: Line[]) {
  const seen = new Set<unknown>();
  const sentBy = new Map<unknown, { model: string; subagent: boolean; at?: number }>();
  for (const line of lines) {
    const record = line.attachment as ModelCallRecord | undefined;
    const isRecord = record?.type === "model_call";
    const model = isRecord ? record.sent?.model : undefined;
    const sent = model ? { model, subagent: Boolean(record?.sent?.from?.runs?.[0]?.agentId), at: ms(line.timestamp) } : sentBy.get(line.parentUuid);
    if (!sent) continue;
    sentBy.set(line.uuid, sent);
    if (!isRecord || !record.came?.usage || seen.has(line.uuid)) continue;
    seen.add(line.uuid);
    const turn = turnAt(turns, sent.at) ?? turns[0] ?? newTurn(turns, "(before the first prompt)", sent.at);
    const call: Call = { id: String(line.uuid), model: sent.model, freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, subagent: sent.subagent, at: ms(line.timestamp) };
    setUsage(call, record.came.usage);
    turn.calls.push(call);
  }
}

function parseClaude(lines: Line[]): Turn[] {
  const turns: Turn[] = [];
  const calls = new Map<string, Call>();
  const toolTurn = new Map<string, Turn>();
  let current: Turn | undefined;
  for (const line of lines) {
    if (line.agentId === "model-calls") continue;
    const at = ms(line.timestamp);
    if (isClaudePrompt(line)) {
      current = newTurn(turns, textOf((line.message as { content?: unknown }).content), at);
      continue;
    }
    current ??= newTurn(turns, "(before the first prompt)", at);
    // A subagent's own file is read after the session, so its time says which prompt it worked for.
    const turn = (line.isSidechain ? turnAt(turns, at) : undefined) ?? current;
    if (at !== undefined) turn.endedAt = Math.max(turn.endedAt ?? at, at);
    const message = line.message as { id?: string; model?: string; usage?: Record<string, unknown>; content?: unknown } | undefined;
    if (line.type === "assistant" && message) {
      if (message.model === "<synthetic>") continue;
      const id = message.id ?? `line-${calls.size}`;
      let call = calls.get(id);
      if (!call) {
        call = { id, model: message.model, freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, subagent: Boolean(line.isSidechain), at };
        calls.set(id, call);
        turn.calls.push(call);
      }
      // Claude Code writes one line per content block and repeats the usage on each, so the last line wins.
      if (message.usage) setUsage(call, message.usage);
      for (const part of Array.isArray(message.content) ? message.content : []) {
        if (part?.type === "tool_use" && typeof part.name === "string") {
          turn.tools.push(part.name);
          if (typeof part.id === "string") toolTurn.set(part.id, turn);
        }
      }
    } else if (line.type === "user" && Array.isArray(message?.content)) {
      for (const part of message.content) {
        if (part?.type === "tool_result" && part.is_error) (toolTurn.get(part.tool_use_id) ?? turn).failedTools++;
      }
    }
  }
  addSummaries(turns, lines);
  return turns;
}

/**
 * What Claude Code itself says the session had cost when it last wrote that down, and when. It counts every call, so it shows
 * what the open files miss. Undefined when it says nothing, had a model without a price, or several sessions are open.
 */
function claudeOwnTotal(lines: Line[]): { cost: number; at: number } | undefined {
  const sessions = new Set<unknown>();
  let total: { cost: number; at: number } | undefined;
  let at = 0;
  for (const line of lines) {
    if (line.type === "cost-state") {
      sessions.add(line.sessionId);
      if (line.hasUnknownModelCost) return undefined;
      total = { cost: num(line.totalCostUSD), at };
    } else at = Math.max(at, ms(line.timestamp) ?? 0);
  }
  return sessions.size === 1 ? total : undefined;
}

function parseCodex(lines: Line[]): Turn[] {
  const turns: Turn[] = [];
  const byId = new Map<unknown, Turn>();
  let turn: Turn | undefined;
  let model: string | undefined;
  let lastTotal = -1;
  let started = false;
  for (const line of lines) {
    const p = (line.payload ?? {}) as Record<string, unknown>;
    const at = ms(line.timestamp);
    if (line.type === "turn_context" && typeof p.model === "string") model = p.model;
    if (line.type === "event_msg" && p.type === "task_started") {
      turn = newTurn(turns, "", at);
      if (p.turn_id) byId.set(p.turn_id, turn);
      started = true;
      continue;
    }
    if (line.type === "event_msg" && p.type === "user_message") {
      const text = String(p.message ?? "");
      if (!turn || (!started && turn.prompt)) turn = newTurn(turns, text, at);
      else if (!turn.prompt) turn.prompt = text.trim();
      started = false;
      continue;
    }
    if (!turn) continue;
    if (at !== undefined) turn.endedAt = at;
    if (line.type === "event_msg" && p.type === "item_completed") {
      // Codex 0.150 and newer log prompts and results this way instead of user_message and *_end events.
      const item = (p.item ?? {}) as Record<string, unknown>;
      if (item.type === "UserMessage" && Array.isArray(item.content)) turn.prompt ||= textOf(item.content.filter((part) => part?.type === "text")).trim();
      else if (item.source !== "user_shell" && ((typeof item.exit_code === "number" && item.exit_code !== 0) || item.status === "failed" || item.status === "declined")) (byId.get(p.turn_id) ?? turn).failedTools++;
      continue;
    }
    if (line.type === "event_msg" && p.type === "token_count") {
      const info = p.info as { last_token_usage?: Record<string, unknown>; total_token_usage?: Record<string, unknown> } | null | undefined;
      const last = info?.last_token_usage;
      if (!last) continue;
      // Codex repeats the same count after some events; an unchanged running total means nothing new was spent.
      const total = num(info?.total_token_usage?.total_tokens);
      if (total !== 0 && total === lastTotal) continue;
      lastTotal = total;
      // Codex counts tokens read from and written to the cache inside its input count.
      const input = num(last.input_tokens);
      const cacheRead = Math.min(input, num(last.cached_input_tokens));
      const cacheWrite = Math.min(input - cacheRead, num(last.cache_write_input_tokens));
      turn.calls.push({ id: `call-${turns.length}-${turn.calls.length}`, model, freshInput: input - cacheRead - cacheWrite, cacheRead, cacheWrite, output: num(last.output_tokens), subagent: false });
    } else if (line.type === "response_item" && (p.type === "function_call" || p.type === "custom_tool_call" || p.type === "local_shell_call")) {
      turn.tools.push(String(p.name ?? p.type));
    } else if (line.type === "event_msg" && /_end$/.test(String(p.type ?? "")) && typeof p.exit_code === "number" && p.exit_code !== 0) {
      turn.failedTools++;
    }
  }
  return turns;
}

/** Finds the list price for a model id as written in a session file, for example `claude-sonnet-4-6-20260101` or `gpt-5.4-codex`. */
export function priceFor(raw: string | undefined): Model | undefined {
  if (!raw) return undefined;
  const id = raw.toLowerCase().replace(/^.*\//, "").replace(/-\d{8}$/, "").replace(/@.*$/, "");
  let best: Model | undefined;
  for (const m of models) {
    if (id === m.id || (id.startsWith(m.id) && id[m.id.length] === "-")) {
      if (!best || m.id.length > best.id.length) best = m;
    }
  }
  return best;
}

export function callPrice(call: Call): number | undefined {
  const m = priceFor(call.model);
  if (!m || (call.fast && !fastModeRates(m.id).fastMode)) return undefined;
  const price = { pattern: m.id, inputPerM: m.input, outputPerM: m.output, cacheReadPerM: m.cached, ...cacheWritePrices(m.id, m.input), ...longPromptRates(m.id), ...fastModeRates(m.id) };
  const input = call.freshInput + call.cacheRead + call.cacheWrite;
  return costFromTokens(price, input, call.output, { read: call.cacheRead, write: call.cacheWrite, writeLong: call.cacheWriteLong }, true, call.fast);
}

function pct(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function analyzeSession(text: string): SessionReport {
  const { lines, skipped } = readLines(text);
  const agent = detectAgent(lines);
  const raw = agent === "codex" ? parseCodex(lines) : agent === "claude-code" ? parseClaude(lines) : [];
  const byModel = new Map<string, ModelUse>();
  const tools = new Map<string, number>();
  const totals: SessionReport["totals"] = { cost: 0, calls: 0, tools: 0, failedTools: 0, freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, unpricedCalls: 0, subagentCost: 0 };

  const turns: PricedTurn[] = raw
    .filter((t) => t.calls.length > 0 || t.tools.length > 0)
    .map((t, index) => {
      const priced: PricedTurn = { ...t, index, cost: 0, unpriced: 0, freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, biggestContext: 0 };
      for (const call of t.calls) {
        const price = callPrice(call);
        const name = call.model ?? "unknown model";
        const use = byModel.get(name) ?? { model: name, pricedAs: priceFor(call.model)?.name, calls: 0, cost: 0, tokens: 0 };
        use.calls++;
        use.tokens += call.freshInput + call.cacheRead + call.cacheWrite + call.output;
        if (price === undefined) priced.unpriced++;
        else {
          priced.cost += price;
          use.cost += price;
          if (call.subagent) totals.subagentCost += price;
        }
        byModel.set(name, use);
        priced.freshInput += call.freshInput;
        priced.cacheRead += call.cacheRead;
        priced.cacheWrite += call.cacheWrite;
        priced.output += call.output;
        priced.biggestContext = Math.max(priced.biggestContext, call.freshInput + call.cacheRead + call.cacheWrite);
      }
      for (const name of t.tools) tools.set(name, (tools.get(name) ?? 0) + 1);
      totals.cost += priced.cost;
      totals.calls += t.calls.length;
      totals.tools += t.tools.length;
      totals.failedTools += t.failedTools;
      totals.freshInput += priced.freshInput;
      totals.cacheRead += priced.cacheRead;
      totals.cacheWrite += priced.cacheWrite;
      totals.output += priced.output;
      totals.unpricedCalls += priced.unpriced;
      if (t.startedAt !== undefined) totals.startedAt = Math.min(totals.startedAt ?? t.startedAt, t.startedAt);
      if (t.endedAt !== undefined) totals.endedAt = Math.max(totals.endedAt ?? t.endedAt, t.endedAt);
      return priced;
    });

  return {
    agent,
    turns,
    totals,
    models: [...byModel.values()].sort((a, b) => b.cost - a.cost || b.calls - a.calls),
    toolCounts: [...tools.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    findings: [...findingsFor(turns, totals), ...(agent === "claude-code" ? missingFrom(turns, totals, claudeOwnTotal(lines)) : [])],
    skippedLines: skipped,
  };
}

/** Says how much of the session's cost is not in the open files. */
function missingFrom(turns: PricedTurn[], t: SessionReport["totals"], own: { cost: number; at: number } | undefined): Finding[] {
  if (!own || !turns.length || t.unpricedCalls) return [];
  const counted = turns.flatMap((turn) => turn.calls).reduce((sum, call) => sum + ((call.at ?? 0) <= own.at ? callPrice(call) ?? 0 : 0), 0);
  const missing = own.cost - counted;
  if (missing < 0.01 || missing < own.cost * 0.01) return [];
  return [{ id: "missing", title: `Another ${money(missing)} is not in this file`, detail: `Claude Code itself counted ${money(own.cost)} for this session. The calls behind subagents, conversation summaries (/compact), web searches and session titles are not in the session file, and a forked session's total includes the session it came from. Subagents and summaries are in the folder next to it with the same name. Open those files here too and they are added.` }];
}

function findingsFor(turns: PricedTurn[], t: SessionReport["totals"]): Finding[] {
  const out: Finding[] = [];
  if (!turns.length) return out;
  const top = [...turns].sort((a, b) => b.cost - a.cost)[0];
  if (turns.length > 1 && t.cost > 0 && top.cost / t.cost >= 0.3) {
    out.push({ id: "top-turn", title: `One prompt is ${pct(top.cost, t.cost)}% of the bill`, detail: `Prompt ${top.index + 1} made ${top.calls.length} model calls and ${top.tools.length} tool calls. Long back-and-forth on one ask is usually the agent retrying or reading too many files.` });
  }
  const input = t.freshInput + t.cacheRead + t.cacheWrite;
  if (input > 0) {
    const share = pct(t.cacheRead, input);
    out.push(share >= 70
      ? { id: "cache", title: `${share}% of input came from the cache`, detail: "Good. Cached input costs about a tenth of fresh input, which keeps long sessions affordable." }
      : { id: "cache", title: `Only ${share}% of input came from the cache`, detail: "Each call re-reads the conversation. Breaks longer than a few minutes, switching models or editing early context make the cache miss, so you pay full price again." });
  }
  const biggest = Math.max(...turns.map((x) => x.biggestContext));
  if (biggest >= 150_000) {
    out.push({ id: "context", title: `The context grew to ${Math.round(biggest / 1000)}K tokens`, detail: "Every call re-sends it. Starting a fresh session or compacting the conversation for a new task cuts the cost of each step." });
  }
  if (t.failedTools > 0) {
    out.push({ id: "failed-tools", title: `${t.failedTools} tool call${t.failedTools === 1 ? "" : "s"} failed`, detail: "Each failure costs a model call to read the error and try again. Repeated failures on the same command are worth fixing in the project setup." });
  }
  if (t.subagentCost > 0 && t.cost > 0) {
    out.push({ id: "subagents", title: `Subagents cost ${pct(t.subagentCost, t.cost)}% of the session`, detail: "Work handed to helper agents is billed too. It is counted in the prompt that started it." });
  }
  return out;
}
