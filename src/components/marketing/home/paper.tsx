import type { CSSProperties, ReactNode } from "react";

// The page ground below the hero: a slightly darker cream with a faint drafting grid, two column
// guides on the edges of the text column and a few hatched shapes that fade out at their edges.
// Colours stay in the cream and ink family.

/** A 12px grid with a stronger line every 96px, in ink at very low strength. */
const GRID: CSSProperties = {
  backgroundColor: "#e7e5dd",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.042) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.042) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.018) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.018) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
};

const HATCH = "repeating-linear-gradient(135deg, rgba(9,9,9,0.06) 0 1px, transparent 1px 6px)";
const FADE = "linear-gradient(180deg, transparent, #000 22%, #000 70%, transparent)";

/** Hatched shapes, placed down the page in percent of its height. */
const SHAPES: readonly { top: string; left: string; w: string; h: string; clip: string }[] = [
  { top: "3%", left: "62%", w: "22vw", h: "34rem", clip: "polygon(0 0, 100% 0, 100% 100%, 0 74%)" },
  { top: "27%", left: "-3%", w: "17vw", h: "30rem", clip: "polygon(0 14%, 100% 0, 100% 100%, 0 100%)" },
  { top: "54%", left: "74%", w: "19vw", h: "32rem", clip: "polygon(0 0, 100% 0, 100% 100%, 36% 100%, 0 66%)" },
  { top: "80%", left: "10%", w: "21vw", h: "28rem", clip: "polygon(0 0, 72% 0, 100% 26%, 100% 100%, 0 100%)" },
];

/**
 * Wrap the sections below the hero in this. Sections inside should leave their own background
 * transparent so the ground shows; cards and product panels keep their own fills.
 */
export function PaperGround({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative isolate overflow-x-clip text-[#090909] ${className}`} style={GRID}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
        {SHAPES.map((s, i) => (
          <span key={i} className="absolute" style={{ top: s.top, left: s.left, width: s.w, height: s.h, clipPath: s.clip, backgroundImage: HATCH, maskImage: FADE, WebkitMaskImage: FADE }} />
        ))}
        <span className="absolute inset-y-0 left-1/2 w-full max-w-[calc(1280px+2px)] -translate-x-1/2 border-x border-[#090909]/[0.07]" />
        <span className="absolute inset-x-0 top-0 h-px bg-[#090909]/20" />
      </div>
      {children}
    </div>
  );
}
