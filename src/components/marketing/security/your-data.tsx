"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useInView } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { EASE } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { BACKUP_DAYS, retentionRows } from "@/lib/data-locations";
import { Pixel, type IconName } from "./pixels";

/** True once the card is half in view; each card plays once, then holds still so it can be read. */
function usePlay() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const calm = useCalm();
  return { ref, play: seen || calm, calm };
}

function Card({ icon, title, text, children, className = "" }: { icon: IconName; title: string; text: string; children: (p: { play: boolean; calm: boolean }) => ReactNode; className?: string }) {
  const { ref, play, calm } = usePlay();
  return (
    <div ref={ref} className={`relative flex flex-col border border-[#eceae3]/12 bg-[#111110] p-5 ${className}`}>
      <div className="flex min-h-[104px] flex-1 items-center" aria-hidden="true">
        {children({ play, calm })}
      </div>
      <h3 className="mt-4 flex items-center gap-2.5 text-lg font-medium text-[#eceae3]">
        <Pixel name={icon} ink="#eceae3" className="size-5" />
        {title}
      </h3>
      <p className="mt-1 max-w-[52ch] text-[15px] leading-6 text-[#eceae3]/60">{text}</p>
    </div>
  );
}

function In({ play, delay = 0, children, className = "" }: { play: boolean; delay?: number; children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 6 }} animate={play ? { opacity: 1, y: 0 } : undefined} transition={{ duration: 0.45, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

const EXPORT = ["traces", "steps", "scores", "alerts", "comments", "prompts", "datasets"];

/** A JSON file filling up, one kind of data per line. */
function ExportFile({ play }: { play: boolean }) {
  return (
    <div className="grid w-full gap-3 font-mono text-[11px] leading-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="border border-[#eceae3]/15 bg-[#eceae3]/[0.03] p-3 text-[#eceae3]/80">
        <span className="text-[#eceae3]/45">project-export.json</span>
        <div className="mt-1 flex flex-wrap gap-x-3">
          {EXPORT.map((e, i) => (
            <In key={e} play={play} delay={0.15 + i * 0.14}>
              <span>&quot;{e}&quot;: [...]</span>
            </In>
          ))}
        </div>
      </div>
      <In play={play} delay={0.15 + EXPORT.length * 0.14} className="text-[#eceae3]/45">
        left out: API keys,
        <br />
        billing, webhooks
      </In>
    </div>
  );
}

/** Types `text` once `play` is on. */
function useTyped(text: string, play: boolean, calm: boolean, delay: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!play || calm) return;
    let i = 0;
    let t: ReturnType<typeof setInterval>;
    const start = setTimeout(() => {
      t = setInterval(() => {
        i += 1;
        setN(i);
        if (i >= text.length) clearInterval(t);
      }, 90);
    }, delay);
    return () => (clearTimeout(start), clearInterval(t));
  }, [text, play, calm, delay]);
  return calm ? text : text.slice(0, n);
}

/** Type DELETE, then the three things that happen, in order. */
function DeleteProject({ play, calm }: { play: boolean; calm: boolean }) {
  const typed = useTyped("DELETE", play, calm, 200);
  const done = typed === "DELETE";
  const steps = ["trace storage cleared", "project records removed", "API key stops working"];
  return (
    <div className="w-full font-mono text-[11px] leading-5">
      <div className={`flex min-h-9 items-center border px-3 ${done ? "border-[#f4d44d]" : "border-[#eceae3]/20"} text-[#eceae3]`}>
        {typed}
        {!done && <span className="ml-0.5 inline-block h-3 w-1.5 bg-[#eceae3]/70" />}
      </div>
      <ul className="mt-2 space-y-0.5">
        {steps.map((s, i) => (
          <In key={s} play={done} delay={0.2 + i * 0.3}>
            <li className="text-[#eceae3]/65">
              <span className="text-[#f4d44d]">✓</span> {s}
            </li>
          </In>
        ))}
      </ul>
    </div>
  );
}

/** One end user's runs counted down to none. */
function OnePerson({ play, calm }: { play: boolean; calm: boolean }) {
  const [n, setN] = useState(14);
  useEffect(() => {
    if (!play || calm) return;
    let k = 14;
    const t = setInterval(() => {
      k -= 1;
      setN(k);
      if (k <= 0) clearInterval(t);
    }, 70);
    return () => clearInterval(t);
  }, [play, calm]);
  const left = calm ? 0 : n;
  return (
    <div className="w-full font-mono text-[11px] leading-5 text-[#eceae3]/80">
      <p className="text-[#eceae3]/45">end user id</p>
      <p className="border border-[#eceae3]/20 px-3 py-1.5">user_8812</p>
      <div className="mt-2 flex items-center gap-1">
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} className={`h-3 flex-1 transition-colors duration-200 ${i < left ? "bg-[#eceae3]/50" : "bg-[#eceae3]/10"}`} />
        ))}
      </div>
      <p className="mt-1.5">{left} runs left</p>
    </div>
  );
}

