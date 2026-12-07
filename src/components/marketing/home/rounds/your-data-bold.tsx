"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { animate, useInView, useMotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { PLAN_RETENTION_DAYS } from "@/lib/retention";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { hash } from "../math";
import { useCalm } from "../use-calm";
import { LABEL, WRAP } from "../ui";

// Bold takes on "your data". Facts come from data-locations.ts, retention.ts and redaction.ts.

const BIG = "font-pixel normal-case leading-[0.86] tracking-[-0.07em]";
const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;
const FRAME = "border-2 border-[#090909] bg-[#090909]";

/** Section shell; the shared paper ground behind it shows through. */
function Ground({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="relative px-5 py-20 text-[#090909] md:px-10 md:py-28">
      <div className={WRAP}>
        <p className={`flex items-center gap-4 ${LABEL}`}><span>05</span><span aria-hidden="true" className="h-px flex-1 bg-[#090909]" /><span>Your data</span></p>
        {children}
      </div>
    </section>
  );
}

/** A 0..1 value that plays on a loop once the element is on screen; still at `rest` for reduced motion. */
function useLoop(el: React.RefObject<Element | null>, seconds: number, rest = 1) {
  const calm = useCalm();
  const seen = useInView(el, { margin: "-15% 0px" });
  const p = useMotionValue(0);
  useEffect(() => {
    if (calm) { p.set(rest); return; }
    if (!seen) return;
    const c = animate(p, [0, 0, 1, 1], { duration: seconds, times: [0, 0.2, 0.7, 1], ease: "easeInOut", repeat: Infinity });
    return () => c.stop();
  }, [calm, seen, p, seconds, rest]);
  return p;
}

const SECRETS = [
  { kind: "Email", from: "jane@example.com", to: "[EMAIL]" },
  { kind: "Card", from: "4242 4242 4242 4242", to: "[CARD]" },
  { kind: "Phone", from: "+1 415 555 0134", to: "[PHONE]" },
] as const;

function SecretRow({ kind, from, to, delay }: { kind: string; from: string; to: string; delay: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const calm = useCalm();
  const seen = useInView(ref, { margin: "-15% 0px" });
  const p = useMotionValue(0);
  useEffect(() => {
    if (calm) { p.set(1); return; }
    if (!seen) return;
    const c = animate(p, [0, 0, 1, 1], { duration: 7, times: [0, 0.15 + delay, 0.55 + delay, 1], ease: "easeInOut", repeat: Infinity });
    return () => c.stop();
  }, [calm, seen, p, delay]);
  const [build] = useState(() => (family: string) => ({ from: textPoints(from, 520, 64, family, 52), to: textPoints(to, 520, 64, family, 52) }));
  return (
    <div ref={ref} className="grid grid-cols-[5.5rem_1fr] items-center gap-4 border-b-2 border-[#090909] py-3 md:grid-cols-[8rem_1fr]">
      <span className={LABEL}>{kind}</span>
      <DissolveCanvas width={520} height={64} build={build} progress={p} label={`${kind} ${from} is stored as ${to}`} />
    </div>
  );
}

/** Take 1: real secrets dissolve, pixel by pixel, into the labels Uncoil stores instead. */
export function SecretsDissolve() {
  return (
    <Ground id="bold-1">
      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:items-end">
        <div>
          <h2 id="bold-1" className={`${BIG} text-[clamp(3.4rem,9vw,9rem)]`}>Secrets never land.</h2>
          <div className="mt-12 border-t-2 border-[#090909]">
            {SECRETS.map((s, i) => <SecretRow key={s.kind} {...s} delay={i * 0.08} />)}
          </div>
        </div>
        <div>
          <p className="text-lg leading-8">Emails, cards, phone numbers, SSNs and API keys are swapped out before a span is saved. On by default, in every project.</p>
          <figure className={`mt-8 ${FRAME} shadow-[10px_10px_0_0_#f4d44d,10px_10px_0_2px_#090909]`}>
            <Image src="/images/product-screens/trace-tree-2.webp" alt="The trace tree of a run in Uncoil: model calls and tool steps, one failed." width={1263} height={691} sizes="(min-width: 1024px) 420px, 100vw" className="block h-auto w-full" />
          </figure>
          <p className={`mt-4 text-black/60 ${LABEL}`}>Real trace view · example values</p>
          <Link href="/docs/redaction" className={`mt-4 ${LINK}`}>How masking works <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </Ground>
  );
}

const PLANS = [["Free", PLAN_RETENTION_DAYS.free], ["Pro", PLAN_RETENTION_DAYS.pro], ["Team", PLAN_RETENTION_DAYS.team]] as const;

/** Take 2: a giant day counter runs down while the real runs list is wiped from the bottom up. */
export function Countdown() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "-15% 0px" });
  const [plan, setPlan] = useState(1);
  const total = PLANS[plan][1];
  const [left, setLeft] = useState<number>(total);
  useEffect(() => {
    if (calm || !seen) return;
    const id = setInterval(() => setLeft((d) => (d <= -6 ? total : d - 1)), Math.max(90, 3600 / total));
    return () => clearInterval(id);
  }, [calm, seen, total]);
  const shown = Math.max(0, left);
  const gone = 1 - shown / total;
  return (
    <Ground id="bold-2">
      <div ref={ref} className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center">
        <div>
          <h2 id="bold-2" className={`${BIG} text-[clamp(2.8rem,5.6vw,5.5rem)]`}>Kept for your plan. Then gone.</h2>
          <p aria-live="polite" className={`${BIG} mt-6 text-[clamp(9rem,22vw,20rem)] tabular-nums`}>{shown}</p>
          <p className={`-mt-2 ${LABEL}`}>{shown === 0 ? "Deleted. Backups roll off within " + BACKUP_DAYS + " days." : "days left on the oldest run"}</p>
          <div role="group" aria-label="Plan" className="mt-8 flex flex-wrap gap-2">
            {PLANS.map(([name, d], i) => (
              <button key={name} type="button" onClick={() => { setPlan(i); setLeft(d); }} aria-pressed={plan === i}
                className={`min-h-11 border-2 border-[#090909] px-4 font-mono text-[11px] uppercase tracking-[0.14em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${plan === i ? "bg-[#f4d44d] shadow-[4px_4px_0_0_#090909]" : "hover:bg-[#090909] hover:text-[#eceae3]"}`}>{name} · {d} days</button>
            ))}
          </div>
        </div>
        <figure className={`relative ${FRAME} shadow-[14px_14px_0_0_#090909]`}>
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/tracing-2.webp" alt="The runs list in Uncoil: every run with its status, time and cost." width={2000} height={985} sizes="(min-width: 1024px) 760px, 100vw" className="block h-auto w-full" />
            <div aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-[#e6e4dc] transition-[height] duration-150 ease-linear [background-image:repeating-linear-gradient(135deg,rgba(9,9,9,0.08)_0_1px,transparent_1px_7px)]" style={{ height: `${gone * 100}%` }} />
          </div>
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>Runs list · real product</span><span>Old runs deleted daily</span></figcaption>
        </figure>
      </div>
    </Ground>
  );
}

