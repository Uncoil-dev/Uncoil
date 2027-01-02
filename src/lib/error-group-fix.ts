import { sanitizePromptLabel } from "./prompt-sanitize.ts";
import { isModelSpanType, isTimeoutEvidence, neverSent, TIMEOUT_WORDS } from "./delivery-uncertainty.ts";

/** A short cause and a one-line fix for a group of similar errors, worked out from its tool, type and message without any model call. */
export type GroupFix = {
  cause: string; fix: string; check?: string;
  /** The error only says that the call was turned down, and the reason is often a value from an earlier step. */
  vague?: boolean;
};

/** `spanType` and `modelId` are the step's recorded evidence of what kind of call it was; both are optional. */
type GroupFixInput = { traces?: number; recoveredTraces?: number; tool?: string; errorType?: string; message?: string; sample?: string; spanType?: string; modelId?: string };

/** The cause in one short title and line, where there is room for no more. `{step}` stands for the step's name. Without a line, the error's own words say more than we can. */
export type ShortFix = { title: string; line?: string };

type Rule = {
  test: RegExp; when?: (tool: string, billing?: BillingKind) => boolean; fix: (tool: string, billing?: BillingKind) => GroupFix;
  /** `harmless` is true for model calls and for steps that only read data. */
  short: (harmless: boolean, billing?: BillingKind) => ShortFix;
};

// A name that carries a provider word but is not a bare model id is a business tool when the span does not say it is a model call.
const PROVIDER_WORD = /gpt|gemini|claude|openai|anthropic/i;
const BUSINESS_WORD = /(?:^|[^a-z])(?:invoice|invoices|billing|refund|report|sender|payment|charge|receipt|order|customer|account|subscription|checkout|payout)(?:[^a-z]|$)/i;
const SDK_MODEL_ERROR = /^(?:openai|anthropic)\.|APIStatusError|InsufficientQuota|RateLimitError/;

// Model id shapes that no business tool name has: fine-tune prefix, vendor.model, and family plus a spaced or underscored version (a hyphen form like gpt-4-refund stays weak).
const STRONG_MODEL_NAME = /^(?:ft:(?:gpt|chatgpt|claude|gemini|llama|mistral|open-mistral|babbage|davinci|o\d)|(?:[a-z]{2}\.)?(?:anthropic|openai|meta|amazon|cohere|mistral|ai21|deepseek|google)\.(?:claude|gpt|llama|titan|nova|command|mistral|mixtral|j2|jamba|gemini|deepseek)|(?:gpt|chatgpt|claude|gemini|gemma|llama|mistral|mixtral|deepseek|grok)[_ ]+\d)/i;

/** What a step's recorded evidence says about whose account a billing refusal belongs to. `neutral` asks for advice that names no account owner. */
export type BillingKind = { kind: "model_call" | "business_operation" | "unknown"; reason: string; neutral: boolean };
export type BillingInput = { tool?: string; toolName?: string; spanType?: string; modelId?: string; errorType?: string };

const TOOL_SPAN = /^(?:tool_call|tool)$/i;

/**
 * The one place that decides if a billing refusal came from a model call or a business operation.
 * An explicit span type wins: a tool span stays a business operation even with a model id attached,
 * and a provider word in a tool name never proves provider billing. Without a span type, a model id
 * or a recognised model name means a model call, and anything else is unknown.
 */
