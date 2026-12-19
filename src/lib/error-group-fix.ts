/** A short cause and a one-line fix for a group of similar errors, worked out from its tool, type and message without any model call. */
export type GroupFix = { cause: string; fix: string };

type GroupFixInput = { traces?: number; recoveredTraces?: number; tool?: string; errorType?: string; message?: string; sample?: string };

type Rule = { test: RegExp; fix: (tool: string) => GroupFix };

// Error groups name a model step by its model id; a step with no name is a model call too.
export const MODEL_STEP = /^$|^(?:(?:openai|anthropic|google|meta-llama|mistralai|deepseek|qwen|x-ai|cohere|bedrock|azure|vertex_ai|openrouter|groq|together|fireworks)\/|(?:gpt|chatgpt|claude|gemini|gemma|llama|mistral|mixtral|codestral|deepseek|qwen|grok|phi)-?\d|(?:gpt|chatgpt|claude|gemini|mistral|deepseek|grok)-[a-z]|o\d(?:-|$)|command-(?:r|a|light|nightly)\b|text-(?:davinci|embedding)\b)/i;

export const VERIFY_WRITE = "For writes, check the original request status first. If the outcome is unknown, stop for review. Reuse the original idempotency key only if the service supports it.";

/** What to show instead of any generated action when a write may already have happened. */
export const UNCERTAIN_WRITE_ADVICE = `Do not run this step again yet. ${VERIFY_WRITE}`;

const DELIVERY_RULES: Rule[] = [
  {
    test: /timed?[\s_-]?out|timeout|ETIMEDOUT|deadline exceeded|\b(?:HTTP|status|code)[\s:/]*408\b|\b408\s+request\s+time/i,
    fix: (tool) => ({ cause: `${tool || "A step"} took longer than its time limit.`, fix: `Check later attempts before adding retries. For a safe read, bound retries by the remaining time budget. ${VERIFY_WRITE}` }),
  },
  {
    test: /ECONNRESET|ECONNREFUSED|connection (reset|refused|error|closed)|could not reach|network (?:error|request failed)|fetch failed|failed to fetch|request aborted|socket hang up|ENOTFOUND|getaddrinfo|ECONNABORTED|EPIPE|EAI_AGAIN|connection lost|stream (?:terminated|closed)|closed (?:the )?stream/i,
    fix: (tool) => ({ cause: `${tool || "A step"} reported a network connection failure.`, fix: `Check the endpoint and service health from the agent host. ${VERIFY_WRITE}` }),
  },
  {
    test: /\b(500|502|503|504|529)\b(?![\s-]*(?:tokens?|ms|requests?|bytes|char))|overloaded|service unavailable|bad gateway|internal server error/i,
    fix: () => ({ cause: "The service reported a server error or overload.", fix: `Check the upstream request log. For safe reads, use bounded backoff. ${VERIFY_WRITE}` }),
  },
];

// First match wins. Keep narrow causes above generic status codes.
const RULES: Rule[] = [
  {
    test: /expected (?:an? )?ISO (?:country )?code [a-z]{2,3},? got\b/i,
    fix: (tool) => ({ cause: `${tool || "The tool"} expected an ISO code and rejected the supplied value.`, fix: "Normalize the value to the ISO code required by the tool schema before calling it. Add a test that checks the exact argument sent and the returned result." }),
  },
  {
    test: /insufficient[\s_-]?quota|\b402\b|billing|credit balance|out of credits|exceeded your current quota/i,
    fix: (tool) => MODEL_STEP.test(tool)
      ? { cause: "The model provider account ran out of credit or quota.", fix: "Top up or raise the spending limit with the model provider, then alert on this error so it doesn't stop runs silently." }
      : { cause: `${tool} was refused for a payment, billing or quota reason.`, fix: `Return the refusal to the agent as a normal result, and check the account or payment details ${tool} uses. ${VERIFY_WRITE}` },
  },
  {
    test: /\b429\b|rate[\s_-]?limit|too many requests|tokens per minute|requests per minute/i,
    fix: () => ({ cause: "The service rate-limited the request.", fix: `Reduce concurrency. For safe reads, use exponential backoff and honor Retry-After. ${VERIFY_WRITE}` }),
  },
  {
    test: /context[\s_-]?length|maximum context|too many tokens|prompt is too long|context window|token limit/i,
    fix: () => ({ cause: "The prompt grew past the model's context window.", fix: "Trim or summarise older messages and long tool results before each model call, and cap how much history the agent keeps." }),
  },
  {
    test: /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid[\s_-]?api[\s_-]?key|authentication|permission denied/i,
    fix: () => ({ cause: "A call was rejected because the key or token is missing, wrong or lacks access.", fix: "Check the API key the agent loads in this environment, and that it has access to this model or endpoint." }),
  },
  {
    test: /json|unexpected token|parse error|could not parse|failed to parse|invalid syntax/i,
    fix: () => ({ cause: "The model returned text that the code could not parse.", fix: "Ask for structured output (JSON mode or a tool schema) and validate it, re-asking the model once when it doesn't match." }),
  },
  {
    test: /not[\s_-]?found|\b404\b|does not exist|no such/i,
    fix: (tool) => ({ cause: `${tool || "A step"} was asked for something that doesn't exist.`, fix: `Return a plain "not found" result from ${tool || "the tool"} that the model can read and recover from, and check the id with the user before calling it.` }),
  },
  {
    test: /validation|invalid (argument|parameter|input)|schema|required (field|property)|missing (field|argument|parameter)/i,
    fix: (tool) => ({ cause: `The model called ${tool || "a tool"} with arguments it didn't accept.`, fix: `Tighten ${tool || "the tool"}'s parameter descriptions and return the validation message to the model so it can correct the call.` }),
  },
  {
    test: /unknown tool|tool .*not (found|available)|no tool named|function .*not (found|defined)/i,
    fix: () => ({ cause: "The model called a tool that the agent doesn't have.", fix: "Make the tool list sent to the model match the tools the agent registers, and handle unknown tool names with a clear message." }),
  },
  {
    test: /max(imum)?[\s_-]?(steps|iterations|turns)|step limit|iteration limit|recursion limit/i,
    fix: () => ({ cause: "The agent hit its step limit without finishing.", fix: "Look for a repeated step in an example trace, give the agent a stop condition, and only then raise the limit." }),
  },
  {
    test: /content[\s_-]?(filter|policy)|safety|refus(ed|al)|flagged/i,
    fix: () => ({ cause: "The model provider blocked the request or answer.", fix: "Check which input triggers the block in an example trace, and handle a refusal as a normal result instead of a crash." }),
  },
];

