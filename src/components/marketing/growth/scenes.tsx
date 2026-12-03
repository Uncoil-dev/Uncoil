import type { CSSProperties, ReactNode } from "react";

// Labelled pixel scenes for the startups, refer, switch and health-report page tops. They sit on the
// black header and fill the space they are given; the still pose is complete without motion.

const COLORS: Record<string, string> = { C: "#eceae3", Y: "#f4d44d" };

function Sprite({ rows, className = "" }: { rows: readonly string[]; className?: string }) {
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${rows.length}`} shapeRendering="crispEdges" className={className}>
      {rows.flatMap((row, y) => [...row].map((ch, x) => (COLORS[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={COLORS[ch]} /> : null)))}
    </svg>
  );
}

function Label({ children, yellow, className = "" }: { children: ReactNode; yellow?: boolean; className?: string }) {
  return <span className={`block whitespace-nowrap font-mono text-[11px] uppercase leading-tight tracking-[0.12em] sm:text-xs ${yellow ? "text-[#f4d44d]" : "text-[#eceae3]/65"} ${className}`}>{children}</span>;
}

const MOTION = `@media (prefers-reduced-motion: no-preference){
.gr-grow{transform-origin:bottom;animation:gr-grow 6s ease-out infinite}
.gr-bar{transform-origin:bottom;animation:gr-grow 6s ease-out infinite;animation-delay:var(--d)}
.gr-send{animation:gr-send 4s ease-in-out infinite}
.gr-cart{animation:gr-cart 6s ease-in-out infinite}
}
@keyframes gr-grow{0%{transform:scaleY(.3)}60%,100%{transform:scaleY(1)}}
@keyframes gr-send{0%{left:24%}100%{left:58%}}
@keyframes gr-cart{0%,10%{left:30%}90%,100%{left:50%}}`;

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="relative h-full min-h-[220px] w-full overflow-hidden">
      <style>{MOTION}</style>
      {children}
    </div>
  );
}

const SEEDLING = ["..CC.CC..", ".CCCCCCC.", "..CCCCC..", "....C....", "....C....", "....C....", "..CCCCC.."];
const PERSON = ["..CCCC..", ".CCCCCC.", ".CCCCCC.", "..CCCC..", "CCCCCCCC", "CCCCCCCC", "CCCCCCCC", "CC.CC.CC"];
const PARCEL = ["CCCCCCC", "CCCYCCC", "CYYYYYC", "CCCYCCC", "CCCCCCC"];
const CART = ["CCCCCCCCC", "C.......C", ".CCCCCCC.", "..C...C..", "..CC.CC.."];

/** Startups: a seedling next to three price bars that rise from free to Pro; the Pro bar is the yellow one. */
export function SeedlingScene() {
  const bars = [["h-[34%]", "Team"], ["h-[58%]", "Pro when it's real"]] as const;
  return (
    <Stage label="A seedling growing into a row of price bars, labelled Free to start, Team and Pro when it is real">
      <div className="absolute inset-x-[6%] bottom-[16%] top-[8%]">
        <div className="gr-grow absolute bottom-0 left-0 h-[44%] w-[22%]"><Sprite rows={SEEDLING} className="h-full w-full" /></div>
        {bars.map(([h, name], i) => (
          <div key={name} style={{ left: `${40 + i * 25}%`, "--d": `${i * 0.4}s` } as CSSProperties} className={`gr-bar absolute bottom-0 w-[20%] ${h} ${i === 1 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} />
        ))}
      </div>
      <div className="absolute inset-x-[6%] bottom-[16%] h-1 bg-[#eceae3]/40" aria-hidden="true" />
      <div className="absolute inset-x-[6%] bottom-[5%] h-5">
        <span className="absolute left-[11%] -translate-x-1/2"><Label>Free to start</Label></span>
        {bars.map(([, name], i) => <span key={name} className="absolute -translate-x-1/2" style={{ left: `${50 + i * 25}%` }}><Label yellow={i === 1} className="text-center max-sm:w-24 max-sm:whitespace-normal">{name}</Label></span>)}
      </div>
    </Stage>
  );
}