export function billingEvidence(span: BillingInput): BillingKind {
  const name = (span.tool ?? span.toolName ?? "").trim();
  const type = (span.spanType ?? "").trim();
  if (TOOL_SPAN.test(type)) return { kind: "business_operation", neutral: !name || PROVIDER_WORD.test(name), reason: "The step is recorded as a tool call, so a model id on it does not make it a model request." };
  if (isModelSpanType(type)) return { kind: "model_call", neutral: false, reason: "The step is recorded as a model call." };
  const modelId = span.modelId?.trim();
  if (modelId) {
    // Without a model span type a model id is only supporting evidence: a differently named tool is a business operation.
    const sameAsId = name.toLowerCase() === modelId.toLowerCase();
    const looksLikeModel = STRONG_MODEL_NAME.test(name) || (MODEL_STEP.test(name) && !BUSINESS_WORD.test(words(name)));
    if (!name || sameAsId || looksLikeModel) return { kind: "model_call", neutral: false, reason: "The step records a model id and is named like it." };
    return { kind: "business_operation", neutral: PROVIDER_WORD.test(name), reason: "The step has a model id but no model span type, and its name is a different tool." };
  }
  if (!name) return { kind: "model_call", neutral: false, reason: "The step has no name." };
  const model = { kind: "model_call" as const, neutral: false, reason: "The step name is a model id." };
  if (!PROVIDER_WORD.test(name)) return MODEL_STEP.test(name) ? model : { kind: "unknown", neutral: false, reason: "The step name does not show a model call." };
  // Only a name is known: a recognised model id stays a model call even beside a business word.
  if (STRONG_MODEL_NAME.test(name)) return model;
  if (BUSINESS_WORD.test(words(name)) || (!MODEL_STEP.test(name) && !SDK_MODEL_ERROR.test(span.errorType ?? ""))) {
    return { kind: "business_operation", neutral: true, reason: "The step name looks like a business operation." };
  }
  return MODEL_STEP.test(name) ? model : { kind: "unknown", neutral: false, reason: "The evidence is not enough to name an account." };
}

// Error groups name a model step by its model id; a step with no name is a model call too.
export const MODEL_STEP = /^$|^(?:(?:openai|anthropic|google|meta-llama|mistralai|deepseek|qwen|x-ai|cohere|bedrock|azure|vertex_ai|openrouter|groq|together|fireworks)\/|(?:gpt|chatgpt|claude|gemini|gemma|llama|mistral|mixtral|codestral|deepseek|qwen|grok|phi)-?\d|(?:gpt|chatgpt|claude|gemini|mistral|deepseek|grok)-(?:oss|image|instant|sonnet|opus|haiku|pro|flash|nano|mini|turbo|chat|coder|reasoner|large|medium|small|tiny|nemo|beta|vision|latest)\b|o\d(?:-(?:mini|preview|pro|high|medium|low)\b|$)|command-(?:r|a|light|nightly)\b|text-(?:davinci|embedding)\b)/i;

// Every rule asks the same question of the same evidence: billingEvidence reads span type, model id and name once.
// An explicit tool span is never a model call, and an explicit model span always is.
const isModelStep = (billing?: BillingKind) => billing?.kind === "model_call";

export const VERIFY_WRITE = "For writes, check the original request status first. If the outcome is unknown, stop for review. Reuse the original idempotency key only if the service supports it.";

/** What to show instead of any generated action when a write may already have happened. */
export const UNCERTAIN_WRITE_ADVICE = `Do not run this step again yet. ${VERIFY_WRITE}`;

// Safety is never inferred from a tool name: retries are only offered for operations documented as read-only.
const READ_ONLY = "operations documented as read-only";
const possessive = (tool: string) => (tool ? `${tool}'s` : "the step's");

// A name that starts like a read and has no write word anywhere gets shorter timeout and rate limit advice.
// It still says to verify side effects, because the name alone does not prove the call is read-only.
const READ_NAME = /^(?:get|list|search|fetch|lookup|read|retrieve)_/i;
const WRITE_WORD = /(?:^|_)(?:or|and|create|update|upsert|delete|remove|set|put|post|send|write|charge|pay|payment|refund|cancel|submit|insert|add|book|transfer|execute|run|trigger|notify|email|mark|reserve|claim|pop|publish|start|deploy|sync|issue|grant|apply|enqueue|dequeue|lock|acquire|next)(?:_|$)/i;
// Camel case and any separator count as word breaks, so get_orCreate or lookup_user-delete are not read as reads.
const words = (name: string) => name.replace(/([a-z\d])([A-Z])/g, "$1_$2").replace(/[^A-Za-z\d]+/g, "_");
export const readsData = (tool: string) => READ_NAME.test(tool) && !WRITE_WORD.test(words(tool).replace(READ_NAME, ""));
const READ_SIDE_EFFECTS = "If it has side effects, check the original request status first and confirm idempotency before repeating it.";