/** One square per backup day; they fill once, the last day marked as the one that rolls off. */
function Backups({ play }: { play: boolean }) {
  return (
    <div className="w-full font-mono text-[11px] text-[#eceae3]/60">
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: BACKUP_DAYS }, (_, i) => (
          <motion.span key={i} className={`h-5 ${i === BACKUP_DAYS - 1 ? "border border-dashed border-[#eceae3]/60" : "bg-[#eceae3]/40"}`} initial={{ opacity: 0 }} animate={play ? { opacity: 1 } : undefined} transition={{ duration: 0.2, delay: 0.1 + i * 0.06 }} />
        ))}
      </div>
      <p className="mt-2">day {BACKUP_DAYS}: the oldest copy is deleted</p>
    </div>
  );
}

/** Each plan's daily clean-up window as a bar. */
function Retention({ play }: { play: boolean }) {
  const max = Math.max(...retentionRows.map(([, d]) => d));
  return (
    <div className="w-full space-y-2 font-mono text-[11px] text-[#eceae3]/70">
      {retentionRows.map(([plan, days], i) => (
        <div key={plan} className="grid grid-cols-[3rem_1fr_4rem] items-center gap-3">
          <span>{plan}</span>
          <span className="h-3 bg-[#eceae3]/10">
            <motion.span className="block h-full bg-[#eceae3]/50" initial={{ width: 0 }} animate={play ? { width: `${(days / max) * 100}%` } : undefined} transition={{ duration: 0.9, delay: 0.15 + i * 0.15, ease: EASE }} />
          </span>
          <span className="text-right">{days} days</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Can I take it out or delete it? A dark panel on the paper, holding five cards that each play
 * once: download, delete a project, erase one person, backups rolling off, daily clean-up. Self-hosting
 * and whole-account deletion sit along the bottom edge.
 */
export function YourData() {
  return (
    <section id="deletion" className="scroll-mt-16 px-5 py-14 md:px-10 md:py-20" aria-labelledby="deletion-title">
      <div className="relative mx-auto w-full max-w-[1360px] overflow-hidden bg-[#090909] px-5 py-8 text-[#eceae3] md:px-12 md:py-12">
        <DarkField />
        <Corners />
        <div className="relative">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
            <h2 id="deletion-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
              Take it with you.
              <span className="mt-1 block text-[#eceae3]/40">Or have it gone.</span>
            </h2>
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">You can do both yourself, any time, on any plan. No support ticket for projects.</p>
          </div>

          <div className="mt-8 grid gap-3 md:grid-cols-6">
            <Card icon="download" title="Download everything" text="Settings, then Data and privacy. One JSON file with every trace, step, score, alert, comment, prompt and dataset." className="md:col-span-4">
              {({ play }) => <ExportFile play={play} />}
            </Card>
            <Card icon="erase" title="Delete a project" text="Type the name and DELETE. Trace storage is cleared first; if that fails, the project is not deleted. Then its records go and the key stops working. Payment records stay. A count of that day's AI use goes at midnight UTC." className="md:col-span-2">
              {(p) => <DeleteProject {...p} />}
            </Card>
            <Card icon="person" title="Erase one person" text="Find their runs by end user id or session id, check the count, confirm. Kept runs go too; the audit log notes it without the id." className="md:col-span-2">
              {(p) => <OnePerson {...p} />}
            </Card>
            <Card icon="server" title="Backups roll off" text={`Backups are not kept past ${BACKUP_DAYS} days, so deleted data is gone from them within ${BACKUP_DAYS} days.`} className="md:col-span-2">
              {({ play }) => <Backups play={play} />}
            </Card>
            <Card icon="clock" title="Clean-up, every day" text="Runs, steps, scores and sessions older than your plan keeps are deleted every day. Alerts, comments and AI check results stay until you delete the project." className="md:col-span-2">
              {({ play }) => <Retention play={play} />}
            </Card>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-[#eceae3]/15 pt-5 text-[15px] leading-6 text-[#eceae3]/70 md:flex-row md:items-center md:justify-between">
            <p>
              Whole account: email{" "}
              <a href="mailto:privacy@uncoil.dev" className="text-[#eceae3] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3]">
                privacy@uncoil.dev
              </a>{" "}
              and we delete your account data. Stripe keeps billing records under its own rules.
            </p>
            <a href="https://github.com/Uncoil-dev/Uncoil" className="inline-flex min-h-11 shrink-0 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3]">
              Or self-host the MIT code <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
