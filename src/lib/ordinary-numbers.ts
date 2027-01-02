/**
 * Numbers that the wide phone and card rules also match, but that no phone or card number is written like. Anything that could
 * be one stays hidden, so barcodes, parcel numbers and order numbers made only of digits are not in here.
 */

// Exact positions are personal data, so a number beside one of these words is no ordinary number.
const PLACE = /(?:^|[^a-z])(?:lat|lng|lon|long|geo|gps)(?![a-z])|latitude|longitude|coord|location|position|geo_?(?:point|json|metry)|(?:^|[a-z_])(?:Lat|Lng|Lon)(?![a-z])/i;
// The address of a machine in a private network. Groups of three digits with a zero in front are left out.
const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
const PRIVATE_ADDRESS = new RegExp(`^(?:10\\.${OCTET}|127\\.${OCTET}|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))\\.${OCTET}\\.${OCTET}$`);
// Only years around now: an older date can be a birth date.
const DATE = /^(?:(20[2-4]\d)([-.])(\d\d)\2(\d\d)|(\d\d)([-.])(\d\d)\6(20[2-4]\d))$/;

function isDate(text: string) {
  const parts = DATE.exec(text);
  if (!parts) return false;
  const [year, month, day] = (parts[1] ? [parts[1], parts[3], parts[4]] : [parts[8], parts[7], parts[5]]).map(Number);
  const exists = (m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(year, m, 0)).getUTCDate();
  // With the year last, the month can also come first.
  return exists(month, day) || (!parts[1] && exists(day, month));
}

function hasCheckDigit(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
  }
  return sum % 10 === 0;
}

/** True when a whole match of a phone or card rule is a date, a time, a private network address or a long decimal. `text` and `start` say where it stands. */
export function isOrdinaryNumber(match: string, text: string, start: number) {
  if (PRIVATE_ADDRESS.test(match) || isDate(match)) return true;
  // "2026-11-05 08:30" is matched up to the hour.
  const hour = / (?:[01]\d|2[0-3])$/.exec(match);
  if (hour) return isDate(match.slice(0, hour.index)) && /^:[0-5]\d(?!\d)/.test(text.slice(start + match.length, start + match.length + 4));
  const [from, to, ...more] = match.split(" - ");
  if (to && !more.length) return isDate(from) && isDate(to);
  // Two years. Eight-digit phone numbers in two halves don't start with a 1.
  const years = /^(1[5-9]\d\d)-((?:1[5-9]|20)\d\d)$/.exec(match);
  if (years) return years[1] < years[2];
  // A computed decimal such as 0.016666666666666666 has more digits than a phone number.
  const decimal = /^\d{1,3}\.(\d{13,})$/.exec(match);
  return decimal !== null && !hasCheckDigit(decimal[1]) && !PLACE.test(text.slice(Math.max(0, start - 60), start));
}

/** True for a JSON number that is a measurement. A phone or card number has no decimals, or only zeros when a table program saved it. */
export const isMeasurement = (raw: string, field: string) => /^-?\d{1,6}\.\d*[1-9]\d*(?:[eE]-\d+)?$/.test(raw) && !PLACE.test(field);