// A rejected call usually did not run, but that is confirmed from the trace before a write is repeated.
const argumentFix = (tool: string) => `Validate the arguments in an example trace with ${possessive(tool)} parameter schema. For writes, check the original request status with the provider before another attempt. Do not rerun it with the same arguments. Return only the invalid field and expected type to the model.`;

const AT_MOST_ONCE = "Match the original request ID against the provider log. Confirm the operation completed at most once.";

// A bare number counts as an HTTP status only beside status wording, so amounts, counts and ids such as "amount 500" do not.
const STATUS_WORDS = String.raw`too many requests|payment required|unauthori[sz]ed|forbidden|not found|internal|bad gateway|service unavailable|gateway time-?out|overloaded|server error`;
const NOT_STATUS = String.raw`[.,]\d|[\s-]*(?:tokens?|ms|requests?|bytes|chars?|items?|rows?|records?|results?|units?|cents?|usd|eur|gbp|dollars?|orders?|invoices?|users?|customers?|lines?|words?|characters?|files?|pages?|messages?|seconds?|points?|accounts?|%)`;
const status = (codes: string) =>
  String.raw`(?:\b(?:HTTP(?:\/[\d.]+)?|status(?:[\s_-]?code)?|code|returned|responded(?:\s+with)?|response|got|failed with)[\s:=#]*|\()(?:${codes})\b(?!${NOT_STATUS})|\b\w*error[\s:=#]*(?:${codes})\s*$|^(?:${codes})\s*$|\b(?:${codes})[\s:-]+(?:${STATUS_WORDS})\b`;

const OWN_FAILURE = new RegExp([
  status("401|403|407|429|500|502|503|504|529"),
  String.raw`^\s*(?:401|403|407|429|500|502|503|504|529)[\s:-]+(?=[a-z])(?!${NOT_STATUS}\b)`,
  String.raw`\bunauthori[sz]ed\b|\bforbidden\b|\b(?:invalid|incorrect|missing|expired|revoked)[\s_-](?:api[\s_-]?key|credentials)\b`,
  String.raw`\bECONNREFUSED\b|connection refused|\brate[\s_-]?limit|too many requests|\boverloaded\b|service unavailable|bad gateway|internal server error|\b(?:card|payment)(?: was)? declined\b|insufficient funds`,
].join("|"), "i");
const OWN_FAILURE_TYPE = /^(?:\w+\.)*(?:Auth(?:entication|orization)?|PermissionDenied|RateLimit|ServiceUnavailable|InternalServer|ConnectionRefused)(?:Error|Exception)?$/i;

/** True when the error itself says the called service refused or was down. An earlier step is then not where to look. */
export const failsByItself = (step: { errorType?: string; errorMessage?: string }) =>
  OWN_FAILURE_TYPE.test(step.errorType?.trim() ?? "") || OWN_FAILURE.test(step.errorType ?? "") || OWN_FAILURE.test(step.errorMessage ?? "");

const MAY_HAVE_RUN = "It may still have gone through. Check that before you run it again.";
const REJECTED: ShortFix = { title: "{step} rejected what it was given" };

/** Advice for a request that never left: nobody accepted the connection, or a proxy would not open it. */
const NEVER_SENT: Record<"refused" | "proxy", Omit<Rule, "test">> = {
  refused: {
    short: () => ({ title: "{step} couldn't connect: nothing accepted the connection", line: "Check that the service is up and the address is right. This request never arrived." }),
    fix: (tool) => ({ cause: `${tool || "A step"} could not connect, because nothing accepted the connection at that address. This request never arrived.`, check: "From the machine the agent runs on, open a connection to the same address and port and confirm it is accepted.", fix: `Check that the service is running and that the address and port are right in this environment. If ${tool || "the step"} makes more than one call, check what the earlier ones did before you run it again.` }),
  },
  proxy: {
    short: () => ({ title: "{step} was blocked by a proxy on the way out", line: "The network the agent runs in doesn't allow that address. The key is not the problem." }),
    fix: (tool) => ({ cause: `A proxy between ${tool || "the step"} and the service refused to open the connection. The service never saw this request, so its key is not the problem.`, check: "From the machine the agent runs on, open a connection to the same address and confirm the proxy lets it through.", fix: "Allow this address in the network or proxy settings of the place the agent runs, or check the proxy's own sign-in. Code changes won't help unless the address itself is wrong." }),
  },
};