/** Refer: two people joined by a line; a parcel travels from the sender to the friend. */
export function ReferScene() {
  return (
    <Stage label="Two people linked by a line, You and A friend, with a parcel travelling between them on your link">
      <div className="absolute left-[8%] top-[18%] flex h-[44%] flex-col items-center gap-2"><Sprite rows={PERSON} className="h-[calc(100%-20px)] w-auto" /><Label>You</Label></div>
      <div className="absolute right-[8%] top-[18%] flex h-[44%] flex-col items-center gap-2"><Sprite rows={PERSON} className="h-[calc(100%-20px)] w-auto" /><Label>A friend</Label></div>
      <div className="absolute inset-x-[24%] top-[34%] h-1 bg-[#eceae3]/50" aria-hidden="true" />
      <Sprite rows={PARCEL} className="gr-send absolute left-[48%] top-[27%] h-9 w-auto sm:h-12" />
      <span className="absolute inset-x-0 top-[68%] text-center"><Label yellow>Your link, your name</Label></span>
      <span className="absolute inset-x-0 top-[80%] text-center"><Label>We see who sent them</Label></span>
    </Stage>
  );
}

/** Switch: a cart carries trace bars from the old tool's box into Uncoil's box. */
export function CartScene() {
  const box = (name: string, bars: number[], yellow?: boolean) => (
    <div className="absolute top-[14%] flex h-[52%] w-[26%] flex-col" style={yellow ? { right: "7%" } : { left: "7%" }}>
      <Label yellow={yellow} className="mb-2">{name}</Label>
      <div className={`flex flex-1 items-end gap-[8%] border-[3px] px-[12%] pb-[10%] ${yellow ? "border-[#f4d44d]" : "border-[#eceae3]/60"}`}>
        {bars.map((h, i) => <span key={i} className={`block w-full ${yellow ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ height: `${h}%` }} />)}
      </div>
    </div>
  );
  return (
    <Stage label="A cart moving trace bars from a box labelled Old tool into a box labelled Uncoil">
      {box("Old tool", [30, 55])}
      {box("Uncoil", [70, 45, 60], true)}
      <div className="absolute inset-x-[7%] bottom-[28%] h-1 bg-[#eceae3]/40" aria-hidden="true" />
      <div className="gr-cart absolute bottom-[28%] left-[40%] flex w-[16%] flex-col items-center">
        <span className="mb-0.5 flex items-end gap-1"><span className="block h-4 w-2 bg-[#f4d44d] sm:h-6" /><span className="block h-6 w-2 bg-[#eceae3] sm:h-9" /><span className="block h-3 w-2 bg-[#eceae3] sm:h-5" /></span>
        <Sprite rows={CART} className="w-full" />
      </div>
      <span className="absolute inset-x-0 bottom-[10%] text-center"><Label>Run both, then turn the old one off</Label></span>
    </Stage>
  );
}

/** Health report: a sample report card with graded lines; the failures grade is the yellow one. */
export function ReportCardScene() {
  const rows = [["Cost", "A", 86], ["Failures", "C", 48], ["Latency", "B", 68]] as const;
  return (
    <Stage label="A sample report card with three graded lines: Cost, Failures and Latency">
      <div className="absolute inset-x-[10%] bottom-[8%] top-[10%] flex flex-col gap-[7%] border-[3px] border-[#eceae3] bg-[#eceae3]/10 p-[5%] sm:border-4">
        <Label>Agent health report &middot; sample</Label>
        {rows.map(([name, grade, w]) => {
          const hot = grade === "C";
          return (
            <div key={name} className="flex flex-1 items-center gap-3">
              <span className="w-[26%]"><Label yellow={hot}>{name}</Label></span>
              <span className="relative block h-2 flex-1 bg-[#eceae3]/20 sm:h-3"><span className={`absolute inset-y-0 left-0 block ${hot ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} style={{ width: `${w}%` }} /></span>
              <span className={`flex size-8 items-center justify-center font-pixel text-xl sm:size-11 sm:text-3xl ${hot ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-[#eceae3] text-[#eceae3]"}`}>{grade}</span>
            </div>
          );
        })}
      </div>
    </Stage>
  );
}
