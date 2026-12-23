// Decides which digit runs are phone numbers or cards. A number written like a phone (a plus, a leading 0,
// or separators) is hidden unless it is clearly something else. Bare digits can be an order id as easily as a
// phone, so they are hidden only when a field name or the words beside them point at a person's number.

/** What the surroundings say a number is. "maybe" is a weak sign of a phone, such as a `to` field; "joined" digits are glued to a word. */
export type NumberHint = "personal" | "maybe" | "card" | "other" | "joined" | undefined;

export const PHONE_MASK = "[REDACTED_PHONE]";
export const CARD_MASK = "[REDACTED_CARD]";
const WINDOW = 64;

// Words are compared in lower case without accents, so "Móvil" and "movil" are the same word.
function fold(text: string) {
  return /^[\x00-\x7f]*$/.test(text) ? text.toLowerCase() : text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").replace(/ı/g, "i");
}

// Parts of words that name a phone or an identity number in any language, found anywhere in a word.
const STEMS = "phone|mobile|telefo|cellular|celular|movil|telemovel|whatsapp|msisdn|mobilnr|rufnummer|handynummer|mobilnummer|komork|puhelin|passport|social_?security|f_?o?e?dselsnummer|kontonummer|perso(?:nn|n)ummer|aadhaa?r|手机|手機|电话|電話|携帯|身份证|전화|휴대폰|핸드폰|телефон|мобильн|мобилн|τηλεφων|هاتف|جوال|موبايل|تليفون|تلفن|טלפון|נייד|फ\u093c?ोन|मोबाइल|ফোন|মোবাইল|โทรศัพท|โทรศัพท์|เบอร์โทร|มือถือ|dien thoai|nomor hp|no hp".normalize("NFKD");
// Short words that only count on their own.
const WORDS = "tel|tlf|telnr|cell|fax|ph|mob|mobil|handy|gsm|cep|sms|zap|ssn|iban|cpf|curp|pesel|bsn|nhs|nir|acct|fnr|personnr|medicare|konto|тел";
// "My number" and its translations, unless the words after it make it another kind of number ("votre numero de commande").
const MY_NUMBER = "(?:(?:my|his|her|their|your|our) (?:number|no|nr|#|social)|(?:best|contact) number|(?:mon|son|ton|votre) portable|(?:mi|tu|su|mio|tuo|suo|meu|seu|teu|mon|ton|son|votre|notre) numero|(?:meine?|deine?|ihre?|mijn|je|uw|mitt|min|mit|ditt|din|dit) (?:nummer|nr)|nummeret (?:mitt|ditt)|(?:moj|twoj|pana|pani) numer|numaram|numaraniz|numarul meu|(?:мои|ваш|твои|міи) номер|(?:मेरा|आपका) नंबर|(?:我|你|您)的号码|私の番号|내 번호|رقمي)(?! ?(?:de|del|della|di|da|do|заказа|zamowienia)\\b)".normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const STEM_IN = new RegExp(STEMS);
const WORD_IN_NAME = new RegExp(`(?:^|_)(?:${WORDS}|contacts?|caller|callee|nin|dni|national_id|tax_id|bank_account|routing_number|account|account_(?:number|no)|konto)(?:_?(?:number|no|nr|num|\\d))?(?:_|$)`);
const EXACT_ID = /(?:^|_)(?:wa_id|whatsapp_id|caller_id|callee_id|national_id|tax_id|passport_id)$/;
const MAYBE_NAME = /^(?:to|from|recipients?|sender|dial(?:ed)?|to_number|from_number|number|numero|nummer|numer|portable|номер|番号|号码|(?:customer|client|user|lead|guest|patient|person|member)_(?:number|no|nr|num))$/;
const CARD_NAME = /(?:^|_)(?:card|cc|pan|credit_card|debit_card)(?:_?(?:number|no|num))?$/;
const OTHER_NAME = /(?:^|_)(?:ids?|uuid|at|on|time|timestamp|ts|date|ms|ns|us|sec|secs|seconds|duration|latency|count|size|bytes|tokens?|cost|price|amount|total|version|hash|order|order_(?:number|no|num)|invoice(?:_(?:number|no))?|tracking(?:_(?:number|no))?|ticket|sku|ref|reference|index|seq|sequence|epoch|created|updated|expires|start|end)$/;

