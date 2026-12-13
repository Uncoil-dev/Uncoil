"use client";

import { useEffect, useState } from "react";
import { LABEL } from "@/components/marketing/home/ui";

type Part = { id: string; text: string };

/** The part the reader is in: the last heading that has passed a line near the top of the screen. */
function useCurrent(parts: readonly Part[]) {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const els = parts.map((p) => document.getElementById(p.id)).filter((el): el is HTMLElement => !!el);
    if (!els.length) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      let at: string | null = null;
      for (const el of els) if (el.getBoundingClientRect().top < 140) at = el.id;
      setCurrent(at);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [parts]);
  return current;
}

/** A small square per part: hollow until the reader reaches it, yellow on the part they are in. */
function Square({ state }: { state: "done" | "now" | "next" }) {
  return <span aria-hidden="true" className={`mt-[0.3rem] size-2.5 shrink-0 border-2 border-[#090909] ${state === "now" ? "bg-[#f4d44d]" : state === "done" ? "bg-[#090909]" : ""}`} />;
}

/** The article's parts beside the text on wide screens, folded into one row on phones. */
export function PostContents({ parts, minutes }: { parts: readonly Part[]; minutes: number }) {
  const current = useCurrent(parts);
  const at = parts.findIndex((p) => p.id === current);
  if (parts.length < 2) return null;
  const list = (
    <ol className="space-y-1">
      {parts.map((p, i) => (
        <li key={p.id}>
          <a
            href={`#${p.id}`}
            aria-current={i === at ? "location" : undefined}
            className={`flex gap-3 py-1.5 text-[14px] leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "text-[#090909]" : "text-[#090909]/60 hover:text-[#090909]"}`}
          >
            <Square state={i === at ? "now" : i < at ? "done" : "next"} />
            <span>{p.text}</span>
          </a>
        </li>
      ))}
    </ol>
  );
  return (
    <>
      <nav aria-label="On this page" className="hidden lg:block">
        <div className="sticky top-24 max-h-[calc(100svh-8rem)] overflow-y-auto pb-4">
          <p className={`flex items-center gap-3 border-t-2 border-[#090909] pt-3 ${LABEL}`}>
            <span>On this page</span>
            <span className="ml-auto text-black/50">{minutes} min</span>
          </p>
          <div className="mt-4">{list}</div>
        </div>
      </nav>
      <details className="group mb-10 border-y-2 border-[#090909] lg:hidden">
        <summary className={`flex min-h-12 cursor-pointer list-none items-center justify-between ${LABEL} [&::-webkit-details-marker]:hidden`}>
          On this page · {parts.length} parts
          <span aria-hidden="true" className="text-base leading-none group-open:rotate-45 motion-safe:transition-transform">+</span>
        </summary>
        <div className="pb-4">{list}</div>
      </details>
    </>
  );
}
