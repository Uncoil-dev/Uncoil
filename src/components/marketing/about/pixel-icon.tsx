import type { Pixels } from "./about-data";

/** A 12x12 pixel icon. `#` cells take the text colour, `y` cells are yellow. Decorative: its name is printed beside it. */
export function PixelIcon({ icon, className = "size-7" }: { icon: Pixels; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className={`shrink-0 ${className}`} shapeRendering="crispEdges">
      {icon.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "currentColor"} />,
        ),
      )}
    </svg>
  );
}
