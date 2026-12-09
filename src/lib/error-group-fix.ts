/** A short cause and a one-line fix for a group of similar errors, worked out from its tool, type and message without any model call. */
export type GroupFix = { cause: string; fix: string; /** Stable id of the rule that matched, so feedback applies to every group the same rule explains. */ rule: string };

type GroupFixInput = { tool?: string; errorType?: string; message?: string; sample?: string };

type Rule = { id: string; test: RegExp; fix: (tool: string) => Omit<GroupFix, "rule"> };

// First match wins, so narrower causes (quota, context length) sit above broader ones (429, 400).
const RULES: Rule[] = [
  {
    id: "quota",
    test: /insufficient[\s_-]?quota|\b402\b|billing|credit balance|out of credits|exceeded your current quota/i,
    fix: () => ({ cause: "The model provider account ran out of credit or quota.", fix: "Top up or raise the spending limit with the model provider, then alert on this error so it doesn't stop runs silently." }),
  },
  {
    id: "context-length",
    test: /context[\s_-]?length|maximum context|too many tokens|prompt is too long|context window|token limit/i,
    fix: () => ({ cause: "The prompt grew past the model's context window.", fix: "Trim or summarise older messages and long tool results before each model call, and cap how much history the agent keeps." }),
  },
  {
    id: "rate-limit",
    test: /\b429\b|rate[\s_-]?limit|too many requests|tokens per minute|requests per minute/i,
    fix: () => ({ cause: "The model provider rate-limited the agent.", fix: "Retry with exponential backoff that honours Retry-After, and lower how many runs call the model at once." }),
  },
  {
    id: "auth",
    test: /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid[\s_-]?api[\s_-]?key|authentication|permission denied/i,
    fix: () => ({ cause: "A call was rejected because the key or token is missing, wrong or lacks access.", fix: "Check the API key the agent loads in this environment, and that it has access to this model or endpoint." }),
  },
  {
    id: "timeout",
    test: /timed?[\s_-]?out|timeout|ETIMEDOUT|deadline exceeded/i,
    fix: (tool) => ({ cause: `${tool || "A step"} took longer than its time limit.`, fix: `Retry ${tool || "the step"} once with a short backoff, and give the model a clear "service is slow, try again" result instead of failing the run.` }),
  },
  {
    id: "connection",
    test: /ECONNRESET|ECONNREFUSED|connection (reset|refused|error|closed)|could not reach|network error|socket hang up|ENOTFOUND|getaddrinfo/i,
    fix: (tool) => ({ cause: `${tool || "A step"} could not reach the service it depends on.`, fix: `Retry ${tool || "the call"} on connection errors and check the service's address and health from where the agent runs.` }),
  },
  {
    id: "server-error",
    test: /\b(500|502|503|504|529)\b|overloaded|service unavailable|bad gateway|internal server error/i,
    fix: () => ({ cause: "The service behind this step had an outage or was overloaded.", fix: "Retry with backoff, and fall back to a second model or provider when the first one is overloaded." }),
  },
  {
    id: "parse",
    test: /json|unexpected token|parse error|could not parse|failed to parse|invalid syntax/i,
    fix: () => ({ cause: "The model returned text that the code could not parse.", fix: "Ask for structured output (JSON mode or a tool schema) and validate it, re-asking the model once when it doesn't match." }),
  },
  {
    id: "not-found",
    test: /not[\s_-]?found|\b404\b|does not exist|no such/i,
    fix: (tool) => ({ cause: `${tool || "A step"} was asked for something that doesn't exist.`, fix: `Return a plain "not found" result from ${tool || "the tool"} that the model can read and recover from, and check the id with the user before calling it.` }),
  },
  {
    id: "validation",
    test: /validation|invalid (argument|parameter|input)|schema|required (field|property)|missing (field|argument|parameter)/i,
    fix: (tool) => ({ cause: `The model called ${tool || "a tool"} with arguments it didn't accept.`, fix: `Tighten ${tool || "the tool"}'s parameter descriptions and return the validation message to the model so it can correct the call.` }),
  },
  {
    id: "unknown-tool",
    test: /unknown tool|tool .*not (found|available)|no tool named|function .*not (found|defined)/i,
    fix: () => ({ cause: "The model called a tool that the agent doesn't have.", fix: "Make the tool list sent to the model match the tools the agent registers, and handle unknown tool names with a clear message." }),
  },
  {
    id: "step-limit",
    test: /max(imum)?[\s_-]?(steps|iterations|turns)|step limit|iteration limit|recursion limit/i,
    fix: () => ({ cause: "The agent hit its step limit without finishing.", fix: "Look for a repeated step in an example trace, give the agent a stop condition, and only then raise the limit." }),
  },
  {
    id: "content-filter",
    test: /content[\s_-]?(filter|policy)|safety|refus(ed|al)|flagged/i,
    fix: () => ({ cause: "The model provider blocked the request or answer.", fix: "Check which input triggers the block in an example trace, and handle a refusal as a normal result instead of a crash." }),
  },
];

/** Cause and one-line fix for an error group, or null when no rule matches (the group then shows no fix line). */
export function suggestGroupFix(group: GroupFixInput): GroupFix | null {
  const text = [group.errorType, group.message, group.sample].filter(Boolean).join(" ");
  if (!text) return null;
  const tool = (group.tool ?? "").trim().slice(0, 60);
  const rule = RULES.find((candidate) => candidate.test.test(text));
  return rule ? { ...rule.fix(tool), rule: rule.id } : null;
}
