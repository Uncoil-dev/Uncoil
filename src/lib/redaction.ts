import { redactNumericParts } from "./diagnostic-tokens.ts";
import { redactJson, type JsonRules } from "./redaction-json.ts";
import { nameHint, neighbourHint, redactCards, redactPhones, type NumberHint } from "./redaction-numbers.ts";

export const DEFAULT_REDACTION_RULES = ["email", "phone", "credit_card", "api_key", "ssn"] as const;

export type RedactionRule = (typeof DEFAULT_REDACTION_RULES)[number];

const SECRET_LABEL = /(\b[\w-]{0,40}(?:passwords?|passwd|passphrases?|pwds?|private[_-]?key|credentials?|secrets?|token(?:s(?!["']?\s*[:=]\s*["']?\d+(?!\w)))?|api[_-]?key|cookie)["']?\s*[:=]\s*["']?)(?!\[REDACTED_[A-Z_]+\](?:["'\s,;}&#]|$))[^\s"',;&}#]+/gi;
const PRIVATE_FIELD = /(?:password|passwd|passphrase|pwd|private[_-]?key|credentials?|secret|token|api[_-]?key|authorization|cookie|signature|(?:^|[_-])sig)$/i;

const PATTERNS: Record<Exclude<RedactionRule, "phone" | "credit_card">, { pattern: RegExp; replacement: string }> = {
  email: { pattern: /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}/gi, replacement: "[REDACTED_EMAIL]" },
  api_key: {
    pattern: /(?:(?<![A-Za-z0-9])(?:whsec_[A-Za-z0-9]{20,}|rk_(?:test|live)_[A-Za-z0-9]{16,})|(?:uncoil|tracify)_sk_[A-Za-z0-9_\-.]{8,}|api[_-]?key[A-Za-z0-9_\-.]{8,}|(?:sk|pk)[_-](?:live|test|proj|ant)[_-][A-Za-z0-9_\-.]{3,}|(?<![A-Za-z0-9_])(?:sk|pk)[_-][A-Za-z0-9_\-.]{7,})/gi,
    replacement: "[REDACTED_API_KEY]",
  },
  ssn: { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_SSN]" },
};

function normalizeRules(rules: string[] | undefined): RedactionRule[] {
  const selected = DEFAULT_REDACTION_RULES.filter((rule) => rules?.includes(rule));
  return selected.length ? selected : [...DEFAULT_REDACTION_RULES];
}

function applyRule(value: string, rule: RedactionRule, selected: RedactionRule[] = [rule], hint?: NumberHint): string {
  if (rule === "credit_card") return redactCards(value, hint);
  if (rule === "phone") {
    const specific = (["ssn", "credit_card"] as const).filter((name) => selected.includes(name));
    return redactPhones(value, (match) => specific.reduce((current, name) => applyRule(current, name), match), hint);
  }
  if (rule === "email" && !value.includes("@")) return value;
  const { pattern, replacement } = PATTERNS[rule];
  if (rule === "api_key") {
    value = value.replace(/([?&][\w-]{0,40}(?:token|password|passwd|secret|key|sig|signature|credential)[\w-]{0,40}=)[^&\s"'#]+/gi, "$1[REDACTED_SECRET]");
    value = value.replace(pattern, replacement);
    return value.replace(SECRET_LABEL, "$1[REDACTED_SECRET]");
  }
  return value.replace(pattern, replacement);
}

export function redactString(value: string, rules?: string[]) {
  return redactText(value, normalizeRules(rules), true);
}

const MAX_NESTED_JSON = 8;

function redactText(value: string, selected: RedactionRule[], diagnostics: boolean, hint?: NumberHint, depth = 0): string {
  if (depth < MAX_NESTED_JSON) {
    const rules: JsonRules = {
      clean: (text, field) => redactText(text, selected, diagnostics, field, depth + 1),
      secret: (key, text, isNumber) => selected.includes("api_key") && isSecretField(key, text, isNumber) ? SECRET_MASK : undefined,
    };
    const json = redactJson(value, rules, hint);
    if (json !== undefined) return json;
  }
  return selected.reduce((current, rule) => {
    const apply = (part: string) => applyRule(part, rule, selected, hint);
    return diagnostics && (rule === "phone" || rule === "credit_card" || rule === "ssn")
      ? redactNumericParts(current, apply)
      : apply(current);
  }, value);
}

// Asks the plain-text rule about a short stand-in, so JSON fields and "name: value" text agree on what is a secret.
function isSecretField(key: string, value: string | null, isNumber: boolean) {
  if (value === "" || (value === null && /tokens$/i.test(key))) return false;
  const sample = value !== null && (isNumber || /^\d+$/.test(value)) ? "1" : "x";
  const text = `"${key.slice(-80)}":"${sample}"`;
  return text.replace(SECRET_LABEL, "") !== text;
}

export function redactRecord(value: Record<string, unknown>, rules?: string[], depth = 0): Record<string, unknown> {
  const selected = normalizeRules(rules);
  const ancestors = new WeakSet<object>();
  function clean(item: unknown, level: number, arrays: number, sensitive: boolean, hint?: NumberHint): unknown {
    if (sensitive && selected.includes("api_key") && item != null) return SECRET_MASK;
    if (arrays > 32) return "[REDACTED_DEEP]";
    if (typeof item === "string") return redactText(item, selected, !sensitive, sensitive ? "personal" : hint);
    if (!item || typeof item !== "object") return item;
    if (level > 8) return "[REDACTED_DEEP]";
    if (ancestors.has(item)) return "[REDACTED_CYCLE]";
    ancestors.add(item);
    try {
      if (Array.isArray(item)) return item.map((entry) => clean(entry, level, arrays + 1, sensitive, hint));
      const around = neighbourHint(Object.entries(item)) ?? hint;
      return Object.fromEntries(Object.entries(item).map(([key, entry]) => [
        key, clean(entry, level + 1, arrays, sensitive || PRIVATE_FIELD.test(key), nameHint(key, around)),
      ]));
    } finally {
      ancestors.delete(item);
    }
  }
  const result = clean(value, depth, 0, false);
  return typeof result === "object" && result !== null ? result as Record<string, unknown> : { value: result };
}

export function redactPayload(value: unknown, rules?: string[]) {
  return redactString(typeof value === "string" ? value : JSON.stringify(value ?? ""), rules);
}

// Name affixes are capped at 40 characters so a long run of word characters cannot
// cause quadratic backtracking.
// Stricter pass for public share pages. Specific secret shapes are masked first so
// the broad default rules (phone, card) never see or half-mask them.
const SHARE_MAX_DEPTH = 8;
const SENSITIVE_KEY = /secret|token|password|passwd|api[_-]?key|authorization|cookie/i;
const SECRET_MASK = "[REDACTED_SECRET]";

const SHARE_PATTERNS: { pattern: RegExp; replacement: string }[] = [
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
  { pattern: /\beyJ[\w-]{5,}\.eyJ[\w-]{5,}\.[\w-]{5,}/g, replacement: "[REDACTED_JWT]" },
  { pattern: /\bBearer\s+[\w.~+/=-]{6,}/gi, replacement: "Bearer [REDACTED_TOKEN]" },
  {
    pattern:
      /\b(?:sk-ant-[\w-]{10,}|sk-[\w-]{16,}|uncoil_sk_[\w-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[\w]{20,}|AKIA[0-9A-Z]{16}|xox[bp]-[\w-]{10,}|whsec_[\w]{16,})/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    pattern: /([?&](?:[\w-]{0,40}(?:token|password|passwd|secret|key|sig|signature)[\w-]{0,40})=)[^&\s"'#]+/gi,
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Plain-text "name: value" or "name=value" where the name looks like a credential.
    pattern: /((?:secret|password|passwd|api[_-]?key|auth[_-]?token|access[_-]?token)[\w-]{0,40}\s*[:=]\s*)(?!\[REDACTED)[^\s"',;&]+/gi,
    replacement: `$1${SECRET_MASK}`,
  },
  { pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, replacement: "[REDACTED_IP]" },
];

// Credential shapes scrubbed from text that is pasted into a coding agent. Each pattern matches a whole
// credential, so scrubbing before clipping never leaves a usable prefix. Bounded quantifiers keep it linear.
const CREDENTIAL_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, "[REDACTED_PRIVATE_KEY]"],
  [/\bBearer\s+(?!authentication failed\b)[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED_TOKEN]"],
  // The scheme check sits right after the separator so backtracking over spaces cannot skip it; Bearer values are handled above and keep their scheme word.
  [/(\bAuthorization["']?[ \t]*[:=](?![ \t]*["']?(?:Bearer\b|\[REDACTED))[ \t]*["']?)[^\r\n"'`&)\]}]+/gi, "$1[REDACTED_AUTH]"],
  // An underscore is a word character, so \b would miss a credential glued to a name such as tool_0_<token>.
  [/(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[REDACTED_GITHUB_TOKEN]"],
  [/(?<![A-Za-z0-9])(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY_ID]"],
  [/(?<![A-Za-z0-9])(?:gsk_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})/g, "[REDACTED_API_KEY]"],
  [/(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, "[REDACTED_JWT]"],
  // rk_live_ keys are labelled by the API key rule below.
  [/(?<![A-Za-z0-9])(?:whsec_[A-Za-z0-9]{20,}|rk_test_[A-Za-z0-9]{16,})/g, "[REDACTED_STRIPE_SECRET]"],
  [/(?<![A-Za-z0-9])(?:sk-ant-[\w-]{10,}|sk-[\w-]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{10,}|xox[abposr]-[\w-]{10,}|AIza[\w-]{30,})/g, "[REDACTED_API_KEY]"],
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@:]{1,100}(?::[^\s/@]{0,200})?@/gi, "$1[REDACTED_USERINFO]@"],
  // Only the value is replaced; the opening quote stays. A quoted value runs to its closing quote, an unquoted one to the end of the
  // line or a quote, backtick or closing bracket, so spaces, commas and semicolons inside it do not end it early.
  // The already-redacted check follows the separator directly so backtracking over spaces cannot skip it.
  [/(\b[\w-]{0,40}(?:aws_?secret_?access_?key|passwords?|passwd|passphrases?|pwds?|private[_-]?key|credentials?|secrets?|token(?:s(?!["']?[ \t]*[:=][ \t]*["']?\d+(?!\w)))?|api[\s_-]?key|cookie)["']?[ \t]*[:=](?![ \t]*["'`]?\[REDACTED)[ \t]*(["'`]?))(?:(?<=")[^"\r\n]+|(?<=')[^'\r\n]+|(?<=`)[^`\r\n]+|[^\r\n&}\])"'`]+)/gi, "$1[REDACTED_SECRET]"],
];

/** Scrubs known credential formats (tokens, keys, JWTs, auth headers, key=value secrets, private keys, URL userinfo). */
export function redactCredentials(value: string): string {
  return CREDENTIAL_PATTERNS.reduce((out, [pattern, label]) => out.replace(pattern, label), value);
}

function redactShareString(value: string, hint?: NumberHint): string {
  const specific = SHARE_PATTERNS.reduce((current, { pattern, replacement }) => current.replace(pattern, replacement), value);
  return redactText(specific, [...DEFAULT_REDACTION_RULES], true, hint);
}

function redactShareValue(value: unknown, depth: number, hint?: NumberHint): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(redactShareValue(JSON.parse(trimmed), depth + 1, hint));
      } catch {
        // Not JSON: fall through to plain string masking.
      }
    }
    return redactShareString(value, hint);
  }
  if (!value || typeof value !== "object") return value;
  if (depth > SHARE_MAX_DEPTH) return "[REDACTED_DEEP]";
  if (Array.isArray(value)) return value.map((entry) => redactShareValue(entry, depth + 1, hint));
  const around = neighbourHint(Object.entries(value)) ?? hint;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) && item !== null && item !== undefined ? SECRET_MASK : redactShareValue(item, depth + 1, nameHint(key, around)),
    ]),
  );
}

export function redactForShare<T>(value: T): T {
  try {
    return redactShareValue(value, 0) as T;
  } catch {
    return "[REDACTED]" as T;
  }
}
