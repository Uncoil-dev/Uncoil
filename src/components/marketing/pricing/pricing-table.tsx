import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { Icon } from "./pricing-hero";
import { LABEL } from "@/components/marketing/home/ui";

type T = ReturnType<typeof getCopy>["pricing"];
type Group = T["compareGroups"][number];

const COLS = "grid grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]";
/** Pro is the one highlighted column: a yellow head and a pale yellow body. */
const pro = (id: string, head = false) => (id === "pro" ? (head ? "bg-[#f4d44d]" : "bg-[#fff4b5]") : "");

/** "Included" reads as a pixel tick, "—" as a dim dash, anything else as its words. */
function Cell({ v }: { v: string }) {
  if (v === "Included")
    return (
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="size-3.5" role="img" aria-label="Included">
        <path d="M0 3h1v1h1v1h1v-1h1v-1h1v-1h1v-1h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1z" fill="#090909" />
      </svg>
    );
  if (v === "—") return <span className="text-black/30" role="img" aria-label="Not included">—</span>;
  return <span>{v}</span>;
}

function Head() {
  return (
    <div className={`${COLS} z-10 border-b-2 md:sticky md:top-16 border-[#090909] bg-[#eceae3]`} role="row">
      <span className={`flex items-end p-4 text-black/55 ${LABEL}`} role="columnheader">Plan</span>
      {plans.map((p) => (
        <span key={p.id} className={`flex items-center gap-3 border-l-2 border-[#090909] p-4 ${pro(p.id, true)}`} role="columnheader">
          <span className="hidden text-[#090909] md:block"><Icon id={p.id} size={28} yellow={p.id === "pro" ? "#090909" : "#f4d44d"} /></span>
          <span className="font-pixel text-[clamp(1.1rem,2vw,1.75rem)] leading-none tracking-[-0.05em]">{p.name}</span>
        </span>
      ))}
    </div>
  );
}

function Rows({ group }: { group: Group }) {
  return (
    <div role="rowgroup">
      <div className={`${COLS} border-b border-[#090909]/30`} role="row">
        <span className={`px-4 pb-2 pt-6 text-black/55 ${LABEL}`} role="rowheader">{group.title}</span>
        {plans.map((p) => <span key={p.id} className={`border-l-2 border-[#090909] ${pro(p.id)}`} role="cell" />)}
      </div>
      {group.rows.map(([name, ...cells]) => (
        <div key={name} className={`${COLS} border-b border-[#090909]/15 text-[14px] leading-6`} role="row">
          <span className="p-4" role="rowheader">
            <span className="block">{name}</span>
            {cells[3] && <span className="mt-1 block text-[13px] leading-5 text-black/55">{cells[3]}</span>}
          </span>
          {cells.slice(0, 3).map((v, i) => (
            <span key={i} className={`border-l-2 border-[#090909] p-4 ${pro(plans[i].id)}`} role="cell">
              <Cell v={v} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

const count = (groups: readonly Group[]) => groups.reduce((n, g) => n + g.rows.length, 0);

/**
 * Every plan side by side, as one sheet on the paper: the plan heads stay pinned while the rows
 * scroll, and Pro is the one highlighted column. The limits show first; the rest folds open,
 * already in the page for search and screen readers.
 */
export function PricingTable({ t }: { t: T }) {
  const [first, ...rest] = t.compareGroups;
  return (
    <section id="compare" className="scroll-mt-16 px-5 py-14 text-[#090909] md:px-10 md:py-20" aria-labelledby="compare-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end lg:gap-14">
          <h2 id="compare-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Every plan, side by side.
          </h2>
          <p className="max-w-md text-[15px] leading-6 text-black/70 lg:justify-self-end">
            {t.compareLede}{" "}
            <Link href="/contact" className="underline underline-offset-4 hover:text-black">{t.enterprise.cta}</Link>
          </p>
        </div>
        <div className="mt-10 overflow-x-auto border-2 border-[#090909] bg-[#eceae3] shadow-[10px_10px_0_0_#090909] [overflow-y:clip] md:overflow-x-visible">
          <div role="table" aria-label={t.compareCaption} className="min-w-[600px]">
            <Head />
            <Rows group={first} />
            <details className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 px-4 hover:bg-[#090909]/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                <span className={LABEL}>
                  <span className="group-open:hidden">Show all {count(t.compareGroups)} rows</span>
                  <span className="hidden group-open:inline">Show fewer rows</span>
                </span>
                <ArrowRight className="size-4 rotate-90 transition-transform duration-300 group-open:-rotate-90 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              {rest.map((g) => <Rows key={g.title} group={g} />)}
            </details>
          </div>
        </div>
      </div>
    </section>
  );
}
