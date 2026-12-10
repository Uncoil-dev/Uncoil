import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { IntegrationPage } from "@/lib/seo-pages";
import type { FrameworkSetup } from "@/lib/framework-setups";
import { CodePanel } from "@/components/marketing/company/code-panel";
import { CopyButton } from "@/components/marketing/company/copy-button";
import { SampleTrace } from "@/components/marketing/company/sample-trace";
import { Faq } from "@/components/marketing/home/faq";
import { PAPER as HERO_PAPER } from "@/components/marketing/home/hero";
import { GRAIN, GRID, PaperGround } from "@/components/marketing/home/paper";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Sprite } from "@/components/marketing/home/rounds/stack-art";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { primary, secondary } from "@/components/marketing/home/ui";

const H2 = "font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance";
const INK = { backgroundColor: "#090909" };
const link = "underline decoration-current/30 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

/** Does it record what I need? The title, the one-line answer, the install line and what gets recorded. */
function Top({ p, framework }: { p: IntegrationPage; framework?: FrameworkSetup }) {
  return (
    <section className="relative isolate overflow-hidden text-[#090909]" style={HERO_PAPER} aria-labelledby="guide-title">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-12 px-5 pb-14 pt-10 md:px-10 md:pb-20 md:pt-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
        <div>
          <Link href="/integrations" className={`inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#090909]/70 ${link}`}>
            <ArrowLeft className="size-3.5" aria-hidden="true" /> All integrations
          </Link>
          <h1 id="guide-title" className="mt-6 font-pixel text-[clamp(2.6rem,5.6vw,5.5rem)] normal-case leading-[0.9] tracking-[-0.07em] text-balance">
            {p.title}
            <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </h1>
          <p className="mt-6 max-w-[40rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">{p.answer}</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link href={`/docs/${p.doc}`} className={`w-full sm:w-auto ${primary("cream")}`}>
              Read the guide <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${secondary("cream")}`}>Start free</Link>
          </div>
          {framework ? (
            <div className="mt-8 flex max-w-2xl flex-wrap items-center justify-between gap-x-6 border-2 border-[#090909] bg-[#090909] py-1 pl-5 pr-2 text-[#eceae3]">
              <code className="min-w-0 break-all py-3 font-mono text-[13px]"><span className="select-none text-[#f4d44d]">$ </span>{framework.install}</code>
              <CopyButton text={framework.install} label="Copy install" className="min-h-11 px-3 text-[#f4d44d] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]" />
            </div>
          ) : null}
        </div>
        <div className="relative border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-8">
          <Corners />
          <h2 className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">What gets recorded</h2>
          <ul className="mt-6 grid gap-4">
            {p.captures.map((c) => (
              <li key={c} className="flex items-start gap-3 text-[15px] leading-6 text-[#eceae3]/85">
                <Sprite name="spans" tone="night" className="mt-0.5 size-5" />
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** How do I set it up? Each step on a rail, its code beside it; or the one snippet. */
function Setup({ p, framework }: { p: IntegrationPage; framework?: FrameworkSetup }) {
  return (
    <section className="relative bg-[#090909] px-5 py-12 text-[#eceae3] md:px-10 md:py-16" aria-labelledby="setup-title">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
          <h2 id="setup-title" className={H2}>
            {framework ? "Five minutes." : p.steps ? `${p.steps.length} steps.` : "A few lines."}
            {framework ? <span className="mt-1 block text-[#eceae3]/40">{p.steps?.length} steps, each one copyable.</span> : null}
          </h2>
          {framework ? <p className="max-w-[36ch] text-[15px] leading-6 text-[#eceae3]/65">We ran this setup against the current libraries before we published it.</p> : null}
        </div>
        {p.steps ? (
          <ol className="relative mt-10 grid gap-8">
            <span aria-hidden="true" className="absolute bottom-4 left-[13px] top-4 w-0.5 bg-[#eceae3]/15" />
            {p.steps.map((step, i) => (
              <li key={step.title} className="grid grid-cols-[28px_minmax(0,1fr)] gap-4 lg:grid-cols-[28px_minmax(0,4fr)_minmax(0,7fr)] lg:gap-10">
                <span aria-hidden="true" className="relative z-10 mt-0.5 grid size-7 place-items-center border-2 border-[#f4d44d] bg-[#f4d44d] font-mono text-[11px] text-[#090909]">{i + 1}</span>
                <div>
                  <h3 className="font-pixel text-[clamp(1.4rem,1.9vw,1.8rem)] leading-[0.95] tracking-[-0.05em]">{step.title}</h3>
                  {framework && step.time ? <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/55">About {step.time}</p> : null}
                  <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/70">{step.body}</p>
                </div>
                {step.code ? <CodePanel className="col-start-2 !border-[#eceae3]/25 lg:col-start-3" code={step.code} label={step.language ?? p.language} /> : null}
              </li>
            ))}
          </ol>
        ) : (
          <CodePanel className="mt-10 !border-[#eceae3]/25" code={p.code} label={p.language} />
        )}
        <p className="mt-8 text-[15px] text-[#eceae3]/70">
          First trace not showing? <Link className={link} href="/docs/troubleshooting">Troubleshoot your first trace</Link>.
        </p>
        {framework ? (
          <div className="mt-10 shadow-[10px_10px_0_0_#f4d44d]">
            <SampleTrace name={framework.name} rows={framework.sample} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** What trips people up? Notes as a ruled sheet, errors that slide open with their cause and fix. */
function GoodToKnow({ p }: { p: IntegrationPage }) {
  if (!p.notes?.length && !p.troubleshooting?.length) return null;
  return (
    <section className="px-5 py-12 md:px-10 md:py-16" aria-labelledby="know-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="know-title" className={H2}>Good to know.</h2>
        {p.notes?.length ? (
          <div className="mt-8 grid border-l-2 border-t-2 border-[#090909] bg-[#eceae3] md:grid-cols-2">
            {p.notes.map((note) => (
              <div key={note.title} className="border-b-2 border-r-2 border-[#090909] p-6 md:[&:last-child:nth-child(odd)]:col-span-2">
                <h3 className="text-lg font-medium leading-7">{note.title}</h3>
                <p className="mt-2 text-[15px] leading-6 text-black/75">{note.body}</p>
              </div>
            ))}
          </div>
        ) : null}
        {p.troubleshooting?.length ? (
          <div className="mt-12">
            <h3 className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">Common {p.name} errors</h3>
            <div className="mt-6 border-t border-[#090909]">
              {p.troubleshooting.map((item) => (
                <details key={item.error} className="group border-b border-black/25">
                  <summary className="flex cursor-pointer list-none items-center gap-3 py-4 marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                    <Sprite name="error" className="size-5" />
                    <code className="min-w-0 flex-1 break-words font-mono text-[13px] leading-5">{item.error}</code>
                    <span aria-hidden="true" className="font-mono text-lg leading-none group-open:rotate-45 motion-safe:transition-transform">+</span>
                  </summary>
                  <div className={`grid gap-6 pb-6 pl-8 ${item.code ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}>
                    <div className="max-w-3xl space-y-3 text-[15px] leading-6 text-black/75">
                      <p><strong className="text-black">Why it happens.</strong> {item.cause}</p>
                      <p><strong className="text-black">Fix.</strong> {item.fix}</p>
                      <p className="border-l-2 border-[#090909] pl-3"><strong className="text-black">In Uncoil.</strong> {item.inUncoil}</p>
                    </div>
                    {item.code ? <CodePanel className="self-start" code={item.code} label={item.language ?? p.language} /> : null}
                  </div>
                </details>
              ))}
            </div>
          </div>
        ) : null}
        <p className="mt-8 text-[15px] text-black/70">
          Full details in the <Link className={link} href={`/docs/${p.doc}`}>documentation</Link>.
        </p>
      </div>
    </section>
  );
}

