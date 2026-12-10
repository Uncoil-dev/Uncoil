import { spritePaths } from "@/components/marketing/home/kit";
import type { ToolIcon } from "./tool-icons";

/** A tool's 12x12 pixel icon: text colour for the body, yellow for the detail. */
export function ToolGlyph({ icon, className = "" }: { icon: ToolIcon; className?: string }) {
  const { cream, yellow } = spritePaths(icon);
  return (
    <svg viewBox="0 0 12 12" shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}
