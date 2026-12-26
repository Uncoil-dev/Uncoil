// Finds secrets by the name in front of them in plain text: "password: x", "Authorization: Bearer x",
// { apiKeys: { ... } } as Node or Python print it, and JSON quoted inside a sentence.

export const SECRET_MASK = "[REDACTED_SECRET]";

const KEY_KINDS = "(?:private|secret|access|signing|encryption|api)";
const NAMES = `passwords?|passwd|passphrases?|passcodes?|pwds?|(?:smtp|db|mail|email)[_-]?pass|password[_-]?values?|${KEY_KINDS}[_-]?keys?|credentials?|creds|secrets?|secret[_-]?(?:values?|strings?)|tokens?|cookies?|authorization|jwts?|bearer`;
// Every rule for named secrets needs one of these words, and most text has none.
export const SECRET_WORD = /pass|pwd|key|cred|secret|token|cookie|authorization|jwt|bearer|curl/i;
const ESC = String.fromCharCode(27);
// Terminal colours that Node prints around values.
const COLOUR = `${ESC}\\[[\\d;]{0,12}m`;
// Name affixes are capped at 40 characters so a long run of word characters cannot cause quadratic backtracking.
<<<<<<< Updated upstream
// The name ends its run of word characters, so a longer run than the longest name with its affix is skipped at once.
const LABEL = new RegExp(`(\\\\{0,8}["'\`]?)\\b(?![\\w-]{60})([\\w-]{0,40}(?:${NAMES})|[\\w-]{0,40}${KEY_KINDS} keys?)\\\\{0,8}["'\`]?(?:${COLOUR})?\\s*(?:=>|={1,3}|:|%3D)\\s*(?:${COLOUR})*`, "gi");
=======
const LABEL = new RegExp(`(\\\\{0,8}["'\`]?)\\b([\\w-]{0,40}(?:${NAMES}|${KEY_KINDS} keys?))\\\\{0,8}["'\`]?(?:${COLOUR})?\\s*(?:=>|={1,3}|:|%3D)\\s*(?:${COLOUR})*`, "gi");
>>>>>>> Stashed changes
const ALREADY_MASKED = /(?:\\{0,8}["'`])?(?:[A-Za-z]+\s+)?\[REDACTED_[A-Z_]+\](?=["'`\\\s,;})\]&#.]|$)/y;

// Words that say what is wrong with a secret: "password: required", "token: must not be empty".
const REASON = "is|are|was|were|has|have|must|should|can(?:no|')t|could|not|no|invalid|missing|required|expired|revoked|null|undefined|none|nil|unset|empty|blank|too|expected|malformed|incorrect|wrong|unauthori[sz]ed|forbidden|denied|rejected|unknown|unsupported|disabled|does|did|failed|may|needs?|already|insufficient|mismatch|absent|true|false";
const REASON_WORD = new RegExp(`^(?:<?(?:${REASON})>?)[.!?):]*$`, "i");
const SENTENCE = /^[A-Za-z][a-z]{0,13}(?:'[a-z]{1,2})?[,:]?(?: [("]?(?:[A-Za-z][a-z]{0,13}(?:'[a-z]{1,2})?|\d{1,3})[,.;:)"]{0,2}){1,24}$/;
const SAYS_WHY = new RegExp(`(?:^|[\\s("])(?:${REASON}|unable|refused|[a-z]{2,6}n't)(?![\\w'])`, "i");
const FIELD_REASON = new RegExp(`(?:this )?(?:field|value|input) (?:${REASON})\\b`, "iy");
// Source code in a stack trace reads a secret from somewhere without showing it.
const CODE_LOOKUP = /^(?:process\.env|import\.meta\.env|os\.environ|os\.getenv|self|this)\b(?=[.[(])/;
const PLACEHOLDER = /^(?:[A-Za-z]{1,12}\s+)?\$\{[\w.:]{1,60}\}$/;

/** True for text that explains a problem and holds no value, such as "must be at least 8 characters". */
export function isReason(text: string) {
  return text.length <= 200 && (REASON_WORD.test(text) || (SENTENCE.test(text) && SAYS_WHY.test(text)));
}

export const looksLikeCredential = (text: string) => /^(?=[^\s]*\d)(?=[^\s]*[A-Za-z])[^\s"']{12,}$/.test(text);

// Words with a letter and a digit that are not secrets: dates, amounts with a unit, algorithms and numbered things.
const HARMLESS_WORD = /^(?:\d{4}-\d\d-\d\d.*|\d[\d.,:]*[a-z]{1,5}|sha-?\d+|md5|[hrep]s\d{3}|base\d\d|utf-?\d+|oauth-?\d|argon2\w*|x509|ed25519|aes-?\d+.*|v\d[\w.]*|(?:field|step|line|slot|node|attempt|page|type|column|value|hash)\d+)$/i;
/** Names of things such as prod-db-2 or orders_v2: words and short numbers. */
const isThingName = (word: string) => /[-_./:]/.test(word) && word.split(/[-_./:]+/).every((part) => /^(?:[A-Za-z]*|[A-Za-z]+\d{1,2}|\d{1,4}[a-z]?)$/.test(part));
/** True for a value with letters and digits, or letters whose capitals fall at random ("tGhYbNmKoPlQ", unlike "getUserProfile"). */
function looksRandom(word: string) {
  if (/\d/.test(word)) return /[A-Za-z]/.test(word) && !HARMLESS_WORD.test(word);
  return /^[A-Za-z]{12,}$/.test(word) && word.length / word.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).length < 2.7;
}

/** Finds where the bracket at `start` closes. Brackets inside quoted text do not count when `quotes` is true. */
function groupEnd(value: string, start: number, quotes: boolean) {
  const [opens, closes] = value[start] === "(" ? ["(", ")"] : ["{[", "}]"];
  let open = 0;
  let quote = "";
  let level = -1;
  for (let at = start; at < value.length; at++) {
    const char = value[at];
    if (char === ESC && value[at + 1] === "[") at++;
    else if (quotes && (char === '"' || char === "'" || char === "`")) {
      let slashes = 0;
      while (value[at - 1 - slashes] === "\\") slashes++;
      if (level < 0) level = slashes;
      // Quotes that belong to the text inside a string have more backslashes than the ones around it.
      if (slashes === level && (!quote || quote === char)) quote = quote ? "" : char;
    } else if (quote) continue;
    else if (opens.includes(char)) open++;
    else if (closes.includes(char) && --open === 0) return at + 1;
  }
  return undefined;
}

// What a printed value can have before its bracket: "[Object: null prototype] {", "Map(1) {", "<ref *1> {", "Secret {".
const GROUP = /(?:<ref \*\d+>\s*)?(?:\[[\w$ :.]{1,60}\]\s*(?=[[{])|[A-Z_$][\w$.]{0,60}(?:\(\d+\))?\s*(?=[[{]))?(?=[[{])|(?:[A-Za-z_$][\w$.]{0,60})?(?=\((?:[bBuU]?["']|[A-Za-z_]\w{0,40}=))/y;
const GROUP_CONTENT = new RegExp(`[[{(]\\s*(?:$|${ESC}|["'\`\\]}\\\\[{(<]|[bBuU]["']|[\\w$.-]{1,60}\\s*(?:=>|[:=,\\]})]))`, "y");
const SHORT_GROUP = 200;

function at(pattern: RegExp, text: string, from: number) {
  pattern.lastIndex = from;
  return pattern.exec(text)?.[0];
}

/** The end of the object, list or call at `from`, or undefined when the bracket is only punctuation in a sentence. */
function groupAt(text: string, from: number) {
  const type = at(GROUP, text, from);
  if (type === undefined) return undefined;
  const start = from + type.length;
  if (at(GROUP_CONTENT, text, start) !== undefined) return groupEnd(text, start, true) ?? groupEnd(text, start, false) ?? text.length;
  // "Unexpected token: { at line 1" opens nothing, so only a bracket that closes nearby counts.
  const end = groupEnd(text.slice(start, start + SHORT_GROUP), 0, false);
  return end === undefined ? undefined : start + end;
}

/** `{ password: ["must be at least 8 characters"] }`: a validation error, with no secret in it. */
function groupIsReason(group: string) {
  if (group.length > 1000) return false;
  let reasons = 0;
  const rest = group.replace(/\\{0,8}["']?[\w.-]{1,40}\\{0,8}["']?\s*[:=]\s*/g, "").replace(/(\\{0,8}["'])(.*?)\1/g, (whole, _quote, text: string) => {
    if (!isReason(text)) return whole;
    reasons++;
    return "";
  });
  return reasons > 0 && /^[\s[\]{}(),]*$/.test(rest);
}

const PASSWORD_NAME = /(?:pass(?:word|wd|phrase|code)?s?|pwds?)$/i;
const ERROR_NAME = /^[A-Za-z.]{0,60}(?:Error|Exception)[.:]?$/;
// A step called get_secret or checkPassword is a tool, and what follows its name is what went wrong in it.
const TOOL_NAME = /^(?:get|check|rotate|validate|create|delete|fetch|verify|update|list|parse|load|generate|revoke|renew|decode|lookup|find)(?=[_-]|[A-Z])/;
/** An ordinary word or a constant such as SECRET_KEY. A longer run, or a capital after a small letter, can be a key. */
const isWord = (text: string) => /^(?:SameSite|HttpOnly)$/.test(text) || text.split(/[_-]/).every((part) => /^(?:[A-Z]?[a-z']{1,14}|[A-Z]{1,14})$/.test(part));
const BRACKET_CODE = /\[(?:(?:Errno|WinError) -?\d+|[A-Z][A-Z_]{2,40}(?:: [A-Z_]{3,60})?)\]\s/y;
const PROSE = /(?:[A-Za-z][A-Za-z_]{0,30}|\d{1,4})[,.;:]?[ \t]+["'(]?(?:[A-Za-z]|\d)[^\s:=]*(?=([:=])?)/y;
const PROSE_START = new RegExp(`^(?:${REASON}|unable|expecting|timeout|timed|error|connection|permission|access|http|request|the|this|string|length|\\d+)[,.;:]?$`, "i");

/** In an error, "password: The two fields differ" and "get_secret: timeout after 30s" are sentences, not values. */
function isProse(text: string, from: number, name: string) {
  const word = at(WORD, text, from) ?? "";
  if (ERROR_NAME.test(word) || (/^[a-z]+(?:_[a-z]+)+$/.test(word) && word.split("_").some((part) => REASON_WORD.test(part)))) return true;
  PROSE.lastIndex = from;
  const match = PROSE.exec(text);
  if (!match || match[1] === "=" || !(/^\d/.test(word) || isWord(word.replace(/[.:!?)]+$/, "")))) return false;
  if (!PASSWORD_NAME.test(name)) return true;
  if (/^\d{4}/.test(word)) return false;
  if (PROSE_START.test(word)) return true;
  // People pick plain words as passwords: "password: sunshine for ann", "password: sunshine user: ann".
  return !match[1] && !/^\S+\s+(?:for|is|was|rejected|refused|on|in|at|from|with|and)\b/.test(match[0]);
}

const TOOL_GROUP = 1000;

/** `check_password: {"status":500,"detail":"db is down"}` is a tool's error, unless it holds something like a credential. */
function isToolError(text: string, from: number) {
  const slice = text.slice(from, from + TOOL_GROUP);
  const end = groupEnd(slice, 0, true);
  if (end === undefined) return false;
  const group = slice.slice(0, end);
  return /["']?\b(?:error|detail|message|msg|status|code|reason)\\{0,3}["']?\s*[:=]/i.test(group) && !group.split(/[\s"',:[\]{}()\\]+/).some((word) => looksLikeCredential(word) && looksRandom(word));
}

// "password: must not be <value>": the reason comes first and the value after it.
const NEAR_WORD = /[^\s"'`,;()[\]{}<>]{8,}/g;
const NAMES_AN_ID = /(?:\b(?:order|request|trace|run|id|user|at|model|for|node|version|from|host|to|in|by|code)[:=]?\s+)$/i;

function valueAfterReason(text: string, from: number) {
  const line = /^[^\r\n]*/.exec(text.slice(from, from + 200))![0];
  for (const match of line.matchAll(NEAR_WORD)) {
    if (match.index > 80) return undefined;
    const word = match[0].replace(/[.:!?]+$/, "");
    if (!looksRandom(word) || isThingName(word) || /[/=@]|^[a-z]{2,6}_/.test(word) || NAMES_AN_ID.test(line.slice(0, match.index))) continue;
    return { start: from + match.index, end: from + match.index + word.length };
  }
  return undefined;
}

const QUOTE = /[bBuUrR]?(\\{0,8})(["'`])/y;
const MAX_QUOTED = 20_000;

/** The text inside the quotes at `from`: up to the matching quote, else to the end of the line. */
function quotedAt(text: string, from: number) {
  QUOTE.lastIndex = from;
  const open = QUOTE.exec(text);
  if (!open) return undefined;
  const start = from + open[0].length;
  const level = open[1].length;
  const limit = Math.min(text.length, start + MAX_QUOTED);
  for (let end = start; end < limit; end++) {
    const char = text[end];
    if (char === "\n" || char === "\r") return { start, end };
    if (char !== open[2]) continue;
    let slashes = 0;
    while (end - 1 - slashes >= start && text[end - 1 - slashes] === "\\") slashes++;
    if (level ? slashes === level : slashes % 2 === 0) return { start, end: end - level };
  }
  return { start, end: limit };
}

const WORD = /(?![[{])[^\s"',;&}]+/y;
const COOKIE = /[^\s=;,"'{}]+=[^;\s"'}]*(?:;\s*[\w.$-]+(?:=[^;\s"'}]*)?)*/y;
const SCHEME = /(?:Digest|AWS4-HMAC-SHA256)\s[^\r\n]+|(?:Basic|Bearer|Token|ApiKey|Negotiate|NTLM)\s+(?!(?:is|was|has|not|auth(?:entication|orization)?|token|header|scheme|realm|error)\b)[^\s"',;&}]+/iy;
// These names also start ordinary sentences: "Invalid API key: contact support".
const PROSE_NAME = / keys?$|(?:authorization|jwts?|bearer|creds)$/i;

// "Incorrect API key provided: <value>", "password '<value>' is wrong": the value has both letters and digits.
const KEY_WORDS = "(?:passwords?|passwd|passphrase|passcode|pwd|secret|token|jwt|credentials?|creds|(?:api|access|secret|private|signing|encryption)[ _-]?key)";
const NAMED_VALUE = new RegExp(`(?<![\\w-])((-{0,2}(?:[\\w-]{0,40}[_-])?${KEY_WORDS})(?![\\w./]|-(?!>))["'\`]?(?:\\s+for\\s+[\\w.@[\\]-]{1,40}(?=:))?(?:\\s+(?:provided|given|supplied|used|entered|received|sent|value|is|was))*\\s{0,3}(?:->|=>|\u2192|[:=])?\\s{0,3}\\\\{0,3}["'\`(<]?)([^\\s"'\`,;()[\\]{}<>\\\\]{5,400})`, "gi");
const TAGGED = new RegExp(`(<([\\w-]{0,40}${KEY_WORDS})>)([^<\\r\\n]{1,2000})(?=</)`, "gi");
// Pydantic names the field on one line and prints the rejected value on the next.
const REJECTED_INPUT = new RegExp(`(^[\\w.[\\]-]{0,80}${KEY_WORDS}s?(?:\\.[\\w.-]{1,40})?\\r?\\n[ \\t]+[^\\r\\n]{0,400}?\\binput_value=)([^\\r\\n]{1,2000}?)(?=, input_type=|\\]|$)`, "gim");
// A key without its header line, wrapped over several lines: the name hides only the first.
const WRAPPED_KEY = /(\[REDACTED_SECRET\])(?:\r?\n[A-Za-z0-9+/=]{48,100}(?![^\r\n]))+(?:\r?\n[A-Za-z0-9+/=]{1,100}(?![^\r\n]))?/g;
const COMMAND_LOGIN = /(\bcurl\b[^\r\n]{0,200}?\s(?:-u|--user)[ =]?["']?[^\s:"']{1,100}:)[^\s"']+/g;

function redactNamedValues(text: string, reasons: boolean) {
  return text
    .replace(NAMED_VALUE, (whole: string, before: string, name: string, value: string, index: number) => {
      const word = value.replace(/[.:!?]+$/, "");
      const isPassword = PASSWORD_NAME.test(name);
      if (word.length < 5 || !looksRandom(word) || /^unexpected $/i.test(text.slice(Math.max(0, index - 11), index))) return whole;
      if (!isPassword && (/^[A-Z]{1,5}\d{1,5}$/.test(word) || (/(?:secret|credentials?|creds)$/i.test(name) && isThingName(word)))) return whole;
      return before + SECRET_MASK + value.slice(word.length);
    })
    .replace(TAGGED, (whole: string, open: string, _name: string, value: string) => value.startsWith("[REDACTED_") || (reasons && isReason(value)) ? whole : open + SECRET_MASK)
    .replace(REJECTED_INPUT, (whole: string, before: string, value: string) => /\[REDACTED_/.test(value) || /^(?:None|''|""|\{\}|\[\]|\d{1,3})$/.test(value) ? whole : before + SECRET_MASK)
    .replace(COMMAND_LOGIN, `$1${SECRET_MASK}`)
    .replace(WRAPPED_KEY, "$1");
}

/**
 * Hides the value behind every secret name in plain text. An object or list is hidden whole, up to its closing bracket.
 * `reasons` is for error text: sentences that say what is wrong stay readable. Elsewhere such words can be a passphrase.
 */
export function redactSecretFields(text: string, reasons = false): string {
  if (!SECRET_WORD.test(text)) return text;
  let output = "";
  let done = 0;
  const hide = (from: number, to: number, mask = SECRET_MASK) => {
    output += text.slice(done, from) + mask;
    done = to;
  };
  for (const match of text.matchAll(LABEL)) {
    if (match.index < done) continue;
    const [whole, keyQuote, name] = match;
    const from = match.index + whole.length;
    if (at(ALREADY_MASKED, text, from) !== undefined) continue;
    const isTokenList = /tokens$/i.test(name) && !/(?:access|auth|refresh|bearer|session|api|id)[_-]?tokens$/i.test(name);

    const isTool = reasons && !keyQuote && TOOL_NAME.test(name) && /:\s*$/.test(whole);

    if (reasons && (at(BRACKET_CODE, text, from) !== undefined || (isTool && /[[{]/.test(text[from] ?? "") && isToolError(text, from)))) continue;
    const groupTo = groupAt(text, from);
    if (groupTo !== undefined) {
      const group = text.slice(from, groupTo);
      // "tokens" can be usage counts or split-up text, so it is hidden only with a credential inside.
      if ((isTokenList && !group.split(/[\s"',:[\]{}()\\]+/).some(looksLikeCredential)) || /^[[{(]\s*[\]})]$/.test(group) || (reasons && groupIsReason(group))) {
        output += text.slice(done, groupTo);
        done = groupTo;
      } else hide(from, groupTo, keyQuote + SECRET_MASK + keyQuote);
      continue;
    }

    const quoted = quotedAt(text, from);
    if (quoted) {
      const value = text.slice(quoted.start, quoted.end);
      // A quote right after the name can also close the text around it: 'wrong password:', "id".
      const closesOuter = !(/^\s+\S{8,}$/.test(value) && looksRandom(value.trim())) && /^(?:\s|[,;:)\]}]+(?:[\s"'\\]|$))/.test(value);
      if (value && !closesOuter && !PLACEHOLDER.test(value) && !(reasons && isReason(value)) && !(/tokens$/i.test(name) && /^\d+$/.test(value))) hide(quoted.start, quoted.end);
      continue;
    }

    const cookie = /cookies?$/i.test(name) ? at(COOKIE, text, from) : undefined;
    const value = cookie ?? at(SCHEME, text, from) ?? at(WORD, text, from);
    if (value === undefined || CODE_LOOKUP.test(value)) continue;
    if (/tokens$/i.test(name) && /^\d+(?!\w)/.test(value)) continue;
    const isSentence = reasons && /:\s*$/.test(whole) && (isProse(text, from, name) || (isTool && (/^(?:[\d.:%/]+|https?:\/\/.*)$/.test(value) || isWord(value.replace(/[.:!?)]+$/, "")))));
    if (isSentence || REASON_WORD.test(value) || at(FIELD_REASON, text, from) !== undefined) {
      const hidden = isTokenList ? undefined : valueAfterReason(text, from);
      if (hidden) hide(hidden.start, hidden.end);
      continue;
    }
    const isPlainWord = /^[A-Za-z]?[a-z]{0,19}[.:)]*$/.test(value);
    if (isPlainWord && (PROSE_NAME.test(name) || /unexpected $/i.test(text.slice(Math.max(0, match.index - 11), match.index)))) continue;
    hide(from, from + value.length);
  }
  return redactNamedValues(output + text.slice(done), reasons);
}
