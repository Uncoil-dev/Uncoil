import { cn } from "@/lib/utils";

/** 0 = empty, 1 = cream, 2 = yellow. */
export type PixelCell = 0 | 1 | 2;

function hashBytes(text: string, count: number): number[] {
  // FNV-1a, stepped once per byte so short texts still spread across the grid.
  let hash = 0x811c9dc5;
  const bytes: number[] = [];
  for (let i = 0; i < count; i++) {
    for (const char of `${text}:${i}`) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    bytes.push(hash & 0xff);
  }
  return bytes;
}

/** A mirrored grid of squares made from a text such as an account id: the same text always gives the same face. */
export function pixelFace(seed: string, size = 8): PixelCell[][] {
  const half = Math.ceil(size / 2);
  const bytes = hashBytes(seed.trim().toLowerCase() || "uncoil", size * half);
  return Array.from({ length: size }, (_, y) => {
    const left = Array.from({ length: half }, (_, x): PixelCell => {
      const b = bytes[y * half + x];
      return b < 100 ? 0 : b > 230 ? 2 : 1;
    });
    return [...left, ...left.slice(0, size - half).reverse()];
  });
}

const FILL = ["none", "#eceae3", "#f4d44d"] as const;

/** The face for `seed`, drawn on whole pixels so it stays sharp at every size. Decorative unless it gets a label. */
export function PixelFace({ seed, size = 100, label, className }: { seed: string; size?: number; label?: string; className?: string }) {
  const grid = pixelFace(seed);
  const cell = Math.max(1, Math.floor(size / (grid.length + 1)));
  const edge = Math.floor((size - cell * grid.length) / 2);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("block shrink-0 bg-[#090909]", className)}
      style={{ width: size, height: size }}
    >
      {grid.flatMap((row, y) => row.map((value, x) => (value ? <rect key={`${x}-${y}`} x={edge + x * cell} y={edge + y * cell} width={cell} height={cell} fill={FILL[value]} /> : null)))}
    </svg>
  );
}