const DELIVERY_RULES: Rule[] = [
  {
    test: new RegExp(String.raw`${TIMEOUT_WORDS}|\b(?:HTTP|status|code)[\s:/]*408\b|\b408\s+request\s+time`, "i"),
    short: (harmless) => ({ title: "{step} hit a timeout", line: harmless ? "Try again, or give it more time." : MAY_HAVE_RUN }),
    fix: (tool) => ({ cause: `${tool || "A step"} hit a timeout. A timeout does not show the call failed.`, check: "Compare the next matching calls with the timeout. Check that they finish within the deadline without extra attempts.", fix: readsData(tool)
      ? `Check in an example trace whose time limit ran out: ${possessive(tool)} own, or that of a service it calls. If ${tool} only reads data, retry it once within the remaining time budget. ${READ_SIDE_EFFECTS}`
      : `Check in an example trace whose time limit ran out: ${possessive(tool)} own, or that of a service it calls. Retry only ${READ_ONLY}, within the remaining time budget. ${VERIFY_WRITE}` }),
  },
  {
    test: /ECONNRESET|ECONNREFUSED|connection (reset|refused|error|closed)|could not reach|network (?:error|request failed)|fetch failed|failed to fetch|request aborted|socket hang up|\bENOTFOUND|getaddrinfo|ECONNABORTED|EPIPE|EAI_AGAIN|connection lost|stream (?:terminated|closed)|closed (?:the )?stream|response (?:was )?(?:lost|not received)|never received (?:a )?response|connection (?:dropped|interrupted)|empty reply/i,
    short: (harmless) => ({ title: "{step} couldn't connect", line: harmless ? "Check that the service is up and the address is right." : MAY_HAVE_RUN }),
    fix: (tool) => ({ cause: `${tool || "A step"} reported a network connection failure. It does not show whether the request arrived.`, check: AT_MOST_ONCE, fix: `Check the endpoint and service health from the agent host. ${VERIFY_WRITE}` }),
  },
  {
    test: new RegExp(`${status("500|502|503|504|529")}|overloaded|service unavailable|bad gateway|internal server error`, "i"),
    short: (harmless) => ({ title: "The service behind {step} had an error", line: harmless ? "That is on their side. Try again later." : MAY_HAVE_RUN }),
    fix: (tool, billing) => ({ cause: "The service reported a server error or overload.", check: "Check the provider log for the original request and confirm that the next comparable calls succeed without extra writes.", fix: isModelStep(billing)
      ? `Check the upstream request log. Model calls cost money, so use bounded retries with backoff within a cost and time budget, and cap attempts at 3. ${VERIFY_WRITE}`
      : `Check the upstream request log. For ${READ_ONLY}, use bounded backoff. ${VERIFY_WRITE}` }),
  },
];

function deliveryRule(evidence: string): Omit<Rule, "test"> | undefined {
  const unsent = neverSent(evidence);
  return unsent ? NEVER_SENT[unsent] : DELIVERY_RULES.find((candidate) => candidate.test.test(evidence));
}

// Voice calls where the agent confirmed something whose tool failed. The caller was misinformed whatever the error was.
const TOLD_CALLER = /\bSaidDoneButFailed\b|The agent told the caller it was done\./;

function toldCallerFix(tool: string, known: GroupFix | null): GroupFix {
  return {
    cause: `${tool || "A tool"} failed, and the agent still told the caller it had worked.`,
    fix: `Have the agent confirm only after the tool returns success, and offer another option when it does not. Contact each affected caller, who believes it is done.${known ? ` For the failure itself: ${known.fix}` : ""}`,
    check: "Repeat the call with the tool failing, and check that the agent says so.",
  };
}

