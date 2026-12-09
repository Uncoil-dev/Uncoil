/** Finds secrets and personal data in pasted text and returns a redacted copy. Runs entirely in the browser. */

export type FindingKind =
  | "privateKey" | "anthropic" | "openai" | "aws" | "github" | "stripe" | "google" | "slack" | "uncoil" | "jwt"
  | "secret" | "card" | "email" | "phone" | "ip" | "token";

export type KindInfo = { kind: FindingKind; label: string; tag: string; group: "secret" | "personal" };

/** Listed in priority order: when two matches overlap, the one listed first wins. */
export const KINDS: readonly KindInfo[] = [
  { kind: "privateKey", label: "Private keys", tag: "PRIVATE_KEY", group: "secret" },
  { kind: "anthropic", label: "Anthropic keys", tag: "ANTHROPIC_KEY", group: "secret" },
  { kind: "openai", label: "OpenAI keys", tag: "OPENAI_KEY", group: "secret" },
  { kind: "aws", label: "AWS access keys", tag: "AWS_KEY", group: "secret" },
  { kind: "github", label: "GitHub tokens", tag: "GITHUB_TOKEN", group: "secret" },
  { kind: "stripe", label: "Stripe secret keys", tag: "STRIPE_KEY", group: "secret" },
  { kind: "google", label: "Google API keys", tag: "GOOGLE_KEY", group: "secret" },
  { kind: "slack", label: "Slack tokens", tag: "SLACK_TOKEN", group: "secret" },
  { kind: "uncoil", label: "Uncoil keys", tag: "UNCOIL_KEY", group: "secret" },
  { kind: "jwt", label: "JWTs", tag: "JWT", group: "secret" },
  { kind: "secret", label: "Passwords and secret values", tag: "SECRET", group: "secret" },
  { kind: "card", label: "Card numbers", tag: "CARD", group: "personal" },
  { kind: "email", label: "Emails", tag: "EMAIL", group: "personal" },
  { kind: "phone", label: "Phone numbers", tag: "PHONE", group: "personal" },
  { kind: "ip", label: "IP addresses", tag: "IP", group: "personal" },
  { kind: "token", label: "Random-looking tokens", tag: "TOKEN", group: "secret" },
];

export type Finding = { kind: FindingKind; start: number; end: number; value: string };
export type MaskStyle = "labels" | "stars";
export type ScrubResult = { findings: Finding[]; counts: Partial<Record<FindingKind, number>>; text: string };

type Rule = { kind: FindingKind; pattern: RegExp; group?: boolean; keep?: (value: string, text: string, start: number) => boolean };

const STOP_VALUES = /^(?:null|none|nil|undefined|true|false|redacted|hidden|secret|password|changeme|example|x{3,}|\*+)$/i;
/** Template placeholders such as ${VAR}, $VAR, <token>, %VAR%, [REDACTED] and {{ secret }}. */
const PLACEHOLDER = /^(?:\$\{[^}]*\}|\$[A-Z_][A-Z0-9_]*|<[^>]*>|%[A-Z_][A-Z0-9_]*%|\[[^\]]*\]|\{\{.*\}\})$/;
const SECRET_NAME = String.raw`\b(?:[a-z0-9]{1,40}[_-]){0,6}(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key)`;

