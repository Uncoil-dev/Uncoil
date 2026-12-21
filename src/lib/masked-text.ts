/**
 * True when recorded text was masked, cut or replaced by a placeholder, so it cannot stand in for
 * what the step really saw or returned. Plain short values such as "ok", "42" or "XXL" stay usable.
 */
const MASKED = new RegExp([
  String.raw`\*{3,}`,
  String.raw`[•●]{3,}`,
  String.raw`\b[xX]{4,}\b`,
  String.raw`\[(?:masked|hidden|redacted|pii|removed|filtered|scrubbed|omitted)`,
  // Bounded so an unclosed tag repeated many times is not rescanned to the end from every start (quadratic).
  String.raw`<(?:masked|hidden|redacted|pii|removed|filtered|scrubbed|omitted)\b[^>]{0,200}>`,
  String.raw`\[cut\b`,
  String.raw`\[truncation\b`,
  String.raw`\btruncated\b`,
  String.raw`\[(?:content )?not (?:recorded|captured)\]`,
  String.raw`\[\.\.\.\]`,
  String.raw`…\s*$`,
].join("|"), "i");

export function isMaskedText(value: string): boolean {
  return MASKED.test(value);
}
