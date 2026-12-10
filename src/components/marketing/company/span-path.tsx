"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { useCalm } from "@/components/marketing/home/use-calm";

/** The four hops a span takes, each tagged with where it runs. The US queue is the one hop outside the EU. */
export const hops = [
  { name: "Your agent", where: "Your servers", tags: ["SDK or OTLP", "project key", "sent encrypted"], body: "The SDK or OTLP exporter sends spans over an encrypted connection with a project key. Plaintext keys are shown once and stored hashed.", stores: [] as string[] },
  { name: "Redaction", where: "EU", tags: ["emails, phones", "cards, SSNs", "API keys"], body: "Email, phone, card, SSN and API-key patterns are removed before queued events leave the EU region. Redaction is on by default; a project can turn rules off.", stores: [] as string[] },
  { name: "Queue", where: "US", tags: ["Inngest Cloud", "Ohio", "after redaction"], body: "Inngest Cloud processes queued span events in the United States, which is why we do not claim end-to-end EU residency.", stores: ["Event queue"] },
  { name: "Storage", where: "EU", tags: ["Frankfurt", "Ireland", "per project"], body: "Traces go to our own ClickHouse database in Frankfurt, Germany; accounts and cache sit in Ireland. Data is encrypted at rest and every query is scoped to the project that owns the key.", stores: ["Account and project data", "Traces and steps", "Cache and rate limits", "Encrypted backups"] },
] as const;

const STEP_MS = 900;
const LAST = hops.length - 1;

/**
 * Walks a span over the hops once, when `ref` scrolls into view, and stops on storage. Until the
 * visitor picks a hop, the one the span has reached is shown; reduced motion starts at the end.
 */
export function useSpanWalk() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const calm = useCalm();
  const [walk, setWalk] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (!seen || calm) return;
    let i = 0;
    const t = setInterval(() => {
      i += 1;
      setWalk(i);
      if (i >= LAST) clearInterval(t);
    }, STEP_MS);
    return () => clearInterval(t);
  }, [seen, calm]);
  const reached = calm ? LAST : seen ? walk : -1;
  return { ref, reached, on: picked ?? Math.max(reached, 0), pick: setPicked, moving: !calm && reached >= 0 && reached < LAST };
}

/**
 * The four hops as one diagram: boxes joined by arrows, with the stretches that run with you, in
 * the EU and in the US bracketed above. Hops the span has passed are drawn brighter; the shown
 * hop is filled. A click or focus picks a hop.
 */
export function SpanPath({ on = LAST, reached = LAST, onPick, moving = false }: { on?: number; reached?: number; onPick?: (i: number) => void; moving?: boolean }) {
  return (
    <div>
      <div aria-hidden="true" className="mb-3 hidden grid-cols-4 gap-10 font-mono text-[12px] uppercase tracking-[0.14em] md:grid">
        <span className="border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">Yours</span>
        <span className="border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">EU</span>
        <span className="border-x-2 border-t-2 border-[#f4d44d] px-3 pt-2 text-[#f4d44d]">US</span>
        <span className="border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">EU</span>
      </div>
      <ol className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-10">
        {hops.map((h, i) => {
          const lit = i === on;
          const passed = i <= reached;
          return (
            <li key={h.name} className="relative">
              <button
                type="button"
                onClick={() => onPick?.(i)}
                onFocus={() => onPick?.(i)}
                aria-pressed={lit}
                className={`flex h-full w-full flex-col border-2 p-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:min-h-32 ${lit ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : passed ? "border-[#eceae3]/60 text-[#eceae3]" : "border-[#eceae3]/25 text-[#eceae3]/60 hover:border-[#eceae3]/60"}`}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-pixel text-[clamp(1.4rem,1.9vw,1.9rem)] leading-[0.95] tracking-[-0.05em]">{h.name}</span>
                  <span aria-hidden="true" className={`mt-1 size-2.5 shrink-0 ${i === reached && moving ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : lit ? "bg-[#090909]" : "bg-[#eceae3]/30"}`} />
                </span>
                <span className={`mt-auto pt-4 font-mono text-[12px] leading-5 ${lit ? "text-black/65" : "text-[#eceae3]/55"}`}>
                  <span className="block uppercase tracking-[0.12em] md:hidden">{h.where}</span>
                  {h.tags.map((t) => (
                    <span key={t} className="block">{t}</span>
                  ))}
                </span>
              </button>
              {i < hops.length - 1 && (
                <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block">
                  <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke={i < reached ? "#f4d44d" : "#eceae3"} strokeOpacity={i < reached ? 1 : 0.4} strokeWidth="1.5" />
                </svg>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
