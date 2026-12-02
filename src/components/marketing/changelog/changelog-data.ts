import type { LogRelease } from "@/lib/changelog-feed";
import type { IconName } from "@/components/marketing/feature/feature-icons";

/** The tabs of the log. Release-log headings other than the first three are folded into Notes. */
export const KINDS = ["Features", "Fixes", "SDK", "Notes"] as const;
export type Kind = (typeof KINDS)[number];

const KIND_OF: Record<string, Kind> = { Features: "Features", Fixes: "Fixes", "SDK changes": "SDK" };

type Area = { name: string; icon: IconName; match: RegExp; product: boolean };

/**
 * The part of Uncoil a note is about, decided by the first pattern that matches its text. Notes
 * that open on a site page are caught first, then the product areas, then the rest.
 */
export const AREAS: readonly Area[] = [
  { name: "Homepage", icon: "flag", match: /^(new )?homepage|^landing page|^(on )?the homepage/i, product: false },
  { name: "Website", icon: "cursor", match: /redrawn|\bfooter\b|\bmenus?\b|^new [\w ]*pages?\b|ideas board|Request a feature|Switch to Uncoil page|answer page|contact form|shared in chat|RSS feed/i, product: false },
  { name: "Error groups", icon: "error", match: /error groups?/i, product: true },
  { name: "Runs and traces", icon: "timeline", match: /\brun (page|view|header)\b|failed runs?\b|step inputs?|traces? list|topics endpoint/i, product: true },
  { name: "Plans and billing", icon: "coin", match: /free trial|subscription|plan (cards?|limits)|part of Pro|spans a month|\$\d/i, product: true },
  { name: "Alerts", icon: "bell", match: /\balerts?\b|Slack|Discord|Microsoft Teams/i, product: true },
  { name: "SDKs", icon: "code", match: /\bSDKs?\b|`UNCOIL_|\bplugins?\b|context fields/i, product: true },
  { name: "Email", icon: "mail", match: /\bemails?\b/i, product: true },
  { name: "Onboarding", icon: "check", match: /setup step|sign-up question|first-project/i, product: true },
  { name: "Docs", icon: "sheet", match: /\bdocs\b|documentation|\bguide\b|documented/i, product: false },
  { name: "Free tools", icon: "wrench", match: /free tool|calculator/i, product: false },
  { name: "Other", icon: "table", match: /./, product: false },
];

export type Entry = {
  id: string;
  kind: Kind;
  /** The release-log heading the note sits under, e.g. "Known limitations". */
  group: string;
  /** The first sentence, which says what changed. */
  lead: string;
  /** The remaining sentences: how it works. */
  rest: string;
  area: string;
  icon: IconName;
};

export type Chapter = { code: string; title: string; date: string | null; released: boolean; entries: Entry[] };

/** Splits a note after its first sentence. A full stop only ends a sentence when a space and a capital follow, so file names and versions stay whole. */
export function splitLead(text: string): [lead: string, rest: string] {
  const cut = text.match(/^(.*?[.!?])\s+(?=[A-Z"“])([\s\S]*)$/);
  return cut ? [cut[1], cut[2]] : [text, ""];
}

/** A note's area, read from its first sentence; the rest is only consulted when that names nothing. */
export function areaOf(text: string) {
  const find = (t: string) => AREAS.find((a) => a.match.test(t))!;
  const first = find(splitLead(text)[0]);
  return first.name === "Other" ? find(text) : first;
}

/** Turns the parsed release log into the page's chapters, newest first, one entry per note. */
export function buildChapters(releases: readonly LogRelease[]): Chapter[] {
  return releases.map((release, r) => {
    const released = release.date !== null;
    const previous = releases.slice(r + 1).find((x) => x.date !== null);
    return {
      code: release.code,
      title: released ? release.code : previous ? `Since ${previous.code}` : "In progress",
      date: release.date,
      released,
      entries: release.groups.flatMap((group) =>
        group.items.map((text, i) => {
          const [lead, rest] = splitLead(text);
          const area = areaOf(text);
          return { id: `${release.code}-${group.name}-${i}`, kind: KIND_OF[group.name] ?? "Notes", group: group.name, lead, rest, area: area.name, icon: area.icon };
        }),
      ),
    };
  });
}

/** Every note that is a change to Uncoil (not a release-keeping note), newest first. */
export const shipped = (chapters: readonly Chapter[]) => chapters.flatMap((c) => c.entries).filter((e) => e.kind !== "Notes");

/** The newest change in each of the `count` areas that changed most recently, newest first. */
export function newestPerArea(chapters: readonly Chapter[], count: number) {
  const seen = new Set<string>();
  return shipped(chapters).filter((e) => !seen.has(e.area) && seen.add(e.area)).slice(0, count);
}

/** The product areas with the most notes, busiest first, each with its newest note. */
export function busiestAreas(chapters: readonly Chapter[], count = 4) {
  const all = shipped(chapters);
  return AREAS.filter((a) => a.product)
    .map((a) => {
      const own = all.filter((e) => e.area === a.name);
      return { name: a.name, icon: a.icon, count: own.length, newest: own[0]?.lead ?? "" };
    })
    .filter((a) => a.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, count);
}

export type Filter = { kind: Kind | "All"; area: string | null; query: string };

/** Whether a note passes the chosen tab, area and search words (every word must appear somewhere in the note). */
export function matches(entry: Entry, { kind, area, query }: Filter) {
  if (kind !== "All" && entry.kind !== kind) return false;
  if (area && entry.area !== area) return false;
  const hay = `${entry.lead} ${entry.rest} ${entry.area} ${entry.group}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}
