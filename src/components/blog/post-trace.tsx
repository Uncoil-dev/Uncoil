"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LABEL } from "@/components/marketing/home/ui";

type Part = { id: string; text: string };
type Span = { start: number; length: number };

/** Each part as a span on one timeline: where it starts and how long it runs, as shares of the article. */
export function spansFor(tops: readonly number[], end: number): Span[] {
  const first = tops[0] ?? 0;
  const total = Math.max(1, end - first);
  return tops.map((top, i) => {
    const next = tops[i + 1] ?? end;
    return { start: (top - first) / total, length: Math.max(0, next - top) / total };
  });
}

/** Where the article's parts sit on the page, and which one the reader is in. */
function useReading(parts: readonly Part[]) {
  const [spans, setSpans] = useState<Span[]>([]);
  const [current, setCurrent] = useState(-1);
  useEffect(() => {
    const els = parts.map((p) => document.getElementById(p.id)).filter((el): el is HTMLElement => !!el);
    if (!els.length) return;
    const body = els[0].closest(".markdoc-blog-richtext");
    let raf = 0;
    const measure = () => {
      const y = window.scrollY;
      const tops = els.map((el) => el.getBoundingClientRect().top + y);
      const end = body ? body.getBoundingClientRect().bottom + y : tops[tops.length - 1] + 1;
      setSpans(spansFor(tops, end));
    };
    const update = () => {
      raf = 0;
      let at = -1;
      els.forEach((el, i) => {
        if (el.getBoundingClientRect().top < 160) at = i;
      });
      setCurrent(at);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    measure();
    update();
    const ro = new ResizeObserver(measure);
    if (body) ro.observe(body);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [parts]);
  return { spans, current };
}

/** The article's parts drawn as a trace: one row per part, its bar placed where the part sits in the article. */
export function PostTrace({ parts, minutes, below }: { parts: readonly Part[]; minutes: number; below?: ReactNode }) {
  const { spans, current } = useReading(parts);
  if (parts.length < 2) return null;
  const rows = (
    <ol>
      {parts.map((p, i) => {
        const span = spans[i];
        const state = i === current ? "now" : i < current ? "done" : "next";
        return (
          <li key={p.id}>
            <a
              href={`#${p.id}`}
              aria-current={state === "now" ? "location" : undefined}
              title={p.text}
              className={`group block px-3 py-1.5 outline-offset-2 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-[#090909] ${state === "now" ? "bg-[#090909]/[0.06] text-[#090909]" : state === "done" ? "text-[#090909]/75 hover:text-[#090909]" : "text-[#090909]/50 hover:text-[#090909]"}`}
            >
              <span className="flex min-w-0 gap-2.5 text-[13px] leading-[1.35]">
                <span className={`shrink-0 font-mono text-[10px] leading-[1.75] ${state === "now" ? "bg-[#f4d44d] px-1 text-[#090909]" : ""}`}>{String(i + 1).padStart(2, "0")}</span>
                <span className="truncate">{p.text}</span>
              </span>
              <span aria-hidden="true" className="relative mt-1 ml-[26px] block h-1 bg-[#090909]/[0.07]">
                {span ? (
                  <span
                    className={`absolute inset-y-0 min-w-1.5 transition-colors duration-300 ${state === "now" ? "bg-[#090909] shadow-[2px_2px_0_0_#f4d44d]" : state === "done" ? "bg-[#090909]/60" : "bg-[#090909]/20 group-hover:bg-[#090909]/45"}`}
                    style={{ left: `${span.start * 100}%`, width: `${span.length * 100}%` }}
                  />
                ) : null}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
  const head = (
    <span className="flex w-full items-center gap-3">
      <span>Trace · {parts.length} parts</span>
      <span className="ml-auto text-[#090909]/50">{minutes} min</span>
    </span>
  );
  return (
    <>
      <div className="hidden min-w-0 lg:block">
        <div className="sticky top-24">
          <nav aria-label="On this page" className="post-trace-scroll max-h-[calc(100svh-13rem)] overflow-y-auto border-2 border-[#090909] bg-[#eceae3] py-4 text-[#090909] shadow-[6px_6px_0_0_#090909]">
            <p className={`mb-3 flex border-b-2 border-[#090909] px-3 pb-3 ${LABEL}`}>{head}</p>
            {rows}
          </nav>
          {below ? <div className="mt-6">{below}</div> : null}
        </div>
      </div>
      <details className="group/toc mb-12 min-w-0 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[5px_5px_0_0_#090909] lg:hidden">
        <summary className={`flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 ${LABEL} [&::-webkit-details-marker]:hidden`}>
          {head}
          <span aria-hidden="true" className="text-base leading-none group-open/toc:rotate-45 motion-safe:transition-transform">+</span>
        </summary>
        <div className="pb-3">{rows}</div>
      </details>
    </>
  );
}
