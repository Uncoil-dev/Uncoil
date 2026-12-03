import type { ReactNode } from "react";
import { LEGS, ROBOT_TOP } from "@/components/marketing/home/pixels";

// Small labelled pixel scenes for the company page headers. Each sprite is drawn from rows of
// characters on a crisp grid; every part of a scene carries a mono text label.

const COLORS: Record<string, string> = { C: "#eceae3", K: "#090909", Y: "#f4d44d" };

function Sprite({ rows, cell, map = {}, className }: { rows: readonly string[]; cell: number; map?: Record<string, string>; className?: string }) {
  const colors = { ...COLORS, ...map };
  const w = Math.max(...rows.map((r) => r.length));
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${rows.length}`} width={w * cell} height={rows.length * cell} shapeRendering="crispEdges" className={className}>
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) => (colors[ch] ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={colors[ch]} /> : null)),
      )}
    </svg>
  );
}

function Label({ children, yellow, className = "" }: { children: ReactNode; yellow?: boolean; className?: string }) {
  return (
    <span className={`font-mono text-[10px] uppercase leading-tight tracking-[0.14em] ${yellow ? "text-[#f4d44d]" : "text-[#eceae3]/80"} ${className}`}>{children}</span>
  );
}

function Frame({ label, height, children }: { label: string; height: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className={`relative w-full overflow-hidden border border-[#eceae3]/25 bg-[#090909]/80 ${height}`}>
      {children}
    </div>
  );
}

// Animation only runs when motion is allowed; the static pose is a complete scene on its own.
const MOTION = `@media (prefers-reduced-motion: no-preference){
.sc-hop{left:16.5%;animation:sc-hop 6s steps(1,end) infinite}
.sc-mail{animation:sc-mail 4s steps(8,end) infinite}
.sc-lit{animation:sc-lit 8s steps(1,end) infinite;animation-delay:var(--d)}
}
@keyframes sc-hop{0%{left:16.5%}33%{left:50%}66%{left:83.5%}100%{left:16.5%}}
@keyframes sc-mail{0%{transform:translateY(-34px);opacity:0}15%{opacity:1}70%{transform:translateY(0);opacity:1}100%{transform:translateY(0);opacity:0}}
@keyframes sc-lit{0%{background:#f4d44d;color:#090909}25%,100%{background:#eceae3;color:#090909}}`;

const STONE = ["..CCCCCC..", ".CCCCCCCC.", "CCCCCCCCCC", "CCCCCCCCCC"];
const DESK = ["CCCCCCCCCCCCCCCCCCCCCCCC", "C.CCCCCCCCCCCCCCCCCCCC.C", "C......................C", "C......................C"];
const EXTRA = { Y: "#eceae3" };

/** About: the robot at a builder's desk, with a marker hopping between three public milestones. */
export function AboutScene() {
  const stones = [["Source", "on GitHub"], ["TypeScript SDK", "on npm"], ["Python SDK", "on PyPI"]];
  return (
    <Frame label="A builder's desk with a robot, and three milestones: source on GitHub, the TypeScript SDK on npm and the Python SDK on PyPI" height="h-[330px] sm:h-[290px] lg:h-[300px]">
      <style>{MOTION}</style>
      <div className="absolute left-1/2 top-4 flex -translate-x-1/2 flex-col items-center gap-1">
        <Sprite rows={[...ROBOT_TOP, ...LEGS[0]]} cell={5} map={EXTRA} />
        <Sprite rows={DESK} cell={7} className="-mt-3" />
        <Label>Builder&apos;s desk</Label>
      </div>
      <div className="absolute bottom-3 left-3 right-3 sm:bottom-5">
        <div className="relative grid grid-cols-3 gap-2 pb-0">
          {stones.map(([a, b]) => (
            <div key={a} className="flex flex-col items-center gap-1 text-center">
              <Label>{a}<br />{b}</Label>
              <Sprite rows={STONE} cell={8} className="max-w-full" />
            </div>
          ))}
          <span className="sc-hop absolute -top-3 size-3 -translate-x-1/2 bg-[#f4d44d]" aria-hidden="true" />
        </div>
        <Label className="mt-2 block text-center">Milestones: where Uncoil lives</Label>
      </div>
    </Frame>
  );
}

/** How we work: four signposts for the page's own topics; the lit one moves on in turn. */
export function SignpostScene() {
  const posts = ["Price", "Support", "Your data", "Leaving"];
  return (
    <Frame label="Four signposts: Price, Support, Your data and Leaving" height="h-[190px] sm:h-[230px] lg:h-[280px]">
      <style>{MOTION}</style>
      <div className="absolute inset-x-3 bottom-4 grid grid-cols-4 items-end gap-2 sm:inset-x-5">
        {posts.map((name, i) => (
          <div key={name} className="flex flex-col items-center">
            <span
              style={{ "--d": `${i * 2 - 8}s` } as React.CSSProperties}
              className={`sc-lit block w-full border border-[#090909] px-1 py-2 text-center font-mono text-[10px] uppercase tracking-[0.1em] text-[#090909] sm:text-[11px] ${i === 0 ? "bg-[#f4d44d]" : "bg-[#eceae3]"} ${i % 2 ? "translate-y-5" : ""}`}
            >
              {name}
            </span>
            <span className={`block w-1.5 bg-[#eceae3] ${i % 2 ? "h-[70px] sm:h-[110px] lg:h-[150px]" : "h-[90px] sm:h-[130px] lg:h-[170px]"}`} aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="absolute inset-x-3 bottom-3 h-1 bg-[#eceae3]/60 sm:inset-x-5" aria-hidden="true" />
      <Label className="absolute left-3 top-3 sm:left-5">Signposts: where to look</Label>
    </Frame>
  );
}

/** Contact: a mailbox with the three inboxes the page offers; a letter drops into the fit call slot. */
export function MailboxScene() {
  const slots = [["01", "Fit call", true], ["02", "Enterprise", false], ["03", "Security", false]] as const;
  return (
    <Frame label="A mailbox with three slots: fit call, enterprise and security" height="h-[200px] sm:h-[240px] lg:h-[290px]">
      <style>{MOTION}</style>
      <div className="absolute inset-y-4 left-4 right-4 flex items-center justify-center gap-4 sm:gap-8">
        <div className="relative flex h-full max-h-[230px] w-[44%] flex-col justify-center gap-3 border-2 border-[#eceae3] bg-[#eceae3]/10 px-3 py-4">
          <Label className="absolute -top-0 left-2 translate-y-[-50%] bg-[#090909] px-1">Mailbox</Label>
          {slots.map(([n, , yellow]) => (
            <div key={n} className="relative h-4 border border-[#eceae3] bg-[#090909]">
              {yellow && <span className="sc-mail absolute left-1/2 top-[3px] block h-2 w-10 -translate-x-1/2 bg-[#f4d44d] sm:w-14" aria-hidden="true" />}
            </div>
          ))}
        </div>
        <ul className="flex w-[48%] flex-col justify-center gap-3">
          {slots.map(([n, name, yellow]) => (
            <li key={n} className="flex h-4 items-center gap-2">
              <span className="block h-px w-4 bg-[#eceae3]/60 sm:w-8" aria-hidden="true" />
              <Label yellow={yellow}>{n} {name}</Label>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