// Coding agent plugins describe a failed shell step as "<program> exited with code N: <first error line>".
const SHELL_STEP = /^([\w.+-]{1,40}) (?:exited with code (\d{1,3})|failed|was not allowed to run)(?::\s*([\s\S]*))?$/;
const GUIDE = "CLAUDE.md (or AGENTS.md)";

type ShellRule = { test: RegExp; fix: (program: string, match: RegExpMatchArray) => GroupFix };

const SHELL_RULES: ShellRule[] = [
  {
    test: /Missing script:\s*"?([\w:.-]+)"?/i,
    fix: (_, m) => ({ cause: `The agent ran a package script, but there is no "${m[1]}" script in package.json.`, fix: `Add a "${m[1]}" script, or write in ${GUIDE} which command the agent should run instead.` }),
  },
  {
    test: /(?:^|:\s)([\w.+-]+): (?:command )?not found|'([\w.+-]+)' is not recognized/i,
    fix: (_, m) => ({ cause: `${m[1] ?? m[2]} isn't installed where the agent runs.`, fix: `Install ${m[1] ?? m[2]}, or write in ${GUIDE} which command to use instead.` }),
  },
  {
    test: /(?:cannot access|cannot open|can't open|no such file or directory|ENOENT)[^']*?(?:'([^']+)')?/i,
    fix: (program, m) => {
      const path = m[1] ?? /'([^']+)'/.exec(m.input ?? "")?.[1];
      return { cause: `${program} looked for ${path ? `'${path}'` : "a file or folder"}, which isn't there.`, fix: `If the agent guessed the path, write the right folders in ${GUIDE}. If the file should exist, create it or ask the agent to.` };
    },
  },
  {
    test: /error TS\d+/,
    fix: () => ({ cause: "The TypeScript check found type errors after the agent's change.", fix: `Send the error to the agent to fix, and add "run the type check before you finish" to ${GUIDE}.` }),
  },
  {
    test: /\[rejected\]|non-fast-forward|fetch first/i,
    fix: () => ({ cause: "The push was rejected because the remote branch has commits the agent doesn't have.", fix: "Pull or fetch and merge the remote branch first, then push again. Never force-push a shared branch." }),
  },
  {
    test: /\bfail(?:ed|ing|s)?\b.*\btests?\b|\btests?\b.*\bfail|AssertionError|\bFAIL\b/i,
    fix: () => ({ cause: "Tests failed after the agent's change.", fix: "Send the failing test to the agent to fix. If the test itself is out of date, tell the agent so it updates the test instead." }),
  },
];

function shellStepFix(message: string): GroupFix | null {
  const step = SHELL_STEP.exec(message.trim());
  if (!step) return null;
  const [, program, code, line = ""] = step;
  if (/was not allowed to run/.test(message)) return { cause: `Your permission settings blocked ${program}.`, fix: `Allow ${program} in .claude/settings.json if it's safe there, or write in ${GUIDE} what the agent should do instead.` };
  for (const rule of SHELL_RULES) {
    const match = line.match(rule.test);
    if (match) return rule.fix(program, match);
  }
  if (!line && code) return { cause: `${program} stopped with exit code ${code}, and the plugin sent no error line.`, fix: "Update the Uncoil plugin so failed steps include their first error line, or open the step in your terminal history." };
  return null;
}

/** Cause and one-line fix for an error group, or null when no rule matches (the group then shows no fix line). */
export function suggestGroupFix(group: GroupFixInput): GroupFix | null {
  const evidence = [group.errorType, group.message, group.sample].filter(Boolean).join(" ");
  const delivery = DELIVERY_RULES.find((candidate) => candidate.test.test(evidence));
  if (group.traces && group.recoveredTraces === group.traces) {
    return { cause: "Every affected run finished despite this error.", fix: delivery ? `All affected runs recovered. Completion does not confirm the operation succeeded. ${VERIFY_WRITE}` : "All affected runs recovered. Check the added time and cost before changing retry behavior." };
  }

  if (!evidence) return null;
  // Only coding agent plugins send tool_error with this message shape; app agents keep the general rules below.
  const shell = group.errorType === "tool_error" && group.message ? shellStepFix(group.message) : null;
  if (shell) return shell;
  const tool = (group.tool ?? "").trim().slice(0, 60);
  const rule = delivery ?? RULES.find((candidate) => candidate.test.test(evidence));
  return rule ? rule.fix(tool) : null;
}
