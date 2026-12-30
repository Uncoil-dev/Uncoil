import type { CSSProperties, ReactNode } from "react";
import { LEGS, ROBOT_TOP } from "@/components/marketing/home/pixels";

// Labelled pixel scenes for the company page headers. They sit directly on the black header and
// fill the space they are given; sprites are drawn from character rows and scale with the stage.

const COLORS: Record<string, string> = { C: "#eceae3", K: "#090909", Y: "#f4d44d" };

function Sprite({ rows, map = {}, className = "" }: { rows: readonly string[]; map?: Record<string, string>; className?: string }) {
  const colors = { ...COLORS, ...map };
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${rows.length}`} shapeRendering="crispEdges" className={className}>
      {rows.flatMap((row, y) => [...row].map((ch, x) => (colors[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={colors[ch]} /> : null)))}
    </svg>
  );
}

function Label({ children, yellow, className = "" }: { children: ReactNode; yellow?: boolean; className?: string }) {
  return <span className={`block font-mono text-[11px] uppercase leading-tight tracking-[0.12em] sm:text-xs ${yellow ? "text-[#f4d44d]" : "text-[#eceae3]/65"} ${className}`}>{children}</span>;
}

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="relative h-full min-h-[220px] w-full overflow-hidden">
      <style>{MOTION}</style>
      {children}
    </div>
  );
}

// Animation only runs when motion is allowed; the static pose is a complete scene on its own.
const MOTION = `@media (prefers-reduced-motion: no-preference){
.sc-walk{animation:sc-walk 9s ease-in-out infinite}
.sc-mail{animation:sc-mail 5s ease-in infinite}
.sc-lit{animation:sc-lit 8s steps(1,end) infinite;animation-delay:var(--d)}
}
@keyframes sc-walk{0%,8%{left:17%}38%,46%{left:50%}76%,100%{left:83%}}
@keyframes sc-mail{0%{transform:translate(160%,-420%);opacity:0}10%{opacity:1}75%,100%{transform:translate(0,0);opacity:1}}
@keyframes sc-lit{0%{background:#f4d44d}25%,100%{background:#eceae3}}`;

const STONE = ["..CCCCCC..", ".CCCCCCCC.", "CCCCCCCCCC", "CCCCCCCCCC"];

/** A 26x20 workstation: the homepage robot behind a desk, beside a monitor showing trace bars. */
function workstation() {
  const g = Array.from({ length: 20 }, () => Array<string>(26).fill("."));
  const put = (rows: readonly string[], x0: number, y0: number, map: Record<string, string> = {}) =>
    rows.forEach((r, j) => [...r].forEach((ch, i) => ch !== "." && (g[y0 + j][x0 + i] = map[ch] ?? ch)));
  put([...ROBOT_TOP, ...LEGS[0]], 1, 0, { Y: "C" });
  const bars = [2, 4, 3, 6, 5];
  const mon = ["CCCCCCCCCCC", ...Array.from({ length: 7 }, () => "CKKKKKKKKKC"), "CCCCCCCCCCC"];
  put(mon, 14, 3);
  bars.forEach((h, i) => { for (let y = 0; y < h; y++) g[10 - y][16 + i * 2] = "C"; });
  g[11][19] = "C";
  put(["CCCCCCCCCCCCCCCCCCCCCCCCCC", "CCCCCCCCCCCCCCCCCCCCCCCCCC", ...Array(5).fill("C......................C")], 0, 12);
  return g.map((r) => r.join(""));
}
const DESK_ROWS = workstation();

/** About: the robot at its desk, with the trace on the monitor, and Uncoil walking three public milestones. */
export function AboutScene() {
  const stones = [["Source", "on GitHub", 17], ["TypeScript SDK", "on npm", 50], ["Python SDK", "on PyPI", 83]] as const;
  return (
    <Stage label="A robot at a desk with a trace on its monitor, and three milestones on a path: source on GitHub, the TypeScript SDK on npm and the Python SDK on PyPI">
      <div className="absolute left-[6%] top-[3%] flex h-[38%] sm:top-[7%] sm:h-[46%] flex-col items-start gap-2">
        <Sprite rows={DESK_ROWS} className="h-[calc(100%-18px)] w-auto" />
        <Label>Builder&apos;s desk · live trace</Label>
      </div>
      <div className="absolute inset-x-0 bottom-[3%] h-[110px] sm:h-48 lg:h-56">
        <div className="absolute inset-x-0 bottom-[32px] h-1 sm:bottom-[36px] bg-[#eceae3]/30" aria-hidden="true" />
        {stones.map(([a, b, x]) => (
          <div key={a} className="absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-center" style={{ left: `${x}%` }}>
            <Sprite rows={STONE} className="absolute bottom-[calc(100%+4px)] left-1/2 h-8 w-auto -translate-x-1/2 sm:h-14 lg:h-16" />
            <Label>{a}<br />{b}</Label>
          </div>
        ))}
        <div className="sc-walk absolute bottom-[70px] left-[17%] flex -translate-x-1/2 flex-col items-center gap-1 sm:bottom-[100px] lg:bottom-[108px]">
          <Label yellow>Uncoil</Label>
          <span className="block size-4 bg-[#f4d44d] sm:size-5" aria-hidden="true" />
        </div>
      </div>
    </Stage>
  );
}

/** How we work: four signposts on a ground line; the lit yellow sign moves on in turn. */
export function SignpostScene() {
  const posts = [["Price", "Public prices"], ["Support", "Email us"], ["Your data", "EU region"], ["Leaving", "Export, delete"]];
  const tall = ["h-[62%]", "h-[46%]", "h-[56%]", "h-[40%]"];
  return (
    <Stage label="Four signposts: Price, Support, Your data and Leaving">
      <div className="absolute inset-x-0 bottom-[22%] top-[8%]">
        {posts.map(([name], i) => (
          <div key={name} className={`absolute bottom-0 flex -translate-x-1/2 flex-col items-center ${tall[i]}`} style={{ left: `${14 + i * 24}%`, width: "21%" }}>
            <span
              style={{ "--d": `${i * 2 - 8}s` } as CSSProperties}
              className={`sc-lit block w-full border-2 border-[#090909] py-2.5 text-center font-mono text-[11px] uppercase tracking-[0.06em] text-[#090909] sm:py-3.5 sm:text-sm ${i === 0 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`}
            >
              {name}
            </span>
            <span className="block w-2 flex-1 bg-[#eceae3] sm:w-3" aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-[22%] h-1.5 bg-[#eceae3]" aria-hidden="true" />
      {posts.map(([, note], i) => (
        <span key={note} className="absolute bottom-[6%] w-[21%] -translate-x-1/2 text-center" style={{ left: `${14 + i * 24}%` }}><Label>{note}</Label></span>
      ))}
    </Stage>
  );
}

/** Contact: a mailbox with the three inboxes the page offers; a letter travels into the one failure slot. */
export function MailboxScene() {
  const slots = [["01", "One failure", true], ["02", "Enterprise", false], ["03", "Security", false]] as const;
  return (
    <Stage label="A mailbox with three slots: one failure, enterprise and security">
      <div className="absolute bottom-[8%] left-[7%] top-[12%] flex w-[46%] flex-col">
        <Label className="mb-2 block">Mailbox</Label>
        <div className="flex flex-col gap-[7%] border-[3px] border-[#eceae3] bg-[#eceae3]/10 px-4 py-[9%] sm:border-4">
          {slots.map(([n, name, yellow]) => (
            <div key={n} className="relative h-5 border-2 border-[#eceae3] bg-[#090909] sm:h-8">
              {yellow && <span className="sc-mail absolute left-[32%] top-[18%] block h-[64%] w-[36%] bg-[#f4d44d]" aria-hidden="true" />}
              <span className="absolute left-[calc(100%+36px)] top-1/2 flex -translate-y-1/2 items-center gap-2 whitespace-nowrap">
                <span className="absolute -left-[30px] block h-px w-6 bg-[#eceae3]/50" aria-hidden="true" />
                <Label yellow={yellow}>{n} {name}</Label>
              </span>
            </div>
          ))}
        </div>
        <span className="mx-auto block w-3 flex-1 bg-[#eceae3] sm:w-4" aria-hidden="true" />
      </div>
      <div className="absolute inset-x-0 bottom-[calc(8%-6px)] h-1.5 bg-[#eceae3]/60" aria-hidden="true" />
    </Stage>
  );
}
