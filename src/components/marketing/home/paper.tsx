import type { CSSProperties, ReactNode } from "react";

// The page ground below the hero: a slightly darker cream with a faint drafting grid and a few
// soft hatched shapes behind the sections. Colours stay in the cream and ink family.

/** Fine 8px grid with a stronger line every 40px, drawn in ink at very low strength. */
const GRID: CSSProperties = {
  backgroundColor: "#e6e4dc",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.045) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.045) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.022) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.022) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "40px 40px, 40px 40px, 8px 8px, 8px 8px",
};

const HATCH = "repeating-linear-gradient(135deg, rgba(9,9,9,0.075) 0 1px, transparent 1px 7px)";

/** Hatched shapes, placed down the page in percent of its height; each one leans a little differently. */
const SHAPES: readonly { top: string; left: string; w: string; h: string; clip: string }[] = [
  { top: "2%", left: "8%", w: "26vw", h: "34rem", clip: "polygon(0 0, 100% 0, 100% 62%, 58% 100%, 0 100%)" },
  { top: "9%", left: "71%", w: "14vw", h: "40rem", clip: "polygon(0 0, 100% 0, 100% 100%, 0 78%)" },
  { top: "24%", left: "-4%", w: "18vw", h: "30rem", clip: "polygon(0 18%, 100% 0, 100% 100%, 0 100%)" },
  { top: "33%", left: "58%", w: "30vw", h: "26rem", clip: "polygon(22% 0, 100% 0, 100% 100%, 0 100%, 0 40%)" },
  { top: "48%", left: "20%", w: "16vw", h: "38rem", clip: "polygon(0 0, 100% 12%, 100% 100%, 0 88%)" },
  { top: "60%", left: "78%", w: "22vw", h: "32rem", clip: "polygon(0 0, 100% 0, 100% 100%, 40% 100%, 0 70%)" },
  { top: "72%", left: "2%", w: "24vw", h: "30rem", clip: "polygon(0 0, 70% 0, 100% 30%, 100% 100%, 0 100%)" },
  { top: "86%", left: "52%", w: "18vw", h: "28rem", clip: "polygon(0 20%, 100% 0, 100% 100%, 0 100%)" },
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
          <span key={i} className="absolute" style={{ top: s.top, left: s.left, width: s.w, height: s.h, clipPath: s.clip, backgroundImage: HATCH }} />
        ))}
      </div>
      {children}
    </div>
  );
}
