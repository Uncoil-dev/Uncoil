"use client";

import { useEffect, useState } from "react";

export type TocItem = { id: string; title: string };

/** The heading the reader is in: the last one whose top has passed a line a fifth down the screen. */
function useActive(items: readonly TocItem[]) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.2;
      let current = items[0]?.id;
      for (const item of items) {
        const el = document.getElementById(item.id);
        if (el && el.getBoundingClientRect().top <= line) current = item.id;
      }
      setActive(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(frame); };
  }, [items]);
  return active;
}

/**
 * The article outline on a dark box beside the text: a small square per part, filled cream for parts
 * already read and yellow for the one being read.
 */
export function ReaderToc({ items }: { items: readonly TocItem[] }) {
  const active = useActive(items);
  const activeIndex = items.findIndex((item) => item.id === active);
  return (
    <nav aria-label="On this page" className="text-[#eceae3]">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/50">On this page</p>
      <ol className="mt-4">
        {items.map((item, i) => {
          const on = item.id === active;
          return (
            <li key={item.id}>
              <a href={`#${item.id}`} aria-current={on ? "true" : undefined} className={`grid grid-cols-[10px_minmax(0,1fr)] items-baseline gap-3 py-[7px] text-[14px] leading-[1.35] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${on ? "text-[#eceae3]" : i < activeIndex ? "text-[#eceae3]/45 hover:text-[#eceae3]" : "text-[#eceae3]/65 hover:text-[#eceae3]"}`}>
                <span aria-hidden="true" className={`size-[8px] translate-y-[-1px] ${on ? "bg-[#f4d44d]" : i < activeIndex ? "bg-[#eceae3]/45" : "border border-[#eceae3]/35"}`} />
                {item.title}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
