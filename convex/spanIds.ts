/** How many recent span ids a run or session remembers to recognise a span that is delivered again. */
export const RECENT_SPAN_ID_LIMIT = 100;

/**
 * A 53-bit fingerprint of a span id (cyrb53). Every new step reads and rewrites the whole list of remembered ids, so they
 * are kept as short as is safe: at 100 ids a mix-up is a matter of one step in tens of trillions.
 */
export function shortSpanId(spanId: string) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < spanId.length; i++) {
    const code = spanId.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Where a span id is in a list of remembered ids, or -1. Lists written before ids were shortened hold whole ids. */
export function indexOfSpanId(remembered: string[] | undefined, spanId: string) {
  const short = shortSpanId(spanId);
  return remembered?.findIndex((id) => id === short || id === spanId) ?? -1;
}

export function rememberSpanId(remembered: string[] | undefined, spanId: string) {
  return [...(remembered ?? []), shortSpanId(spanId)].slice(-RECENT_SPAN_ID_LIMIT);
}
