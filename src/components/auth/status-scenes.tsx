"use client";

import { useRef } from "react";
import { CREAM, INK, LEGS, ROBOT_TOP, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas, type Frame } from "@/components/marketing/home/use-grid";

/** Seconds in one loop of each scene. */
const LOOP = 7;
const ease = (p: number) => p * p * (3 - 2 * p);
const clamp = (p: number) => Math.min(1, Math.max(0, p));

type Caption = { left: [string, string]; mid: [string, string]; right: [string, string]; aria: string };

/** The words under each scene; what each shape is, written out. */
export const INVITE_CAPTIONS: Caption = {
  aria: "An invitation envelope travels to your team's table and takes the empty seat.",
  left: ["Invitation", "Sent to your email"],
  mid: ["Envelope →", "Takes a seat"],
  right: ["Your team", "A seat for you"],
};

export const LINK_ERROR_CAPTIONS: Caption = {
  aria: "The link between your sign-in and your account is broken, so nothing was changed. Try signing in again.",
  left: ["Your sign-in", "Request declined"],
  mid: ["Link broken", "No changes made"],
  right: ["Your account", "Untouched"],
};

/** The envelope's position (0 to 1), how far the invited person has walked from the door to the empty seat (0 to 1), and whether the seat is taken. */
export function inviteBeat(seconds: number, still: boolean) {
  if (still) return { envelope: 1, walker: 0.5, seated: false };
  const t = seconds % LOOP;
  return { envelope: ease(clamp(t / 2.2)), walker: clamp((t - 2.4) / 2.6), seated: t >= 5 && t < 6.6 };
}

/** How far apart the two link halves sit, and which walking pose the repair robot is in. */
export function linkErrorBeat(seconds: number, still: boolean) {
  if (still) return { gap: 4, walk: 0 };
  const wave = Math.sin(seconds * 1.6);
  return { gap: 4 + Math.round(wave), walk: Math.floor(seconds * 4) % 4 };
}

function frame(px: Px, x0: number, y0: number, x1: number, y1: number, color: number) {
  px.rect(x0, y0, x1 - x0, y1 - y0, INK);
  px.rect(x0, y0, x1 - x0, 1, color);
  px.rect(x0, y1 - 1, x1 - x0, 1, color);
  px.rect(x0, y0, 1, y1 - y0, color);
  px.rect(x1 - 1, y0, 1, y1 - y0, color);
}

function dotted(px: Px, x0: number, x1: number, y: number) {
  for (let x = x0; x < x1; x += 3) px.set(x, y, CREAM);
}

const ENVELOPE = ["CCCCCCCCCCCC", "CC........CC", "C.C......C.C", "C..C....C..C", "C...C..C...C", "C....CC....C", "C..........C", "CCCCCCCCCCCC"];

function SceneFigure({ draw, still, captions }: { draw: (f: Frame) => void; still: boolean; captions: Caption }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useGridCanvas(canvasRef, draw, { still });
  const label = "font-mono uppercase tracking-[0.12em]";
  return (
    <figure className="m-0 [container-type:inline-size]" aria-label={captions.aria}>
      <div className="relative w-full" style={{ aspectRatio: "2 / 1" }}>
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
        </div>
      </div>
      <figcaption className="grid grid-cols-[1fr_auto_1fr] gap-x-[2%] text-[#eceae3]" style={{ fontSize: "max(10px, 2.4cqw)" }}>
        <div className="text-left">
          <p className={label}>{captions.left[0]}</p>
          <p className={`${label} mt-1 text-[#f4d44d]`}>{captions.left[1]}</p>
        </div>
        <div className={`${label} w-[26cqw] text-center text-[#eceae3]/75`}>
          <p>{captions.mid[0]}</p>
          <p className="mt-1">{captions.mid[1]}</p>
        </div>
        <div className="text-right">
          <p className={label}>{captions.right[0]}</p>
          <p className={`${label} mt-1 text-[#eceae3]/70`}>{captions.right[1]}</p>
        </div>
      </figcaption>
    </figure>
  );
}

