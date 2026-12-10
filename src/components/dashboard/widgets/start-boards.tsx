import { widgetInfo } from "@/lib/widget-utils";

const PAGE_FONT = "font-[family-name:var(--font-geist-pixel-square)]";

/** Ready-made boards offered on the empty state; every id is a widget in the library. */
export const STARTER_BOARDS = [
  { name: "Overview", blurb: "Runs, failures and spend at a glance.", widgets: ["trace_volume", "error_rate", "cost_daily", "cost_by_model"] },
  { name: "Reliability", blurb: "How often runs fail and how long they take.", widgets: ["trace_volume", "error_rate", "latency"] },
  { name: "Cost watch", blurb: "Where the money goes: models, tools and users.", widgets: ["cost_daily", "cost_by_model", "cost_by_tool", "top_users"] },
] as const;

/** First-board start screen: name field plus three ready-made boards that create themselves on click. */
export function StartScreen({ name, onName, onSubmit, onPick, busy }: { name: string; onName: (value: string) => void; onSubmit: (event: React.FormEvent) => void; onPick: (board: (typeof STARTER_BOARDS)[number]) => void; busy: boolean }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380]">No boards yet</p>
      <h2 className={`${PAGE_FONT} mt-3 text-3xl leading-tight sm:text-4xl`}>Your own control room</h2>
      <p className="mt-3 max-w-xl text-sm leading-6 text-[#8B93A1]">A board is a page of charts you choose. Name one to begin, or start from a ready-made board and change it any time.</p>
      <form onSubmit={onSubmit} className="mt-6 flex max-w-xl flex-wrap gap-2">
        <label className="sr-only" htmlFor="first-dash">Board name</label>
        <input id="first-dash" value={name} onChange={(e) => onName(e.target.value)} maxLength={80} placeholder="Overview" className="h-10 min-w-0 flex-1 border border-[#2C333D] bg-[#0B0D10] px-3 font-mono text-xs text-[#E6E9EE] placeholder:text-[#6B7380] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D]" />
        <button type="submit" disabled={busy} className="h-10 bg-[#F4D44D] px-5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#090909] shadow-[3px_3px_0_#eceae3] hover:bg-[#FFF4B5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4D44D] disabled:opacity-40">Create</button>
      </form>
      <p className="mt-10 font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380]">Or start from one of these</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-3">
        {STARTER_BOARDS.map((board) => (
          <li key={board.name}>
            <button type="button" disabled={busy} onClick={() => onPick(board)} className="flex h-full w-full flex-col border border-[#262C35] bg-[#0E1115] p-4 text-left shadow-[3px_3px_0_#1F242C] hover:border-[#F4D44D] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D] disabled:opacity-40">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#E6E9EE]">{board.name}</span>
              <span className="mt-1.5 text-xs leading-5 text-[#8B93A1]">{board.blurb}</span>
              <span className="mt-3 grid gap-1">
                {board.widgets.map((id) => <span key={id} className="truncate border-l-2 border-[#F4D44D] pl-2 font-mono text-[10px] uppercase tracking-[0.08em] text-[#C9CED6]">{widgetInfo(id)?.title ?? id}</span>)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
