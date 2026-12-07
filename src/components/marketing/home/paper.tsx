import type { CSSProperties, ReactNode } from "react";

// The page ground below the hero: a slightly darker cream with a drafting grid, column guides
// on the edges of the text column and a set of hard-edged drafting shapes (squares, triangles,
// triangles standing on squares), some hatched and some drawn in outline. Ink only.

/** A 12px grid with a stronger line every 96px. */
const GRID: CSSProperties = {
  backgroundColor: "#e6e4dc",
  backgroundImage: [
    "linear-gradient(rgba(9,9,9,0.055) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.055) 1px, transparent 1px)",
    "linear-gradient(rgba(9,9,9,0.022) 1px, transparent 1px)",
    "linear-gradient(90deg, rgba(9,9,9,0.022) 1px, transparent 1px)",
  ].join(","),
  backgroundSize: "96px 96px, 96px 96px, 12px 12px, 12px 12px",
  backgroundPosition: "center top",
};

/** Diagonal line shading. Put it behind a block of text with `style={SHADE}`. */
export const SHADE: CSSProperties = {
  backgroundImage: "repeating-linear-gradient(135deg, rgba(9,9,9,0.11) 0 1px, transparent 1px 5px)",
};

type Kind = "square" | "tri" | "house" | "mark";
/** Placed down the page: top in percent of its height, left in percent of its width, size in px. */
const SHAPES: readonly { kind: Kind; top: string; left: string; size: number; flip?: boolean }[] = [
  { kind: "house", top: "2%", left: "80%", size: 240 },
  { kind: "mark", top: "9%", left: "6%", size: 12 },
  { kind: "tri", top: "20%", left: "-4%", size: 260, flip: true },
  { kind: "square", top: "34%", left: "88%", size: 168 },
  { kind: "mark", top: "46%", left: "93%", size: 12 },
  { kind: "house", top: "58%", left: "2%", size: 200, flip: true },
  { kind: "tri", top: "72%", left: "84%", size: 220 },
  { kind: "square", top: "86%", left: "12%", size: 120 },
];

const INK = "rgba(9,9,9,0.34)";

function Shape({ kind, size, flip }: { kind: Kind; size: number; flip?: boolean }) {
  if (kind === "mark") return <span className="block bg-[#090909]" style={{ width: size, height: size }} />;
  const h = kind === "house" ? size * 1.5 : size;
  const id = `hatch-${kind}-${size}`;
  return (
    <svg width={size} height={h} viewBox={`0 0 100 ${kind === "house" ? 150 : 100}`} style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <defs>
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(9,9,9,0.16)" strokeWidth="1.2" />
        </pattern>
      </defs>
      <g fill="none" stroke={INK} strokeWidth="0.6" vectorEffect="non-scaling-stroke">
        {kind === "square" && (
          <>
            <rect x="0.5" y="0.5" width="99" height="99" fill={`url(#${id})`} />
            <rect x="24" y="24" width="52" height="52" fill="#e6e4dc" />
          </>
        )}
        {kind === "tri" && (
          <>
            <path d="M0.5 99.5 L99.5 99.5 L0.5 0.5 Z" fill={`url(#${id})`} />
            <line x1="0.5" y1="99.5" x2="99.5" y2="0.5" />
          </>
        )}
        {kind === "house" && (
          <>
            <path d="M0.5 50 L99.5 50 L50 0.5 Z" fill={`url(#${id})`} />
            <rect x="0.5" y="50" width="99" height="99.5" />
          </>
        )}
      </g>
    </svg>
  );
}

/**
 * Wrap the sections below the hero in this. Sections inside should leave their own background
 * transparent so the ground shows; cards and product panels keep their own fills.
 */
export function PaperGround({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative isolate overflow-x-clip text-[#090909] ${className}`} style={GRID}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
        {SHAPES.map((s, i) => (
          <span key={i} className="absolute" style={{ top: s.top, left: s.left }}>
            <Shape kind={s.kind} size={s.size} flip={s.flip} />
          </span>
        ))}
        <span className="absolute inset-y-0 left-1/2 w-full max-w-[calc(1280px+2px)] -translate-x-1/2 border-x border-[#090909]/[0.1]" />
        <span className="absolute inset-x-0 top-0 h-px bg-[#090909]/25" />
      </div>
      {children}
    </div>
  );
}
