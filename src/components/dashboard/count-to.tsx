"use client";

import { useLayoutEffect, useRef } from "react";

const COUNT_MS = 250;
const SCALE: Record<string, number> = { k: 1_000, m: 1_000_000 };

/** Splits "200k", "6,000" or "90 days" into an amount and the text after it. Null when it does not start with a number. */
function parse(value: string) {
  const match = /^([\d,.]+)([km]\b)?(.*)$/.exec(value);
  if (!match) return null;
  return { amount: Number(match[1].replaceAll(",", "")) * (SCALE[match[2]] ?? 1), short: Boolean(match[2]), rest: match[3] };
}

/** The text to show part of the way (0 to 1) from one amount to `to`, in the notation of `to`. The end is always exactly `to`. */
export function countFrame(fromAmount: number, to: string, progress: number): string {
  const end = parse(to);
  if (!end || progress >= 1) return to;
  const amount = fromAmount + (end.amount - fromAmount) * progress;
  return `${end.short ? `${Math.round(amount / 1_000)}k` : Math.round(amount).toLocaleString("en-US")}${end.rest}`;
}

/** Counts quickly to `value`: from `start` when it appears, then from the number on screen. No motion when the viewer has turned it off. */
export function CountTo({ value, start }: { value: string; start: string }) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = node.current;
    const end = parse(value)?.amount;
    const from = shown.current ?? parse(start)?.amount;
    if (!element || end === undefined || from === undefined || from === end || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (element) element.textContent = value;
      shown.current = end ?? null;
      return;
    }
    const began = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const time = Math.min(1, Math.max(0, (now - began) / COUNT_MS));
      const progress = 1 - (1 - time) ** 3;
      shown.current = from + (end - from) * progress;
      element.textContent = countFrame(from, value, progress);
      if (time < 1) frame = requestAnimationFrame(draw);
    };
    draw(began);
    return () => cancelAnimationFrame(frame);
  }, [value, start]);
  return <span ref={node}>{value}</span>;
}
