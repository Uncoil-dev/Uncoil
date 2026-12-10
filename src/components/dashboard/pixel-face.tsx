import { cn } from "@/lib/utils";

/** 0 = empty, 1 = cream, 2 = yellow. */
export type PixelCell = 0 | 1 | 2;

function hashBytes(text: string, count: number): number[] {
  // FNV-1a, stepped once per byte so short names still spread across the grid.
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

/** A mirrored grid of squares made from a name: the same name always gives the same face. */
export function pixelFace(name: string, size = 8): PixelCell[][] {
  const half = Math.ceil(size / 2);
  const bytes = hashBytes(name.trim().toLowerCase() || "uncoil", size * half);
  return Array.from({ length: size }, (_, y) => {
    const left = Array.from({ length: half }, (_, x): PixelCell => {
      const b = bytes[y * half + x];
      return b < 100 ? 0 : b > 230 ? 2 : 1;
    });
    return [...left, ...left.slice(0, size - half).reverse()];
  });
}

const FILL = ["transparent", "#eceae3", "#f4d44d"] as const;

export function PixelFace({ name, cell = 10, className }: { name: string; cell?: number; className?: string }) {
  const grid = pixelFace(name);
  return (
    <span
      role="img"
      aria-label="Your pixel face, made from your name"
      className={cn("grid w-max shrink-0 bg-[#090909]", className)}
      style={{ gridTemplateColumns: `repeat(${grid.length}, ${cell}px)`, padding: cell }}
    >
      {grid.flat().map((value, i) => (
        <span key={i} style={{ width: cell, height: cell, background: FILL[value] }} />
      ))}
    </span>
  );
}