const RULES: Rule[] = [
  { kind: "privateKey", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|[\s\S]*$)/g },
  { kind: "anthropic", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: "openai", pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "aws", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: "github", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g },
  { kind: "stripe", pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b|\bwhsec_[A-Za-z0-9]{16,}\b/g },
  { kind: "google", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: "slack", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { kind: "uncoil", pattern: /\buncoil_sk_live_[A-Za-z0-9_-]{8,}/g },
  { kind: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  // Quoted values are taken up to the closing quote so spaces and commas inside a password stay hidden.
  { kind: "secret", pattern: new RegExp(`${SECRET_NAME}["']?\\s*[:=]\\s*(?:"([^"\\n]{4,256})"|'([^'\\n]{4,256})'|([^\\s"',;{}]{6,}))`, "gi"), group: true, keep: (v) => !STOP_VALUES.test(v.trim()) && !PLACEHOLDER.test(v.trim()) },
  { kind: "secret", pattern: /\b(?:Bearer|Basic)\s+([A-Za-z0-9._~+/-]{8,}=*)/g, group: true },
  // The password runs to the last @ before the host, so a password containing @ is hidden whole.
  { kind: "secret", pattern: /\b[a-z][a-z0-9+.-]{0,15}:\/\/[^\s:@/]{1,256}:([^\s/]{1,256})@(?=[^@\s/]*(?:[/\s:?#]|$))/gi, group: true },
  { kind: "card", pattern: /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g, keep: isCard },
  { kind: "email", pattern: /(?<![\w.+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,6}\.[A-Za-z]{2,24}(?![\w-])/g },
  { kind: "phone", pattern: /(?<![\w+])\+\d{1,3}[ .-]?(?:\(\d{1,4}\)[ .-]?)?\d{2,4}(?:[ .-]?\d{2,4}){1,4}(?![\w])/g, keep: (v) => digitCount(v) >= 8 && digitCount(v) <= 15 },
  { kind: "phone", pattern: /(?<![\w(])(?:\(\d{3}\)\s?|\d{3}[-. ])\d{3}[-. ]\d{4}(?![\w])/g },
  { kind: "ip", pattern: /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?!\.?\d)/g, keep: isAddress },
  { kind: "token", pattern: /(?<![\w-])[A-Za-z0-9_-]{24,}={0,2}(?![\w-])/g, keep: looksRandom },
];

const PRIORITY = new Map(KINDS.map((k, i) => [k.kind, i]));
const TAG = new Map(KINDS.map((k) => [k.kind, k.tag]));

function digitCount(v: string) {
  return v.replace(/\D/g, "").length;
}

function isCard(v: string) {
  const digits = v.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19 || !/^[2-6]/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

function isAddress(v: string, text: string, start: number) {
  if (v === "0.0.0.0" || v.startsWith("127.")) return false;
  return !/(?:version|ver|v)\s*$/i.test(text.slice(Math.max(0, start - 10), start));
}

function looksRandom(v: string) {
  const s = v.replace(/=+$/, "");
  if (/^[0-9a-f-]+$/i.test(s)) return false; // hashes, trace ids and UUIDs
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || digitCount(s) < 3) return false;
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let entropy = 0;
  for (const n of freq.values()) entropy -= (n / s.length) * Math.log2(n / s.length);
  return entropy >= 3.8;
}

/** All findings in the text, non-overlapping, in reading order. */
export function findSensitive(text: string): Finding[] {
  const candidates: Finding[] = [];
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.pattern)) {
      // With groups, the value is the first one that matched; it always sits at the end of the match.
      const value = rule.group ? m.slice(1).find((g) => g !== undefined) : m[0];
      if (!value) continue;
      const start = (m.index ?? 0) + (rule.group ? m[0].lastIndexOf(value) : 0);
      if (rule.keep && !rule.keep(value, text, start)) continue;
      candidates.push({ kind: rule.kind, start, end: start + value.length, value });
    }
  }
  candidates.sort((a, b) => PRIORITY.get(a.kind)! - PRIORITY.get(b.kind)! || b.end - b.start - (a.end - a.start));
  // Kept findings stay sorted by start and never overlap, so only the neighbours of an insert point can clash.
  const kept: Finding[] = [];
  for (const c of candidates) {
    let lo = 0;
    let hi = kept.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (kept[mid].start < c.start) lo = mid + 1;
      else hi = mid;
    }
    const before = kept[lo - 1];
    const after = kept[lo];
    if ((before && before.end > c.start) || (after && after.start < c.end)) continue;
    kept.splice(lo, 0, c);
  }
  return kept;
}

export function mask(finding: Finding, style: MaskStyle, index: number) {
  return style === "stars" ? "*".repeat(Math.min(Math.max(finding.value.length, 4), 32)) : `[${TAG.get(finding.kind)}_${index}]`;
}

/** Redacts every finding whose kind is not skipped. The same value always gets the same label. */
export function scrub(text: string, options: { style?: MaskStyle; skip?: readonly FindingKind[] } = {}): ScrubResult {
  const style = options.style ?? "labels";
  const skip = new Set(options.skip ?? []);
  const findings = findSensitive(text);
  const counts: Partial<Record<FindingKind, number>> = {};
  const numbers = new Map<string, number>();
  const perKind = new Map<FindingKind, number>();
  let out = "";
  let at = 0;
  for (const f of findings) {
    counts[f.kind] = (counts[f.kind] ?? 0) + 1;
    if (skip.has(f.kind)) continue;
    const key = `${f.kind}\u0000${f.value}`;
    if (!numbers.has(key)) {
      perKind.set(f.kind, (perKind.get(f.kind) ?? 0) + 1);
      numbers.set(key, perKind.get(f.kind)!);
    }
    out += text.slice(at, f.start) + mask(f, style, numbers.get(key)!);
    at = f.end;
  }
  return { findings, counts, text: out + text.slice(at) };
}