/** Where next? Other guides as tiles, the same as on the integrations page. */
function Next({ next }: { next: readonly IntegrationPage[] }) {
  return (
    <section className="px-5 pb-14 pt-4 md:px-10 md:pb-20" aria-labelledby="next-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="next-title" className="font-pixel text-[clamp(1.6rem,2.4vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">Other guides</h2>
          <Link href="/integrations" className={`inline-flex min-h-11 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] ${link}`}>
            All integrations <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        <ul className="mt-6 grid grid-cols-2 border-l-2 border-t-2 border-[#090909] bg-[#eceae3] sm:grid-cols-4">
          {next.map((o) => (
            <li key={o.slug} className="border-b-2 border-r-2 border-[#090909]">
              <Link href={`/integrations/${o.slug}`} className="flex min-h-14 items-center gap-2.5 px-4 py-3 text-[15px] font-medium transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909]">
                {o.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** One integration's setup guide, built from the homepage's parts: light top, dark setup, paper notes, then questions and other guides. The footer closes the page. */
export function IntegrationDetail({ p, framework, next }: { p: IntegrationPage; framework?: FrameworkSetup; next: readonly IntegrationPage[] }) {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <Top p={p} framework={framework} />
      <SeamBand from={HERO_PAPER} to={INK} kind="dissolve" seed={4} />
      <Setup p={p} framework={framework} />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={3} />
      <PaperGround marks="errors">
        <GoodToKnow p={p} />
      </PaperGround>
      <PaperGround marks="answers">
        <Faq items={p.faq.map(({ q, a }) => [q, a] as const)} title={`Questions about ${p.name}.`} eyebrow={false} />
        <Next next={next} />
      </PaperGround>
    </div>
  );
}