/** An error that says the agent used up the number of steps it may take. */
export const STEP_LIMIT = /max(?:imum)?[\s_-]?(?:number of )?(?:steps|iterations|turns)|\b(?:step|turn|iteration|recursion)[\s_-]?limit|GraphRecursionError/i;

// First match wins. Keep narrow causes above generic status codes.
const RULES: Rule[] = [
  {
    test: /expected (?:an? )?ISO (?:country )?code [a-z]{2,3},? got\b/i,
    short: () => REJECTED,
    fix: (tool) => ({ cause: `${tool || "The tool"} expected an ISO code and rejected the supplied value.`, fix: "Normalize the value to the ISO code required by the tool schema before calling it. Add a test that checks the exact argument sent and the returned result." }),
  },
  {
    test: new RegExp(String.raw`insufficient[\s_-]?(?:quota|credits?)|${status("402")}|billing (?:limit|quota|disabled|problem|error)|credit balance|out of credits|exceeded your current quota`, "i"),
    short: (_harmless, billing) => isModelStep(billing)
      ? { title: "The model account is out of credit or quota", line: "Check the account at the provider. Trying again won't help." }
      : { title: "{step} was refused over payment, credit or quota", line: "Check whose account it uses. Trying again won't help." },
    fix: (tool, billing) => billing?.neutral
      ? { cause: `${tool ? `A call to ${tool}` : "This step"} was rejected for billing or quota reasons.`, check: "Confirm whose account the quota belongs to, and that the next new request is accepted.", fix: `Find out whose account the quota belongs to before retrying, and do not replay a write. ${VERIFY_WRITE}` }
      : billing?.kind === "model_call"
      ? { cause: "The model provider account ran out of credit or quota.", check: "Confirm the account has available quota and the next scheduled request succeeds without a quota error.", fix: "Check the provider account and quota reset time. Top up only if the balance is exhausted and the spend is approved. Do not retry this error with backoff, and alert on it so it doesn't stop runs silently." }
      : { cause: `${tool || "This step"} was refused for a payment, billing or quota reason.`, check: "Check with the provider that the refused operation was not recorded, and that the next new request is accepted.", fix: `Return the refusal to the agent as a normal result, and check the account or payment details ${tool} uses. The error does not show whose quota ran out: find the provider and account in an example trace before changing any customer billing. Do not retry until that is fixed. ${VERIFY_WRITE}` },
  },
  {
    test: new RegExp(String.raw`${status("429")}|rate[\s_-]?limit|too many requests|tokens per minute|requests per minute`, "i"),
    short: () => ({ title: "The service behind {step} limits how often you can call it", line: "Make fewer calls at once, and wait before you try again." }),
    fix: (tool, billing) => ({ cause: `The service behind ${tool || "this step"} rate-limited the request.`, check: "Compare 429s per request at similar traffic before and after the change. Check that retries did not increase.", fix: isModelStep(billing)
      ? `Reduce concurrency. Check the response in an example trace of ${tool || "this step"} for a Retry-After or limit header. Model calls cost money, so use bounded retries with backoff within a cost and time budget, honor Retry-After, and cap attempts at 3. ${VERIFY_WRITE}`
      : readsData(tool)
      ? `Reduce concurrency. Check the response in an example trace of ${tool} for a Retry-After or limit header. If ${tool} only reads data, use exponential backoff and honor Retry-After. ${READ_SIDE_EFFECTS}`
      : `Reduce concurrency. Check the response in an example trace of ${tool || "this step"} for a Retry-After or limit header. For ${READ_ONLY}, use exponential backoff and honor Retry-After. ${VERIFY_WRITE}` }),
  },
  {
    test: /context[\s_-]?length|maximum context|too many tokens|prompt is too long|context window|token limit/i,
    short: () => ({ title: "The prompt got too long for the model", line: "Shorten old messages and long tool results before each call." }),
    fix: () => ({ cause: "The prompt grew past the model's context window.", fix: "Trim or summarise older messages and long tool results before each model call, and cap how much history the agent keeps." }),
  },
  {
    test: new RegExp(String.raw`${status("401|403")}|unauthori[sz]ed|forbidden|(?:invalid|incorrect)[\s_-]?api[\s_-]?key|authentication`, "i"),
    short: () => ({ title: "{step} was refused: the key or token didn't work", line: "It is missing, wrong, expired or lacks access. Check the key the agent uses." }),
    fix: () => ({ cause: "A call was rejected because the key or token is missing, wrong or lacks access.", check: "Call a read-only endpoint with the key the agent loads in this environment and confirm it returns a 200.", fix: "Check the API key the agent loads in this environment, and that it has access to this model or endpoint." }),
  },
  {
    test: /permission denied/i,
    short: () => ({ title: "{step} wasn't allowed to do that" }),
    fix: (tool) => ({ cause: `${tool || "A step"} tried something it has no permission for, such as a file, a table or a service.`, check: "Run the same operation in a test environment as the user or role the agent runs as, and confirm it is allowed.", fix: "Check which user, role or key the agent runs as in this environment, and give it only the access this step needs." }),
  },
  {
    test: /\b(?:malformed|invalid|bad)\b[\w\s]{0,20}\barguments?\b|\barguments?\b[^.\n]{0,40}\b(?:not valid JSON|malformed|could not be parsed|failed to parse)/i,
    short: () => REJECTED,
    fix: (tool) => ({ cause: `${tool || "A tool"} rejected its arguments as malformed or invalid.`, check: "Test the rejected input against the schema without calling the live tool. Confirm that valid input passes and the original invalid input is rejected.", fix: argumentFix(tool) }),
  },
  {
    test: /invalid json|json[\s_.-]?(?:parse|decode|syntax)|unexpected end of json|unexpected token|parse error|could not parse|failed to parse|invalid syntax/i,
    short: (_harmless, billing) => isModelStep(billing)
      ? { title: "The code couldn't read the model's answer", line: "Ask the model for JSON only, and check the answer before the code uses it." }
      : { title: "{step} couldn't read the text it got" },
    fix: (tool, billing) => isModelStep(billing)
      ? { cause: "The model returned text that the code could not parse.", check: "Run the parser on the recorded model output in a test. Confirm it rejects that output with a clear error and accepts valid output.", fix: "Ask for structured output (JSON mode or a tool schema) and validate it, re-asking the model once when it doesn't match." }
      : { cause: `${tool} reported text it could not parse.`, check: "Feed the recorded arguments or response to the parser in a test without calling the live tool. Confirm it returns a clear error instead of crashing.", fix: `Open an example trace and check whether ${tool} failed on its arguments or on a service response. Validate that input before parsing, and return a clear error instead of crashing. An unreadable response does not show that the call failed. ${VERIFY_WRITE}` },
  },
  {
    test: new RegExp(String.raw`not[\s_-]?found|${status("404")}|does not exist|no such`, "i"),
    short: () => ({ title: "{step} couldn't find what it was asked for" }),
    fix: (tool) => ({ cause: `${tool || "A step"} was asked for something that doesn't exist.`, vague: true, fix: `Return a plain "not found" result from ${tool || "the tool"} that the model can read and recover from, and check the id with the user before calling it.` }),
  },
  {
    test: /validation|invalid (argument|parameter|input)|schema|required (field|property)|missing (field|argument|parameter)/i,
    short: () => REJECTED,
    fix: (tool) => ({ cause: `${tool || "A tool"} rejected the arguments it was called with.`, check: "Test the rejected input against the schema without calling the live tool. Confirm that valid input passes and the original invalid input is rejected.", fix: argumentFix(tool) }),
  },
  {
    test: /unknown tool|tool .*not (found|available)|no tool named|function .*not (found|defined)/i,
    short: () => ({ title: "The model called a tool your agent doesn't have", line: "The tools the model is told about and the ones in the code don't match." }),
    fix: () => ({ cause: "The model called a tool that the agent doesn't have.", fix: "Make the tool list sent to the model match the tools the agent registers, and handle unknown tool names with a clear message." }),
  },
  {
    test: STEP_LIMIT,
    short: () => ({ title: "The agent hit its step limit before it was done", line: "Look for a step it keeps repeating. Raise the limit only after that." }),
    fix: () => ({ cause: "The agent hit its step limit without finishing.", fix: "Look for a repeated step in an example trace, give the agent a stop condition, and only then raise the limit." }),
  },
  {
    test: /content[\s_-]?(?:filter|policy)|safety (?:system|filter|policy)|flagged by (?:the )?(?:content|safety|moderation)|moderation (?:filter|policy)|(?:model|assistant) (?:refused|declined) to (?:answer|comply|respond)|refused to (?:answer|comply)/i,
    when: (_tool, billing) => isModelStep(billing),
    short: () => ({ title: "The model provider blocked the request or the answer", line: "Check what in the request set off the block." }),
    fix: () => ({ cause: "The model provider blocked the request or answer.", fix: "Check which input triggers the block in an example trace, and handle a refusal as a normal result instead of a crash." }),
  },
  {
    test: /refus(?:ed|al)/i,
    when: (tool, billing) => Boolean(tool) && !isModelStep(billing),
    short: () => ({ title: "{step} refused the request" }),
    fix: (tool) => ({ cause: `${tool} refused the request, for example for a payment or business rule.`, vague: true, check: "Check with the service that the refused operation was not recorded, and that the next new request is handled as expected.", fix: `Return the refusal to the agent as a normal result and check the rule or account ${tool} applies. Do not retry until that is understood. ${VERIFY_WRITE}` }),
  },
];

