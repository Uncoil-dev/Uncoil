import { redactNumericParts } from "./diagnostic-tokens.ts";
import { isWholeJson, redactJson, type JsonRules } from "./redaction-json.ts";
import { nameHint, neighbourHint, redactAllNumbers, redactCards, redactPlusCards, redactPhones, type NumberHint } from "./redaction-numbers.ts";
import { isReason, looksLikeCredential, REASON_CODE, redactSecretFields, SECRET_MASK, SECRET_WORD } from "./redaction-secrets.ts";

export const DEFAULT_REDACTION_RULES = ["email", "phone", "credit_card", "api_key", "ssn"] as const;

export type RedactionRule = (typeof DEFAULT_REDACTION_RULES)[number];

const PRIVATE_FIELD = /(?:password|passwd|passphrase|pwd|private[_-]?key|credentials?|secret|token|api[_-]?key|authorization|cookie|signature|(?:^|[_-])sig)$/i;

const PATTERNS: Record<Exclude<RedactionRule, "phone" | "credit_card">, { pattern: RegExp; replacement: string }> = {
  email: { pattern: /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}/gi, replacement: "[REDACTED_EMAIL]" },
  api_key: {
    // A code such as api_key_not_found names the problem and is kept.
    pattern: new RegExp(String.raw`(?:(?<![A-Za-z0-9])(?:whsec_[A-Za-z0-9]{20,}|rk_(?:test|live)_[A-Za-z0-9]{16,})|(?:uncoil|tracify)_sk_[A-Za-z0-9_\-.]{8,}|api[_-]?key(?!${REASON_CODE})[A-Za-z0-9_\-.]{8,}|(?:sk|pk)[_-](?:live|test|proj|ant)[_-][A-Za-z0-9_\-.]{3,}|(?<![A-Za-z0-9_])(?:sk|pk)[_-][A-Za-z0-9_\-.]{7,})`, "gi"),
    replacement: "[REDACTED_API_KEY]",
  },
  ssn: { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, replacement: "[REDACTED_SSN]" },
};

const SECRET_NAME = /(?:^|_)(?:passwords?|passwd|passphrases?|passcodes?|pwds?|secrets?|secret_(?:values?|strings?)|password_values?|(?:smtp|db|mail|email)_?pass|jwts?|bearer|credentials?|creds|cookies?|authorization|(?:api|private|secret|access|signing|encryption)_?keys?|(?:access|auth|refresh|bearer|session|api|id)_tokens)$/;

/** Reads a field name in any spelling: apiKeys, API-KEYS and "api keys" are the same name. */
function isSecretName(name: string) {
  return SECRET_NAME.test(name.slice(-80).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/_$/, ""));
}

// "tokens" can be usage counts, split-up text or credentials, so inside it only credential-like strings are hidden.
const TOKEN_LIST = /(?:^|[^a-z])tokens$|Tokens$/i;

function normalizeRules(rules: string[] | undefined): RedactionRule[] {
  const selected = DEFAULT_REDACTION_RULES.filter((rule) => rules?.includes(rule));
  return selected.length ? selected : [...DEFAULT_REDACTION_RULES];
}

function applyRule(value: string, rule: RedactionRule, selected: RedactionRule[] = [rule], hint?: NumberHint, reasons = false): string {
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
    return redactSecretFields(value, reasons);
  }
  return value.replace(pattern, replacement);
}

export function redactString(value: string, rules?: string[], limit?: EncodedLimit) {
  return redactText(value, normalizeRules(rules), true, undefined, 0, false, limit);
}

const MAX_NESTED_JSON = 8;

