"use client";

import type { ReactNode } from "react";
import { UserAvatar } from "@/components/dashboard/user-avatar";
import { cn, formatCurrency } from "@/lib/utils";

const count = (value: number) => value.toLocaleString("en-US");
const EMPTY = "bg-[#1A1F27]";

/**
 * A limit drawn as squares. Up to 100, each square is one thing (one AI check, one run); above that the whole limit is
 * 100 squares. Anything used lights at least the first square. Squares past `included` are the paid plan's buffer.
 */
export function LimitSquares({ used, limit, included = limit, unit, columns = 20 }: { used: number; limit: number; included?: number; unit: string; columns?: 10 | 20 | 25 }) {
  const total = Math.max(1, Math.min(100, limit));
  const each = limit / total;
  const lit = used <= 0 ? 0 : Math.min(total, Math.max(1, Math.floor(used / each)));
  const buffer = Math.round((included / limit) * total);
  const near = used >= included * 0.8;
  return (
    <div>
      <div
        role="meter"
        aria-label={`${count(used)} of ${count(included)} ${unit} used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        title={`${count(used)} of ${count(included)} ${unit} used`}
        className={cn("grid gap-[3px]", columns === 25 ? "grid-cols-[repeat(25,minmax(0,1fr))]" : columns === 20 ? "grid-cols-[repeat(20,minmax(0,1fr))]" : "grid-cols-10")}
      >
        {Array.from({ length: total }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={cn("aspect-square", index < lit ? (near ? "bg-[#F4D44D]" : "bg-[#E6E9EE]") : index >= buffer ? "bg-[repeating-linear-gradient(135deg,#3A424E_0_1px,transparent_1px_4px)]" : EMPTY)}
          />
        ))}
      </div>
      <p className="mt-2 text-[12px] text-[#8B93A1]">
        {each === 1 ? `One square is one of your ${count(limit)}.` : `One square is ${count(Math.round(each))} ${unit}.`}
        {buffer < total ? " Striped squares are extra room past your plan." : ""}
      </p>
    </div>
  );
}

/** One horizontal bar with its number, for a limit that empties again by itself. */
export function LimitBar({ used, limit, label }: { used: number; limit: number; label: string }) {
  const share = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <span className="flex items-center gap-3">
      <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} className={cn("relative h-2 w-28", EMPTY)}>
        <span className={cn("absolute inset-y-0 left-0", share >= 80 ? "bg-[#F4D44D]" : "bg-[#E6E9EE]")} style={{ width: `${used > 0 ? Math.max(2, share) : 0}%` }} />
      </span>
      <span className="font-mono text-[12.5px] text-[#E6E9EE]">{count(used)} of {count(limit)}</span>
    </span>
  );
}

/** Where one length of history sits on a line that runs from today back to the longest one shown. Square root, so 30 days stays visible beside 365. */
export const historyAt = (days: number, longest: number) => Math.min(100, Math.sqrt(Math.max(0, days) / Math.max(1, longest)) * 100);

/** How far back data goes: today on the left, older to the right, and what falls off the end is deleted. */
export function HistoryLine({ rows, planDays }: { rows: { name: string; /** Null keeps everything. */ days: number | null }[]; /** The plan's longest history, or null for no limit. */ planDays: number | null }) {
  const longest = Math.max(planDays ?? 0, ...rows.map((row) => row.days ?? 0), 30);
  const marks = [1, 7, 30, 90, 365, 1095, 3650].filter((days) => days <= longest);
  return (
    <div role="img" aria-label={rows.map((row) => `${row.name}: ${row.days === null ? "kept for good" : `${row.days} ${row.days === 1 ? "day" : "days"}`}`).join(". ")} className="grid gap-3">
      {rows.map((row) => (
        <div key={row.name}>
          <div className="mb-1.5 flex justify-between text-[12px]">
            <span className="text-[#8B93A1]">{row.name}</span>
            <span className="font-mono text-[#E6E9EE]">{row.days === null ? "Kept for good" : `${count(row.days)} ${row.days === 1 ? "day" : "days"}`}</span>
          </div>
          <div className="relative h-3 bg-[repeating-linear-gradient(135deg,#262C35_0_1px,transparent_1px_5px)]">
            <div className="absolute inset-y-0 left-0 bg-[#E6E9EE] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${row.days === null ? 100 : historyAt(row.days, longest)}%` }} />
            {row.days !== null ? <div className="absolute -inset-y-1 w-[3px] -translate-x-full bg-[#F4D44D] transition-[left] duration-200 motion-reduce:transition-none" style={{ left: `${historyAt(row.days, longest)}%` }} /> : null}
          </div>
        </div>
      ))}
      <div className="relative h-4 font-mono text-[11px] text-[#8B93A1]">
        <span className="absolute left-0">Today</span>
        {marks.filter((days) => historyAt(days, longest) > 14).map((days) => (
          <span key={days} className="absolute -translate-x-full" style={{ left: `${historyAt(days, longest)}%` }}>{days >= 365 ? `${days / 365}y` : `${days}d`}</span>
        ))}
      </div>
    </div>
  );
}

