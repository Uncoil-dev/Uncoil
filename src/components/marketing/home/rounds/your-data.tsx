"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { BACKUP_DAYS, dataLocations, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { redactString } from "@/lib/redaction";
import { PLAN_RETENTION_DAYS } from "@/lib/retention";
import { Eyebrow } from "../eyebrow";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, EASE, H2, H3, LABEL, SECTION, WRAP } from "../ui";

// Every fact in these takes comes from src/lib/data-locations.ts, retention.ts and redaction.ts,
// the same sources the security page and the clean-up job read.

const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;
const PANEL = "border-2 border-[#090909] bg-[#090909] text-[#eceae3]";
const SHADOW = "shadow-[12px_12px_0_0_#f4d44d,12px_12px_0_2px_#090909]";
const TRACES = TRACE_STORE_LOCATION ?? "our own server";
const DAYS = `${PLAN_RETENTION_DAYS.free}, ${PLAN_RETENTION_DAYS.pro} or ${PLAN_RETENTION_DAYS.team} days`;

function Head({ id, title, side }: { id: string; title: string; side: string }) {
  return (
    <>
      <Eyebrow n="05" on="cream">Your data</Eyebrow>
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id={id} className={`max-w-[15ch] ${H2}`}>{title}</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>{side}</p>
      </div>
    </>
  );
}

function Shell({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby={id}>
      <div className={WRAP}>{children}</div>
    </section>
  );
}

const KEPT: Record<string, string> = {
  "Account and project data": "Until you delete it",
  "Traces and steps": DAYS,
  "Cache and rate limits": "Short-lived",
  "Encrypted backups": `${BACKUP_DAYS} days`,
  "Event queue": "Not kept",
  Payments: "Stripe's rules",
};

/** Take 1: one ledger of every place, with the one stop outside the EU that touches traces marked. */
export function DataLedgerTake() {
  return (
    <Shell id="data-1">
      <Head id="data-1" title="Every place your data sits." side="Six places, how long each keeps it, and the two outside the EU. Nothing left off." />
      <div className={`${AFTER_HEADLINE} border-y-2 border-[#090909]`}>
        <div className={`hidden grid-cols-[1.3fr_1fr_1fr_9rem] gap-6 border-b-2 border-[#090909] px-4 py-3 text-black/60 md:grid ${LABEL}`}>
          <span>What</span><span>Where</span><span>Kept for</span><span className="text-right">In the EU</span>
        </div>
        <ul>
          {dataLocations.map((row) => {
            const flag = row.what === "Event queue";
            return (
              <li key={row.what} className={`grid gap-2 border-b border-black/20 px-4 py-5 last:border-b-0 md:grid-cols-[1.3fr_1fr_1fr_9rem] md:items-center md:gap-6 ${flag ? "bg-[#f4d44d]" : ""}`}>
                <div>
                  <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{row.what}</p>
                  <p className="mt-2 max-w-md text-sm leading-6 text-black/70">{row.note}</p>
                </div>
                <p className="font-mono text-sm">{row.place}</p>
                <p className="font-mono text-sm">{KEPT[row.what]}</p>
                <p className={`md:text-right ${LABEL}`}>{row.eu === "no" ? "No" : row.eu === "own" ? "Yes · our server" : "Yes"}</p>
              </li>
            );
          })}
        </ul>
      </div>
      <Link href="/security#data" className={`mt-8 ${LINK}`}>The full list on the security page <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
    </Shell>
  );
}

const SPAN = `{
  "tool": "lookup_order",
  "input": {
    "order_id": "ORD-69446",
    "email": "jane.doe@example.com",
    "phone": "+1 415 555 0134",
    "card": "4242 4242 4242 4242",
    "note": "used key sk_live_9fA2kLm3Qx7Zp"
  }
}`;