// The shortest text any rule can hide something in is "pwd=x".
const MIN_SECRET = 5;
// Every rule needs a digit, a symbol, one of the secret names or a longer run of letters, so ordinary words can skip them all.
const PLAIN_WORDS = /^(?:[A-Za-z.,!?']{0,14}[ \n])*[A-Za-z.,!?']{0,14}$/;
const nothingToHide = (text: string) => text.length < MIN_SECRET || (PLAIN_WORDS.test(text) && !SECRET_WORD.test(text));

// Text such as "item-42" or "env:prod" is too short for a number, a key or an email to fit.
const SHORT_CODE = /^[\w:./ ,#-]{0,8}$/;

/** How many more encoded words, and characters in them, are checked one by one. */
export type EncodedLimit = { words: number; characters: number };
/** Pass the same limit to every call for one request, so many short texts cost no more than one long text. */
export const encodedLimit = (): EncodedLimit => ({ words: 20_000, characters: 1_000_000 });
// `null` and not `undefined`, which would ask for a new limit.
const NOT_ENCODED = null;

function redactText(value: string, selected: RedactionRule[], diagnostics: boolean, hint?: NumberHint, depth = 0, reasons = false, encoded: EncodedLimit | null = encodedLimit()): string {
  if (nothingToHide(value) || (SHORT_CODE.test(value) && !SECRET_WORD.test(value))) return value;
  if (depth < MAX_NESTED_JSON) {
    const rules: JsonRules = {
      clean: (text, field) => redactText(text, selected, diagnostics, field, depth + 1, reasons, encoded),
      isTokenList: (key) => selected.includes("api_key") && TOKEN_LIST.test(key),
      looksLikeCredential,
      isReason: (text) => reasons && isReason(text),
      secret: (key, text, isNumber) => selected.includes("api_key") && isSecretField(key, text, isNumber, reasons) ? SECRET_MASK : undefined,
    };
    const json = redactJson(value, rules, hint);
    if (json !== undefined) return json;
  }
  if (encoded && /[%+]/.test(value)) value = redactEncoded(value, selected, reasons, encoded, (text) => redactText(text, selected, diagnostics, hint, depth + 1, reasons, NOT_ENCODED));
  // Whole credentials go first, so the email and phone rules cannot take a piece out of the middle of one.
  if (selected.includes("api_key")) value = redactCredentialShapes(value);
  return selected.reduce((current, rule) => {
    const apply = (part: string) => applyRule(part, rule, selected, hint, reasons);
    return diagnostics && (rule === "phone" || rule === "credit_card" || rule === "ssn")
      ? redactNumericParts(current, apply)
      : apply(current);
  }, value);
}

// Only whole UTF-8 characters, so decoding never throws. The rest, such as a character cut in the middle, stays as it is.
const ENCODED = /(?:%[0-7][0-9a-f]|%(?:c[2-9a-f]|d[0-9a-f])%[89ab][0-9a-f]|%(?:e0%[ab][0-9a-f]|ed%[89][0-9a-f]|e[1-9a-cef]%[89ab][0-9a-f])%[89ab][0-9a-f]|%(?:f0%[9ab][0-9a-f]|f[1-3]%[89ab][0-9a-f]|f4%8[0-9a-f])%[89ab][0-9a-f]%[89ab][0-9a-f])+/gi;
// JavaScript leaves single quotes as they are, so a quote inside encoded text does not end the word. One that closes a list item or a field does.
const ENCODED_WORD = /[^\s"'`<>]+(?:'(?![,\])}]|:')[^\s"'`<>]+)*/g;
const MAX_ENCODINGS = 5;
// In a decoded piece the start of the query string can be missing, so the name alone marks a signature.
const SIGNATURE = /(?<![\w-])([\w-]{0,40}(?:signature|credential|[_-]sig)=)(?!\[REDACTED)[^&\s"'#]+/gi;

function decodeOnce(text: string) {
  return text.replace(ENCODED, (run) => decodeURIComponent(run));
}

/**
 * Cleans words written in URL encoding. A word with something to hide is shown decoded and cleaned; every other word stays as it was sent.
 * `clean` must not decode again, or a word with many layers would take time that grows with each one.
 * Past the limit the whole text is hidden, because a word that was not checked can also be what explains its neighbours.
 */
function redactEncoded(value: string, selected: RedactionRule[], reasons: boolean, limit: EncodedLimit, clean: (text: string) => string) {
  const secrets = selected.includes("api_key");
  const hideSignature = (text: string) => secrets ? text.replace(SIGNATURE, `$1${SECRET_MASK}`) : text;
  // Without an escape a plus can be a sum, such as 1200+3400+5600, so only a valid card is hidden.
  const plain = (word: string) => selected.includes("credit_card") ? redactPlusCards(word) : word;
  let isPastLimit = false;
  const cleaned = value.replace(ENCODED_WORD, (word) => {
    if (isPastLimit) return word;
    if (!word.includes("%")) return plain(word);
    let decoded = word;
    for (let i = 0; i <= MAX_ENCODINGS; i++) {
      const next = decodeOnce(decoded);
      if (next === decoded) break;
      // Nothing ordinary is encoded this often, and what is inside cannot be checked.
      if (i === MAX_ENCODINGS) return SECRET_MASK;
      decoded = next;
    }
    if (decoded === word) return plain(word);
    if (decoded.length < MIN_SECRET) return word;
    if (limit.words <= 0 || limit.characters < word.length) {
      isPastLimit = true;
      return word;
    }
    limit.words--;
    limit.characters -= word.length;
    // Forms write a space as a plus. In a cookie list or before a quoted value it cannot be part of the secret.
    decoded = decoded.replace(/;\+|[:=,]\+(?=["'`{[(])/g, (match) => `${match[0]} `);
    const once = hideSignature(clean(decoded));
    const spaced = once.replace(/\+/g, " ");
    if (spaced !== once) {
      const twice = clean(spaced);
      if (twice !== spaced) return twice;
    }
    if (once !== decoded) return once;
    // "password%20is%20required" holds no value, but its code letters look like one to the plain-text rule.
    return secrets && /\s/.test(decoded) && redactSecretFields(word, reasons) !== word ? decoded : word;
  });
  return isPastLimit ? SECRET_MASK : cleaned;
}

// Asks the plain-text rule about a short stand-in, so JSON fields and "name: value" text agree on what is a secret.
function isSecretField(key: string, value: string | null, isNumber: boolean, reasons: boolean) {
  if (value === "" || (value !== null && reasons && isReason(value))) return false;
  if (isSecretName(key)) return true;
  if (value === null && /tokens$/i.test(key)) return false;
  const sample = value !== null && (isNumber || /^\d+$/.test(value)) ? "1" : "x";
  const text = `"${key.slice(-80)}":"${sample}"`;
  return redactSecretFields(text) !== text;
}

export function redactRecord(value: Record<string, unknown>, rules?: string[], depth = 0, limit = encodedLimit()): Record<string, unknown> {
  const selected = normalizeRules(rules);
  const ancestors = new WeakSet<object>();
  function clean(item: unknown, level: number, arrays: number, sensitive: boolean, hint?: NumberHint, tokens = false): unknown {
    if (sensitive && selected.includes("api_key") && item != null) return SECRET_MASK;
    if (arrays > 32) return "[REDACTED_DEEP]";
    if (tokens && typeof item === "string" && looksLikeCredential(item)) return SECRET_MASK;
    if (typeof item === "string") return redactText(item, selected, !sensitive, sensitive ? "personal" : hint, 0, false, limit);
    if (!item || typeof item !== "object") return item;
    if (level > 8) return "[REDACTED_DEEP]";
    if (ancestors.has(item)) return "[REDACTED_CYCLE]";
    ancestors.add(item);
    try {
      if (Array.isArray(item)) return item.map((entry) => clean(entry, level, arrays + 1, sensitive, hint, tokens));
      const around = neighbourHint(Object.entries(item)) ?? hint;
      return Object.fromEntries(Object.entries(item).map(([key, entry]) => [
        key, clean(entry, level + 1, arrays, sensitive || PRIVATE_FIELD.test(key) || isSecretName(key), nameHint(key, around), tokens || (selected.includes("api_key") && TOKEN_LIST.test(key))),
      ]));
    } finally {
      ancestors.delete(item);
    }
  }
  const result = clean(value, depth, 0, false);
  return typeof result === "object" && result !== null ? result as Record<string, unknown> : { value: result };
}

export function redactPayload(value: unknown, rules?: string[], limit?: EncodedLimit) {
  return redactString(typeof value === "string" ? value : JSON.stringify(value ?? ""), rules, limit);
}

/** Cleans text that is known to be an error: sentences that say what is wrong with a secret field stay readable. */
export function redactErrorText(value: string, rules?: string[], limit?: EncodedLimit) {
  return redactText(value, normalizeRules(rules), true, undefined, 0, true, limit);
}

/**
 * Cleans what a failed step says about its error. Secrets and personal data are hidden; codes, field names,
 * order numbers and the reason stay readable.
 */
export function redactError<T extends { errorType: string; errorMessage: string; stackTrace: string }>(error: T, rules?: string[], limit = encodedLimit()): T {
  // A plain class name or code is not checked: nothing in it can be a value.
  const errorType = /^[A-Za-z_$.]*$/.test(error.errorType) ? error.errorType : redactErrorText(error.errorType, rules, limit);
  return { ...error, errorType, errorMessage: redactErrorText(error.errorMessage, rules, limit), stackTrace: redactErrorText(error.stackTrace, rules, limit) };
}

// Stricter pass for public share pages. Specific secret shapes are masked first so
// the broad default rules (phone, card) never see or half-mask them.
const SHARE_MAX_DEPTH = 8;
const SENSITIVE_KEY = /secret|token|password|passwd|api[_-]?key|authorization|cookie/i;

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
  { pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, replacement: "[REDACTED_IP]" },
];

// Names with more words after the secret one ("secret_for_app: x") are read as secrets on share pages only.
const SHARE_LABEL = /((?:secret|password|passwd|api[_-]?key|auth[_-]?token|access[_-]?token)[\w-]{0,40}\s*[:=]\s*)(?!\[REDACTED)[^\s"',;&]+/gi;

// Credential shapes scrubbed from text that is pasted into a coding agent. Each pattern matches a whole
// credential, so scrubbing before clipping never leaves a usable prefix. Bounded quantifiers keep it linear.
// The shapes are recognised by the credential itself and are hidden at ingest too.
const CREDENTIAL_SHAPES: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, "[REDACTED_PRIVATE_KEY]"],
  [/\bBearer\s+(?![a-z_]+=["\s]|(?:auth|authentication|authorization|token|scheme|header|realm|error|is|was|not|and|or|missing|required|invalid|expired)\b(?![\w.~+/=-]*\d))[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED_TOKEN]"],
  // An underscore is a word character, so \b would miss a credential glued to a name such as tool_0_<token>.
  [/(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[REDACTED_GITHUB_TOKEN]"],
  [/(?<![A-Za-z0-9])(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY_ID]"],
  [/(?<![A-Za-z0-9])(?:gsk_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})/g, "[REDACTED_API_KEY]"],
  [/(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, "[REDACTED_JWT]"],
  // rk_live_ keys are labelled by the API key rule below.
  [/(?<![A-Za-z0-9])(?:whsec_[A-Za-z0-9]{20,}|rk_test_[A-Za-z0-9]{16,})/g, "[REDACTED_STRIPE_SECRET]"],
  [/(?<![A-Za-z0-9])(?:sk-ant-[\w-]{10,}|sk-[\w-]{16,}|(?:uncoil_|tracify_)?(?:sk|rk)_live_[A-Za-z0-9]{10,}|xox[abposr]-[\w-]{10,}|AIza[\w-]{30,})/g, "[REDACTED_API_KEY]"],
  // These links are the credential: anyone who has one can post with it.
  [/(\bhooks\.slack(?:-gov)?\.com\/)[^\s"'<>]+/gi, "$1[REDACTED_SECRET]"],
  [/(\bdiscord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/)[\w-]+/gi, "$1[REDACTED_SECRET]"],
  [/(\bapi\.telegram\.org\/(?:file\/)?bot)[\w:-]+/gi, "$1[REDACTED_SECRET]"],
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)(?!git@)(?:[^\s/@:]{1,100}(?::[^\s/@]{0,200})?|:[^\s/@]{1,200})@/gi, "$1[REDACTED_USERINFO]@"],
];

const CREDENTIAL_LABELS: Array<[RegExp, string]> = [
  // The scheme check sits right after the separator so backtracking over spaces cannot skip it; Bearer values are handled above and keep their scheme word.
  [/(\bAuthorization["']?[ \t]*[:=](?![ \t]*["']?(?:Bearer\b|\[REDACTED))[ \t]*["']?)[^\r\n"'`&)\]}]+/gi, "$1[REDACTED_AUTH]"],
  // Only the value is replaced; the opening quote stays. A quoted value runs to its closing quote, an unquoted one to the end of the
  // line or a quote, backtick or closing bracket, so spaces, commas and semicolons inside it do not end it early.
  // The already-redacted check follows the separator directly so backtracking over spaces cannot skip it.
  [/(\b[\w-]{0,40}(?:aws_?secret_?access_?key|passwords?|passwd|passphrases?|pwds?|private[_-]?key|credentials?|secrets?|token(?:s(?!["']?[ \t]*[:=][ \t]*["']?\d+(?!\w)))?|api[\s_-]?key|cookie)["']?[ \t]*[:=](?![ \t]*["'`]?\[REDACTED)[ \t]*(["'`]?))(?:(?<=")[^"\r\n]+|(?<=')[^'\r\n]+|(?<=`)[^`\r\n]+|[^\r\n&}\])"'`]+)/gi, "$1[REDACTED_SECRET]"],
];

function redactCredentialShapes(value: string): string {
  return CREDENTIAL_SHAPES.reduce((out, [pattern, label]) => out.replace(pattern, label), value);
}

/** Scrubs known credential formats (tokens, keys, JWTs, auth headers, key=value secrets, private keys, URL userinfo). */
export function redactCredentials(value: string): string {
  return CREDENTIAL_LABELS.reduce((out, [pattern, label]) => out.replace(pattern, label), redactCredentialShapes(value));
}

function redactShareString(value: string, limit: EncodedLimit): string {
  if (nothingToHide(value)) return value;
  return redactSharePlain(/[%+]/.test(value) ? redactEncoded(value, [...DEFAULT_REDACTION_RULES], false, limit, redactSharePlain) : value);
}

function redactSharePlain(value: string): string {
  const specific = redactCredentialShapes(SHARE_PATTERNS.reduce((current, { pattern, replacement }) => current.replace(pattern, replacement), value));
  const named = redactSecretFields(specific).replace(SHARE_LABEL, `$1${SECRET_MASK}`);
  return DEFAULT_REDACTION_RULES.reduce((current, rule) => {
    if (rule !== "phone" && rule !== "credit_card" && rule !== "ssn") return applyRule(current, rule);
    const label = (match: string) => applyRule(applyRule(match, "ssn"), "credit_card");
    return redactNumericParts(current, (part) => rule === "phone" ? redactAllNumbers(part, label) : applyRule(part, rule));
  }, named);
}

/** `payload` is true inside JSON text a customer sent, where a long whole number can be a phone too. */
function redactShareValue(value: unknown, depth: number, limit: EncodedLimit, payload = false): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if ((trimmed.startsWith("{") || trimmed.startsWith("[")) && isWholeJson(trimmed)) return JSON.stringify(redactShareValue(JSON.parse(trimmed), depth + 1, limit, true));
    return redactShareString(value, limit);
  }
  if (payload && typeof value === "number" && Number.isInteger(value)) {
    const masked = redactShareString(String(Math.abs(value)), limit);
    return masked === String(Math.abs(value)) ? value : masked;
  }
  if (!value || typeof value !== "object") return value;
  if (depth > SHARE_MAX_DEPTH) return "[REDACTED_DEEP]";
  if (Array.isArray(value)) return value.map((entry) => redactShareValue(entry, depth + 1, limit, payload));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      (SENSITIVE_KEY.test(key) || isSecretName(key)) && item !== null && item !== undefined ? SECRET_MASK : redactShareValue(item, depth + 1, limit, payload),
    ]),
  );
}

export function redactForShare<T>(value: T): T {
  try {
    return redactShareValue(value, 0, encodedLimit()) as T;
  } catch {
    return "[REDACTED]" as T;
  }
}
