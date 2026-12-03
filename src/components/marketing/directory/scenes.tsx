import type { CSSProperties, ReactNode } from "react";

// Labelled pixel scenes for the compare, answers, best-tools and free-tools page tops. They sit on the
// black header and fill the space they are given; every still pose is complete without motion.

const COLORS: Record<string, string> = { C: "#eceae3", Y: "#f4d44d" };

function Sprite({ rows, className = "", style }: { rows: readonly string[]; className?: string; style?: CSSProperties }) {
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${rows.length}`} shapeRendering="crispEdges" className={className} style={style}>
      {rows.flatMap((row, y) => [...row].map((ch, x) => (COLORS[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={COLORS[ch]} /> : null)))}
    </svg>
  );
}

function Label({ children, yellow, className = "" }: { children: ReactNode; yellow?: boolean; className?: string }) {
  return <span className={`block whitespace-nowrap font-mono text-[11px] uppercase leading-tight tracking-[0.12em] sm:text-xs ${yellow ? "text-[#f4d44d]" : "text-[#eceae3]/65"} ${className}`}>{children}</span>;
}

const MOTION = `@media (prefers-reduced-motion: no-preference){
.dr-run{animation:dr-run 5s ease-in-out infinite}
.dr-run-b{animation:dr-run-b 5s ease-in-out infinite}
.dr-drop{animation:dr-drop 5s ease-in infinite;animation-delay:var(--d)}
.dr-hop{animation:dr-hop 3s ease-in-out infinite;animation-delay:var(--d)}
}
@keyframes dr-run{0%,10%{left:4%}70%,100%{left:var(--to)}}
@keyframes dr-run-b{0%,10%{left:4%}85%,100%{left:80%}}
@keyframes dr-drop{0%{transform:translateY(-130%);opacity:0}25%{opacity:1}45%,100%{transform:none;opacity:1}}
@keyframes dr-hop{0%,60%,100%{transform:none}30%{transform:translateY(-14%)}}`;

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="relative h-full min-h-[220px] w-full overflow-hidden">
      <style>{MOTION}</style>
      {children}
    </div>
  );
}

const RUN = ["CCCCCC", "CC..CC", "CCCCCC", "CC..CC"];
const RUN_Y = RUN.map((r) => r.replaceAll("C", "Y"));
const QUESTION = ["CCCCCCC", "CC...CC", "CCCC.CC", "CCC.CCC", "CCCCCCC", "CCC.CCC", "CCCCCCC"];
const BOX = ["CCCCCCCC", "CCCCCCCC", "CC....CC", "CCCCCCCC", "CCCCCCCC"];
const LOG = ["CCCCCCCC.", "C......C.", "C.CCCC.C.", "C......C.", "C.CCC..C.", "C......C.", "C.CCCC.C.", "C......C.", "CCCCCCCC."];
const TOKENS = ["YY.YY.YY", "YY.YY.YY", "........", "YY.YY.YY", "YY.YY.YY", "........", "YY.YY...", "YY.YY..."];
const L = ["..CC", "..C.", ".C..", "CC..", ".C..", "..C.", "..CC"];
const BRACES = L.map((r) => `${r}..${[...r].reverse().join("")}`);
const q = (s: string) => s.replaceAll("C", "Y");

/** Compare: two parallel tracks with a run on each; the Uncoil run stops at the yellow marker. */
export function TracksScene() {
  const track = (top: string, name: string, yellow?: boolean) => (
    <>
      <span className="absolute left-[4%]" style={{ top }}><Label yellow={yellow}>{name}</Label></span>
      <div className={`absolute inset-x-[4%] h-1 ${yellow ? "bg-[#f4d44d]/60" : "bg-[#eceae3]/40"}`} style={{ top: `calc(${top} + 52px)` }} aria-hidden="true" />
    </>
  );
  return (
    <Stage label="Two parallel tracks with a run on each: Other tool, and Uncoil, whose run stops at a yellow marker labelled Evaluation built in">
      {track("12%", "Other tool")}
      <Sprite rows={RUN} className="dr-run-b absolute left-[80%] h-9 w-auto sm:h-11" style={{ top: "calc(12% + 20px)" }} />
      {track("50%", "Uncoil", true)}
      <Sprite rows={RUN_Y} className="dr-run absolute h-9 w-auto sm:h-11" style={{ top: "calc(50% + 20px)", left: "56%", "--to": "56%" } as CSSProperties} />
      <div className="absolute w-1 bg-[#f4d44d]" style={{ left: "72%", top: "calc(50% + 14px)", height: 52 }} aria-hidden="true" />
      <span className="absolute -translate-x-1/2" style={{ left: "72%", top: "calc(50% + 72px)" }}><Label yellow>Evaluation built in</Label></span>
    </Stage>
  );
}

/** Answers: question cards drop into three labelled slots; the cost slot is the yellow one. */
export function SlotsScene() {
  const slots = ["OpenTelemetry", "Cost", "Tool calls"];
  return (
    <Stage label="Question cards dropping into three labelled slots: OpenTelemetry, Cost and Tool calls">
      <div className="absolute inset-x-[6%] bottom-[18%] top-[10%] flex items-end gap-[5%]">
        {slots.map((s, i) => (
          <div key={s} className="flex h-full flex-1 flex-col justify-end">
            <div style={{ "--d": `${i * 0.5}s` } as CSSProperties} className="dr-drop mb-2 flex justify-center"><Sprite rows={i === 1 ? QUESTION.map(q) : QUESTION} className="h-14 w-auto sm:h-20" /></div>
            <div className={`h-3 ${i === 1 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="absolute inset-x-[6%] bottom-[5%] flex gap-[5%]">
        {slots.map((s, i) => <span key={s} className="flex-1 text-center"><Label yellow={i === 1} className="text-center max-sm:whitespace-normal">{s}</Label></span>)}
      </div>
    </Stage>
  );
}

