import { redactNumericParts } from "./diagnostic-tokens.ts";

export const DEFAULT_REDACTION_RULES = ["email", "phone", "credit_card", "api_key", "ssn"] as const;

export type RedactionRule = (typeof DEFAULT_REDACTION_RULES)[number];

const PRIVATE_FIELD = /(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|signature|(?:^|[_-])sig)$/i;

const PATTERNS: Record<RedactionRule, { pattern: RegExp; replacement: string }> = {
  email: { pattern: /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}/gi, replacement: "[REDACTED_EMAIL]" },
  phone: { pattern: /(?:\+?\d[\d .()\-]{7,}\d)/g, replacement: "[REDACTED_PHONE]" },
  credit_card: { pattern: /(?:\d[ -]?){12,18}\d/g, replacement: "[REDACTED_CARD]" },
  api_key: {
    pattern: /(?:(?:uncoil|tracify)_sk_[A-Za-z0-9_\-.]{8,}|api[_-]?key[A-Za-z0-9_\-.]{8,}|(?:sk|pk)[_-](?:live|test|proj|ant)[_-][A-Za-z0-9_\-.]{3,}|(?<![A-Za-z0-9_])(?:sk|pk)[_-][A-Za-z0-9_\-.]{7,})/gi,
    replacement: "[REDACTED_API_KEY]",
  },
  ssn: { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_SSN]" },
};

function normalizeRules(rules: string[] | undefined): RedactionRule[] {
  const selected = DEFAULT_REDACTION_RULES.filter((rule) => rules?.includes(rule));
  return selected.length ? selected : [...DEFAULT_REDACTION_RULES];
}

function applyRule(value: string, rule: RedactionRule) {
  if (rule === "email" && !value.includes("@")) return value;
  const { pattern, replacement } = PATTERNS[rule];
  if (rule === "api_key") {
    value = value.replace(/([?&][\w-]{0,40}(?:token|password|passwd|secret|key|sig|signature|credential)[\w-]{0,40}=)[^&\s"'#]+/gi, "$1[REDACTED_SECRET]");
    value = value.replace(pattern, replacement);
    return value.replace(/(\b[\w-]{0,40}(?:password|passwd|secret|token|api[_-]?key|cookie)["']?\s*[:=]\s*["']?)(?!\[REDACTED_[A-Z_]+\](?:["'\s,;}&#]|$))[^\s"',;&}#]+/gi, "$1[REDACTED_SECRET]");
  }
  return value.replace(pattern, replacement);
}

// The phone pattern also matches SSNs and card numbers. A phone match made up
// only of SSNs and card numbers gets their labels; any other match is hidden
// whole as a phone number, so it never leaves digits visible.
function redactPhones(value: string, rules: RedactionRule[]) {
  const specific = (["ssn", "credit_card"] as const).filter((rule) => rules.includes(rule));
  return value.replace(PATTERNS.phone.pattern, (match) => {
    const labelled = specific.reduce(applyRule, match);
    return /\d/.test(labelled) ? PATTERNS.phone.replacement : labelled;
  });
}

export function redactString(value: string, rules?: string[]) {
  return redactText(value, normalizeRules(rules), true);
}

function redactText(value: string, selected: RedactionRule[], diagnostics: boolean) {
  return selected.reduce((current, rule) => {
    const apply = (part: string) => rule === "phone" ? redactPhones(part, selected) : applyRule(part, rule);
    return diagnostics && (rule === "phone" || rule === "credit_card" || rule === "ssn")
      ? redactNumericParts(current, apply)
      : apply(current);
  }, value);
}

export function redactRecord(value: Record<string, unknown>, rules?: string[], depth = 0): Record<string, unknown> {
  const selected = normalizeRules(rules);
  const ancestors = new WeakSet<object>();
  function clean(item: unknown, level: number, arrays: number, sensitive: boolean): unknown {
    if (sensitive && selected.includes("api_key") && item != null) return SECRET_MASK;
    if (arrays > 32) return "[REDACTED_DEEP]";
    if (typeof item === "string") return redactText(item, selected, !sensitive);
    if (!item || typeof item !== "object") return item;
    if (level > 8) return "[REDACTED_DEEP]";
    if (ancestors.has(item)) return "[REDACTED_CYCLE]";
    ancestors.add(item);
    try {
      if (Array.isArray(item)) return item.map((entry) => clean(entry, level, arrays + 1, sensitive));
      return Object.fromEntries(Object.entries(item).map(([key, entry]) => [
        key, clean(entry, level + 1, arrays, sensitive || PRIVATE_FIELD.test(key)),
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

function redactShareString(value: string): string {
  const specific = SHARE_PATTERNS.reduce((current, { pattern, replacement }) => current.replace(pattern, replacement), value);
  return redactString(specific);
}

function redactShareValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(redactShareValue(JSON.parse(trimmed), depth + 1));
      } catch {
        // Not JSON: fall through to plain string masking.
      }
    }
    return redactShareString(value);
  }
  if (!value || typeof value !== "object") return value;
  if (depth > SHARE_MAX_DEPTH) return "[REDACTED_DEEP]";
  if (Array.isArray(value)) return value.map((entry) => redactShareValue(entry, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) && item !== null && item !== undefined ? SECRET_MASK : redactShareValue(item, depth + 1),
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