// Coding agent plugins describe a failed shell step as "<program> exited with code N: <first error line>".
const SHELL_STEP = /^([\w.+-]{1,40}) (?:exited with code (\d{1,3})|failed|was not allowed to run)(?::\s*([\s\S]*))?$/;
const GUIDE = "CLAUDE.md (or AGENTS.md)";
/** Text captured from an error message, scrubbed of credentials and flattened to one short line. */
const fragment = (text: string | undefined) => sanitizePromptLabel(text ?? "", 80);

type ShellRule = { test: RegExp; fix: (program: string, match: RegExpMatchArray) => GroupFix };

const SHELL_RULES: ShellRule[] = [
  {
    test: /Missing script:\s*"?([\w:.-]+)"?/i,
    fix: (_, m) => ({ cause: `The agent ran a package script, but there is no "${fragment(m[1])}" script in package.json.`, fix: `Add a "${fragment(m[1])}" script, or write in ${GUIDE} which command the agent should run instead.` }),
  },
  {
    test: /(?:^|:\s)([\w.+-]+): (?:command )?not found|'([\w.+-]+)' is not recognized/i,
    fix: (_, m) => ({ cause: `The command "${fragment(m[1] ?? m[2])}" named in the error was not found on the machine running the tool.`, fix: `Check that the tool and its PATH are set up where the agent runs, or write in ${GUIDE} which command to use instead. Do not install a package solely because an error message names it.` }),
  },
  {
    test: /(?:cannot access|cannot open|can't open|no such file or directory|ENOENT)[^']*?(?:'([^']+)')?/i,
    fix: (program, m) => {
      // Text from the error is untrusted: it is scrubbed, and a capture with spaces (prose, not a path) is not repeated.
      const captured = fragment(m[1] ?? /'([^']+)'/.exec(m.input ?? "")?.[1]);
      const path = captured && !/\s/.test(captured) ? captured : "";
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
  const [, rawProgram, code, line = ""] = step;
  const program = fragment(rawProgram);
  if (/was not allowed to run/.test(message)) return { cause: `Your permission settings blocked ${program}.`, fix: `Allow ${program} in .claude/settings.json if it's safe there, or write in ${GUIDE} what the agent should do instead.` };
  for (const rule of SHELL_RULES) {
    const match = line.match(rule.test);
    if (match) return rule.fix(program, match);
  }
  if (!line && code) return { cause: `${program} stopped with exit code ${code}, and the plugin sent no error line.`, fix: "Update the Uncoil plugin so failed steps include their first error line, or open the step in your terminal history." };
  return null;
}

