import { faqJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { RateLimitsHero } from "@/components/marketing/rate-limits/hero";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { RateLimitTable } from "@/components/marketing/company/rate-limit-table";
import { GRID, GRID_RICH, PaperGround, type Mark } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { AFTER_HEADLINE, BODY, H2, H3, SECTION, WRAP, primary } from "@/components/marketing/home/ui";
import { RATE_LIMIT_GROUPS, PAID_INGEST_PER_MINUTE } from "@/lib/rate-limits";
import { ABUSE_BAD_MINUTES, ABUSE_REFUSALS_PER_MINUTE, ABUSE_WINDOW_SECONDS, PAID_GRACE, ingestLimitPerMinute } from "@/lib/plan-limits";
import Link from "next/link";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";

export const metadata = pageMetadata({ title: "Uncoil rate limits and plan limits, by plan", description: "Every Uncoil rate limit by plan: spans a month and a day, ingest calls a minute, request sizes, API calls and AI features, and what a refused call returns.", path: "/rate-limits" });

const INK = { backgroundColor: "#090909" };

/** This page's own drafting marks: the top and the limits table share one sheet. */
const TOP_MARKS: readonly Mark[] = [
  { kind: "ruler", top: "3%", left: "78%", w: 280, strong: true },
  { kind: "frames", top: "38%", left: "-4%", w: 220 },
  { kind: "notch", top: "62%", left: "90%", w: 220, flip: true },
  { kind: "hatch", top: "calc(100% - 28px)", left: "18%", w: 420 },
];
const ASK_MARKS: readonly Mark[] = [
  { kind: "crop", top: "6%", left: "2%", w: 160, strong: true },
  { kind: "fan", top: "70%", left: "88%", w: 240 },
];

const freePerMinute = ingestLimitPerMinute("free", PAID_INGEST_PER_MINUTE);

const steps = [
  { name: "Refused, not billed", text: "The call gets a 429. Nothing is saved from it and nothing is charged. Data already saved stays." },
  { name: "Wait, then send", text: "Retry-After says how many seconds to wait. The TypeScript SDK waits it out on its own before sending again." },
  { name: "Free keys that keep pushing", text: `A short burst never pauses a key. ${ABUSE_BAD_MINUTES} minutes out of ${ABUSE_WINDOW_SECONDS / 60} with over ${ABUSE_REFUSALS_PER_MINUTE} refused calls each does. We email you, and you turn the key back on from the API keys page. Paid keys are never paused.` },
] as const;

const faqs = [
  { q: "Am I billed if I go over?", a: `No. Uncoil never bills for extra use. Pro and Team get a ${Math.round(PAID_GRACE * 100)}% buffer past the included spans, then new data is refused until the month resets or you upgrade.` },
  { q: "When do the counters reset?", a: "Per-minute counters clear within a minute. An OpenTelemetry batch that starts below the limit is saved whole, even when it goes past it; the counter then takes as much longer to clear as the extra spans need, for example 103 seconds after 512 spans on Free. Daily counts reset at midnight UTC and monthly counts on the first day of each UTC month." },
  { q: "How do I stay under the per-minute limit?", a: "Send fewer, bigger calls: OpenTelemetry takes up to 1,000 spans per request, though each span still counts. Or lower the volume with sampleRate (sample_rate in Python), for example 0.2 keeps one run in five." },
  { q: "Are limits per key or per project?", a: "Per project. Every key of a project shares the same counters, so making more keys does not raise a limit." },
  { q: "What if Team is still too small?", a: "Write to us through the contact page with your volume, and we will tell you straight what we can do today." },
] as const;

export default function RateLimitsPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PaperGround marks={TOP_MARKS} rich>
        <RateLimitsHero />
        <section id="limits" aria-labelledby="limits-h" className={SECTION}>
          <div className={WRAP}>
            <h2 id="limits-h" className={`max-w-3xl ${H2}`}>Pick your plan. See its limits.</h2>
            <p className={`mt-5 max-w-2xl ${BODY}`}>Counted per project, never per key. Free is held to {freePerMinute} calls a minute so a leaked key cannot flood a project; paid plans get {PAID_INGEST_PER_MINUTE.toLocaleString("en-US")}.</p>
            <div className={AFTER_HEADLINE}><RateLimitTable groups={RATE_LIMIT_GROUPS} /></div>
          </div>
        </section>
      </PaperGround>
      <SeamBand from={GRID_RICH} to={INK} kind="dissolve" seed={5} />

      <section aria-labelledby="line-h" className={`relative isolate ${SECTION} text-[#eceae3]`}>
        <span aria-hidden="true" className="absolute inset-0 -z-10"><DarkField /></span>
        <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center`}>
          <div>
            <h2 id="line-h" className={H2}>At the line, your agent keeps running.</h2>
            <ol className="mt-10 grid gap-6">
              {steps.map((step, i) => (
                <li key={step.name} className="grid grid-cols-[28px_1fr] gap-4">
                  <span aria-hidden="true" className={`mt-1 block size-4 ${i === 0 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} />
                  <div>
                    <h3 className="font-mono text-xs uppercase tracking-[0.14em]">{step.name}</h3>
                    <p className="mt-2 text-[15px] leading-7 opacity-75">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <figure className="border-2 border-[#eceae3] bg-[#090909] shadow-[10px_10px_0_0_#f4d44d]">
            <figcaption className="border-b-2 border-[#eceae3] px-5 py-3 font-mono text-[10px] uppercase tracking-[0.16em] opacity-70">A refused Free span call, as sent</figcaption>
            <pre className="whitespace-pre-wrap break-words p-5 font-mono text-[13px] leading-6"><code>
              <span className="text-[#f4d44d]">HTTP/1.1 429 Too Many Requests</span>{"\n"}
              Retry-After: 42{"\n"}
              X-RateLimit-Limit: {freePerMinute}{"\n"}
              X-RateLimit-Remaining: 0{"\n"}
              X-RateLimit-Reset: 42{"\n\n"}
              {"{\n"}
              {"  "}&quot;error&quot;: &quot;Ingestion rate limit exceeded. Wait 42 seconds before retrying, and batch or sample spans to stay under your plan limit.&quot;,{"\n"}
              {"  "}&quot;code&quot;: <span className="text-[#f4d44d]">&quot;rate_limit_exceeded&quot;</span>,{"\n"}
              {"  "}&quot;retryAfterSeconds&quot;: 42{"\n"}
              {"}"}
            </code></pre>
            <p className="border-t-2 border-[#eceae3] px-5 py-3 text-[13px] leading-6 opacity-70">At a monthly or daily limit the code is plan_limit_reached or daily_limit_reached, with an upgradeUrl beside it.</p>
          </figure>
        </div>
      </section>

      <SeamBand from={INK} to={GRID} kind="stairs" seed={8} />
      <PaperGround marks={ASK_MARKS}>
        <section aria-labelledby="faq-h" className={SECTION}>
          <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
            <div>
              <h2 id="faq-h" className={H2}>Limit questions, answered.</h2>
              <div className={`${AFTER_HEADLINE} border-t-2 border-[#090909]`}>
                {faqs.map(({ q, a }) => (
                  <details key={q} className="group border-b-2 border-[#090909]">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-3 py-4 font-pixel text-2xl tracking-[-0.05em] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                      {q}
                      <span className="font-mono text-lg group-open:hidden" aria-hidden="true">+</span>
                      <span className="hidden font-mono text-lg group-open:inline" aria-hidden="true">-</span>
                    </summary>
                    <p className="px-3 pb-5 pr-10 text-[15px] leading-7 opacity-80">{a}</p>
                  </details>
                ))}
              </div>
            </div>
            <aside className="self-end bg-[#090909] p-8 text-[#eceae3]">
              <p className={H3}>Start on Free.</p>
              <p className="mt-4 text-[15px] leading-7 opacity-75">{plans[0].spanLimit.toLocaleString("en-US")} spans a month, no card. The limits above are the whole story.</p>
              <Link href={appHref("/sign-up")} className={`mt-8 ${primary("ink")}`}>Start free</Link>
              <Link href="/docs/plans-and-limits" className="mt-6 block font-mono text-[11px] uppercase tracking-[0.14em] underline underline-offset-4 hover:text-[#f4d44d]">Read plans and limits in the docs</Link>
            </aside>
          </div>
        </section>
      </PaperGround>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqJsonLd(faqs.map(({ q, a }) => ({ q, a })))) }} />
    </div>
  );
}
