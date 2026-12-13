"use client";

import { useState } from "react";
import type { Part } from "@/components/blog/article-parts";

const LABEL = "font-mono text-[10px] uppercase tracking-[0.16em]";

/** The article's parts as one bar, each part as wide as it is long to read. Pointing at a part names it; clicking jumps there. */
export function PartBar({ parts }: { parts: Part[] }) {
  const [on, setOn] = useState<number | null>(null);
  const part = on === null ? null : parts[on];
  return (
    <div>
      <nav aria-label="Parts of this article" className="flex h-10 border-2 border-[#090909] bg-[#eceae3] md:h-12" onMouseLeave={() => setOn(null)}>
        {parts.map((p, i) => (
          <a
            key={p.id}
            href={`#${p.id}`}
            aria-label={`Step ${i + 1}: ${p.title}`}
            onMouseEnter={() => setOn(i)}
            onFocus={() => setOn(i)}
            onBlur={() => setOn(null)}
            className={`block h-full min-w-[5px] border-r border-[#090909]/35 transition-colors last:border-r-0 focus-visible:outline-none ${on === i ? "bg-[#f4d44d]" : i % 2 ? "bg-[#090909]/[0.14]" : ""}`}
            style={{ flexGrow: Math.max(p.words, 1), flexBasis: 0 }}
          />
        ))}
      </nav>
      <p className={`mt-2 flex min-h-4 justify-between gap-4 ${LABEL}`} aria-live="polite">
        {part ? (
          <>
            <span className="truncate text-[#090909]">Step {(on ?? 0) + 1} · {part.title}</span>
            <span className="shrink-0 text-[#090909]/50">{Math.max(1, Math.round(part.words / 230))} min</span>
          </>
        ) : (
          <>
            <span className="text-[#090909]/45">Start</span>
            <span className="text-[#090909]/45">Pick a step to jump there</span>
          </>
        )}
      </p>
    </div>
  );
}
