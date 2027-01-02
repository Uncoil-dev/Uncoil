/**
 * Numbers that the wide phone and card rules also match, but that no phone or card number is written like. Anything that could
 * be one stays hidden, so barcodes, parcel numbers, order numbers and ranges of years are not in here.
 */

// Exact positions are personal data, and they are decimals too.
const PLACE = /(?:^|[^a-z])(?:lat|lng|lon|long|geo|gps|maps?)(?![a-z])|lati?tud|lengi?tud|long?itud|coord|location|position/i;
// A phone can also be written as four groups with dots.
const PHONE_WORD = /(?:tel|tlf|phone|telefon\w{0,3}|mobile?|mob|cell|fax|call|sms|whatsapp)(?:[ _-]?(?:number|nummer|nr|no))?[.:)\s"'=]{0,4}$|\d\/$/i;

/** An address of the computer itself or of a private network. It says which service was down and points to no person. */
export function isPrivateAddress(text: string, before: string) {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) < 256)) return false;
  const [a, b] = parts.map(Number);
  const isPrivate = text === "0.0.0.0" || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  return isPrivate && !PHONE_WORD.test(before.slice(-20));
}

/**
 * True for a computed decimal such as 0.016666666666666666, which has more digits than a phone number. Only after a zero:
 * 59.91386881234567 can be a position, and "2.8613912345671" a phone number in a numbered list.
 */
export const isLongDecimal = (text: string, before: string) => /^0\.\d{13,19}$/.test(text) && !PLACE.test(before.slice(-60));

// "mean" and "seconds" alone are not in here: a table of positions has them too.
const MEASURE = /(?:^|_)(?:score|duration|elapsed|took|latency|runtime|millis|ms|cost|costs|usd|eur|price|amount|total|subtotal|rate|ratio|percent|percentage|pct|confidence|similarity|probability|temperature|weight|loss|accuracy)(?:_(?:ms|s|secs?|seconds|usd|eur))?$/;

/**
 * True for a number in JSON that is a measurement: 0.8437219465 under any name, 12.3456789 only under a name that says what
 * was measured. A phone or card number has no decimals, or only zeros when a table program saved it.
 */
export function isMeasurement(raw: string, field: string) {
  const whole = /^-?(\d{1,6})\.\d*[1-9]\d*(?:[eE]-\d+)?$/.exec(raw)?.[1];
  if (whole === undefined) return false;
  const name = field.slice(-80).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  return !PLACE.test(name) && (whole === "0" || MEASURE.test(name));
}
