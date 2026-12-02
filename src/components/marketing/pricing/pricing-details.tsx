import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { H2, LABEL } from "@/components/marketing/home/ui";
import { AgentPicker} from "./span-scenes";

type PricingCopy = ReturnType<typeof getCopy>["pricing"];
type Group = PricingCopy["compareGroups"][number];

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d]";
const COLS = "grid grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]";

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </p>
  );
}

/** "Included" reads as a mark, "—" as a dim dash, anything else as its words. */
function Cell({ v }: { v: string }) {
  if (v === "Included") return <span className="inline-block size-2.5 bg-[#eceae3]" role="img" aria-label="Included" />;
  if (v === "—") return <span className="text-[#eceae3]/30" aria-label="Not included">—</span>;
  return <span>{v}</span>;
}

function PlanHead({ sticky = false }: { sticky?: boolean }) {
  return (
    <div className={`${COLS} border-b-2 border-[#eceae3] bg-[#090909] ${sticky ? "sticky top-16 z-10" : ""} ${LABEL}`} role="row">
      <span className="p-4" role="columnheader">Plan</span>
      {plans.map((p) => (
        <span key={p.id} className={`p-4 ${p.id === "pro" ? "text-[#f4d44d]" : ""}`} role="columnheader">{p.name}</span>
      ))}
    </div>
  );
}

function Rows({ group, showTitle = true }: { group: Group; showTitle?: boolean }) {
  return (
    <div role="rowgroup">
      {showTitle && <p className={`border-b border-[#eceae3]/25 px-4 pb-3 pt-8 text-[#eceae3]/55 ${LABEL}`} role="row"><span role="cell">{group.title}</span></p>}
      {group.rows.map(([name, free, pro, team, note]) => (
        <div key={name} className={`${COLS} border-b border-[#eceae3]/15 text-[14px] leading-6`} role="row">
          <span className="p-4" role="rowheader">
            <span className="block text-[#eceae3]">{name}</span>
            {note && <span className="mt-1 block text-[13px] leading-5 text-[#eceae3]/50">{note}</span>}
          </span>
          {[free, pro, team].map((v, i) => (
            <span key={i} className="p-4 text-[#eceae3]/85" role="cell"><Cell v={v} /></span>
          ))}
        </div>
      ))}
    </div>
  );
}

function Table({ groups, sticky }: { groups: readonly Group[]; sticky?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="Every plan, every detail" className="min-w-[640px]">
        <PlanHead sticky={sticky} />
        {groups.map((g) => <Rows key={g.title} group={g} />)}
      </div>
    </div>
  );
}

function Fold({ summary, open, children, big = false }: { summary: ReactNode; open?: boolean; children: ReactNode; big?: boolean }) {
  return (
    <details open={open} className="group border-b-2 border-[#eceae3]">
      <summary className={`flex cursor-pointer list-none items-center justify-between gap-6 px-4 hover:bg-[#eceae3]/5 [&::-webkit-details-marker]:hidden ${big ? "min-h-24" : "min-h-16"} ${ring}`}>
        {summary}
        <span className="grid size-10 shrink-0 place-items-center border-2 border-[#eceae3] transition-colors group-open:bg-[#eceae3] group-open:text-[#090909]">
          <Plus className="size-4 transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </summary>
      <div className="pb-8">{children}</div>
    </details>
  );
}

const count = (groups: readonly Group[]) => groups.reduce((n, g) => n + g.rows.length, 0);

function SceneThenFold({ id, title, scene, t, open }: { id: string; title: string; scene: ReactNode; t: PricingCopy; open?: boolean }) {
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby={id}>
      <div className={WRAP}>
        <Eyebrow>Every detail</Eyebrow>
        <h2 id={id} className={`mt-6 max-w-4xl ${H2}`}>{title}</h2>
        <div className="mt-12">{scene}</div>
        <div className="mt-14 border-t-2 border-[#eceae3]">
          <Fold open={open} summary={<span className="font-pixel text-[clamp(1.5rem,2.4vw,2rem)] leading-none tracking-[-0.05em]">Compare every plan <span className={`ml-3 whitespace-nowrap align-middle text-[#eceae3]/55 ${LABEL}`}>{count(t.compareGroups)} rows</span></span>}>
            <Table groups={t.compareGroups} sticky />
          </Fold>
        </div>
      </div>
    </section>
  );
}

/** The pricing page's plan details: how far each plan goes for a chosen agent, then every row of the comparison. */
export function PricingDetails({ t, open }: { t: PricingCopy; open?: boolean }) {
  return <SceneThenFold id="details-agent" title="How far does a plan go?" scene={<AgentPicker />} t={t} open={open} />;
}
