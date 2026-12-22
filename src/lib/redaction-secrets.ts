// Finds secrets by the name in front of them in plain text: "password: x", "Authorization: Bearer x",
// { apiKeys: { ... } } as Node or Python print it, and JSON quoted inside a sentence.

export const SECRET_MASK = "[REDACTED_SECRET]";

const KEY_KINDS = "(?:private|secret|access|signing|encryption|api)";
const NAMES = `passwords?|passwd|passphrases?|passcodes?|pwds?|(?:smtp|db|mail|email)[_-]?pass|password[_-]?values?|${KEY_KINDS}[_-]?keys?|credentials?|creds|secrets?|secret[_-]?(?:values?|strings?)|tokens?|cookies?|authorization|jwts?|bearer`;
const ESC = String.fromCharCode(27);
// Terminal colours that Node prints around values.
const COLOUR = `${ESC}\\[[\\d;]{0,12}m`;
// Name affixes are capped at 40 characters so a long run of word characters cannot cause quadratic backtracking.
const LABEL = new RegExp(`(\\\\{0,8}["'\`]?)\\b([\\w-]{0,40}(?:${NAMES})|[\\w-]{0,40}${KEY_KINDS} keys?)\\\\{0,8}["'\`]?(?:${COLOUR})?\\s*(?:=>|={1,3}|:)\\s*(?:${COLOUR})*`, "gi");
const ALREADY_MASKED = /(?:\\{0,8}["'`])?(?:[A-Za-z]+\s+)?\[REDACTED_[A-Z_]+\](?=["'`\\\s,;})\]&#.]|$)/y;

// Words that say what is wrong with a secret: "password: required", "token: must not be empty".
const REASON = "is|are|was|were|has|have|must|should|can(?:no|')t|could|not|no|invalid|missing|required|expired|revoked|null|undefined|none|nil|unset|empty|blank|too|expected|malformed|incorrect|wrong|unauthori[sz]ed|forbidden|denied|rejected|unknown|unsupported|disabled|does|did|failed|may|needs?|already|insufficient|mismatch|absent|true|false";
const REASON_WORD = new RegExp(`^(?:${REASON})[.!?):]*$`, "i");
const REASON_TEXT = new RegExp(`^(?:${REASON}|this|field|value|input)(?: [("]?(?:[A-Za-z][a-z]{0,13}(?:'[a-z]{1,2})?|\\d{1,3})[,.;:)"]{0,2}){1,24}$`);
const FIELD_REASON = new RegExp(`(?:this )?(?:field|value|input) (?:${REASON})\\b`, "iy");
// Source code in a stack trace reads a secret from somewhere without showing it.
const CODE_LOOKUP = /^(?:process\.env|import\.meta\.env|os\.environ|os\.getenv|self|this)\b(?=[.[(])/;

/** The tail of an error code or class such as `api_key_not_found` or `ApiKeyLookupError`, as a pattern source. */
export const REASON_CODE = `(?:(?:[_-]?(?:${REASON}|found|provided|valid|limit|exceeded|error|errors|exception|code|auth|authentication|permission|rate|set|configured|active|inactive|deleted|exists?))+(?![A-Za-z0-9])|[A-Za-z_]{0,60}(?:error|exception)(?![A-Za-z0-9]))`;

/** True for text that explains a problem and holds no value, such as "must be at least 8 characters". */
export function isReason(text: string) {
  return text.length <= 200 && (REASON_WORD.test(text) || REASON_TEXT.test(text.charAt(0).toLowerCase() + text.slice(1)));
}

export const looksLikeCredential = (text: string) => /^(?=[^\s]*\d)(?=[^\s]*[A-Za-z])[^\s"']{12,}$/.test(text);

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

/** `{ password: ["must be at least 8 characters"] }`: a validation error, with no secret in it. An empty group has none either. */
function groupIsReason(group: string) {
  if (/^[[{(]\s*[\]})]$/.test(group)) return true;
  if (group.length > 1000) return false;
  let reasons = 0;
  const rest = group.replace(/\\{0,8}["']?[\w.-]{1,40}\\{0,8}["']?\s*[:=]\s*/g, "").replace(/(\\{0,8}["'])(.*?)\1/g, (whole, _quote, text: string) => {
    if (!isReason(text)) return whole;
    reasons++;
    return "";
  });
  return reasons > 0 && /^[\s[\]{}(),]*$/.test(rest);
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

const WORD = /(?![[{])[^\s"',;&}#]+/y;
const COOKIE = /[^\s=;,"'{}]+=[^;\s"'}]*(?:;\s*[\w.$-]+(?:=[^;\s"'}]*)?)*/y;
const SCHEME = /(?:Digest|AWS4-HMAC-SHA256)\s[^\r\n]+|(?:Basic|Bearer|Token|ApiKey|Negotiate|NTLM)\s+[^\s"',;&}#]+/iy;
// These names also start ordinary sentences: "Invalid API key: contact support".
const PROSE_NAME = / keys?$|(?:authorization|jwts?|bearer|creds)$/i;

/** Hides the value behind every secret name in plain text. An object or list is hidden whole, up to its closing bracket. */
export function redactSecretFields(text: string): string {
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

    const groupTo = groupAt(text, from);
    if (groupTo !== undefined) {
      const group = text.slice(from, groupTo);
      // "tokens" can be usage counts or split-up text, so it is hidden only with a credential inside.
      if ((isTokenList && !group.split(/[\s"',:[\]{}()\\]+/).some(looksLikeCredential)) || groupIsReason(group)) {
        output += text.slice(done, groupTo);
        done = groupTo;
      } else hide(from, groupTo, keyQuote + SECRET_MASK + keyQuote);
      continue;
    }

    const quoted = quotedAt(text, from);
    if (quoted) {
      const value = text.slice(quoted.start, quoted.end);
      // A quote right after the name can also close the text around it: 'wrong password:', "id".
      const closesOuter = /^(?:\s|[,;:)\]}]+(?:[\s"'\\]|$))/.test(value);
      if (value && !closesOuter && !isReason(value) && !(/tokens$/i.test(name) && /^\d+$/.test(value))) hide(quoted.start, quoted.end);
      continue;
    }

    const cookie = /cookies?$/i.test(name) ? at(COOKIE, text, from) : undefined;
    const value = cookie ?? at(SCHEME, text, from) ?? at(WORD, text, from);
    if (value === undefined || REASON_WORD.test(value) || CODE_LOOKUP.test(value) || at(FIELD_REASON, text, from) !== undefined) continue;
    if (/tokens$/i.test(name) && /^\d+(?!\w)/.test(value)) continue;
    const isPlainWord = /^[A-Za-z]?[a-z]{0,19}[.:)]*$/.test(value);
    if (isPlainWord && (PROSE_NAME.test(name) || /unexpected $/i.test(text.slice(Math.max(0, match.index - 11), match.index)))) continue;
    hide(from, from + value.length);
  }
  return output + text.slice(done);
}
