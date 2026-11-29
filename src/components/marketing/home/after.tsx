import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FOR_YOU, NOT_FOR_YOU, SCREENS, SPEND, VERSUS } from "./after-data";
import { Eyebrow } from "./eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, H2, H3, LABEL, SECTION, WRAP } from "./ui";

const PEAK = Math.max(...SPEND);
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** A small picture of each screen, drawn in the product's own ink window. Example data. */
function Picture({ id }: { id: (typeof SCREENS)[number]["id"] }) {
  if (id === "costs")
    return (
      <div className="flex h-full flex-col">
        <p className={`flex justify-between text-[#eceae3]/60 ${LABEL}`}><span>Spend · 7 days</span><span className="text-[#f4d44d]">Thu · ${PEAK}.10</span></p>
        <div className="mt-4 flex flex-1 items-end gap-2">
          {SPEND.map((v, i) => (
            <span key={i} className="flex flex-1 flex-col items-center gap-2">
              <span className={v === PEAK ? "w-full bg-[#f4d44d]" : "w-full bg-[#eceae3]"} style={{ height: `${v * 10}px` }} />
              <span className={`text-[#eceae3]/55 ${LABEL}`}>{DAYS[i]}</span>
            </span>
          ))}
        </div>
      </div>
    );
  if (id === "alerts")
    return (
      <div className="flex h-full flex-col justify-between gap-4">
        <div className="border-l-4 border-[#f4d44d] pl-3">
          <p className={`text-[#f4d44d] ${LABEL}`}>Alert · failed runs &gt; 5 / hour</p>
          <p className="mt-2 font-mono text-[13px] leading-6">support-agent · step 06<br />refund.issue refused: 422</p>
        </div>
        <p className={`flex gap-2 ${LABEL}`}>{["Email", "Slack", "Discord"].map((c) => <span key={c} className="border border-[#eceae3]/50 px-2 py-1">{c}</span>)}</p>
      </div>
    );
  return (
    <ul className="flex h-full flex-col justify-center font-mono text-[12px] leading-5">
      {[["422 outside the refund window", "14 runs", "Came back"], ["search.docs timed out", "3 runs", "Resolved"], ["tool not found: crm.lookup", "2 runs", "New"]].map(([name, runs, tag], i) => (
        <li key={name} className="flex items-center gap-3 border-b border-[#eceae3]/20 py-2.5 last:border-b-0">
          <span aria-hidden="true" className={`size-2 shrink-0 ${i === 0 ? "bg-[#ff4d3d]" : "bg-[#eceae3]/50"}`} />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <span className="hidden text-[#eceae3]/55 sm:inline">{runs}</span>
          <span className={`shrink-0 px-1.5 text-[10px] uppercase tracking-[0.12em] ${i === 0 ? "bg-[#f4d44d] text-black" : "text-[#eceae3]/60"}`}>{tag}</span>
        </li>
      ))}
    </ul>
  );
}

/** Beyond the trace: three more screens a new account has, each one a link to its page. */
export function AfterSignup() {
  return (
    <section id="after" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-after-title">
      <div className={WRAP}>
        <Eyebrow n="04" on="cream">After you sign up</Eyebrow>
        <h2 id="mix-after-title" className={`${AFTER_EYEBROW} max-w-[18ch] ${H2}`}>The trace is the start. Here is the rest.</h2>
        <ul className={`${AFTER_HEADLINE} grid gap-6 lg:grid-cols-3`}>
          {SCREENS.map((s, i) => (
            <li key={s.id}>
              <Link href={s.href} className="group flex h-full flex-col border-2 border-[#090909] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_0_#f4d44d,6px_6px_0_2px_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                <span className="block h-56 bg-[#090909] p-5 text-[#eceae3]"><Picture id={s.id} /></span>
                <span className="flex flex-1 flex-col p-5">
                  <span className={`text-black/55 ${LABEL}`}>{String(i + 1).padStart(2, "0")} · example data</span>
                  <span className={`mt-3 block ${H3}`}>{s.title}</span>
                  <span className="mt-3 block text-base leading-7 text-black/75">{s.line}</span>
                  <span className={`mt-auto flex items-center gap-2 pt-5 ${LABEL}`}>{s.more} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** A pixel tick or cross, on the page's own square grid. */
function Mark({ yes }: { yes: boolean }) {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" className="mt-1 size-[21px] shrink-0" aria-hidden="true">
      {yes ? <path d="M0 3h1v1h1v1h1v-1h1v-1h1v-1h1v-1h1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1z" fill="#f4d44d" /> : <path d="M0 0h1v1h1v1h1v1h1v-1h1v-1h1v-1h1v1h-1v1h-1v1h-1v1h1v1h1v1h1v1h-1v-1h-1v-1h-1v-1h-1v1h-1v1h-1v1h-1v-1h1v-1h1v-1h1v-1h-1v-1h-1v-1h-1z" fill="currentColor" />}
    </svg>
  );
}

/** An honest fit check: logs against Uncoil on three questions, then who it suits and who it does not. */
export function ForMe() {
  return (
    <section id="fit" className={`scroll-mt-16 bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="mix-fit-title">
      <div className={WRAP}>
        <Eyebrow n="07" on="cream">Is this for me?</Eyebrow>
        <h2 id="mix-fit-title" className={`${AFTER_EYEBROW} max-w-[16ch] ${H2}`}>Good for some. Wrong for others.</h2>
        <table className={`${AFTER_HEADLINE} w-full border-y-2 border-[#090909] text-left`}>
          <thead className={LABEL}>
            <tr><th scope="col" className="py-3 pr-4 font-normal text-black/55"><span className="sr-only">Question</span></th><th scope="col" className="py-3 pr-4 font-normal text-black/55">A log file</th><th scope="col" className="py-3 font-normal"><span className="bg-[#f4d44d] px-1.5 py-0.5">Uncoil</span></th></tr>
          </thead>
          <tbody>
            {VERSUS.map(([q, log, us]) => (
              <tr key={q} className="border-t border-black/25 align-baseline">
                <th scope="row" className={`w-[30%] py-4 pr-4 font-normal ${LABEL}`}>{q}</th>
                <td className="py-4 pr-4 text-base text-black/60 md:text-lg">{log}</td>
                <td className="py-4 font-pixel text-[clamp(1.25rem,2.2vw,1.9rem)] leading-none tracking-[-0.05em]">{us}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          {([["For you if", FOR_YOU, true], ["Not for you if", NOT_FOR_YOU, false]] as const).map(([title, lines, yes]) => (
            <div key={title} className={`border-2 border-[#090909] p-6 md:p-8 ${yes ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <h3 className={H3}>{title}</h3>
              <ul className="mt-6 grid gap-4">
                {lines.map((l) => <li key={l} className="flex gap-4 text-base leading-7 md:text-lg"><Mark yes={yes} /><span className={yes ? "text-[#eceae3]/90" : "text-black/80"}>{l}</span></li>)}
              </ul>
            </div>
          ))}
        </div>
        <Link href="/how-we-work" className={`mt-6 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>How we work, line by line <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