const ruleFor = (evidence: string, tool: string, billing: BillingKind) =>
  RULES.find((candidate) => candidate.test.test(evidence) && (!candidate.when || candidate.when(tool, billing)));

/** Cause and one-line fix for an error group, or null when no rule matches (the group then shows no fix line). */
export function suggestGroupFix(group: GroupFixInput): GroupFix | null {
  const evidence = [group.errorType, group.message, group.sample].filter(Boolean).join(" ");
  const delivery = deliveryRule(evidence);
  // Control and format characters become spaces so a tool name cannot add lines or hidden text to the advice.
  const tool = sanitizePromptLabel(group.tool ?? "", 60);
  const billing = billingEvidence({ ...group, tool });
  if (group.traces && group.recoveredTraces === group.traces) {
    const cause = "Every affected run finished after this error.";
    if (delivery) return { cause, check: AT_MOST_ONCE, fix: `Run completion does not show whether this call took effect. ${VERIFY_WRITE}` };
    // A retry that finished does not rule out that the first attempt also wrote.
    if (tool && !isModelStep(billing) && !readsData(tool)) {
      return { cause, check: AT_MOST_ONCE, fix: `The original attempt may also have taken effect, so a finished run does not show a single write. ${VERIFY_WRITE} Then check the added time and cost before changing retry behavior.` };
    }
    return { cause, fix: "Check the added time and cost before changing retry behavior." };
  }

  if (!evidence) return null;
  // Only coding agent plugins send tool_error with this message shape; app agents keep the general rules below.
  const shell = group.errorType === "tool_error" && group.message ? shellStepFix(group.message) : null;
  if (shell) return shell;
  const rule = delivery ?? ruleFor(evidence, tool, billing);
  const known = rule ? rule.fix(tool, billing) : null;
  return TOLD_CALLER.test(evidence) ? toldCallerFix(tool, known) : known;
}