const CMD = "git clone github.com/Uncoil-dev/Uncoil";

/** Take 3: the clone command types itself in huge letters, then the real dashboard boots on localhost. */
export function CloneIt() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "-15% 0px" });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (calm || !seen) return;
    const id = setInterval(() => setN((v) => (v >= CMD.length + 30 ? 0 : v + 1)), 70);
    return () => clearInterval(id);
  }, [calm, seen]);
  const typed = calm ? CMD.length : Math.min(n, CMD.length);
  const booted = calm || n > CMD.length + 4;
  return (
    <Ground id="bold-3">
      <div ref={ref} className="mt-12">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <h2 id="bold-3" className={`${BIG} max-w-[12ch] text-[clamp(3.2rem,8vw,8rem)]`}>Or run all of it yourself.</h2>
          <p className="max-w-sm text-lg leading-8">MIT licensed, the whole product. Put it on your own servers, next to your own database.</p>
        </div>
        <p aria-label={CMD} className="mt-12 overflow-hidden whitespace-nowrap font-mono text-[clamp(1.1rem,2.6vw,2.4rem)] tracking-[-0.03em]">
          <span aria-hidden="true"><span className="text-black/40">$ </span>{CMD.slice(0, typed)}<span className="ml-1 inline-block h-[0.9em] w-[0.5em] translate-y-[0.12em] bg-[#090909]" /></span>
        </p>
        <figure className={`mt-8 ${FRAME} shadow-[14px_14px_0_0_#f4d44d,14px_14px_0_2px_#090909]`}>
          <div className={`flex items-center gap-3 border-b-2 border-[#eceae3]/20 px-4 py-3 text-[#eceae3]/70 ${LABEL}`}>
            <span className="border border-[#eceae3]/40 px-2 py-0.5">localhost:3000</span><span>Your server</span>
          </div>
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/tracing-2.webp" alt="The Uncoil tracing page, the same app you get when you run it yourself." width={2000} height={985} sizes="(min-width: 1280px) 1280px, 100vw"
              className={`block h-auto w-full transition-[opacity,transform] duration-700 ${booted ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`} />
            {!booted && <p className={`absolute inset-0 grid place-items-center text-[#eceae3]/60 ${LABEL}`}>Starting…</p>}
          </div>
        </figure>
        <div className="mt-6 flex flex-wrap gap-x-8 gap-y-2">
          <Link href="/docs/self-hosting" className={LINK}>Self-hosting guide <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          <a href="https://github.com/Uncoil-dev/Uncoil" className={LINK}>The code on GitHub <ArrowRight className="size-3.5" aria-hidden="true" /></a>
        </div>
      </div>
    </Ground>
  );
}