/** Best tools: a shelf of tool boxes, one per decision area; the whole-runs box is yellow. */
export function ShelfScene() {
  const items = ["How traces get in", "Whole runs", "Cost", "Where data lives"];
  return (
    <Stage label="A shelf of tool boxes labelled How traces get in, Whole runs, Cost and Where data lives">
      <div className="absolute inset-x-[5%] bottom-[42%] flex items-end gap-[4%]">
        {items.map((s, i) => (
          <div key={s} style={{ "--d": `${i * 0.4}s` } as CSSProperties} className="dr-hop flex-1">
            <Sprite rows={i === 1 ? BOX.map(q) : BOX} className="h-auto w-full" />
          </div>
        ))}
      </div>
      <div className="absolute inset-x-[3%] bottom-[39%] h-1.5 bg-[#eceae3]" aria-hidden="true" />
      <div className="absolute inset-x-[5%] bottom-[16%] flex gap-[4%]">
        {items.map((s, i) => <span key={s} className="flex-1 text-center"><Label yellow={i === 1} className="text-center max-sm:whitespace-normal">{s}</Label></span>)}
      </div>
    </Stage>
  );
}

/** Free tools: a workbench with three real tools on it; the token counter is the yellow one. */
export function WorkbenchScene() {
  const tools = [[LOG, "Agent log checker"], [TOKENS, "Token counter"], [BRACES, "JSON fixer"]] as const;
  return (
    <Stage label="A workbench with three free tools on it: Agent log checker, Token counter and JSON fixer">
      <div className="absolute inset-x-[6%] bottom-[34%] flex items-end gap-[6%]">
        {tools.map(([rows, name], i) => (
          <div key={name} style={{ "--d": `${i * 0.7}s` } as CSSProperties} className="dr-hop flex flex-1 justify-center"><Sprite rows={rows} className="h-16 w-auto sm:h-24" /></div>
        ))}
      </div>
      <div className="absolute inset-x-[3%] bottom-[31%] h-3 bg-[#eceae3]" aria-hidden="true" />
      <div className="absolute inset-x-[6%] bottom-[8%] flex gap-[6%]">
        {tools.map(([, name], i) => <span key={name} className="flex-1 text-center"><Label yellow={i === 1} className="text-center max-sm:whitespace-normal">{name}</Label></span>)}
      </div>
    </Stage>
  );
}
