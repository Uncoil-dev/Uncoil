import type { OverviewRange } from "@/lib/projects-overview";
import { formatDuration } from "@/components/dashboard/tracing/format";

/** How numbers and times read on the All projects page: short, and in the reader's own time. */

const DAY = 86_400_000;
export const count = (value: number) => value.toLocaleString("en-US");

/** "0.4 s", "2.1 s", "11 s"; longer runs as everywhere else. */
export function runTime(ms: number | null) {
  if (ms === null) return "";
  if (ms > 0 && ms < 50) return "<0.1 s";
  if (ms < 9_950) return `${(ms / 1000).toFixed(1)} s`;
  return ms < 59_500 ? `${Math.round(ms / 1000)} s` : formatDuration(ms);
}

export function money(usd: number) {
  if (usd > 0 && usd < 0.005) return "<$0.01";
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A month's cost: whole dollars from $10, where cents say nothing. */
export const monthMoney = (usd: number) => (usd >= 10 ? `$${count(Math.round(usd))}` : money(usd));

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** "13:52" today, "13:52 yesterday", else the date. */
export function moment(at: number | string, now: number) {
  const date = new Date(at);
  if (sameDay(date, new Date(now))) return clock(date.getTime());
  return sameDay(date, new Date(now - DAY)) ? `${clock(date.getTime())} yesterday` : day(date.getTime());
}

/** "since 13:52" for several failures; a single one has no start, so "at 13:52" or "on 20 Dec". */
export function startedAt(at: number | string, runs: number, now: number) {
  const text = moment(at, now);
  return runs > 1 ? `since ${text}` : /^\d+ /.test(text) ? `on ${text}` : `at ${text}`;
}

export function ago(at: number | string, now: number) {
  const minutes = Math.floor((now - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)} h ago` : `on ${day(new Date(at).getTime())}`;
}

/** What one bar covers, for its hover text. */
export function slotLabel(range: OverviewRange, start: number) {
  if (range === "30d") return day(start);
  return range === "7d" ? `${day(start)}, ${clock(start)}` : clock(start);
}

/** Words under the chart, as positions from 0 to 1. A label that would touch the one before it, or "Now", is left out. */
export function timeMarks(range: OverviewRange, slots: number[], now: number): { at: number; text: string }[] {
  const all = slots.flatMap((start, i) => {
    const date = new Date(start), hour = date.getHours(), at = i / slots.length;
    if (i === 0) return [{ at, text: range === "24h" ? `${sameDay(date, new Date(now)) ? "" : "Yesterday "}${clock(start)}` : day(start) }];
    if (range === "24h") return hour === 0 ? [{ at, text: "Midnight" }] : hour % 8 === 0 ? [{ at, text: clock(start) }] : [];
    if (range === "7d") return hour < 6 ? [{ at, text: day(start) }] : [];
    return [{ at, text: day(start) }];
  });
  const marks: typeof all = [];
  for (const mark of all) {
    const last = marks.at(-1);
    const room = last ? (last.text.length > 8 ? 0.36 : 0.2) : 0;
    if (mark.at <= 0.84 && (!last || mark.at - last.at >= room)) marks.push(mark);
  }
  return marks;
}
