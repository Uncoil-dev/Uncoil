// Decides which digit runs are phone numbers or cards. A number written like a phone (a plus, a leading 0,
// or separators) is hidden unless it is clearly something else. Bare digits can be an order id as easily as a
// phone, so they are hidden only when a field name or the words beside them point at a person's number.

/** What the surroundings say a number is. "maybe" is a weak sign of a phone, such as a `to` field; "joined" digits are glued to a word. */
export type NumberHint = "personal" | "maybe" | "card" | "other" | "joined" | undefined;

export const PHONE_MASK = "[REDACTED_PHONE]";
export const CARD_MASK = "[REDACTED_CARD]";
const WINDOW = 64;

const PERSONAL_NAME = /phone|mobile|telefon|telefono|cellular|celular|msisdn|whatsapp|wa_id|(?:^|_)(?:tel|tlf|cell|fax|sms|contact|caller|callee|ssn|iban)(?:_|$)|social_security|passport|national_id|tax_id|personnummer|f_?o?dselsnummer|kontonummer|bank_account|account_(?:number|no)$|routing_number/;
const EXACT_ID = /(?:^|_)(?:wa_id|national_id|tax_id|passport_id)$/;
const MAYBE_NAME = /^(?:to|from|recipients?|sender|dial(?:ed)?|to_number|from_number)$/;
const CARD_NAME = /(?:^|_)(?:card|cc|pan|credit_card|debit_card)(?:_?(?:number|no|num))?$/;
const OTHER_NAME = /(?:^|_)(?:ids?|uuid|at|on|time|timestamp|ts|date|ms|ns|us|sec|secs|seconds|duration|latency|count|size|bytes|tokens?|cost|price|amount|total|version|hash|order|order_(?:number|no|num)|invoice(?:_(?:number|no))?|tracking(?:_(?:number|no))?|ticket|sku|ref|reference|index|seq|sequence|epoch|created|updated|expires|start|end)$/;

/** Reads a field name; a name that says nothing takes the meaning of the field around it. */
export function nameHint(name: string, parent?: NumberHint): NumberHint {
  const key = name.slice(0, 80).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (EXACT_ID.test(key)) return "personal";
  if (OTHER_NAME.test(key)) return "other";
  if (CARD_NAME.test(key)) return "card";
  if (PERSONAL_NAME.test(key)) return "personal";
  return MAYBE_NAME.test(key) ? "maybe" : parent;
}