/** A recorded step, in the shape the trace views and the fix prompt both hold. */
export type StepFixInput = { toolName?: string; modelId?: string; spanType?: string; errorType?: string; errorMessage?: string; timedOut?: boolean };

// One timeout test for every view of a step, so DEADLINE_EXCEEDED reads the same in all of them.
const stepGroup = (step: StepFixInput) => ({ tool: step.toolName || step.modelId || "", errorType: isTimeoutEvidence(step) ? "Timeout" : step.errorType, message: step.errorMessage, spanType: step.spanType, modelId: step.modelId });

/** The fix for one failed step. The step box and the copied prompt both call this, so they state the same cause and fix. */
export const suggestStepFix = (step: StepFixInput): GroupFix | null => suggestGroupFix(stepGroup(step));

const firstSentence = (text: string) => /^.*?[.!?](?=\s+[A-Z]|$)/.exec(text)?.[0] ?? text;

const MAX_LINE = 110;
const shortEnough = (line: string) => (line.length <= MAX_LINE ? line : undefined);

/** The short title and line for the rule that suggestStepFix applies to this step, or null when none does. */
export function shortStepFix(step: StepFixInput): ShortFix | null {
  const group = stepGroup(step);
  const evidence = [group.errorType, group.message].filter(Boolean).join(" ");
  const shell = group.errorType === "tool_error" && group.message ? shellStepFix(group.message) : null;
  if (shell) return { title: firstSentence(shell.cause).replace(/\.$/, ""), line: shortEnough(firstSentence(shell.fix)) };
  const tool = sanitizePromptLabel(group.tool, 60);
  const billing = billingEvidence({ ...group, tool });
  const rule = deliveryRule(evidence) ?? ruleFor(evidence, tool, billing);
  return rule ? rule.short(isModelStep(billing) || readsData(tool), billing) : null;
}
