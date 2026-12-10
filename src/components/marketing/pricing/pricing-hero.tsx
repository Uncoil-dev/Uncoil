import { spritePaths } from "@/components/marketing/home/kit";

/** Each plan's pixel icon: ink or cream from the text colour, with one yellow part. */
const ICONS: Record<string, readonly string[]> = {
  free: ["............", "............", "............", "............", "....yyyy....", "...yyyyyy...", "...yyyyyy...", "....yyyy....", "............", ".##########.", "############", "............"],
  pro: ["..#.........", "..#yyyyyy...", "..#yyyyyyy..", "..#yyyyyy...", "..#yyyyy....", "..#.........", "..#.........", "..#.........", "..#.........", "..#.........", ".#####......", "............"],
  enterprise: ["............", ".....yy.....", "....####....", "...######...", "..########..", "..#..##..#..", "..#..##..#..", "..########..", "..#..##..#..", "..#..##..#..", "############", "............"],
  team: ["............", "....yyyy....", "....yyyy....", "............", "..########..", "..########..", "............", "############", "############", "............", "............", "............"],
};

export function Icon({ id, size = 44, yellow = "#f4d44d" }: { id: string; size?: number; yellow?: string }) {
  const { cream, yellow: y } = spritePaths(ICONS[id]);
  return (
    <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering="crispEdges" className="shrink-0" aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={y} fill={yellow} />
    </svg>
  );
}
