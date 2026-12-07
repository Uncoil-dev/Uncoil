import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { BACKUP_DAYS } from "@/lib/data-locations";
import { plans } from "@/lib/pricing-plans";
import { Fig, Frame, Mark, Section } from "./base";

export function OpenSourceSection() {
  const rows = [["License", "MIT"], ["Code", "github.com/Uncoil-dev/Uncoil"], ["Web app", "A Dockerfile you can run yourself"], ["Data stores", "ClickHouse, Convex, Redis and Inngest, which you set up separately"]];
  return (
    <Section id="open" on="ink" layout="flip" title={<>Read the code before you <Mark>trust</Mark> it.</>} text="The code is public on GitHub under the MIT license. The self-hosting guide covers the web app; the databases and the queue are set up separately." href="/docs/self-hosting" link="The self-hosting guide">
      <Frame title="git clone https://github.com/Uncoil-dev/Uncoil" meta="Public">
        <dl className="divide-y divide-[#eceae3]/25 font-sans text-[15px]">
          {rows.map(([k, v]) => <div key={k} className="flex flex-col gap-1 py-3 sm:flex-row sm:gap-6"><dt className="w-28 shrink-0 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </Frame>
      <Fig note="From the repository">What is public today</Fig>
    </Section>
  );
}

const CONTROLS = [
  ["Secrets stripped in the SDK", "Key, token, JWT and password patterns never leave your process."],
  ["API keys stored as a hash", "The plaintext is shown once and never stored on our side."],
  ["Traces in Frankfurt", "A database we run ourselves, not a shared cloud."],
  ["Backups roll off", `Encrypted nightly copies, each deleted after ${BACKUP_DAYS} days.`],
] as const;

export function SecuritySection() {
  return (
    <Section id="security" on="cream" layout="stack" title={<>How we keep it <Mark>safe.</Mark></>} text="Four controls we run today. We are not SOC 2 certified yet, and the slot below stays empty until we are." href="/security" link="The security page">
      <Frame title="Controls" meta="Running today">
        <ul className="grid gap-px bg-[#eceae3]/25 sm:grid-cols-2">
          {CONTROLS.map(([a, b]) => <li key={a} className="bg-[#090909] p-5"><p className="font-sans text-lg font-semibold">{a}</p><p className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/85">{b}</p></li>)}
        </ul>
        <div className="mt-5 flex items-center gap-4 border-2 border-[#eceae3]/50 p-4">
          <span className="flex size-14 shrink-0 items-center justify-center border-2 border-[#eceae3]/50 font-mono text-[10px] uppercase tracking-[0.1em] text-[#eceae3]/70">SOC 2</span>
          <p className="font-sans text-[15px] leading-6 text-[#eceae3]/85">Placeholder badge. Not certified yet, so nothing is claimed.</p>
        </div>
      </Frame>
    </Section>
  );
}

export function LogosSection() {
  return (
    <Section id="logos" on="ink" layout="stack" title={<>Teams that <Mark>trace</Mark> with Uncoil.</>} text="Placeholder: there are no customers to name yet, so these slots stay empty until the first teams say yes. No logo goes up without a real team behind it." href="/startups" link="The startup program">
      <Frame title="Customer logos" meta="Placeholder">
        <ul className="grid grid-cols-2 gap-px bg-[#eceae3]/25 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => <li key={i} className="flex h-24 items-center justify-center bg-[#090909] font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/55">Logo slot {i + 1}</li>)}
        </ul>
      </Frame>
      <Fig note="Placeholder, no logos yet">Six empty slots</Fig>
    </Section>
  );
}

export function QuoteSection() {
  return (
    <Section id="quote" on="cream" layout="center" title={<>What <Mark>builders</Mark> say.</>} text="Placeholder: the first real quote goes here, with a name, a role and a link to the trace it is about. Nothing is invented in the meantime." href="/contact" link="Tell us what you built">
      <Frame title="Customer story" meta="Placeholder">
        <p className="font-sans text-2xl font-semibold leading-[1.25] tracking-[-0.02em] text-[#eceae3]/45 md:text-3xl">&ldquo;The quote from our first paying team goes here.&rdquo;</p>
        <p className="mt-6 border-t border-[#eceae3]/25 pt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/55">Name · Role · Company</p>
      </Frame>
      <Fig note="Placeholder, no quote yet">One quote slot</Fig>
    </Section>
  );
}

export function NumbersSection() {
  const rows = ["Added time per traced call", "Time to first trace after sign-up", "Spans per second on ingest"];
  return (
    <Section id="numbers" on="ink" layout="split" title={<>How <Mark>fast</Mark> is it?</>} text="Placeholder: measured numbers go here once we publish a benchmark, each linked to the method and the code that ran it. Until then these stay empty." href="/docs/typescript" link="The TypeScript SDK">
      <Frame title="Benchmarks" meta="Placeholder">
        <ul className="divide-y divide-[#eceae3]/25">
          {rows.map((r) => <li key={r} className="grid items-baseline gap-2 py-5 sm:grid-cols-[minmax(0,12rem)_1fr] sm:gap-8"><span className="font-sans text-5xl font-semibold tracking-[-0.03em] text-[#eceae3]/35 md:text-6xl">–</span><span className="font-sans text-[15px] leading-6">{r}<span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/55">Not measured yet</span></span></li>)}
        </ul>
      </Frame>
      <Fig note="Placeholder, no numbers yet">Three numbers we will publish</Fig>
    </Section>
  );
}

export function DollarSection() {
  const rows = ["pro", "team"].map((id) => plans.find((p) => p.id === id)!).map((p) => ({ name: p.name, price: p.monthly, spans: p.spanLimit, per: Math.round(p.spanLimit / p.monthly) }));
  const max = Math.max(...rows.map((r) => r.per));
  return (
    <Section id="dollar" title={<>What a <Mark>dollar</Mark> buys.</>} text="Spans included per dollar of plan price. Team costs about twice as much as Pro and holds five times the spans, so the more you trace, the cheaper each span gets." href="/pricing" link="Compare every plan">
      <Frame title="Spans per dollar" meta="Per month">
        <ul className="space-y-6">
          {rows.map((r) => (
            <li key={r.name}>
              <p className="flex justify-between font-sans text-[15px]"><span><strong>{r.name}</strong> · ${r.price} a month</span><span className="tabular-nums">{r.per.toLocaleString("en-US")} spans per $</span></p>
              <div className="mt-2 h-6 bg-[#eceae3]/15"><div className="h-full bg-[#eceae3]" style={{ width: `${(r.per / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      </Frame>
      <Fig note="From the pricing page">Included spans divided by monthly price</Fig>
    </Section>
  );
}

export function SlackSection() {
  return (
    <Section id="slack" on="cream" layout="flip" title={<>It writes to you where you <Mark>already</Mark> are.</>} text="A new failure arrives as a message with the count, the step and a link to the run. Email and Discord work the same way, and the free plan skips alerts." href="/product/reports" link="What alerts can watch">
      <Frame title="#agent-alerts" meta="Slack">
        <div className="flex gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center border-2 border-[#eceae3] font-mono text-sm">U</span>
          <div className="min-w-0 font-sans text-[15px] leading-6">
            <p><strong>Uncoil</strong> <span className="font-mono text-[11px] text-[#eceae3]/60">APP · 09:42</span></p>
            <p className="mt-2">Alert · failed runs &gt; 5 / hour</p>
            <p className="font-mono text-[12.5px] text-[#eceae3]/85">support-agent · step 06<br />refund.issue refused: 422</p>
            <p className="mt-4 inline-block border-2 border-[#eceae3] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em]">Open the run</p>
          </div>
        </div>
      </Frame>
      <Fig note="Example message">What lands in your channel</Fig>
    </Section>
  );
}

export function NewsletterSection() {
  return (
    <Section id="letter" on="cream" layout="center" title={<>One email a <Mark>month.</Mark></>} text="Notes on debugging agents, plus what shipped. We use your address only for this letter, and you can leave with one click." href="/changelog" link="What shipped lately">
      <Frame title="The Uncoil letter" meta="Monthly">
        <NewsletterCapture source="home-section-preview" inverse />
      </Frame>
    </Section>
  );
}