/** Take 4: the city name, huge, filled with the real trace view drifting through the letters. */
export function TheCity() {
  const city = (TRACE_STORE_LOCATION ?? "Frankfurt").split(",")[0];
  const calm = useCalm();
  return (
    <Ground id="bold-4">
      <h2 id="bold-4" className="mt-12 max-w-xl text-lg leading-8">Your traces live on a server we run ourselves, in</h2>
      <p aria-label={city}
        className={`${BIG} mt-4 -ml-[0.05em] bg-[#090909] bg-clip-text text-[clamp(5rem,19.5vw,19rem)] text-transparent [background-image:url(/images/product-screens/trace-2.webp)] [background-size:120%_auto] ${calm ? "" : "animate-[drift_18s_ease-in-out_infinite_alternate]"}`}>
        {city}.
      </p>
      <style>{"@keyframes drift{from{background-position:0% 10%}to{background-position:100% 90%}}"}</style>
      <div className="mt-10 grid gap-8 border-t-2 border-[#090909] pt-8 md:grid-cols-3">
        {[
          ["Traces and steps", `${city}, Germany. Every run and step, after masking.`],
          ["Account and project data", "Ireland. Sign-in, projects, settings and key hashes."],
          ["Backups", `An EU bucket. Each copy deleted after ${BACKUP_DAYS} days.`],
        ].map(([t, l]) => (
          <div key={t}>
            <p className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{t}</p>
            <p className="mt-3 text-base leading-7 text-black/75">{l}</p>
          </div>
        ))}
      </div>
      <Link href="/security#data" className={`mt-8 ${LINK}`}>Every place, named <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
    </Ground>
  );
}

const COLS = 48;
const ROWS = 24;

/** Take 5: the delete flow types itself, then the real dashboard crumbles away cell by cell. */
export function DeleteIt() {
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const p = useLoop(ref, 8, 0.55);
  const [t, setT] = useState(0);
  useEffect(() => p.on("change", setT), [p]);
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    const k = Math.max(0, (t - 0.45) / 0.55);
    c.clearRect(0, 0, COLS, ROWS);
    c.fillStyle = "#e6e4dc";
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (hash(x * 31 + y * 7, 3) * 0.6 + (x / COLS) * 0.4 < k) c.fillRect(x, y, 1, 1);
    }
  }, [t]);
  const name = "order-status";
  const word = "DELETE";
  const typing = Math.min(1, t / 0.4);
  const chars = Math.round(typing * (name.length + word.length));
  return (
    <Ground id="bold-5">
      <div ref={ref} className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center">
        <div>
          <h2 id="bold-5" className={`${BIG} text-[clamp(3.4rem,7.5vw,7.5rem)]`}>Your data. Your delete button.</h2>
          <p className="mt-8 max-w-md text-lg leading-8">Download everything as one file, or wipe a project yourself, on any plan, at any time. No ticket.</p>
          <div className="mt-8 max-w-md border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[8px_8px_0_0_#090909]">
            <p className={LABEL}>Type the project name, then DELETE</p>
            <p className="mt-3 min-h-7 border-b-2 border-[#090909] font-mono text-base">{name.slice(0, chars)}</p>
            <p className="mt-3 min-h-7 border-b-2 border-[#090909] font-mono text-base">{word.slice(0, Math.max(0, chars - name.length))}</p>
            <p className={`mt-5 inline-flex min-h-12 items-center border-2 border-[#090909] px-5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors ${t > 0.42 ? "bg-[#f4d44d]" : "bg-transparent text-black/40"}`}>Delete project</p>
          </div>
          <Link href="/security#deletion" className={`mt-8 ${LINK}`}>What gets deleted <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
        <figure className={`${FRAME} shadow-[14px_14px_0_0_#090909]`}>
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/costs-2.webp" alt="The Uncoil cost dashboard for one project, breaking apart into pixels as it is deleted." width={2000} height={1101} sizes="(min-width: 1024px) 760px, 100vw" className="block h-auto w-full" />
            <canvas ref={canvas} width={COLS} height={ROWS} aria-hidden="true" className="absolute inset-0 h-full w-full [image-rendering:pixelated]" />
          </div>
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>Cost dashboard · real product</span><span>Backups gone within {BACKUP_DAYS} days</span></figcaption>
        </figure>
      </div>
    </Ground>
  );
}

export const YOUR_DATA_BOLD = [SecretsDissolve, Countdown, CloneIt, TheCity, DeleteIt] as const;