const KEY_BEFORE = /["']([\w .-]{1,60})["']\s*:\s*["']?$/;
const ID_BEFORE = /(?<![a-z])(?:order|ordre|bestilling|pedido|commande|bestellung|invoice|ticket|tracking|shipment|parcel|transaction|txn|reference|ref|sku|run|trace|span|session|request|job|build|case|booking|item|timestamp|epoch|ts|id|ids|uuid)(?:[\s_-]*(?:id|no|nr|num|number|is|was))*["'\s:=#([_-]*$/i;
const PERSONAL_WORD = /phone|mobile|telefon|t[eé]l[eé]fono|t[eé]l[eé]phone|cellular|celular|m[oó]vil|whatsapp|msisdn|passport|social security|f(?:ø|o|oe)dselsnummer|kontonummer|personnummer|rufnummer|handynummer|(?<![a-z])(?:tel|tlf|cell|fax|mobil|mob|sms|ssn|iban|(?:my|his|her|their|your) number|bank account|account (?:number|no))(?![a-z])/i;
const CONTACT_WORD = /(?<!(?:tool|function|api|model|llm)[ _-])(?<![a-z_])(?:call(?:ed|ing)?|text|ring|dial(?:ed)?|contact|reach|ringe?)(?![a-z_])|(?<![a-z])(?:[TPMCFW][:.]\s*|sip:)$/i;
const CONTACT_AT = /(?<![a-z])(?:call|text|ring|dial|contact|reach|sms|message)(?![a-z_])[^.\n]{0,50}\b(?:at|on|to)\s*$/i;
const CARD_WORD = /(?<![a-z])(?:credit|debit|visa|mastercard|amex|card)(?![a-z])/i;
const PERSONAL_AFTER = /^["'\s,)(-]{0,4}(?:(?:x|ext\.?)\s*\d|(?:is|it's) (?:my|his|her|their) (?:phone|cell|mobile|number)|(?:cell|mobile|phone|fax|whatsapp)(?![a-z_]))/i;

/** Reads the words on both sides of a number, falling back to the field it sits in. */
function textHint(text: string, start: number, end: number, field: NumberHint): NumberHint {
  const before = text.slice(Math.max(0, start - WINDOW), start);
  const after = text.slice(end, end + WINDOW);
  const key = KEY_BEFORE.exec(before);
  if (key) return nameHint(key[1]);
  if (PERSONAL_AFTER.test(after) || CONTACT_AT.test(before)) return "personal";
  if (ID_BEFORE.test(before)) return "other";
  if (PERSONAL_WORD.test(before)) return "personal";
  if (CARD_WORD.test(before)) return "card";
  if (field !== "personal" && (/[a-z_][_#-]?$/i.test(before) || /^[a-z_]/i.test(after))) return field !== "other" && /(?<![a-z_])(?:call|sip)[_-]$/i.test(before) && !/^[a-z_]/i.test(after) ? "maybe" : "joined";
  if (CONTACT_WORD.test(before) || /\[REDACTED_EMAIL\][^\d\n]{0,30}$/.test(before) || /^[^\d\n]{0,30}\[REDACTED_EMAIL\]/.test(after)) return "maybe";
  return field;
}

function passesLuhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
  }
  return sum % 10 === 0;
}

// 13 to 19 digits, a first digit card networks use, and a valid checksum. Clock times in ms, us and ns start with 1.
function isCard(digits: string) {
  return digits.length >= 13 && digits.length <= 19 && (/^(?:[2-6]|81|82|9792)/.test(digits) || /^1\d{14}$/.test(digits)) && passesLuhn(digits);
}

const CARD_GROUPS = /^(?:\d{4}([ -])\d{4}\1\d{4}\1\d{4}|\d{4}([ -])\d{6}\2\d{4,5})$/;

/** An unquoted number in JSON-like text needs quotes around its mask. */
function mask(label: string, text: string, start: number, end: number) {
  return /["']\s*:\s*$/.test(text.slice(Math.max(0, start - 16), start)) && /^\s*[,}\]]/.test(text.slice(end, end + 16)) ? `"${label}"` : label;
}

export function redactCards(text: string, field?: NumberHint): string {
  return text.replace(/\d(?:[ -]?\d){12,}/g, (run: string, start: number) => {
    // The digits after a decimal point are a fraction, not a card.
    if (/^\d+$/.test(run) && /\d\.$/.test(text.slice(Math.max(0, start - 2), start))) return run;
    // Marketplace order numbers (3-7-7) are never written like a card.
    if (/^\d{3}-\d{7}-\d{7}$/.test(run)) return run;
    const groups = [...run.matchAll(/\d+/g)].map((group) => ({ digits: group[0], from: group.index!, to: group.index! + group[0].length }));
    let output = "";
    let done = 0;
    // A card can follow other digits, so every stretch of whole groups is checked.
    for (let i = 0; i < groups.length; i++) {
      let digits = "";
      for (let j = i; j < groups.length && digits.length < 19; j++) {
        digits += groups[j].digits;
        const { from } = groups[i];
        const { to } = groups[j];
        if (digits.length < 13 || (!isCard(digits) && !(groups[i].digits.length === 4 && digits.length < 17 && CARD_GROUPS.test(run.slice(from, to))))) continue;
        output += run.slice(done, from) + mask(CARD_MASK, text, start + from, start + to);
        done = to;
        i = j;
        break;
      }
    }
    if (!done && run.replace(/\D/g, "").length <= 19 && textHint(text, start, start + run.length, field) === "card") return mask(CARD_MASK, text, start, start + run.length);
    return output + run.slice(done);
  });
}

function validDay(year: number, month: number, day: number) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

// Calendar dates and short dotted versions (at most 9 digits, too few for a phone).
function isDateOrVersion(token: string) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token);
  if (date) return validDay(Number(date[1]), Number(date[2]), Number(date[3]));
  const local = /^(\d{1,2})([.-])(\d{1,2})\2((?:19|20)\d{2})$/.exec(token);
  if (local) return validDay(Number(local[4]), Number(local[3]), Number(local[1])) || validDay(Number(local[4]), Number(local[1]), Number(local[3]));
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(token);
}

const PHONE = /\+?\(?\d[\d .()\-]{7,}\d/g;
const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
// A date with a clock time, a clock time with seconds, or an IPv4 address.
const NOT_PHONE = new RegExp(`(?<!\\d)(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[.-]\\d{1,2}[.-]\\d{4})[ T]\\d{1,2}:\\d{2}(?::\\d{2}(?:[.,]\\d{1,9})?)?(?!\\d)|(?<!\\d)\\d{1,2}:\\d{2}:\\d{2}(?:[.,]\\d{1,9})?(?!\\d)|(?<![\\d.+])(?:${OCTET}\\.){3}${OCTET}(?!\\d|\\.\\d)`, "g");
const CLOCK_NUMBER = /^1[5-9]\d{8}(?:\d{3}|\d{6}|\d{9})?$/;
const CODE_BEFORE = /(?<![A-Za-z])(?:[A-Z][A-Z0-9]{2,}|PO|SO|SN|ID|TX)[-_#]$/;
const US_PHONE = /^(?:1-)?[2-9]\d{2}-[2-9]\d{2}-\d{4}$/;

function looksLikePhone(token: string, text: string, start: number, field: NumberHint) {
  if (token.startsWith("+")) return true;
  const hint = textHint(text, start, start + token.length, field);
  const digits = token.replace(/\D/g, "");
  if (/^\(?\d+$/.test(token)) {
    if (hint === "personal") return true;
    if (hint === "other" || hint === "joined") return false;
    // National numbers and the 00 prefix; zero-padded ids start with more zeros or are longer.
    if (/^00?[1-9]\d{6,13}$/.test(digits)) return true;
    if (hint === "maybe") return !CLOCK_NUMBER.test(digits);
    return hint === "card" && digits.length < 13;
  }
  if (hint === "personal") return !/^\d+\.\d+$/.test(token) || /^\d{3}\.\d{7}$/.test(token);
  if (/^\d+\.\d+$/.test(token) || /^\d{9,}(?:-\d{9,})+$/.test(token)) return false;
  if (!/^[\d-]+$/.test(token)) return true;
  const stamp = /^((?:19|20)\d{2})(\d{2})(\d{2})-\d{1,9}$/.exec(token);
  if (stamp && validDay(Number(stamp[1]), Number(stamp[2]), Number(stamp[3]))) return false;
  if (digits.length > 15) return false;
  const id = hint === "other" || CODE_BEFORE.test(text.slice(Math.max(0, start - 24), start));
  return !id || digits.length < 9 || US_PHONE.test(token) || /^0[1-9]/.test(token);
}

/** `label` gives cards and SSNs inside a hidden stretch their own mask. */
export function redactPhones(text: string, label: (match: string) => string, field?: NumberHint): string {
  const hide = (token: string, start: number) => {
    if (isDateOrVersion(token)) return token;
    const labelled = label(token);
    if (labelled !== token && !/\d/.test(labelled)) return labelled;
    // A stretch holding a card and other digits is hidden whole, so no part of it stays visible.
    return labelled !== token || looksLikePhone(token, text, start, field) ? mask(PHONE_MASK, text, start, start + token.length) : token;
  };
  const clean = (from: number, to: number) => text.slice(from, to).replace(PHONE, (match: string, at: number) => {
    // Several whole values side by side are judged one by one; anything else is one number with spaces in it.
    const separate = match.split(/\s+/).every((token) => /^(?:[()]*\d{9,}[()]*|\d+\.\d+|-)$/.test(token) || isDateOrVersion(token));
    return separate ? match.replace(/\d\S*\d/g, (token, offset: number) => hide(token, from + at + offset)) : hide(match, from + at);
  });
  let output = "";
  let done = 0;
  for (const known of text.matchAll(NOT_PHONE)) {
    output += clean(done, known.index!) + known[0];
    done = known.index! + known[0].length;
  }
  return output + clean(done, text.length);
}

const LABEL_KEY = /^(?:type|name|kind|label|field|system|channel|key|title)$/i;
const MESSAGE_KEY = /^(?:content|text|message|transcript)$/i;

/** `{"type": "phone", "value": "..."}`: a neighbour names what the value is. */
export function neighbourHint(entries: Iterable<[string, unknown]>): NumberHint {
  for (const [key, value] of entries) {
    if (LABEL_KEY.test(key) && typeof value === "string" && value.length <= 24 && nameHint(value) === "personal") return "personal";
  }
  return undefined;
}

/** A short chat reply right after a message that asks for a phone number. */
export function replyHint(key: string, reply: string, previous: string): NumberHint {
  return MESSAGE_KEY.test(key) && reply.length <= 80 && previous.length <= 300 && PERSONAL_WORD.test(previous) ? "personal" : undefined;
}

export const isMessageKey = (key: string) => MESSAGE_KEY.test(key);
