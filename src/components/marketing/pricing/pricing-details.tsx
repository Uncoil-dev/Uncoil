import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { plans } from "@/lib/pricing-plans";
import { getCopy } from "@/lib/i18n";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";
import { RUN_STEPS, SpanWalk } from "./span-walk";
import { AgentPicker, SpanJar, SpanReceipt } from "./span-scenes";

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

// ── 1 · One fold ───────────────────────────────────────────────────────────────────────────

function OneFold({ t, open }: { t: PricingCopy; open?: boolean }) {
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="details-one">
      <div className={WRAP}>
        <Eyebrow>Every detail</Eyebrow>
        <h2 id="details-one" className={`mt-6 max-w-4xl ${H2}`}>The fine print, not hidden.</h2>
        <div className="mt-10 border-t-2 border-[#eceae3]">
          <Fold big open={open} summary={<span className="flex flex-wrap items-baseline gap-x-6 gap-y-1"><span className="font-pixel text-[clamp(1.75rem,3vw,2.5rem)] leading-none tracking-[-0.05em]">Compare every plan</span><span className={`text-[#eceae3]/55 ${LABEL}`}>{count(t.compareGroups)} rows · limits, people, features</span></span>}>
            <Table groups={t.compareGroups} sticky />
          </Fold>
        </div>
      </div>
    </section>
  );
}

// ── 2 · A fold per question ────────────────────────────────────────────────────────────────

const ASKS: Record<string, string> = {
  "Limits you can count on": "What happens when I hit a limit?",
  "People and data": "How many people, projects and days of history?",
  "What you can do": "Which features are on which plan?",
};

function FoldPerQuestion({ t, open }: { t: PricingCopy; open?: boolean }) {
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="details-asks">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-14`}>
        <div>
          <Eyebrow>Every detail</Eyebrow>
          <h2 id="details-asks" className={`mt-6 ${H2}`}>Every limit, in plain words.</h2>
          <p className={`mt-6 max-w-sm text-[#eceae3]/70 ${BODY}`}>Open the one you care about. Nothing here costs extra, and going over never adds a charge.</p>
        </div>
        <div className="min-w-0 border-t-2 border-[#eceae3]">
          {t.compareGroups.map((g, i) => (
            <Fold key={g.title} open={open && i === 0} summary={<span className="font-pixel text-[clamp(1.4rem,2.2vw,1.9rem)] leading-tight tracking-[-0.04em]">{ASKS[g.title] ?? g.title}</span>}>
              <div className="overflow-x-auto">
                <div role="table" aria-label={g.title} className="min-w-[560px]">
                  <PlanHead />
                  <Rows group={g} showTitle={false} />
                </div>
              </div>
            </Fold>
          ))}
        </div>
      </div>
    </section>
  );
}

// ── 3 · What a span is, then the fold ──────────────────────────────────────────────────────

const RUN = [
  ["Agent run", 1],
  ["Model calls", 5],
  ["Tool calls", 3],
] as const;

function SpanThenFold({ t, open }: { t: PricingCopy; open?: boolean }) {
  const perRun = RUN.reduce((n, [, k]) => n + k, 0);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="details-span">
      <div className={WRAP}>
        <Eyebrow>Every detail</Eyebrow>
        <h2 id="details-span" className={`mt-6 max-w-4xl ${H2}`}>What you pay for, exactly.</h2>
        <div className="mt-10 grid border-l-2 border-t-2 border-[#eceae3] md:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)]">
          {RUN.map(([name, n]) => (
            <div key={name} className="border-b-2 border-r-2 border-[#eceae3] p-6">
              <p className="font-pixel text-[3.5rem] leading-none tracking-[-0.07em]">{n}</p>
              <p className={`mt-3 text-[#eceae3]/70 ${LABEL}`}>{name}</p>
            </div>
          ))}
          <div className="border-b-2 border-r-2 border-[#eceae3] bg-[#eceae3] p-6 text-[#090909]">
            <p className="font-pixel text-[3.5rem] leading-none tracking-[-0.07em]">= {perRun} spans</p>
            <p className="mt-3 text-[14px] leading-6 opacity-75">One span is one step. A typical run is about {perRun}, so Free&apos;s 10,000 covers about {Math.floor(10_000 / perRun).toLocaleString("en-US")} runs a month.</p>
          </div>
        </div>
        <div className="mt-10 border-t-2 border-[#eceae3]">
          <Fold open={open} summary={<span className="font-pixel text-[clamp(1.5rem,2.4vw,2rem)] leading-none tracking-[-0.05em]">Compare every plan <span className={`ml-3 whitespace-nowrap align-middle text-[#eceae3]/55 ${LABEL}`}>{count(t.compareGroups)} rows</span></span>}>
            <Table groups={t.compareGroups} sticky />
          </Fold>
        </div>
      </div>
    </section>
  );
}

// ── 4 · Watch a run add up ─────────────────────────────────────────────────────────────────

function WatchARun({ t, open }: { t: PricingCopy; open?: boolean }) {
  const runs = Math.floor(plans[0].spanLimit / RUN_STEPS.length);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="details-walk">
      <div className={WRAP}>
        <Eyebrow>Every detail</Eyebrow>
        <h2 id="details-walk" className={`mt-6 max-w-4xl ${H2}`}>What you pay for, exactly.</h2>
        <div className="mt-12"><SpanWalk /></div>
        <p className={`mt-8 max-w-3xl text-[#eceae3]/80 ${BODY}`}>
          So Free&apos;s {plans[0].spanLimit.toLocaleString("en-US")} spans cover about {runs.toLocaleString("en-US")} runs like this a month, and Pro&apos;s {plans[1].spans} about {Math.floor(plans[1].spanLimit / RUN_STEPS.length).toLocaleString("en-US")}.
        </p>
        <div className="mt-12 border-t-2 border-[#eceae3]">
          <Fold open={open} summary={<span className="font-pixel text-[clamp(1.5rem,2.4vw,2rem)] leading-none tracking-[-0.05em]">Compare every plan <span className={`ml-3 whitespace-nowrap align-middle text-[#eceae3]/55 ${LABEL}`}>{count(t.compareGroups)} rows</span></span>}>
            <Table groups={t.compareGroups} sticky />
          </Fold>
        </div>
      </div>
    </section>
  );
}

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

const PickAgent = (p: { t: PricingCopy; open?: boolean }) => <SceneThenFold id="details-agent" title="How far does a plan go?" scene={<AgentPicker />} {...p} />;
const Receipt = (p: { t: PricingCopy; open?: boolean }) => <SceneThenFold id="details-receipt" title="What you pay for, exactly." scene={<SpanReceipt />} {...p} />;
const Jar = (p: { t: PricingCopy; open?: boolean }) => <SceneThenFold id="details-jar" title="Fill a month. See which plan holds it." scene={<SpanJar />} {...p} />;

const LOOKS = [OneFold, FoldPerQuestion, SpanThenFold, WatchARun, PickAgent, Receipt, Jar];

/** Candidates for the pricing page's full comparison, chosen with `n` from 1 to 7; `open` unfolds it. */
export function PricingDetails({ n, t, open }: { n: number; t: PricingCopy; open?: boolean }) {
  const Look = LOOKS[n - 1] ?? OneFold;
  return <Look t={t} open={open} />;
}
