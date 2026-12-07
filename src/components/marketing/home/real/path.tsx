"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, H2, H3, LABEL, SECTION, WRAP } from "../ui";

// Every stop is taken from the security page and its data-location table.
const STOPS = [
  { n: "01", title: "Your agent", line: "Sends each step as a span, with your project key.", place: "Your servers" },
  { n: "02", title: "Redacted", line: "Email, phone, card, SSN and API-key patterns are stripped on the way in.", place: "Before storage", on: true },
  { n: "03", title: "Stored", line: "Traces in our own database in Frankfurt. Accounts in Ireland. Backups kept 14 days.", place: "Frankfurt and Ireland" },
] as const;

const FACTS = ["TLS 1.3 in transit, AES-256 at rest", "Project keys shown once, only a hash is stored", "Traces are scoped to the project of the key", "MIT licensed, on GitHub"] as const;

/** The route one span takes, from your code to storage, with the redaction stop marked. */
export function DataPath() {
  const calm = useCalm();
  return (
    <section className={`text-[#090909] ${SECTION}`} aria-labelledby="path-title">
      <div className={WRAP}>
        <Eyebrow n="05" on="cream">Your data</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id="path-title" className={`max-w-[14ch] ${H2}`}>Where every span goes.</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>Three stops from your code to the dashboard. Secrets never reach the database.</p>
        </div>
        <div className={`${AFTER_HEADLINE} relative`}>
          <ol className="relative grid gap-5 lg:grid-cols-3">
            {STOPS.map((s) => (
              <li key={s.n} className={`flex flex-col border-2 border-[#090909] p-5 ${"on" in s ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`}>
                <p className={`flex justify-between ${LABEL}`}><span>{s.n}</span><span>{s.place}</span></p>
                <h3 className={`mt-10 ${H3}`}>{s.title}</h3>
                <p className="mt-3 text-base leading-7 text-black/80">{s.line}</p>
              </li>
            ))}
          </ol>
          <div aria-hidden="true" className="relative mt-6 hidden h-4 lg:block">
            <span className="absolute inset-x-[16.7%] top-1.5 h-1 bg-[#090909]" />
            {[16.7, 50, 83.3].map((x, i) => <span key={x} className={`absolute top-0 size-4 -translate-x-1/2 border-2 border-[#090909] ${i === 1 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ left: `${x}%` }} />)}
            <motion.span className="absolute -top-1 size-6 -translate-x-1/2 border-2 border-[#090909] bg-[#f4d44d]" initial={{ left: "16.7%" }} animate={calm ? { left: "50%" } : { left: ["16.7%", "83.3%"] }} transition={{ duration: 7, ease: "linear", repeat: Infinity, repeatDelay: 0.8 }} />
          </div>
        </div>
        <ul className="mt-10 grid gap-x-10 gap-y-3 border-t-2 border-[#090909] pt-6 sm:grid-cols-2">
          {FACTS.map((f) => <li key={f} className="flex gap-3 text-base leading-7"><span aria-hidden="true" className="mt-2.5 size-2 shrink-0 bg-[#090909]" />{f}</li>)}
        </ul>
        <Link href="/security" className={`mt-8 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>Where every byte lives <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