/** Accept invitation: an envelope crosses to a table where one seat is empty, then fills it. */
export function InviteScene() {
  const still = useCalm();
  return (
    <SceneFigure
      still={still}
      captions={INVITE_CAPTIONS}
      draw={({ px, seconds }) => {
        const { w: W, h: H } = px;
        px.clear(INK);
        const beat = inviteBeat(seconds, still);
        const ty = Math.round(H * 0.58);
        const [tx0, tx1] = [Math.round(W * 0.58), Math.round(W * 0.96)];
        // The table, with four seats above it. Three hold a teammate; the last waits for you.
        px.rect(tx0, ty, tx1 - tx0, 3, CREAM);
        px.rect(tx0 + 3, ty + 3, 2, 8, CREAM);
        px.rect(tx1 - 5, ty + 3, 2, 8, CREAM);
        const pitch = Math.floor((tx1 - tx0 - 4) / 4);
        for (let s = 0; s < 4; s++) {
          const sx = tx0 + 3 + s * pitch;
          const last = s === 3;
          const fill = last ? (beat.seated ? YELLOW : null) : CREAM;
          if (fill !== null) {
            px.rect(sx + 2, ty - 11, 5, 5, fill);
            px.rect(sx, ty - 5, 9, 4, fill);
          } else {
            frame(px, sx, ty - 11, sx + 9, ty - 1, CREAM);
          }
        }
        // The invitation travels along a dotted path toward the open seat.
        const ey = Math.round(H * 0.4);
        const [ex0, ex1] = [Math.round(W * 0.04), tx0 - 16];
        dotted(px, ex0, ex1 + 12, ey + 4);
        const ex = Math.round(ex0 + (ex1 - ex0) * beat.envelope);
        if (beat.walker === 0) px.sprite(ENVELOPE, ex, ey - 3, { C: CREAM });
        // The door at the far end opens once the invitation lands; the invited person walks from it to the empty seat.
        const floor = ty + 11;
        const dx = Math.round(W * 0.04);
        frame(px, dx, floor - 19, dx + 12, floor, CREAM);
        if (beat.walker === 0) px.rect(dx + 1, floor - 18, 10, 18, CREAM);
        else for (let j = 0; j < 18; j++) px.rect(dx + 1, floor - 18 + j, 4 - Math.floor(j / 6), 1, CREAM);
        if (beat.walker > 0 && !beat.seated) {
          const wx = Math.round(dx + 14 + (tx0 + 3 + 3 * Math.floor((tx1 - tx0 - 4) / 4) - dx - 14) * beat.walker);
          px.rect(wx + 1, floor - 14, 4, 4, CREAM);
          px.rect(wx, floor - 9, 6, 6, CREAM);
          px.rect(wx + (Math.floor(seconds * 5) % 2), floor - 3, 2, 3, CREAM);
          px.rect(wx + 3 - (Math.floor(seconds * 5) % 2), floor - 3, 2, 3, CREAM);
        }
      }}
    />
  );
}

/** Auth error: two halves of a chain link pulled apart, with a spark in the gap. */
export function LinkErrorScene() {
  const still = useCalm();
  return (
    <SceneFigure
      still={still}
      captions={LINK_ERROR_CAPTIONS}
      draw={({ px, seconds }) => {
        const { w: W, h: H } = px;
        px.clear(INK);
        const beat = linkErrorBeat(seconds, still);
        const cy = Math.round(H * 0.45);
        const mid = Math.round(W / 2);
        const half = beat.gap;
        // Each half is a chain link (a hollow rectangle) with an open end facing the gap.
        const left = (x: number) => {
          frame(px, x, cy - 7, x + 16, cy + 7, CREAM);
          px.rect(x + 14, cy - 3, 3, 7, INK);
        };
        const right = (x: number) => {
          frame(px, x, cy - 7, x + 16, cy + 7, CREAM);
          px.rect(x - 1, cy - 3, 3, 7, INK);
        };
        left(mid - 16 - half);
        right(mid + half);
        // The rest of the chain on each side.
        for (let x = mid - 20 - half; x > 0; x -= 4) px.rect(x - 2, cy, 2, 1, CREAM);
        for (let x = mid + 20 + half; x < W; x += 4) px.rect(x, cy, 2, 1, CREAM);
        // A repair robot below the gap walks in, reaches up and tries the two halves together again.
        const rx = mid - 5 + Math.round(Math.sin(seconds * 1.6 + 1) * 6);
        const ry = cy + 10;
        px.sprite(ROBOT_TOP, rx, ry, { C: CREAM, K: INK, Y: YELLOW });
        px.sprite(LEGS[beat.walk], rx, ry + ROBOT_TOP.length, { C: CREAM });
      }}
    />
  );
}
