import type { ReactNode } from "react";

/**
 * Lays every variant of a changing piece in one grid cell and shows only `on`. The box is always
 * as big as the largest variant, so text that swaps or types itself out never changes the
 * section's height and never moves the page under a visitor who is scrolling past it.
 */
export function HoldRoom({
  items,
  on,
  as: Tag = "div",
  className = "",
}: {
  items: readonly ReactNode[];
  on: number;
  /** `span` inside phrasing content such as a `pre`. */
  as?: "div" | "span";
  className?: string;
}) {
  return (
    <Tag className={`grid ${className}`}>
      {items.map((item, i) => (
        <Tag key={i} aria-hidden={i === on ? undefined : true} className={`[grid-area:1/1] ${i === on ? "" : "invisible"}`}>
          {item}
        </Tag>
      ))}
    </Tag>
  );
}
