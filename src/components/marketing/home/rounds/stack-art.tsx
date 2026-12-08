// 12 by 12 pixel icons for the works-with drafts, in the homepage's two-colour sprite style:
// "#" is the main colour (ink on paper, cream on the night panel) and "y" is yellow.

const pad = (rows: string[]) => [...rows, ...Array(12 - rows.length).fill("")].map((r) => r.padEnd(12, "."));

export const ART = {
  /** A model call: a four-point spark, like the model steps in the trace. */
  model: pad(["......#.....", "......#.....", ".....###....", "..y..###....", ".y#y#######.", "..y.#####...", ".....###....", ".....###....", "......#.....", "......#....."]),
  /** A messages call: a speech bubble with two lines of text. */
  messages: pad(["", ".##########.", "#..........#", "#.yyyyyy...#", "#..........#", "#.yyyy.....#", "#..........#", ".###.######.", "...#.#......", "...##......."]),
  /** A graph of nodes: two parents joined into one child. */
  graph: pad(["", ".###....###.", ".#y#....#y#.", ".###....###.", "..#......#..", "...#....#...", "....#..#....", ".....##.....", "....####....", "....#yy#....", "....####...."]),
  /** A triangle, for the Vercel AI SDK. */
  triangle: pad(["", ".....##.....", ".....##.....", "....####....", "....####....", "...######...", "...######...", "..########..", "..########..", ".yyyyyyyyyy.", ".yyyyyyyyyy."]),
  /** Spans: bars stepping down and to the right, like a waterfall. */
  spans: pad(["", "#######.....", "#######.....", "", "..######....", "..######....", "", "....yyyyyy..", "....yyyyyy..", "", ".......#####", ".......#####"]),
  /** Source code: two angle brackets and a slash. */
  code: pad(["", ".......y....", "..#....y.#..", ".#....y...#.", "#.....y....#", "#....y.....#", ".#...y....#.", "..#..y...#..", "....y.......", "....y......."]),
  /** A gateway: one line in, routed out to three. */
  route: pad(["", "........####", ".......#....", "......#.....", "yyyyyy######", "......#.....", ".......#....", "........####"]),
  /** A terminal window with a prompt. */
  terminal: pad(["", "############", "#..........#", "#.#........#", "#..#.......#", "#.#..yyyy..#", "#..........#", "############"]),
  /** An alert bell. */
  bell: pad(["", ".....##.....", "....####....", "...######...", "...######...", "...######...", "..########..", ".##########.", "", ".....yy....."]),
  /** A tool: an open-end wrench. */
  wrench: pad(["", "........##..", ".......#..#.", ".......#.yy.", "......###...", ".....###....", "....###.....", "...###......", "..###.......", ".y##........", ".yy........."]),
  /** An agent run: a small robot head. */
  agent: pad(["", ".....yy.....", ".....##.....", ".##########.", ".#........#.", ".#.yy..yy.#.", ".#........#.", ".#..####..#.", ".##########.", "..#......#.."]),
  /** An error: a warning triangle. */
  error: pad([".....##.....", ".....##.....", "....#..#....", "....#yy#....", "...#.yy.#...", "...#.yy.#...", "..#..yy..#..", "..#......#..", ".#...yy...#.", ".#...yy...#.", "############"]),
} as const;

export type ArtName = keyof typeof ART;

/** One icon. `tone` is the colour of the ground it sits on. */
export function Sprite({ name, tone = "paper", className = "size-6" }: { name: ArtName; tone?: "paper" | "night"; className?: string }) {
  const main = tone === "night" ? "#eceae3" : "#090909";
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className={`shrink-0 ${className}`} shapeRendering="crispEdges">
      {ART[name].flatMap((row, y) =>
        [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : main} />)),
      )}
    </svg>
  );
}

/** The heading every draft shares, and the one line under it. */
export const HEAD = "Works with your stack.";
export const LINE = "One init call in Python or TypeScript traces your OpenAI and Anthropic calls, and anything that speaks OpenTelemetry can send spans straight in.";
