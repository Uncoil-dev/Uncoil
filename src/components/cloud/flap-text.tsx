"use client";

import { useEffect, useState } from "react";
import { useCalm } from "@/components/marketing/home/use-calm";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * Text on a split-flap board: each letter sits on its own tile and flips through glyphs before it
 * lands, left to right. The finished text is always what screen readers get.
 */
export function FlapText({ text, delay = 0, width, tile }: { text: string; delay?: number; width?: number; tile: string }) {
  const calm = useCalm();
  const final = text.toUpperCase().padEnd(width ?? text.length, " ");
  const [shown, setShown] = useState(final);

  useEffect(() => {
    if (calm) return;
    const start = performance.now() + delay;
    let frame = 0;
    const tick = (now: number) => {
      const t = now - start;
      let done = true;
      const next = [...final].map((ch, i) => {
        if (ch === " " || t > 260 + i * 45) return ch;
        done = false;
        return t < 0 ? " " : GLYPHS[Math.floor((now / 55 + i * 7) % GLYPHS.length)];
      });
      setShown(next.join(""));
      if (!done) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [calm, delay, final]);

  return (
    <span className="inline-flex gap-[3px]" aria-label={text}>
      {[...shown].map((ch, i) => (
        <span key={i} aria-hidden="true" className={`relative inline-flex h-[1.6em] w-[1.15em] items-center justify-center ${tile}`}>
          {ch}
          <span className="absolute inset-x-0 top-1/2 h-px bg-[#090909]/70" />
        </span>
      ))}
    </span>
  );
}