/** Reads a field name; a name that says nothing takes the meaning of the field around it. */
export function nameHint(name: string, parent?: NumberHint): NumberHint {
  const key = fold(name.slice(0, 80).replace(/([a-z0-9])([A-Z])/g, "$1_$2")).replace(/[^\p{L}\p{M}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
  if (EXACT_ID.test(key)) return "personal";
  if (OTHER_NAME.test(key)) return "other";
  if (CARD_NAME.test(key)) return "card";
  if (STEM_IN.test(key) || WORD_IN_NAME.test(key)) return "personal";
  return parent ?? (MAYBE_NAME.test(key) ? "maybe" : undefined);
}

const KEY_BEFORE = /["']([^"'\n]{1,60})["']\s*:\s*["']?-?$/;
const IS = "(?:is|was|es|est|e|er|ist|ar|to|:|=)";
const ID_WORD = "(?:order|ordre|ordine|bestilling|bestelling|bestallning|pedido|encomenda|commande|bestellung|zamowieni[ae]|siparis|заказа?|订单|訂單|注文|주문|ऑर्डर|invoice|ticket|tracking|shipment|parcel|transaction|txn|reference|ref|sku|run|trace|span|session|request|job|build|case|booking|item|timestamp|epoch|ts|id|ids|uuid)".normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const ID_BEFORE = new RegExp(`(?<![a-z])${ID_WORD}(?:[\\s_-]*(?:id|no|nr|num|number|numero|nummer|numer|номер|号|号码|编号|番号|नंबर|번호|${IS}))*["'\\s:=#([_-]*$`);
const PERSONAL = `(?:${STEMS.replaceAll("_?", "[ _]?")}|(?<![a-z])(?:${WORDS}|bank account|account)(?![a-z])|(?<![a-z])${MY_NUMBER})`;
const PERSONAL_WORD = new RegExp(PERSONAL);
// "My phone for this order is": the order names the phone's purpose, not the number.
const PERSONAL_FOR = new RegExp(`${PERSONAL}[^.\\n\\d]{0,20}\\b(?:for|about|on|para|pour|fur|per|dla)\\s+(?:[^\\s\\d]+\\s+){0,2}[^\\s\\d]+?(?:\\s+${IS}|\\s*[:=])\\s*$`);
const CONTACT = "call(?:ed|ing)?|text|ring|dial(?:ed)?|contact|reach|ringe?|appel\\w*|joindre|llama\\w*|chiama\\w*|liga\\w*|ligue|ruf|rufen|anrufen|bel|zadzwon";
const CONTACT_WORD = new RegExp(`(?<!(?:tool|function|api|model|llm)[ _-])(?<![a-z_])(?:${CONTACT})(?![a-z_])|(?<![a-z])(?:[tpmcfw][:.]\\s*|sip:|wa\\.me/)$|позвон`);
const CONTACT_AT = /(?<![a-z])(?:call|text|ring|dial|contact|reach|sms|message)(?![a-z_])[^.\n]{0,50}\b(?:at|on|to)\s*$/;
// A bare label: "Number: 2025550173".
const NUMBER_LABEL = /(?:^|[\n,;|.!?])\s*(?:the |best )?(?:number|numero|nummer|numer|номер|番号|号码)(?: is)?\s*[:=]?\s*$/;
const CARD_WORD = /(?<![a-z])(?:credit|debit|visa|mastercard|amex|card)(?![a-z])/;
const PERSONAL_AFTER = /^["'\s,)(-]{0,4}(?:(?:x|ext\.?)\s*\d|(?:is|it's) (?:my|his|her|their) (?:phone|cell|mobile|number)|(?:cell|mobile|phone|fax|whatsapp)(?![a-z_]))/;
const ASKS_FOR_PHONE = new RegExp(`${PERSONAL}|number.{0,30}\\b(?:reach|call|text)\\b`);

// A mask already in the text is not a word about the next number. An email mask is: contact details sit together.
const withoutMasks = (text: string) => text.replace(/\[REDACTED_(?!EMAIL)[A-Z_]+\]|^[A-Z_]+\]/g, "");

/** Reads the words on both sides of a number, falling back to the field it sits in. */
function textHint(text: string, start: number, end: number, field: NumberHint): NumberHint {
  const raw = text.slice(Math.max(0, start - WINDOW), start);
  const key = KEY_BEFORE.exec(raw);
  if (key) return nameHint(key[1]);
  const before = fold(withoutMasks(raw));
  const after = fold(text.slice(end, end + WINDOW));
  if (before.endsWith("%2b") || PERSONAL_AFTER.test(after) || CONTACT_AT.test(before) || PERSONAL_FOR.test(before)) return "personal";
  if (ID_BEFORE.test(before)) return "other";
  if (PERSONAL_WORD.test(before)) return "personal";
  if (CARD_WORD.test(before)) return "card";
  if (field !== "personal" && (/[a-z_][_#-]?$/.test(before) || /^[a-z_]/.test(after))) return field !== "other" && /(?<![a-z_])(?:call|sip)[_-]$/.test(before) && !/^[a-z_]/.test(after) ? "maybe" : "joined";
  if (CONTACT_WORD.test(before) || NUMBER_LABEL.test(before) || /\[redacted_email\][^\d\n]{0,30}$/.test(before) || /^[^\d\n]{0,30}\[redacted_email\]/.test(after)) return "maybe";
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

/** Hides a card that a form wrote with a plus for each space. */
export function redactPlusCards(text: string): string {
  return text.replace(/(?<!\d)(?:\d{4}\+\d{4}\+\d{4}\+\d{4}|\d{4}\+\d{6}\+\d{4,5})(?!\d)/g, (run) => isCard(run.replaceAll("+", "")) ? CARD_MASK : run);
}

const digitBuffers = (size: number) => ({ plain: new Uint32Array(size), shifted: new Uint32Array(size), digits: new Uint8Array(size), starts: new Uint32Array(size), firsts: new Uint32Array(size) });
// Most runs are short, and one text can hold very many of them, so those share their buffers. Each run is done with before the next is read.
const SHORT_RUN = 256;
const shortRun = digitBuffers(SHORT_RUN);

/** Reads a run of digits once, so that asking about any stretch of it takes one step however long the run is. */
function readDigits(run: string) {
  // The checksum doubles every second digit from the end, so there is one running total for each way to start.
  const { plain, shifted, digits, starts, firsts } = run.length < SHORT_RUN ? shortRun : digitBuffers(run.length + 1);
  let count = 0;
  let groups = 0;
  let inGroup = false;
  for (let at = 0; at < run.length; at++) {
    const digit = run.charCodeAt(at) - 48;
    if (digit < 0) {
      inGroup = false;
      continue;
    }
    if (!inGroup) {
      starts[groups] = at;
      firsts[groups++] = count;
      inGroup = true;
    }
    const doubled = digit > 4 ? digit * 2 - 9 : digit * 2;
    digits[count] = digit;
    plain[count + 1] = plain[count] + (count % 2 ? doubled : digit);
    shifted[count + 1] = shifted[count] + (count % 2 ? digit : doubled);
    count++;
  }
  firsts[groups] = count;
  const isCardAt = (from: number, length: number) => {
    if (length < 13 || length > 19) return false;
    const [a, b] = [digits[from], digits[from + 1]];
    const network = (a >= 2 && a <= 6) || (a === 8 && (b === 1 || b === 2)) || (a === 1 && length === 15) || (a === 9 && b === 7 && digits[from + 2] === 9 && digits[from + 3] === 2);
    const totals = (from + length) % 2 ? plain : shifted;
    return network && (totals[from + length] - totals[from]) % 10 === 0;
  };
  return { count, groups, starts, firsts, isCardAt };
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
    // `starts` is where each group of digits begins in the run, `firsts` which digit of the run it begins with.
    const { count: total, groups, starts, firsts, isCardAt } = readDigits(run);
    const endOf = (group: number) => group + 1 < groups ? starts[group + 1] - 1 : run.length;
    let output = "";
    let done = 0;
    // A card can follow other digits, so every stretch of whole groups is checked.
    let shortest = 0;
    for (let i = 0; i < groups; i++) {
      const first = firsts[i];
      while (shortest < groups && firsts[shortest + 1] - first < 13) shortest++;
      for (let j = Math.max(i, shortest); j < groups && (j === i || firsts[j] - first < 19); j++) {
        const count = firsts[j + 1] - first;
        const grouped = firsts[i + 1] - first === 4 && count < 17 && CARD_GROUPS.test(run.slice(starts[i], endOf(j)));
        if (!grouped && !isCardAt(first, count)) continue;
        output += run.slice(done, starts[i]) + mask(CARD_MASK, text, start + starts[i], start + endOf(j));
        done = endOf(j);
        i = j;
        break;
      }
    }
    if (!done && total <= 19 && textHint(text, start, start + run.length, field) === "card") return mask(CARD_MASK, text, start, start + run.length);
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

/** The digits of a token without its separators. No rule for phones asks about more than 40, so reading stops there. */
function firstDigits(token: string) {
  let digits = "";
  for (let at = 0; at < token.length && digits.length < 40; at++) if (/\d/.test(token[at])) digits += token[at];
  return digits;
}

function looksLikePhone(token: string, text: string, start: number, field: NumberHint) {
  if (token.startsWith("+")) return true;
  const hint = textHint(text, start, start + token.length, field);
  const digits = firstDigits(token);
  if (/^\(?\d+$/.test(token)) {
    if (hint === "personal") return true;
    if (hint === "other" || hint === "joined") return false;
    // National numbers and the 00 prefix; zero-padded ids start with more zeros or are longer.
    if (/^00?[1-9]\d{6,13}$/.test(digits)) return true;
    if (hint === "maybe") return !CLOCK_NUMBER.test(digits);
    return hint === "card" && digits.length < 13;
  }
  // A spreadsheet export writes a phone as 4155550132.0.
  if (hint === "personal") return !/^\d+\.\d+$/.test(token) || /^(?:\d{3}\.\d{7}|\d{9,}\.0+)$/.test(token);
  if (/^\d+\.\d+$/.test(token) || /^\d{9,}(?:-\d{9,})+$/.test(token)) return false;
  if (!/^[\d-]+$/.test(token)) return true;
  const stamp = /^((?:19|20)\d{2})(\d{2})(\d{2})-\d{1,9}$/.exec(token);
  if (stamp && validDay(Number(stamp[1]), Number(stamp[2]), Number(stamp[3]))) return false;
  if (digits.length > 15) return false;
  const id = hint === "other" || CODE_BEFORE.test(text.slice(Math.max(0, start - 24), start));
  return !id || digits.length < 9 || US_PHONE.test(token) || /^0[1-9]/.test(token);
}

/** "to%202026-12-31": the first two digits belong to the escape in front of the date. */
const isEncodedDate = (token: string, text: string, start: number) => text[start - 1] === "%" && isDateOrVersion(token.slice(2));

/** `label` gives cards and SSNs inside a hidden stretch their own mask. */
export function redactPhones(text: string, label: (match: string) => string, field?: NumberHint): string {
  const hide = (token: string, start: number) => {
    if (isDateOrVersion(token) || isEncodedDate(token, text, start)) return token;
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

/** Longest neighbouring text that can name a value, such as `"label": "What is your phone number?"`. */
export const MAX_LABEL = 60;
const LABEL_KEY = /^(?:type|name|kind|label|field|system|channel|key|title|tool|function)$/i;
const MESSAGE_KEY = /^(?:content|text|message|transcript|question|prompt|answer|reply|response)$/i;

/** `{"type": "phone", "value": "..."}`: a neighbour names what the value is. */
export function neighbourHint(entries: Iterable<[string, unknown]>): NumberHint {
  for (const [key, value] of entries) {
    if (LABEL_KEY.test(key) && typeof value === "string" && value.length <= MAX_LABEL && nameHint(value) === "personal") return "personal";
  }
  return undefined;
}

/** A short chat reply right after a message that asks for a phone number. */
export function replyHint(key: string, reply: string, previous: string): NumberHint {
  return MESSAGE_KEY.test(key) && reply.length <= 80 && previous.length <= 300 && ASKS_FOR_PHONE.test(fold(withoutMasks(previous))) ? "personal" : undefined;
}

export const isMessageKey = (key: string) => MESSAGE_KEY.test(key);

/**
 * The strict rule for public share pages: every run of nine or more digits is hidden, whatever surrounds it,
 * except calendar dates and short versions. Losing an order number there is cheaper than showing a phone.
 */
export function redactAllNumbers(text: string, label: (match: string) => string): string {
  return text.replace(PHONE, (match: string, start: number) => {
    if (match.split(/\s+/).every(isDateOrVersion) || isEncodedDate(match, text, start)) return match;
    const labelled = label(match);
    return /\d/.test(labelled) ? PHONE_MASK : labelled;
  });
}
