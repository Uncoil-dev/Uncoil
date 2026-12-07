import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { comparisons, uncoilPlans, uncoilRows } from "@/lib/seo-pages";
import { BODY, H2, H3, LABEL, SECTION, WRAP, primary, secondary } from "@/components/marketing/home/ui";

const box = "border-2 border-[#eceae3] shadow-[5px_5px_0_0_#eceae3]";
const inkBox = "border-2 border-[#090909] shadow-[5px_5px_0_0_#090909]";

function Eyebrow({ children, on }: { children: string; on: "ink" | "cream" }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className={`size-2 ${on === "ink" ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />
      {children}
    </p>
  );
}

/** Which tool are you weighing: one link per comparison page, with the case for the other tool first. */
export function Tools() {
  return (
    <section aria-labelledby="which-tool" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Eyebrow on="ink">{`${comparisons.length} comparisons`}</Eyebrow>
        <h2 id="which-tool" className={`mt-6 ${H2}`}>Which tool are you weighing?</h2>
        <p className={`mt-6 max-w-2xl text-[#eceae3]/75 ${BODY}`}>Each page lists where the other tool is the better pick before it says where Uncoil is.</p>
        <ul className="mt-10 grid gap-6 md:mt-12 md:grid-cols-2 md:gap-8">
          {comparisons.map((c) => (
            <li key={c.slug}>
              <Link href={`/compare/${c.slug}`} className={`group flex h-full flex-col justify-between gap-6 p-6 transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:p-7 ${box}`}>
                <div>
                  <h3 className={H3}>Uncoil vs {c.name}</h3>
                  <p className={`mt-5 opacity-60 ${LABEL}`}>Pick {c.name} when</p>
                  <p className="mt-2 text-[15px] leading-6">{c.pickThem[0]}</p>
                </div>
                <span className={`flex items-center gap-2 ${LABEL}`}>Read the comparison <ArrowRight className="size-4" aria-hidden="true" /></span>
              </Link>
            </li>
          ))}
        </ul>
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

/** What Uncoil covers on the four checks every comparison page uses. */
export function Checks() {
  return (
    <section aria-labelledby="checks" className={`bg-[#eceae3] text-[#090909] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16`}>
        <div>
          <Eyebrow on="cream">The four checks</Eyebrow>
          <h2 id="checks" className={`mt-6 ${H2}`}>What Uncoil covers.</h2>
          <p className={`mt-6 max-w-md opacity-75 ${BODY}`}>Teams compare on these four. Uncoil is open source under the MIT license: use the managed cloud or host it yourself.</p>
        </div>
        <dl className={`bg-[#eceae3] ${inkBox}`}>
          {CHECKS.map(([k, v], i) => (
            <div key={k} className={`grid gap-1 p-5 sm:grid-cols-[10rem_1fr] sm:gap-6 ${i ? "border-t-2 border-[#090909]" : ""}`}>
              <dt className={`pt-1 ${LABEL}`}>{k}</dt>
              <dd className="text-[15px] leading-6">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** What Uncoil costs: the three plans from the pricing source. */
export function Cost() {
  return (
    <section aria-labelledby="cost" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Eyebrow on="ink">Uncoil price</Eyebrow>
        <h2 id="cost" className={`mt-6 ${H2}`}>What would Uncoil cost?</h2>
        <ul className="mt-10 grid gap-6 md:mt-12 md:grid-cols-3 md:gap-8">
          {uncoilPlans.map((p, i) => (
            <li key={p.name} className={`flex flex-col p-6 ${i === 1 ? "border-2 border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : box}`}>
              <p className={LABEL}>{p.name}</p>
              <p className={`mt-4 ${H3}`}>{p.price}</p>
              <p className="mt-4 text-[15px] leading-6 opacity-80">{p.includes}</p>
            </li>
          ))}
        </ul>
        <p className={`mt-8 max-w-2xl text-[#eceae3]/75 ${BODY}`}>
          Other tools count usage in other units, so put your own traffic through the bill calculator before you compare prices.{" "}
          <Link href="/tools/ai-observability-cost-calculator" className="underline underline-offset-4 hover:text-[#f4d44d]">Compare your bill</Link>
        </p>
      </div>
    </section>
  );
}

function Node({ label, sub, hot }: { label: string; sub: string; hot?: boolean }) {
  return (
    <div className={`p-5 ${hot ? "border-2 border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : `bg-[#090909] ${box}`}`}>
      <p className="font-pixel text-2xl tracking-[-0.05em]">{label}</p>
      <p className={`mt-2 opacity-70 ${LABEL}`}>{sub}</p>
    </div>
  );
}

const Line = () => <span className="mx-auto block h-8 w-0.5 bg-[#090909] md:h-0.5 md:w-full md:self-center" aria-hidden="true" />;

/** How to try Uncoil without leaving the current tool: send traces to both. */
export function Alongside() {
  return (
    <section aria-labelledby="alongside" className={`bg-[#eceae3] text-[#090909] ${SECTION}`}>
      <div className={WRAP}>
        <Eyebrow on="cream">Trying it</Eyebrow>
        <h2 id="alongside" className={`mt-6 ${H2}`}>Run it next to your current tool.</h2>
        <p className={`mt-6 max-w-2xl opacity-75 ${BODY}`}>Send traces to both for a week. Instrumentation that already exports OpenTelemetry only needs a new endpoint and key. Old traces stay in the old tool.</p>
        <div className="mt-10 grid items-stretch gap-0 md:mt-12 md:grid-cols-[1fr_4rem_1fr_4rem_1fr]" role="img" aria-label="Your agent sends traces to your current tool and to Uncoil">
          <div className={`bg-[#090909] p-5 text-[#eceae3] md:self-center ${inkBox}`}>
            <p className="font-pixel text-2xl tracking-[-0.05em]">Your agent</p>
            <p className={`mt-2 opacity-70 ${LABEL}`}>OpenTelemetry or SDK</p>
          </div>
          <Line />
          <div className="grid gap-6">
            <div className={`p-5 ${inkBox}`}>
              <p className="font-pixel text-2xl tracking-[-0.05em]">Current tool</p>
              <p className={`mt-2 opacity-70 ${LABEL}`}>Keeps running</p>
            </div>
            <Node label="Uncoil" sub="New endpoint and key" hot />
          </div>
          <Line />
          <div className={`p-5 md:self-center ${inkBox}`}>
            <p className="font-pixel text-2xl tracking-[-0.05em]">You compare</p>
            <p className={`mt-2 opacity-70 ${LABEL}`}>Runs and tool calls, then switch one off</p>
          </div>
        </div>
        <div className="mt-10 flex flex-wrap gap-4">
          <Link href="/switch" className={primary("cream")}>How to switch <ArrowRight className="size-4" aria-hidden="true" /></Link>
          <a href={appHref("/demo/project")} className={secondary("cream")}>See Uncoil live</a>
        </div>
      </div>
    </section>
  );
}
