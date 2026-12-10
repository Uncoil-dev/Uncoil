"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Search } from "lucide-react";
import { EASE, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

export type IndexItem = { slug: string; question: string; formats: string };

/** Lower-case words of a question or search, so "EU" finds "in the EU" and "cost" finds "costs". */
export function matches(item: IndexItem, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${item.question} ${item.slug.replaceAll("-", " ")}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

/**
 * Every question as one ruled line of an index, with a search box above that narrows it. The list
 * keeps its full height while narrowed, so nothing below moves as you type.
 */
export function AnswerIndex({ items }: { items: readonly IndexItem[] }) {
  const calm = useCalm();
  const id = useId();
  const [query, setQuery] = useState("");
  // The lines come in once on load; lines that come back after a search just appear.
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPlayed(true), 1200);
    return () => clearTimeout(t);
  }, []);
  const shown = items.filter((a) => matches(a, query));
  return (
    <div>
      <label htmlFor={id} className={`${LABEL} text-[#090909]/70`}>Find your question</label>
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="cost, EU, proxy, coding agent"
          className="min-h-12 w-full border-2 border-[#090909] bg-[#f3f1ea] pl-11 pr-4 text-base text-[#090909] shadow-[5px_5px_0_0_#090909] placeholder:text-[#090909]/45 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] [&::-webkit-search-cancel-button]:appearance-none"
        />
      </div>
      <p className={`mt-5 ${LABEL} text-[#090909]/60`} aria-live="polite">
        {shown.length === items.length ? `${items.length} questions` : `${shown.length} of ${items.length} questions`}
      </p>
      <div className="mt-2 border-t-2 border-[#090909]" style={{ minHeight: `${items.length * 4.25}rem` }}>
        {shown.length === 0 ? (
          <p className="border-b border-[#090909]/25 py-5 text-base leading-7">
            Nothing matches that yet.{" "}
            <Link href="/contact" className="underline decoration-[#090909]/40 underline-offset-4 hover:decoration-[#090909]">Ask us and we will answer it</Link>.
          </p>
        ) : (
          <ul>
            {shown.map((a, i) => (
              <motion.li
                key={a.slug}
                initial={calm || played ? false : { opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.5, delay: calm ? 0 : 0.25 + i * 0.05, ease: EASE }}
              >
                <Link
                  href={`/answers/${a.slug}`}
                  className="group flex min-h-[4.25rem] items-center gap-4 border-b border-[#090909]/25 px-3 py-3 transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:bg-[#090909] focus-visible:text-[#eceae3] focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-6 md:text-base">{a.question}</span>
                    <span className={`mt-1 block ${LABEL} opacity-55`}>{a.formats}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#f4d44d]" aria-hidden="true" />
                </Link>
              </motion.li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
