"use client";

import { useRef } from "react";
import { CREAM, INK, YELLOW, LEGS, ROBOT_TOP, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

export type PageSceneKind = "start" | "settings" | "team" | "org" | "sessions" | "keys";

const LOOP = 6;
const clamp = (p: number) => Math.min(1, Math.max(0, p));
const ease = (p: number) => clamp(p) ** 2 * (3 - 2 * clamp(p));
const ROBOT = [...ROBOT_TOP, ...LEGS[0]];
// A square head over wider shoulders and a body, so it reads as a person.
const PERSON = [".CCC.", ".CCC.", ".CCC.", "CCCCC", "CCCCC", ".C.C."];
const PERSON_STEP = [".CCC.", ".CCC.", ".CCC.", "CCCCC", "CCCCC", "..CC."];
const SLIDERS = ["Retention", "Redaction", "Alerts"];

export const sceneLabels: Record<PageSceneKind, { left: string; right: string; aria: string }> = {
  start: { left: "Your agent", right: "Your first project", aria: "The robot stands beside an empty project box with a lid." },
  settings: { left: "Project settings", right: "Per project", aria: "A control panel with three sliders: retention, redaction and alerts. One nudges." },
  team: { left: "Your team", right: "Invite", aria: "A row of people with a new teammate walking in." },
  org: { left: "Projects", right: "Members", aria: "A building holding project boxes, with its members beside it." },
  keys: { left: "Your agent", right: "This project", aria: "A robot hands a yellow key to a project box, which opens its lid." },
  sessions: { left: "Pick a session", right: "Its transcript", aria: "A stack of conversation bubbles with an arrow; one bubble pulses." },
};

function outline(px: Px, x: number, y: number, w: number, h: number, color = CREAM) {
  px.rect(x, y, w, h, color);
  px.rect(x + 1, y + 1, w - 2, h - 2, INK);
}

function bubble(px: Px, x: number, y: number, w: number, h: number, fill?: number) {
  outline(px, x, y, w, h);
  if (fill !== undefined) px.rect(x + 1, y + 1, w - 2, h - 2, fill);
  // The tail: a short step below the bottom-left corner.
  px.rect(x + 1, y + h, 2, 1, CREAM);
  px.rect(x + 1, y + h + 1, 1, 1, CREAM);
}

/**
 * One small labelled pixel scene for an empty corner of a dashboard page: its own picture for the
 * page's job, one yellow thing and one gentle movement. It stands still under reduced motion.
 */
export function PageScene({ kind, className = "", height = 80 }: { kind: PageSceneKind; className?: string; height?: number }) {
  const still = useCalm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labels = sceneLabels[kind];

  useGridCanvas(
    canvasRef,
    ({ px, seconds, scale }) => {
      const { w: W, h: H } = px;
      const t = seconds % LOOP;
      const mid = Math.round(H / 2);
      px.clear(0);
      if (kind === "start") {
        // The lid of the empty box lifts a pixel and settles; the robot waits beside it.
        const bx = Math.round(W * 0.58);
        const bw = Math.round(W * 0.34);
        const base = H - 2;
        px.sprite(ROBOT, Math.round(W * 0.14), base - 13, { C: CREAM, K: INK, Y: CREAM });
        outline(px, bx, base - 9, bw, 9);
        const lift = still ? 0 : Math.round(Math.sin(clamp(t / 3) * Math.PI) * 2);
        px.rect(bx - 1, base - 12 - lift, bw + 2, 3, YELLOW);
      } else if (kind === "settings") {
        // Three tracks, one handle per setting; the yellow handle (retention) nudges right and back.
        const x0 = Math.round(W * 0.34);
        const x1 = W - 3;
        const handles = [0.62, 0.3, 0.78];
        SLIDERS.forEach((_, i) => {
          const y = Math.round((height * [0.18, 0.5, 0.82][i]) / scale);
          px.rect(x0, y, x1 - x0, 1, CREAM);
          const nudge = i === 0 && !still ? Math.sin(clamp(t / 4) * Math.PI) * 0.18 : 0;
          const hx = Math.round(x0 + (x1 - x0 - 3) * (handles[i] + nudge));
          px.rect(hx, y - 1, 3, 3, i === 0 ? YELLOW : CREAM);
        });
      } else if (kind === "team") {
        // Three teammates stand in a row; the newest one (yellow) walks in and joins them.
        const gap = 9;
        const x0 = Math.round(W * 0.06);
        const base = H - 2;
        for (let i = 0; i < 3; i++) px.sprite(PERSON, x0 + i * gap, base - 5, { C: CREAM });
        const slot = x0 + 3 * gap;
        const p = still ? 1 : ease(t / 3.5);
        const x = Math.round(W - 6 + (slot - (W - 6)) * p);
        const stepping = !still && p > 0 && p < 1 && Math.floor(t * 5) % 2 === 0;
        px.sprite(stepping ? PERSON_STEP : PERSON, x, base - 5, { C: CREAM });
        px.rect(slot + gap + 2, base + 1, W - slot - gap - 2, 1, CREAM);
      } else if (kind === "org") {
        // A building (roof, windows, door) with two members beside it; a yellow project box slides in at the door.
        const bw = 15;
        const bx = 2;
        const base = H - 2;
        const doorX = bx + Math.floor(bw / 2) - 1;
        const p = still ? 0.25 : ease(t / 4);
        px.rect(Math.round(bx + bw + 4 - (bw + 4 - 4) * p), base - 3, 3, 3, YELLOW);
        px.rect(bx + 2, 0, bw - 4, 1, CREAM);
        px.rect(bx, 1, bw, 2, CREAM);
        outline(px, bx + 1, 3, bw - 2, base - 3);
        px.rect(bx + 3, 5, 2, 2, CREAM);
        px.rect(bx + bw - 5, 5, 2, 2, CREAM);
        outline(px, doorX - 1, base - 5, 5, 5);
        px.rect(bx + bw + 3, base, W - bx - bw - 5, 1, CREAM);
        for (let i = 0; i < 2; i++) px.sprite(PERSON, bx + bw + 8 + i * 7, base - 6, { C: CREAM });
      } else if (kind === "keys") {
        // The agent holds out a key (yellow); it slides along to the project box, whose lid lifts as it arrives.
        const base = H - 2;
        const bw = Math.round(W * 0.3);
        const bx = W - bw - 2;
        px.sprite(ROBOT, Math.round(W * 0.06), base - 13, { C: CREAM, K: INK, Y: CREAM });
        outline(px, bx, base - 9, bw, 9);
        const x0 = Math.round(W * 0.06) + 8;
        const x1 = bx - 6;
        const p = still ? 0.5 : ease(t / 4);
        const kx = Math.round(x0 + (x1 - x0) * p);
        const ky = base - 8;
        px.rect(kx, ky, 3, 3, YELLOW);
        px.rect(kx + 3, ky + 1, 5, 1, YELLOW);
        px.rect(kx + 6, ky + 2, 1, 1, YELLOW);
        const open = !still && p > 0.85 ? 2 : 0;
        px.rect(bx - 1, base - 12 - open, bw + 2, 3, CREAM);
      } else {
        // Three conversation bubbles and an arrow towards the transcript; the middle bubble pulses yellow.
        const bw = Math.round(W * 0.5);
        const x = Math.round(W * 0.06);
        const rows = [[x + 4, 0], [x, 7], [x + 4, 14]] as const;
        rows.forEach(([bx, by], i) => {
          const pulse = i === 1 && (still || Math.floor(t * 0.7) % 2 === 0);
          bubble(px, bx, by, bw - 4, 4, pulse ? YELLOW : undefined);
        });
        const ax = x + bw + 4;
        px.rect(ax, mid, Math.round(W * 0.26), 1, CREAM);
        const tip = ax + Math.round(W * 0.26);
        px.rect(tip - 2, mid - 2, 1, 5, CREAM);
        px.rect(tip - 1, mid - 1, 1, 3, CREAM);
        px.rect(tip, mid, 1, 1, CREAM);
      }
    },
    { still, redraw: kind },
  );

  return (
    <figure className={`m-0 w-[240px] ${className}`} aria-label={labels.aria}>
      <div className="relative w-full" style={{ height }}>
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
        </div>
        {kind === "settings" ? (
          <ul className="absolute inset-y-0 left-0 m-0 list-none p-0 font-mono text-[11px] leading-none text-[#E6E9EE]/65" aria-hidden="true">
            {SLIDERS.map((name, i) => (
              <li key={name} className="absolute" style={{ top: height * [0.18, 0.5, 0.82][i] - 6 }}>{name}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <figcaption className="mt-2 flex justify-between gap-3 font-mono text-[11px] leading-none text-[#E6E9EE]/65">
        <span>{labels.left}</span>
        <span className="truncate text-right">{labels.right}</span>
      </figcaption>
    </figure>
  );
}
