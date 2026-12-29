"use client";

import { useCallback, useState, type CSSProperties } from "react";
import { scrollFades } from "@/components/dashboard/sidebar-nav";

// density.css sets narrower widths for the dashboard on computers.
export const SIDEBAR_WIDTH = "var(--sidebar-open, 232px)";

/** Which ends of a scrolling menu hide more rows, and the ref to put on it. */
export function useScrollFades() {
  const [fades, setFades] = useState({ top: false, bottom: false });
  // The nav remounts when the panel opens or closes, so this is a callback ref that re-attaches.
  const ref = useCallback((nav: HTMLElement | null) => {
    if (!nav) return;
    const update = () => setFades((current) => {
      const next = scrollFades(nav);
      return next.top === current.top && next.bottom === current.bottom ? current : next;
    });
    update();
    nav.addEventListener("scroll", update, { passive: true });
    // Rows opening or closing change how much there is to scroll without a scroll event.
    const resize = new ResizeObserver(update);
    resize.observe(nav);
    for (const child of Array.from(nav.children)) resize.observe(child);
    const mutation = new MutationObserver(() => {
      for (const child of Array.from(nav.children)) resize.observe(child);
      update();
    });
    mutation.observe(nav, { childList: true });
    return () => {
      nav.removeEventListener("scroll", update);
      resize.disconnect();
      mutation.disconnect();
    };
  }, []);
  return { fades, ref };
}

/** One row of a sidebar menu, and how it looks when it is the open page or not. */
export const rowClass =
  "relative flex h-8 items-center gap-2.5 px-2.5 font-mono text-[12px] outline-none transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55";
// Menu items fade out under the account block below, and under the top bar once scrolled.
export function fadeMask({ top, bottom }: { top: boolean; bottom: boolean }): CSSProperties | undefined {
  if (!top && !bottom) return undefined;
  const mask = `linear-gradient(to bottom, ${top ? "transparent" : "#000"} 0, #000 ${top ? 24 : 0}px, #000 calc(100% - ${bottom ? 56 : 0}px), ${bottom ? "transparent" : "#000"} 100%)`;
  return { maskImage: mask, WebkitMaskImage: mask };
}

export const rowActive = "!bg-[#1c1c1c] font-semibold !text-white before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[#f4d44d]";
export const rowIdle = "!text-[#b4b4b4] hover:!bg-[#181818] hover:!text-white";
