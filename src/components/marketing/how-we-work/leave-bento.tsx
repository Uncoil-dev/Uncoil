"use client";

import { useRef, type ReactNode } from "react";
import { motion, useInView } from "framer-motion";
import { BACKUP_DAYS } from "@/lib/data-locations";
import { sections, type Statement } from "@/lib/how-we-work";
import { PaperGround } from "@/components/marketing/home/paper";
import { BODY, EASE, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { Proof } from "./proof";

const items = (title: string) => sections.find((s) => s.title === title)?.items ?? [];
const [exp, del, backups] = items("Export and deletion");
const [code] = items("Code and license");

/** What goes into the one JSON file, in the order the export statement names them. */
const FILE = ["traces", "scores", "alerts", "comments", "prompts", "datasets"] as const;

/** On once the card is half in view, then stays on: each card plays once and holds still. */
function usePlay() {
  const ref = useRef<HTMLLIElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const calm = useCalm();
  return { ref, play: seen || calm, calm };
}

function Card({ title, item, className = "", art }: { title: string; item: Statement; className?: string; art: (p: { play: boolean; calm: boolean }) => ReactNode }) {
  const { ref, play, calm } = usePlay();
  return (
    <li ref={ref} className={`flex flex-col border-2 border-[#090909] bg-[#090909] p-6 text-[#eceae3] md:p-7 ${className}`}>
      <div aria-hidden="true" className="flex min-h-[132px] flex-1 items-center">{art({ play, calm })}</div>
      <h3 className="mt-6 font-pixel text-[clamp(1.8rem,2.6vw,2.4rem)] leading-[0.92] tracking-[-0.06em]">{title}</h3>
      <p className="mt-3 max-w-[46ch] text-[15px] leading-6 text-[#eceae3]/75">{item.text}</p>
      <p className="mt-4"><Proof proof={item.proof} /></p>
    </li>
  );
}

const t = (calm: boolean, delay: number) => (calm ? { duration: 0 } : { duration: 0.45, delay, ease: EASE });

/** The file fills line by line with what a project admin downloads. */
function FileArt({ play, calm }: { play: boolean; calm: boolean }) {
  return (
    <div className="w-full border border-[#eceae3]/25 font-mono text-[12px] md:text-[13px]">
      <p className="border-b border-[#eceae3]/25 px-3 py-2 text-[#eceae3]/60">support-agent.json</p>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 px-3 py-3 sm:grid-cols-3">
        {FILE.map((k, i) => (
          <motion.p key={k} initial={{ opacity: 0, x: -6 }} animate={play ? { opacity: 1, x: 0 } : undefined} transition={t(calm, 0.15 + i * 0.18)} className="flex items-center gap-2">
            <span className="size-2 bg-[#f4d44d]" />&quot;{k}&quot;
          </motion.p>
        ))}
      </div>
    </div>
  );
}

/** The project's rows empty out one by one, and the key goes last. */
function DeleteArt({ play, calm }: { play: boolean; calm: boolean }) {
  const rows = ["traces", "records", "API key"];
  return (
    <ul className="w-full space-y-2 font-mono text-[12px]">
      {rows.map((r, i) => (
        <li key={r} className="relative flex items-center justify-between border border-[#eceae3]/25 px-3 py-2">
          <span>{r}</span>
          <motion.span initial={{ opacity: 0 }} animate={play ? { opacity: 1 } : undefined} transition={t(calm, 0.3 + i * 0.35)} className="text-[#eceae3]/55">
            {i === rows.length - 1 ? "stops working" : "removed"}
          </motion.span>
          <motion.span initial={{ scaleX: 1 }} animate={play ? { scaleX: 0 } : undefined} transition={t(calm, 0.1 + i * 0.35)} className="absolute inset-y-0 left-0 w-[45%] origin-left bg-[#eceae3]/15" />
        </li>
      ))}
    </ul>
  );
}

/** One square per day the backups can still hold a copy, the last one marked. */
function DaysArt({ play, calm }: { play: boolean; calm: boolean }) {
  return (
    <div className="w-full">
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: BACKUP_DAYS }, (_, i) => (
          <motion.span key={i} initial={{ opacity: 0 }} animate={play ? { opacity: 1 } : undefined} transition={t(calm, i * 0.06)} className={`aspect-square ${i === BACKUP_DAYS - 1 ? "bg-[#f4d44d]" : "border border-[#eceae3]/40"}`} />
        ))}
      </div>
      <p className={`mt-3 flex justify-between text-[#eceae3]/55 ${LABEL}`}><span>Day 1</span><span>Day {BACKUP_DAYS}: gone</span></p>
    </div>
  );
}

/** The license line as it reads in the repository. */
function CodeArt({ play, calm }: { play: boolean; calm: boolean }) {
  const lines = ["github.com/Uncoil-dev/Uncoil", "LICENSE", "MIT License"];
  return (
    <div className="w-full font-mono text-[12px] md:text-[13px]">
      {lines.map((l, i) => (
        <motion.p key={l} initial={{ opacity: 0, y: 4 }} animate={play ? { opacity: 1, y: 0 } : undefined} transition={t(calm, 0.15 + i * 0.25)} className={`border-l-2 py-1 pl-3 ${i === 2 ? "border-[#f4d44d] font-pixel text-3xl tracking-[-0.05em]" : "border-[#eceae3]/25 text-[#eceae3]/70"}`}>
          {l}
        </motion.p>
      ))}
    </div>
  );
}

/** Can I take it and leave: four cards on the drafting sheet, each playing its small example once. */
export function LeaveBento() {
  return (
    <PaperGround marks="leave">
      <section aria-labelledby="hww-leave" className="px-5 py-14 md:px-10 md:py-20">
        <div className={WRAP}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] lg:items-end">
            <h2 id="hww-leave" className={H2}>Your data goes out as one file.</h2>
            <p className={`max-w-md text-[#090909]/75 ${BODY}`}>Export, delete, or read the code yourself. Nothing here needs a call with us.</p>
          </div>
          <ul className="mt-10 grid gap-6 md:mt-14 md:grid-cols-2 lg:grid-cols-5">
            <Card title="Export" item={exp} className="lg:col-span-3" art={(p) => <FileArt {...p} />} />
            <Card title="Delete" item={del} className="lg:col-span-2" art={(p) => <DeleteArt {...p} />} />
            <Card title={`${BACKUP_DAYS} days`} item={backups} className="lg:col-span-2" art={(p) => <DaysArt {...p} />} />
            <Card title="Read the code" item={code} className="lg:col-span-3" art={(p) => <CodeArt {...p} />} />
          </ul>
        </div>
      </section>
    </PaperGround>
  );
}
