import { columnLabel } from "./trace-columns";

/** Columns that make up the two line phone entry: name and status on line 1, time, duration and cost on line 2. */
export const PHONE_IDS = ["name", "status", "startedAt", "latency", "cost"] as const;

/**
 * Below the sm breakpoint a row is a two line grid card. The cells of the table stay in place (one tr per trace);
 * only the five identity cells are shown and the rest stay behind the Columns control and the open trace.
 */
export function phoneRowClass(hasBox: boolean) {
  const tracks = hasBox ? "max-sm:grid-cols-[2.5rem_minmax(0,1fr)_auto_auto]" : "max-sm:grid-cols-[minmax(0,1fr)_auto_auto]";
  return `max-sm:grid max-sm:min-h-16 ${tracks} max-sm:grid-rows-[auto_auto] max-sm:content-center max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-0.5 max-sm:border-b max-sm:border-[#171B21] max-sm:py-1.5 max-sm:pr-1`;
}

/** Placement of one cell inside the phone grid. Cells outside the entry are hidden on phones. Class names are written out in full so Tailwind finds them. */
export function phoneCellClass(id: string, hasBox: boolean) {
  const base = "max-sm:max-w-none max-sm:border-b-0 max-sm:p-0 max-sm:min-w-0";
  switch (id) {
    case "name": return `${base} ${hasBox ? "max-sm:col-[2/4]" : "max-sm:col-[1/3]"} max-sm:row-[1] max-sm:text-sm`;
    case "status": return `${base} ${hasBox ? "max-sm:col-[4]" : "max-sm:col-[3]"} max-sm:row-[1] max-sm:justify-self-end`;
    case "startedAt": return `${base} ${hasBox ? "max-sm:col-[2]" : "max-sm:col-[1]"} max-sm:row-[2]`;
    case "latency": return `${base} ${hasBox ? "max-sm:col-[3]" : "max-sm:col-[2]"} max-sm:row-[2]`;
    case "cost": return `${base} ${hasBox ? "max-sm:col-[4]" : "max-sm:col-[3]"} max-sm:row-[2] max-sm:justify-self-end`;
    default: return "max-sm:hidden";
  }
}

/** The 40px checkbox cell on phones, spanning both lines. */
export const PHONE_BOX_CLASS = "max-sm:col-[1] max-sm:row-[1/3] max-sm:flex max-sm:size-10 max-sm:items-center max-sm:justify-center max-sm:border-b-0 max-sm:p-0";

/** Phones: one line with the page totals and a Sort control that replaces the column header buttons. */
export function PhoneListBar({ totals, columns, sort, dir, onSort }: {
  totals: string; columns: string[]; sort: string; dir: "asc" | "desc"; onSort: (key: string, dir: "asc" | "desc") => void;
}) {
  const keys = columns.filter((id) => id !== "feedback");
  if (!keys.includes(sort)) keys.unshift(sort);
  return (
    <div data-testid="trace-list-bar-phone" className="mt-2 flex min-h-10 items-center justify-between gap-2 text-xs text-[#C9CED6] sm:hidden">
      <span className="min-w-0 truncate font-mono max-[359px]:hidden" title="Totals for the traces listed on this page, after filters">{totals}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <label htmlFor="trace-sort-phone" className="text-[#8B93A1]">Sort</label>
        <select id="trace-sort-phone" value={sort} onChange={(event) => { if (event.target.value !== sort) onSort(event.target.value, "desc"); }}
          className="h-10 max-w-[9rem] rounded-md border border-[#262C35] bg-[#111418] px-2 text-xs text-[#E6E9EE]">
          {keys.map((id) => <option key={id} value={id}>{columnLabel(id)}</option>)}
        </select>
        <button type="button" onClick={() => onSort(sort, dir === "asc" ? "desc" : "asc")} aria-label={`Sort order: ${dir === "asc" ? "ascending" : "descending"}. Reverse it`}
          className="size-10 rounded-md border border-[#262C35] text-[#E6E9EE]"><span aria-hidden="true">{String.fromCharCode(dir === "asc" ? 8593 : 8595)}</span></button>
      </span>
    </div>
  );
}