/** Take 2: one span from the demo run, masked by the real ingestion rules while you watch. */
export function MaskTake() {
  const calm = useCalm();
  const [stored, setStored] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setStored((s) => !s), 3200);
    return () => clearInterval(id);
  }, [calm, held]);
  const parts = useMemo(() => redactString(SPAN).split(/(\[REDACTED_[A-Z_]+\])/g), []);
  const masked = parts.filter((p) => p.startsWith("[REDACTED_")).length;

  return (
    <Shell id="data-2">
      <Head id="data-2" title="Masked before it is stored." side="Emails, phone numbers, cards, SSNs and API keys are swapped out on our side before a span is saved or queued. On by default." />
      <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[1fr_20rem] lg:items-start`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
        <figure className={`${PANEL} ${SHADOW}`}>
          <div className="flex items-center justify-between border-b-2 border-[#eceae3]/25 px-4 py-3">
            <div role="group" aria-label="Show the span" className="flex gap-1">
              {([false, true] as const).map((s) => (
                <button key={String(s)} type="button" onClick={() => setStored(s)} aria-pressed={stored === s}
                  className={`px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#eceae3] ${LABEL} ${stored === s ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/60 hover:text-[#eceae3]"}`}>
                  {s ? "What Uncoil stores" : "What your agent sent"}
                </button>
              ))}
            </div>
            <span className={`text-[#eceae3]/55 ${LABEL}`} role="status">{stored ? `${masked} values masked` : "Before"}</span>
          </div>
          <pre className="overflow-x-auto p-6 font-mono text-[13px] leading-7 md:text-sm md:leading-8">
            {stored
              ? parts.map((p, i) => p.startsWith("[REDACTED_")
                ? <motion.span key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: calm ? 0 : 0.4, delay: calm ? 0 : i * 0.05 }} className="bg-[#eceae3] px-1 text-[#090909]">{p}</motion.span>
                : <span key={i}>{p}</span>)
              : SPAN}
          </pre>
          <figcaption className={`flex justify-between border-t-2 border-[#eceae3]/25 px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Span input · order-status</span><span>Example values</span></figcaption>
        </figure>
        <div className="flex flex-col gap-6">
          <p className="text-base leading-7 text-black/80">The same rules run in the SDK too, so you can mask values before they leave your app. Turn single rules off in project settings.</p>
          <ul className="border-t-2 border-[#090909]">
            {["Email", "Phone", "Card number", "API key", "SSN"].map((r) => (
              <li key={r} className={`flex justify-between border-b border-black/20 py-3 ${LABEL}`}><span>{r}</span><span>Masked</span></li>
            ))}
          </ul>
          <Link href="/docs/redaction" className={LINK}>How masking works <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </Shell>
  );
}

const ROUTES = {
  cloud: {
    label: "Uncoil Cloud, EU",
    line: "We run it. Your spans take four stops, and one of them is in the US.",
    stops: [
      { name: "Your agent", place: "Your servers" },
      { name: "Uncoil API", place: "EU, masks values" },
      { name: "Event queue", place: "US (Ohio), passes through" },
      { name: "Trace store", place: TRACES },
    ],
  },
  self: {
    label: "Your own servers",
    line: "The whole product is MIT licensed. Run every stop yourself and nothing leaves your network.",
    stops: [
      { name: "Your agent", place: "Your servers" },
      { name: "Uncoil app", place: "Your servers" },
      { name: "Your queue", place: "Your servers" },
      { name: "Your database", place: "Your servers" },
    ],
  },
} as const;

/** Take 3: pick where Uncoil runs and watch the route of one span change. */
export function TwoPlacesTake() {
  const calm = useCalm();
  const [pick, setPick] = useState<keyof typeof ROUTES>("cloud");
  const route = ROUTES[pick];
  return (
    <Shell id="data-3">
      <Head id="data-3" title="Use our cloud, or run it yourself." side="Same product either way. Pick one and see where a span goes." />
      <div className={`${AFTER_HEADLINE}`}>
        <div role="group" aria-label="Where Uncoil runs" className="flex flex-wrap gap-3">
          {(Object.keys(ROUTES) as (keyof typeof ROUTES)[]).map((k) => (
            <button key={k} type="button" onClick={() => setPick(k)} aria-pressed={pick === k}
              className={`min-h-12 border-2 border-[#090909] px-5 font-mono text-[11px] uppercase tracking-[0.14em] transition-[background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${pick === k ? "bg-[#f4d44d] shadow-[5px_5px_0_0_#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]"}`}>
              {ROUTES[k].label}
            </button>
          ))}
        </div>
        <p className="mt-6 max-w-xl text-base leading-7 text-black/80">{route.line}</p>
        <div className="relative mt-10">
          <motion.div aria-hidden="true" className="absolute -inset-4 border-2 border-[#090909]" initial={false}
            animate={{ right: pick === "self" ? "-1rem" : "75%" }} transition={{ duration: calm ? 0 : 0.6, ease: EASE }} />
          <p className={`absolute -top-7 left-0 ${LABEL}`}>Your servers</p>
          <ol className="relative grid gap-4 md:grid-cols-4">
            {route.stops.map((s, i) => (
              <motion.li key={`${pick}-${s.name}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: calm ? 0 : 0.4, delay: calm ? 0 : i * 0.08, ease: EASE }}
                className={`flex min-h-40 flex-col justify-between p-5 ${PANEL}`}>
                <span className={`text-[#eceae3]/55 ${LABEL}`}>{String(i + 1).padStart(2, "0")} · {s.place}</span>
                <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{s.name}</span>
              </motion.li>
            ))}
          </ol>
        </div>
        <p className={`mt-10 ${LABEL}`}>Either way, your model calls go straight to your provider. Uncoil is never in that path.</p>
        <Link href={pick === "self" ? "/docs/self-hosting" : "/docs/data-regions"} className={`mt-4 ${LINK}`}>{pick === "self" ? "Self-hosting guide" : "Where the EU cloud keeps data"} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </Shell>
  );
}

