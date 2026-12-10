import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatLastChecked, comparisons, uncoilPlans, uncoilRows, type Comparison } from "@/lib/seo-pages";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { CostView, MoveOver } from "./compare-motion";

export { CompareTop, MoveOver, TraceRun } from "./compare-motion";
export { INK, PAPER } from "./compare-ground";

const PAD = "px-5 py-12 md:px-10 md:py-16";

/** Which tool are you weighing: one tile per comparison page, each opening with the case for the other tool. */
export function Tools() {
  return (
    <nav aria-labelledby="which-tool">
      <h2 id="which-tool" className="sr-only">Which tool are you weighing?</h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {comparisons.map((c) => (
          <li key={c.slug}>
            <Link
              href={`/compare/${c.slug}`}
              className="group flex h-full flex-col sm:min-h-44 border-2 border-[#090909] bg-[#eceae3] p-4 transition-[transform,box-shadow,background-color,color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#090909] hover:text-[#eceae3] hover:shadow-[6px_6px_0_0_#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="font-pixel text-[1.75rem] leading-[0.95] tracking-[-0.05em]">{c.name}</span>
                <ArrowRight className="mt-1 size-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
              <span className={`mt-auto pt-3 opacity-60 sm:pt-5 ${LABEL}`}>Pick {c.name} when</span>
              <span className="mt-1.5 text-[14px] leading-5">{c.pickThem[0]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The short answer on a comparison page: when to pick the other tool, then when to pick Uncoil. */
export function PickSheet({ c }: { c: Comparison }) {
  const list = (items: readonly string[]) => (
    <ul className="mt-5 space-y-3">
      {items.map((t) => (
        <li key={t} className="grid grid-cols-[0.5rem_1fr] gap-3 text-[15px] leading-6">
          <span aria-hidden="true" className="mt-2 size-2 bg-current" />
          {t}
        </li>
      ))}
    </ul>
  );
  return (
    <div>
      <h2 className="sr-only">Which one should you pick?</h2>
      <div className="grid gap-5 md:grid-cols-2 md:gap-6">
        <div className="border-2 border-[#090909] bg-[#eceae3] p-6 md:p-7">
          <h3 className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">Pick {c.name} if</h3>
          {list(c.pickThem)}
        </div>
        <div className="border-2 border-[#090909] bg-[#f4d44d] p-6 shadow-[6px_6px_0_0_#090909] md:p-7">
          <h3 className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">Pick Uncoil if</h3>
          {list(c.pickUncoil)}
        </div>
      </div>
      <p className="mt-6 max-w-3xl text-[14px] leading-6 text-[#090909]/60">About {c.name}: {c.theirs}</p>
    </div>
  );
}

/** Where the two differ: a ruled sheet, one row per area, with plain credit to the other tool beside it. */
export function SideBySide({ c }: { c: Comparison }) {
  const cell = "block px-0 py-1 md:table-cell md:px-5 md:py-5 md:align-top";
  return (
    <section aria-labelledby="differ" className={PAD}>
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="differ" className={H2}>Where they differ.</h2>
          <p className={`max-w-[38ch] text-[#090909]/70 ${BODY}`}>
            Facts last checked <time dateTime={c.lastChecked}>{formatLastChecked(c.lastChecked)}</time>. Summaries of {c.name} can go out of date, so check its own site too.
          </p>
        </div>
        <div className={`mt-10 grid gap-6 md:mt-12 ${c.theirEdge ? "lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]" : ""}`}>
          <table className="block w-full border-2 border-[#090909] bg-[#eceae3] text-left md:table">
            <caption className="sr-only">Uncoil and {c.name}, area by area</caption>
            <thead className="hidden md:table-header-group">
              <tr className="border-b-2 border-[#090909]">
                <th scope="col" className={`w-[9rem] px-5 py-3 ${LABEL}`}>Area</th>
                <th scope="col" className="px-5 py-3 font-pixel text-2xl font-normal tracking-[-0.05em]">{c.name}</th>
                <th scope="col" className="bg-[#f4d44d] px-5 py-3 font-pixel text-2xl font-normal tracking-[-0.05em]">Uncoil</th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {c.rows.map(([area, them, us], i) => (
                <tr key={area} className={`block p-5 md:table-row md:p-0 ${i ? "border-t-2 border-[#090909]/15" : ""}`}>
                  <th scope="row" className={`${cell} font-mono text-[11px] font-medium uppercase tracking-[0.14em]`}>{area}</th>
                  <td className={`${cell} text-[15px] leading-6 text-[#090909]/70`}>
                    <span className={`block pt-2 md:hidden ${LABEL} text-[#090909]/50`}>{c.name}</span>
                    {them}
                  </td>
                  <td className={`${cell} text-[15px] leading-6 md:border-l-2 md:border-[#090909]`}>
                    <span className={`block pt-2 md:hidden ${LABEL} text-[#090909]/50`}>Uncoil</span>
                    {us}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.theirEdge && (
            <aside aria-labelledby="their-edge" className="bg-[#090909] p-6 text-[#eceae3] shadow-[6px_6px_0_0_#f4d44d] md:p-7">
              <h3 id="their-edge" className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">Where {c.name} is ahead</h3>
              <ul className="mt-5 space-y-4">
                {c.theirEdge.map((t) => (
                  <li key={t} className="grid grid-cols-[0.5rem_1fr] gap-3 text-[14px] leading-6 text-[#eceae3]/80">
                    <span aria-hidden="true" className="mt-2 size-2 bg-[#eceae3]/60" />
                    {t}
                  </li>
                ))}
              </ul>
              {c.news && <p className="mt-6 border-t border-[#eceae3]/20 pt-4 text-[13px] leading-6 text-[#eceae3]/60">Recent news: {c.news}</p>}
            </aside>
          )}
        </div>
      </div>
    </section>
  );
}

const CHECKS = [
  ["How traces get in", uncoilRows.tracing],
  ["Cost", uncoilRows.cost],
  ["Evaluation", uncoilRows.eval],
  ["Where data lives", uncoilRows.region],
] as const;

/** What Uncoil covers on the four checks every comparison page uses: one ruled strip, four columns. */
export function Checks() {
  return (
    <section aria-labelledby="checks" className={PAD}>
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="checks" className={H2}>What Uncoil covers.</h2>
          <p className={`max-w-[40ch] text-[#090909]/70 ${BODY}`}>Teams compare on these four. Uncoil is open source under the MIT license: use the managed cloud or host it yourself.</p>
        </div>
        <dl className="mt-10 grid border-2 border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909] md:mt-12 md:grid-cols-2 lg:grid-cols-4">
          {CHECKS.map(([k, v], i) => (
            <div key={k} className={`flex flex-col p-6 ${i ? "border-t-2 border-[#090909] md:border-t-0" : ""} ${i % 2 ? "md:border-l-2 md:border-[#090909]" : ""} ${i > 1 ? "md:border-t-2 lg:border-t-0" : ""} ${i === 2 ? "lg:border-l-2" : ""}`}>
              <dt className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{k}</dt>
              <dd className="mt-4 text-[15px] leading-6 text-[#090909]/75">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Kept for the hub's tests and callers: the generic run-it-alongside steps. */
export function Alongside() {
  return <MoveOver />;
}

/** What it costs, with Uncoil's plans from the pricing source. */
export function Cost({ c }: { c?: Comparison }) {
  return <CostView c={c} plans={uncoilPlans} />;
}

/** Late questions that slide open, first one open. The answers stay in the page for search and readers without script. */
export function Questions({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className="border-t-2 border-[#090909]">
      {items.map((item, i) => (
        <details key={item.q} open={i === 0} className="group border-b border-[#090909]/25">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
            <h3 className="font-pixel text-[1.6rem] leading-tight tracking-[-0.05em]">{item.q}</h3>
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center border-2 border-[#090909] font-mono text-sm transition-colors group-open:bg-[#090909] group-open:text-[#eceae3]">
              <span className="group-open:hidden">+</span>
              <span className="hidden group-open:inline">-</span>
            </span>
          </summary>
          <p className="max-w-[62ch] pb-6 text-base leading-7 text-[#090909]/75">{item.a}</p>
        </details>
      ))}
    </div>
  );
}

