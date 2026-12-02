import { ROBOT_TOP } from "@/components/marketing/home/pixels";
import { LABEL } from "@/components/marketing/home/ui";

const FILL = { C: "#eceae3", K: "#090909", Y: "#f4d44d" } as const;

/** Who wrote the article, beside the site's pixel robot. */
export function AuthorBio({ author }: { author: string }) {
  if (!author) return null;

  return (
    <div className="grid border-2 border-[#090909] sm:grid-cols-[120px_1fr]">
      <div className="flex min-h-24 items-center justify-center bg-[#090909]">
        <svg viewBox={`0 0 10 ${ROBOT_TOP.length}`} width={50} height={ROBOT_TOP.length * 5} shapeRendering="crispEdges" aria-hidden="true">
          {ROBOT_TOP.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={FILL[c as keyof typeof FILL]} />)))}
        </svg>
      </div>
      <div className="flex flex-col justify-center px-5 py-5 sm:px-7">
        <span className={`text-[#090909]/60 ${LABEL}`}>Written by</span>
        <span className="mt-2 font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{author}</span>
        <p className="mt-2 max-w-lg text-[15px] leading-6 text-[#090909]/70">Practical field notes from the team building Uncoil and operating AI agents in production.</p>
      </div>
    </div>
  );
}