/** Take 4: the real file the site reads its data facts from, open on GitHub. */
export function ReadTheCodeTake() {
  const lines = dataLocations.map((r) => ({ text: `  { what: "${r.what}", place: "${r.place}", eu: "${r.eu}" },`, flag: r.what === "Event queue" }));
  return (
    <Shell id="data-4">
      <Head id="data-4" title="Don't trust us. Read the file." side="Uncoil is open source. This list is the code that runs it. The security page reads it, and a test checks the docs against it." />
      <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[1fr_20rem] lg:items-start`}>
        <figure className={`${PANEL} ${SHADOW}`}>
          <div className={`flex justify-between border-b-2 border-[#eceae3]/25 px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>src/lib/data-locations.ts</span><span>MIT license</span></div>
          <pre className="overflow-x-auto py-5 font-mono text-[12px] leading-7 md:text-[13px]">
            <span className="block px-5 text-[#eceae3]/55">{"// Every line here must stay true."}</span>
            <span className="block px-5">{"export const dataLocations = ["}</span>
            {lines.map((l) => <span key={l.text} className={`block px-5 ${l.flag ? "bg-[#eceae3] text-[#090909]" : ""}`}>{l.text}</span>)}
            <span className="block px-5">{"];"}</span>
          </pre>
          <figcaption className={`border-t-2 border-[#eceae3]/25 px-4 py-3 text-[#eceae3]/55 ${LABEL}`}>Shortened · own = a server we run</figcaption>
        </figure>
        <div className="flex flex-col gap-6">
          <p className={H3}>One line says US.</p>
          <p className="text-base leading-7 text-black/80">The event queue. Spans pass through it after masking and are not stored there. Traces live in {TRACES}.</p>
          <a href="https://github.com/Uncoil-dev/Uncoil/blob/main/src/lib/data-locations.ts" className={LINK}>Open it on GitHub <ArrowRight className="size-3.5" aria-hidden="true" /></a>
          <Link href="/docs/self-hosting" className={LINK}>Or run it yourself <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </Shell>
  );
}

const PLANS = [["Free", PLAN_RETENTION_DAYS.free], ["Pro", PLAN_RETENTION_DAYS.pro], ["Team", PLAN_RETENTION_DAYS.team]] as const;
const NEVER = [
  ["Your model calls", "Uncoil is not in the request path. Calls go straight to your provider."],
  ["Your project key", "Shown to you once. We keep only a hash."],
  ["Masked values", "Emails, phones, cards, SSNs and API keys are swapped out first."],
] as const;

/** Take 5: what is kept, for how long by plan, and what never reaches Uncoil at all. */
export function KeptAndGoneTake() {
  const calm = useCalm();
  const [plan, setPlan] = useState(1);
  const days = PLANS[plan][1];
  return (
    <Shell id="data-5">
      <Head id="data-5" title="What we keep, and when it goes." side="Runs and steps are kept for your plan's window, then deleted every day. Some things never reach us." />
      <div className={`${AFTER_HEADLINE} grid gap-12 lg:grid-cols-[1fr_22rem]`}>
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={LABEL}>Plan</span>
            {PLANS.map(([name, d], i) => (
              <button key={name} type="button" onClick={() => setPlan(i)} aria-pressed={plan === i}
                className={`min-h-11 border-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${plan === i ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"}`}>
                {name} · {d} days
              </button>
            ))}
          </div>
          <div className={`mt-8 p-6 ${PANEL}`}>
            <p className={`flex justify-between text-[#eceae3]/55 ${LABEL}`}><span>Your runs, one square a day</span><span>{days} days kept</span></p>
            <div className="mt-6 grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1" role="img" aria-label={`${days} of the last 90 days kept, older days deleted`}>
              {Array.from({ length: 90 }, (_, i) => {
                const kept = i < days;
                return <motion.span key={i} className={`aspect-square ${i === 0 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} initial={false}
                  animate={{ opacity: kept ? 1 : 0.1, scale: kept ? 1 : 0.6 }} transition={{ duration: calm ? 0 : 0.35, delay: calm ? 0 : Math.abs(i - days) * 0.006 }} />;
              })}
            </div>
            <p className={`mt-4 flex justify-between text-[#eceae3]/55 ${LABEL}`}><span>Today</span><span>90 days ago</span></p>
          </div>
          <p className="mt-6 max-w-xl text-base leading-7 text-black/80">Delete a project yourself at any time, on any plan. Backups roll off within {BACKUP_DAYS} days.</p>
        </div>
        <div>
          <p className={`border-b-2 border-[#090909] pb-3 ${LABEL}`}>Never stored</p>
          <ul>
            {NEVER.map(([title, line]) => (
              <li key={title} className="border-b border-black/20 py-5">
                <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</p>
                <p className="mt-2 text-[15px] leading-6 text-black/75">{line}</p>
              </li>
            ))}
          </ul>
          <Link href="/security#deletion" className={`mt-6 ${LINK}`}>Export and delete <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </Shell>
  );
}

export const YOUR_DATA_TAKES = [DataLedgerTake, MaskTake, TwoPlacesTake, ReadTheCodeTake, KeptAndGoneTake] as const;
