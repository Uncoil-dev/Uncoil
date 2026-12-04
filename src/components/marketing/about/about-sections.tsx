import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { BODY, H2, LABEL, SECTION, WRAP, primary, secondary } from "@/components/marketing/home/ui";

/** What a run turns into once Uncoil has it. */
export const RECORDS = [
  ["Trace", "Every model call and tool call in one run, in order."],
  ["Cost and quality", "What each run cost and how well it did."],
  ["Alerts", "A message when a run goes wrong."],
  ["Release checks", "Your agent tested before a release ships."],
] as const;

/** The four ways a run reaches Uncoil. */
export const WAYS_IN = [
  ["TypeScript SDK", "/docs/quickstart"],
  ["Python SDK", "/docs/quickstart"],
  ["OpenTelemetry", "/integrations"],
  ["Ingestion API", "/docs"],
] as const;

const BOX = "border-2 shadow-[6px_6px_0_0_var(--sh)] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4";
const ON_INK = `${BOX} border-[#eceae3] [--sh:#eceae3] hover:bg-[#eceae3] hover:text-[#090909]`;
const ON_CREAM = `${BOX} border-[#090909] [--sh:#090909] hover:bg-[#090909] hover:text-[#eceae3]`;

function Title({ id, children }: { id: string; children: string }) {
  return <h2 id={id} className={`${H2} max-w-4xl`}>{children}</h2>;
}

/** Section 1: what Uncoil is, in one sentence and the four things it keeps. */
export function WhatItIs() {
  return (
    <section aria-labelledby="about-what" className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pt-20`}>
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20`}>
        <div>
          <p className={`${LABEL} text-[#f4d44d]`}>What it is</p>
          <Title id="about-what">See what your agent did.</Title>
          <p className={`mt-8 max-w-xl text-[#eceae3]/80 ${BODY}`}>Uncoil helps engineering teams see what their AI agents did. It records each run as a trace of model calls and tool calls, tracks cost and quality, sends alerts and checks releases before they ship.</p>
        </div>
        <ul className="grid content-start gap-5">
          {RECORDS.map(([name, text], i) => (
            <li key={name} className={`${ON_INK} px-5 py-4 ${i === 0 ? "bg-[#f4d44d] text-[#090909] hover:bg-[#fff4b5]" : ""}`}>
              <p className={LABEL}>{name}</p>
              <p className="mt-2 text-[15px] leading-6 opacity-80">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Section 2: how a team gets its runs in. */
export function WaysIn() {
  return (
    <section aria-labelledby="about-in" className={`bg-[#eceae3] text-[#090909] ${SECTION} md:pt-20`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-black/60`}>How it gets your runs</p>
        <Title id="about-in">Four ways in.</Title>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {WAYS_IN.map(([name, href]) => (
            <li key={name}>
              <Link href={href} className={`${ON_CREAM} flex min-h-28 items-end justify-between gap-3 p-5 outline-[#090909]`}>
                <span className={LABEL}>{name}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Section 3: for visitors who searched for a different company with this name. */
export function OtherUncoil() {
  return (
    <section aria-labelledby="about-other" className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pt-20`}>
      <div className={`${WRAP} grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:gap-20`}>
        <div>
          <p className={`${LABEL} text-[#f4d44d]`}>Wrong Uncoil?</p>
          <Title id="about-other">The name is shared.</Title>
        </div>
        <p className={`self-end max-w-xl text-[#eceae3]/80 ${BODY}`}>Other companies use the name Uncoil. This site, uncoil.dev, is the AI agent observability product. If you searched for something unrelated to AI agents, you may be looking for a different business.</p>
      </div>
    </section>
  );
}

/** Section 4: the public places the project lives, for verifying it is real. */
export function FindUs({ profiles }: { profiles: readonly (readonly [string, string, string])[] }) {
  return (
    <section aria-labelledby="about-find" className={`bg-[#eceae3] text-[#090909] ${SECTION} md:pt-20`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-black/60`}>Check us out</p>
        <Title id="about-find">Find us elsewhere.</Title>
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {profiles.map(([name, where, href]) => (
            <li key={href}>
              <a href={href} rel="noopener" className={`${ON_CREAM} flex min-h-36 flex-col justify-between gap-6 p-5 outline-[#090909]`}>
                <span className={LABEL}>{where}</span>
                <span className="flex items-end justify-between gap-3 font-pixel text-3xl leading-none tracking-[-0.05em]">{name}<ArrowUpRight className="size-5 shrink-0" aria-hidden="true" /></span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Section 5: the one next step. */
export function AboutClosing() {
  return (
    <section aria-labelledby="about-close" className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pb-24 md:pt-24`}>
      <div className={WRAP}>
        <h2 id="about-close" className={`${H2} max-w-4xl`}>See it on a real trace.</h2>
        <p className={`mt-6 max-w-md text-[#eceae3]/80 ${BODY}`}>Open the demo project.</p>
        <div className="mt-8 flex flex-wrap gap-5">
          <a href={appHref("/demo/project")} className={primary("ink")}>Open the demo <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></a>
          <Link href="/security" className={secondary("ink")}>Security</Link>
        </div>
      </div>
    </section>
  );
}
