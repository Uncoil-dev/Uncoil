import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * The step tree draws only the rows near the visible part of its scroll box once a trace has many steps,
 * so a run with thousands of steps opens and scrolls as fast as a short one. Every row has the same height
 * (names and figures are truncated to one line each), which keeps the maths a multiplication.
 */
export const STEP_ROW_PX = 46;
export const WINDOW_FROM = 150;
const LIST_PADDING_PX = 4;
const OVERSCAN = 12;

export type StepWindow = { start: number; end: number; before: number; after: number };

/** Which rows to draw for a scroll position, and the empty space above and below them. */
export function stepWindow(scrollTop: number, viewport: number, count: number, rowPx = STEP_ROW_PX): StepWindow {
  if (count <= WINDOW_FROM) return { start: 0, end: count, before: 0, after: 0 };
  const top = Math.max(0, scrollTop - LIST_PADDING_PX);
  const start = Math.min(Math.max(0, Math.floor(top / rowPx) - OVERSCAN), count - 1);
  const end = Math.max(start + 1, Math.min(count, Math.ceil((top + viewport) / rowPx) + OVERSCAN));
  return { start, end, before: start * rowPx, after: (count - end) * rowPx };
}

/** The scroll position that puts a row in the middle of the box. */
export function centeredScrollTop(index: number, viewport: number, rowPx = STEP_ROW_PX) {
  return Math.max(0, LIST_PADDING_PX + index * rowPx + rowPx / 2 - viewport / 2);
}

/** The row height in use. density.css makes rows lower on computers through `--step-row`; the row itself says how high that is. */
export function stepRowPx(box: HTMLElement) {
  if (!getComputedStyle(box).getPropertyValue("--step-row")) return STEP_ROW_PX;
  return box.querySelector("li[aria-posinset]")?.getBoundingClientRect().height || STEP_ROW_PX;
}

/** Follows the scroll box's position and height, at most once per frame. */
export function useStepWindow(box: RefObject<HTMLElement | null>, count: number): StepWindow {
  const [view, setView] = useState({ scrollTop: 0, viewport: 0, rowPx: STEP_ROW_PX });
  const windowed = count > WINDOW_FROM;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !windowed) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const next = { scrollTop: element.scrollTop, viewport: element.clientHeight, rowPx: stepRowPx(element) };
      setView((current) => (current.scrollTop === next.scrollTop && current.viewport === next.viewport && current.rowPx === next.rowPx ? current : next));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    element.addEventListener("scroll", onScroll, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onScroll);
    resize?.observe(element);
    return () => { element.removeEventListener("scroll", onScroll); resize?.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [box, windowed]);
  return stepWindow(view.scrollTop, view.viewport, count, view.rowPx);
}
