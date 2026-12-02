"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { PathStrip } from "./path-strip";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#090909]";
const REPO = "https://github.com/Uncoil-dev/Uncoil";

/** Every way out, each tied to something that exists in the product today. */
export const EXITS = [
  { title: "Take all your data", body: "One click in project settings downloads every run as JSON. Tables export to CSV.", href: "/docs/export", link: "How export works" },
  { title: "Run it yourself", body: "The whole product is open source under the MIT license. Host it on your own servers, free.", href: "/docs/self-hosting", link: "Self-hosting guide" },
  { title: "Keep your code", body: "Already sending OpenTelemetry spans? Point them at Uncoil, and point them somewhere else just as easily.", href: "/integrations", link: "Integrations" },
  { title: "Cancel anytime", body: "Billing in your dashboard opens the Stripe portal. Cancel there, no email and no call.", href: "/terms", link: "Terms" },
] as const;

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#090909]" aria-hidden="true" />
      {children}
    </p>
  );
}

function More({ href, children }: { href: string; children: string }) {
  const external = href.startsWith("http");
  const cls = `group inline-flex min-h-11 items-center gap-2 border-b-2 border-current ${LABEL} ${ring}`;
  const body = (
    <>
      {children} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </>
  );
  return external ? <a href={href} className={cls}>{body}</a> : <Link href={href} className={cls}>{body}</Link>;
}

// ── 1 · Four ways out ──────────────────────────────────────────────────────────────────────

function FourWays() {
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="exit-four">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>No lock-in</Eyebrow>
            <h2 id="exit-four" className={`mt-6 ${H2}`}>Easy to leave. That&apos;s the point.</h2>
          </div>
          <p className={`max-w-sm opacity-75 ${BODY}`}>Your traces are yours. Here is every way out, before you even sign up.</p>
        </div>
        <ul className="mt-10 grid border-l-2 border-t-2 border-[#090909] sm:grid-cols-2 lg:grid-cols-4">
          {EXITS.map((e, i) => (
            <li key={e.title} className={`flex flex-col border-b-2 border-r-2 border-[#090909] p-6 ${i === 1 ? "bg-[#090909] text-[#eceae3]" : ""}`}>
              <p className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{e.title}</p>
              <p className="mt-4 flex-1 text-[15px] leading-6 opacity-80">{e.body}</p>
              <div className="mt-6"><More href={e.href}>{e.link}</More></div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ── 2 · If we vanish tomorrow ──────────────────────────────────────────────────────────────

function IfWeVanish() {
  const [at, setAt] = useState(EXITS.length - 1);
  return (
    <section className="bg-[#eceae3] pt-16 text-[#090909] md:pt-24" aria-labelledby="exit-vanish">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16`}>
        <div>
          <Eyebrow>No lock-in</Eyebrow>
          <h2 id="exit-vanish" className={`mt-6 ${H2}`}>If Uncoil vanished tomorrow, you&apos;d still be fine.</h2>
          <p className={`mt-6 max-w-md opacity-75 ${BODY}`}>A fair question to ask a small company. So here is the honest answer.</p>
        </div>
        <ul className="border-t-2 border-[#090909]">
          {EXITS.map((e, i) => (
            <li key={e.title} className="grid gap-x-6 gap-y-2 border-b-2 border-[#090909] py-6 sm:grid-cols-[2rem_minmax(0,1fr)]">
              <span className={`mt-1 flex size-7 items-center justify-center transition-colors duration-300 ${i <= at ? "bg-[#090909] text-[#f4d44d]" : "border-2 border-[#090909] text-transparent"}`} aria-hidden="true">✓</span>
              <div>
                <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{e.title}</p>
                <p className="mt-2 text-[15px] leading-6 opacity-80">{e.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <PathStrip morning carry stops={[0.2, 0.4, 0.6, 0.8]} wait={1.1} onStop={setAt} className="mt-8 h-[132px]" />
    </section>
  );
}

// ── 3 · The code is right there ────────────────────────────────────────────────────────────

function TheCode() {
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="exit-code">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16`}>
        <div>
          <Eyebrow>No lock-in</Eyebrow>
          <h2 id="exit-code" className={`mt-6 ${H2}`}>Open source. Yours to keep.</h2>
          <ul className="mt-10 grid gap-4">
            {EXITS.filter((_, i) => i !== 1).map((e) => (
              <li key={e.title} className="flex gap-4">
                <span className="mt-2 size-2 shrink-0 bg-[#090909]" aria-hidden="true" />
                <span className="text-[16px] leading-7"><strong className="font-medium">{e.title}.</strong> <span className="opacity-75">{e.body}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <div className="bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className={`flex items-center justify-between border-b-2 border-[#eceae3] px-5 py-3 ${LABEL}`}>
            <span>Uncoil-dev / Uncoil</span>
            <span className="bg-[#f4d44d] px-2 py-1 text-[#090909]">MIT</span>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-7 md:text-[13px]">
            <code>
              <span className="text-[#eceae3]/50"># the whole product, on your own servers</span>
              {"\n"}
              <span className="select-none text-[#f4d44d]/70">$ </span>git clone {REPO}.git
              {"\n"}
              <span className="select-none text-[#f4d44d]/70">$ </span>cd Uncoil
            </code>
          </pre>
          <div className="flex flex-wrap gap-x-8 border-t-2 border-[#eceae3] px-5 py-3 text-[#eceae3] [&_a]:focus-visible:outline-[#f4d44d]">
            <More href={REPO}>View on GitHub</More>
            <More href="/docs/self-hosting">Self-hosting guide</More>
          </div>
        </div>
      </div>
    </section>
  );
}

const LOOKS = [FourWays, IfWeVanish, TheCode];

/** Candidates for the pricing page's no-lock-in section, chosen with `n` from 1 to 3. */
export function PricingExit({ n }: { n: number }) {
  const Look = LOOKS[n - 1] ?? FourWays;
  return <Look />;
}