/** What recent runs really cost, oldest first, against the cap being typed. Runs above the line are the ones a cap like it is for. */
export function RunCosts({ costs, cap }: { costs: number[]; cap: number | null }) {
  const top = Math.max(...costs, cap ?? 0, 0) * 1.15 || 1;
  const over = cap === null ? 0 : costs.filter((cost) => cost >= cap).length;
  const highest = Math.max(0, ...costs);
  if (!costs.length) {
    return (
      <div>
        <div aria-hidden className="relative flex h-24 items-end gap-[3px] border-b border-[#262C35]">
          {Array.from({ length: 25 }, (_, index) => <span key={index} className={cn("h-[3px] flex-1", EMPTY)} />)}
          {cap !== null ? <span className="absolute inset-x-0 top-[13%] border-t border-dashed border-[#F4D44D]" /> : null}
        </div>
        <p className="mt-2 text-[12px] text-[#8B93A1]">No runs yet. Your last 25 runs show up here with what each one cost, so you can pick a cap that fits.</p>
      </div>
    );
  }
  return (
    <div>
      <div role="img" aria-label={`Cost of the last ${costs.length} runs, highest ${formatCurrency(highest)}${cap === null ? "" : `, ${over} at or above the cap`}`} className="relative flex h-24 items-end gap-[3px] border-b border-[#262C35]">
        {costs.map((cost, index) => (
          <span key={index} title={formatCurrency(cost)} className="flex h-full flex-1 items-end">
            <span className={cn("w-full", cap !== null && cost >= cap ? "bg-[#F4D44D]" : "bg-[#6B7380]")} style={{ height: `${Math.max(2, (cost / top) * 100)}%` }} />
          </span>
        ))}
        {cap !== null ? (
          <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-[#F4D44D] transition-[bottom] duration-200 motion-reduce:transition-none" style={{ bottom: `${(cap / top) * 100}%` }}>
            <span className="absolute right-0 top-0 -translate-y-full bg-[#0E1115] px-1 font-mono text-[11px] text-[#F4D44D]">{formatCurrency(cap)}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-[12px] text-[#8B93A1]">
        Your last {costs.length === 1 ? "run" : `${costs.length} runs`}, newest on the right. The most expensive cost {formatCurrency(highest)}.
        {cap === null ? "" : over ? ` ${over} reached this cap.` : " None reached this cap."}
      </p>
    </div>
  );
}

/** One box for each seat: the people in it, open invitations, and seats still free. */
export function Seats({ people, invited, limit }: { people: { id: string; name: string; image?: string | null }[]; invited: number; /** Null means no limit. */ limit: number | null }) {
  const taken = people.length + invited;
  const free = limit === null ? 0 : Math.max(0, limit - taken);
  const box = "flex size-10 shrink-0 items-center justify-center overflow-hidden";
  const more = (value: number, what: string): ReactNode => <span className={cn(box, "border border-[#262C35] font-mono text-[12px] text-[#8B93A1]")} title={what}>+{value}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div role="img" aria-label={`${people.length} people, ${invited} invited${limit === null ? "" : `, ${free} seats free`}`} className="flex flex-wrap gap-1.5">
        {people.slice(0, 12).map((person) => <span key={person.id} title={person.name} className={box}><UserAvatar id={person.id} image={person.image} name={person.name} size={40} /></span>)}
        {people.length > 12 ? more(people.length - 12, `${people.length - 12} more people`) : null}
        {Array.from({ length: Math.min(invited, 6) }, (_, index) => <span key={`invited-${index}`} title="Invited, not joined yet" className={cn(box, "border border-[#F4D44D] font-mono text-[14px] text-[#F4D44D]")}>?</span>)}
        {Array.from({ length: Math.min(free, 8) }, (_, index) => <span key={`free-${index}`} title="Free seat" className={cn(box, "border border-dashed border-[#3A424E]")} />)}
        {free > 8 ? more(free - 8, `${free - 8} more free seats`) : null}
      </div>
      <p className="text-[13px] text-[#8B93A1]">
        <span className="font-mono text-[#E6E9EE]">{limit === null ? count(taken) : `${count(taken)} of ${count(limit)}`}</span> {limit === null ? "seats used, no limit" : "seats used"}
        {invited ? `, ${invited} waiting to join` : ""}
      </p>
    </div>
  );
}
