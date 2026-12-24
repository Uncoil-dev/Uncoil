import { redactNumericParts } from "./diagnostic-tokens.ts";

export const DEFAULT_REDACTION_RULES = ["email", "phone", "credit_card", "api_key", "ssn"] as const;

export type RedactionRule = (typeof DEFAULT_REDACTION_RULES)[number];

const PRIVATE_FIELD = /(?:password|passwd|passphrase|pwd|private[_-]?key|credentials?|secret|token|api[_-]?key|authorization|cookie|signature|(?:^|[_-])sig)$/i;

const PATTERNS: Record<RedactionRule, { pattern: RegExp; replacement: string }> = {
  email: { pattern: /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}/gi, replacement: "[REDACTED_EMAIL]" },
  phone: { pattern: /(?:\+?\(?\d[\d .()\-]{7,}\d)/g, replacement: "[REDACTED_PHONE]" },
  credit_card: { pattern: /(?:\d[ -]?){12,18}\d/g, replacement: "[REDACTED_CARD]" },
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

// A sign-in value in a web address, found by the name in front of it.
const hideAddressSecrets = (value: string) => value.replace(/([?&][\w-]{0,40}(?:token|password|passwd|secret|key|sig|signature|credential)[\w-]{0,40}=)[^&\s"'#]+/gi, "$1[REDACTED_SECRET]");

function applyRule(value: string, rule: RedactionRule) {
  if (rule === "email" && !value.includes("@")) return value;
  const { pattern, replacement } = PATTERNS[rule];
  if (rule === "api_key") {
    value = hideAddressSecrets(value).replace(pattern, replacement);
    return value.replace(/(\b[\w-]{0,40}(?:passwords?|passwd|passphrases?|pwds?|private[_-]?key|credentials?|secrets?|token(?:s(?!["']?\s*[:=]\s*["']?\d+(?!\w)))?|api[_-]?key|cookie)["']?\s*[:=]\s*["']?)(?!\[REDACTED_[A-Z_]+\](?:["'\s,;}&#]|$))[^\s"',;&}#]+/gi, "$1[REDACTED_SECRET]");
  }
  return value.replace(pattern, replacement);
}

// The phone pattern also matches SSNs and card numbers. A phone match made up
// only of SSNs and card numbers gets their labels; any other match is hidden
// whole as a phone number, so it never leaves digits visible.
// Calendar dates and short dotted versions (at most 9 digits, too few for a phone) are not phone numbers.
function isDateOrVersion(match: string) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(match);
  if (date) {
    const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  }
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(match);
}

function redactPhones(value: string, rules: RedactionRule[]) {
  const specific = (["ssn", "credit_card"] as const).filter((rule) => rules.includes(rule));
  return value.replace(PATTERNS.phone.pattern, (match) => {
    const tokens = match.trim().split(/\s+/);
    if (tokens.every(isDateOrVersion)) return match;
    const labelled = specific.reduce(applyRule, match);
    return /\d/.test(labelled) ? PATTERNS.phone.replacement : labelled;
  });
}

export function redactString(value: string, rules?: string[]) {
  return redactText(value, normalizeRules(rules), true);
}

function redactText(value: string, selected: RedactionRule[], diagnostics: boolean) {
  // Before the other rules, which could take a piece out of a credential and leave the rest readable. Web addresses go
  // first, because a hidden name no longer tells that the value after it is a secret, and then the widest rule.
  const text = selected.includes("api_key")
    ? redactCredentialShapes(hideAddressSecrets(value).replace(PATTERNS.api_key.pattern, PATTERNS.api_key.replacement))
    : value;
  return selected.reduce((current, rule) => {
    const apply = (part: string) => rule === "phone" ? redactPhones(part, selected) : applyRule(part, rule);
    return diagnostics && (rule === "phone" || rule === "credit_card" || rule === "ssn")
      ? redactNumericParts(current, apply)
      : apply(current);
  }, text);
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

type Replacement = string | ((match: string, ...groups: string[]) => string);
const replaceAll = (text: string, pattern: RegExp, by: Replacement) => typeof by === "string" ? text.replace(pattern, by) : text.replace(pattern, by);

// A JWT can be glued to a name, as in tool_0_<token>. Each run of word characters is read once from its start and the
// token is found inside it, so long text stays fast.
const JWT = /(?<![\w-])(?=(?:[\w-]*[_-])?eyJ[\w-]{5})([\w-]+)\.[\w-]{5,}\.[\w-]*/g;
const JWT_START = /(?<![A-Za-z0-9])eyJ[\w-]{5}/;
const maskJwt: Replacement = (_, run) => `${run.slice(0, run.search(JWT_START))}[REDACTED_JWT]`;

const SHARE_PATTERNS: { pattern: RegExp; replacement: Replacement }[] = [
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
  { pattern: /\bBearer\s+[\w.~+/=-]{6,}/gi, replacement: "Bearer [REDACTED_TOKEN]" },
  { pattern: JWT, replacement: maskJwt },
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
const CREDENTIAL_PATTERNS: Array<[RegExp, Replacement]> = [
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, "[REDACTED_PRIVATE_KEY]"],
  [/\bBearer\s+(?!authentication failed\b)[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED_TOKEN]"],
  // The scheme check sits right after the separator so backtracking over spaces cannot skip it; Bearer values are handled above and keep their scheme word.
  [/(\bAuthorization["']?[ \t]*[:=](?![ \t]*["']?(?:Bearer\b|\[REDACTED))[ \t]*["']?)[^\r\n"'`&)\]}]+/gi, "$1[REDACTED_AUTH]"],
  // An underscore is a word character, so \b would miss a credential glued to a name such as tool_0_<token>.
  [/(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[REDACTED_GITHUB_TOKEN]"],
  [/(?<![A-Za-z0-9])(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY_ID]"],
  [/(?<![A-Za-z0-9])(?:gsk_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})/g, "[REDACTED_API_KEY]"],
  [JWT, maskJwt],
  // rk_live_ keys are labelled by the API key rule below.
  [/(?<![A-Za-z0-9])(?:whsec_[A-Za-z0-9]{20,}|rk_test_[A-Za-z0-9]{16,})/g, "[REDACTED_STRIPE_SECRET]"],
  [/(?<![A-Za-z0-9])(?:sk-ant-[\w-]{10,}|sk-[\w-]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{10,}|xox[abposr]-[\w-]{10,}|AIza[\w-]{30,})/g, "[REDACTED_API_KEY]"],
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@:]{1,100}(?::[^\s/@]{0,200})?@/gi, "$1[REDACTED_USERINFO]@"],
  // Only the value is replaced; the opening quote stays. A quoted value runs to its closing quote, an unquoted one to the end of the
  // line or a quote, backtick or closing bracket, so spaces, commas and semicolons inside it do not end it early.
  // The already-redacted check follows the separator directly so backtracking over spaces cannot skip it.
  [/(\b[\w-]{0,40}(?:aws_?secret_?access_?key|passwords?|passwd|passphrases?|pwds?|private[_-]?key|credentials?|secrets?|token(?:s(?!["']?[ \t]*[:=][ \t]*["']?\d+(?!\w)))?|api[\s_-]?key|cookie)["']?[ \t]*[:=](?![ \t]*["'`]?\[REDACTED)[ \t]*(["'`]?))(?:(?<=")[^"\r\n]+|(?<=')[^'\r\n]+|(?<=`)[^`\r\n]+|[^\r\n&}\])"'`]+)/gi, "$1[REDACTED_SECRET]"],
];

// Between two lines of a key: a line break (also an escaped one), a quote mark or list sign, or a line number.
const KEY_GAP = String.raw`(?:[\s>|]|\\+[nrt]|\d{1,6}(?:\t|\\+t|→))`;
const KEY_LINE = String.raw`(?:[A-Za-z0-9+/=]|\\+/){16,}(?!\.\w|[A-Za-z0-9+/=])`;
const CUT_OFF_KEY = new RegExp(
  String.raw`-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:${KEY_GAP}*(?:Proc-Type|DEK-Info):[^\r\n"\\]{0,100}(?=[\r\n"\\])){0,4}${KEY_GAP}*${KEY_LINE}(?:${KEY_GAP}+${KEY_LINE})*(?:${KEY_GAP}+[A-Za-z0-9+/=]{1,15}(?=["\\]|$))?`,
  "g",
);

// Credentials that are recognised by their own shape, without a name next to them.
const CREDENTIAL_SHAPES: Array<[RegExp, Replacement]> = [
  [JWT, maskJwt],
  // Keys with a fixed start. The wider api_key rule also takes names such as ApiKeyExpiredError and "pk_customers",
  // which have to stay in error text.
  [/(?:(?:uncoil|tracify)_sk_[\w.-]{8,}|(?<![A-Za-z0-9])(?:sk|pk|rk)[_-](?:live|test|proj|ant)[_-](?=[\w.-]{0,200}\d)[\w.-]{8,}|(?<![A-Za-z0-9_])(?:sk|pk)[_-](?=[A-Za-z0-9]{0,200}\d)[A-Za-z0-9]{20,})/gi, "[REDACTED_API_KEY]"],
  // A token has a digit or is long. Other words after "Bearer" or "Basic" are part of a sentence.
  [/\b(Bearer\s+)(?=[\w.~+/=-]*\d|[\w.~+/=-]{20})(?![a-z_]+=["\s])[\w.~+/=-]+/gi, "$1[REDACTED_TOKEN]"],
  [/\b(Authorization(?:\\*["'])?\s*[:=]\s*(?:\\*["'])?(?:Basic|Bearer)\s+)(?!auth|token)[\w.~+/=-]{6,}/gi, "$1[REDACTED_TOKEN]"],
  // The user name and password in a web or database address. A password may hold "@", so it runs to the last one.
  // "localhost:3000?by=ann@example.com" is a host and a port, not a user name and a password.
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)(?!git@|(?<=https?:\/\/)[^\s/@:?#"'<>\\]{1,100}:\d{1,5}[?#&;,)\]|])(?:[^\s/@:?#"'<>\\,;|)\]`]{1,100}(?::(?:[^\s/"'<>\\]|\\(?![nrt"])){0,200})?|:(?:[^\s/"'<>\\]|\\(?![nrt"])){1,200})@/gi, "$1[REDACTED_USERINFO]@"],
  // These links are the credential: anyone who has one can post with it.
  [/(\bhooks\.slack(?:-gov)?\.com\/)[^\s"'<>\\]+/gi, `$1${SECRET_MASK}`],
  [/(\bdiscord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/)[\w-]+/gi, `$1${SECRET_MASK}`],
  [/\bxapp-\d-[\w-]{10,}/g, "[REDACTED_SLACK_TOKEN]"],
  // Tokens with a fixed start, at the length their makers use.
  [/(?<![A-Za-z0-9])(?:pypi-[\w-]{50,}|shp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}|do[opr]_v1_[a-f0-9]{64}|hv[sb]\.[\w-]{24,}|lin_api_[A-Za-z0-9]{32,}|ntn_[A-Za-z0-9]{40,}|dapi[a-f0-9]{32}(?![a-f0-9])|sbp_[a-f0-9]{40}|tvly-(?:dev-|prod-)?[A-Za-z0-9]{24,}|pplx-[A-Za-z0-9]{40,}|r8_[A-Za-z0-9]{37}|figd_[\w-]{40,}|PMAK-[a-f0-9]{24}-?[a-f0-9]{34}|xai-[A-Za-z0-9]{60,}|pcsk_[A-Za-z0-9_]{40,}|nvapi-[\w-]{60,}|csk-[A-Za-z0-9]{40,}|lsv2_(?:pt|sk)_[a-f0-9]{32}_[a-f0-9]{10}|e2b_[a-f0-9]{40}|re_(?=\w{0,32}\d)[A-Za-z0-9]{8}_?[A-Za-z0-9]{24}(?!\w))/g, "[REDACTED_API_KEY]"],
  // A Telegram bot token: the bot's number, then 35 characters that start with AA.
  [/(?<!\d)\d{8,10}:AA[\w-]{33}(?![\w-])/g, "[REDACTED_API_KEY]"],
  // Values with a fixed name in front: Azure connection strings, the AWS secret key, the X-API-Key header and sign-in values in a web address.
  [/\b((?:Account|SharedAccess)Key=)[A-Za-z0-9+/]{20,}={0,2}/g, `$1${SECRET_MASK}`],
  [/(aws_?secret_?access_?key(?:\\*["'])?\s{0,4}[:=]\s{0,4}(?:\\*["'])?)[A-Za-z0-9+/]{40}(?![A-Za-z0-9+/])/gi, `$1${SECRET_MASK}`],
  [/(\bx-api-key(?:\\*["'])?\s{0,4}[:=]\s{0,4}(?:\\*["'])?)(?=[\w.-]{0,200}\d)[\w.-]{16,}/gi, `$1${SECRET_MASK}`],
  [/([?&](?:access_token|refresh_token|id_token|auth_token|token|api_?key|client_secret|password|x-amz-signature|x-amz-security-token)=)(?![$[{<])[^&\s"'#<>\\]{8,}/gi, `$1${SECRET_MASK}`],
  // A whole key. It stops at a quote, so JSON stays valid.
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:(?!-----BEGIN)[^"])*?-----END [A-Z ]{0,30}PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  // A key that is cut off: only the header and the lines of key text after it (also with line numbers), so the rest of a
  // file listing or a report stays. A header without a key after it, or with a file path after it, is left alone.
  [CUT_OFF_KEY, "[REDACTED_PRIVATE_KEY]"],
  // An "sk-" key has a digit. Names such as sk-learn-pipeline-version don't, and stay. Hugging Face tokens are letters only.
  ...CREDENTIAL_PATTERNS.filter(([, label]) => typeof label === "string" && /^\[REDACTED_(?!PRIVATE_KEY)/.test(label))
    .map(([pattern, label]): [RegExp, Replacement] => [pattern, (match) => /^sk-(?!ant-)\D*$/.test(match) ? match : label as string]),
];

/** Hides credentials that are recognised by their own shape and leaves all other text as it is. */
export function redactCredentialShapes(value: string): string {
  return CREDENTIAL_SHAPES.reduce((out, [pattern, label]) => replaceAll(out, pattern, label), value);
}

/** Scrubs known credential formats (tokens, keys, JWTs, auth headers, key=value secrets, private keys, URL userinfo). */
export function redactCredentials(value: string): string {
  return CREDENTIAL_PATTERNS.reduce((out, [pattern, label]) => replaceAll(out, pattern, label), value);
}

function redactShareString(value: string): string {
  const specific = SHARE_PATTERNS.reduce((current, { pattern, replacement }) => replaceAll(current, pattern, replacement), value);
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
