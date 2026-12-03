"use client";

import { useRef } from "react";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas, type Frame } from "@/components/marketing/home/use-grid";

/** Seconds in one loop of each scene. */
const LOOP = 7;
const ease = (p: number) => p * p * (3 - 2 * p);
const clamp = (p: number) => Math.min(1, Math.max(0, p));

type Caption = { left: [string, string]; mid: [string, string]; right: [string, string]; aria: string };

/** The words under each scene; what each shape is, written out. */
export const RECOVERY_CAPTIONS: Record<"request" | "reset", Caption> = {
  request: {
    aria: "A key travels from your inbox to the lock on your account. The reset link is on its way; the account stays locked until you use it.",
    left: ["Your inbox", "Reset link"],
    mid: ["Key →", "Link by email"],
    right: ["Your account", "Locked until then"],
  },
  reset: {
    aria: "The key from your reset link reaches the lock on your account and opens it, so you can choose a new password.",
    left: ["Your reset link", "One-time key"],
    mid: ["Key →", "Fits the lock"],
    right: ["Your account", "Opens, new password"],
  },
};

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

/** The key's position along the line (0 to 1) and whether the lock is open. */
export function recoveryBeat(seconds: number, still: boolean, unlocks: boolean) {
  if (still) return { key: unlocks ? 0.88 : 0.5, open: unlocks };
  const t = seconds % LOOP;
  const key = ease(clamp(t / 2.8)) * 0.88;
  return { key, open: unlocks && t >= 3.2 && t < 6.4 };
}

/** The envelope's position (0 to 1) and whether the empty seat has been taken. */
export function inviteBeat(seconds: number, still: boolean) {
  if (still) return { envelope: 1, seated: true };
  const t = seconds % LOOP;
  return { envelope: ease(clamp(t / 2.6)), seated: t >= 3 && t < 6.4 };
}

/** How far apart the two link halves sit, and whether the spark in the gap is lit. */
export function linkErrorBeat(seconds: number, still: boolean) {
  if (still) return { gap: 4, spark: true };
  const wave = Math.sin(seconds * 1.6);
  return { gap: 4 + Math.round(wave), spark: Math.sin(seconds * 6) > 0.2 };
}

function frame(px: Px, x0: number, y0: number, x1: number, y1: number, color: number) {
  px.rect(x0, y0, x1 - x0, y1 - y0, INK);
  px.rect(x0, y0, x1 - x0, 1, color);
  px.rect(x0, y1 - 1, x1 - x0, 1, color);
  px.rect(x0, y0, 1, y1 - y0, color);
  px.rect(x1 - 1, y0, 1, y1 - y0, color);
}

function stars(px: Px, seconds: number, still: boolean) {
  px.clear(INK);
  for (let i = 0; i < 24; i++) {
    const sx = (i * 47 + 11) % px.w;
    const sy = (i * 31 + 5) % Math.max(1, Math.round(px.h * 0.45));
    if (still || Math.sin(seconds * 1.1 + i * 2) > -0.2) px.set(sx, sy, i % 6 === 0 ? YELLOW : CREAM);
  }
}

function dotted(px: Px, x0: number, x1: number, y: number) {
  for (let x = x0; x < x1; x += 3) px.set(x, y, CREAM);
}

const KEY = [".YYY......", "Y...Y.....", "Y...YYYYYY", "Y...Y..Y.Y", ".YYY......"];
const ENVELOPE = ["CC........CC", "CCC......CCC", "C.C......C.C", "C..C....C..C", "C...CCCC...C", "C..........C", "CCCCCCCCCCCC"];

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

/** Forgot and reset password: a key travels to a lock; on the reset page the lock opens. */
export function RecoveryScene({ stage }: { stage: "request" | "reset" }) {
  const still = useCalm();
  const unlocks = stage === "reset";
  return (
    <SceneFigure
      still={still}
      captions={RECOVERY_CAPTIONS[stage]}
      draw={({ px, seconds }) => {
        const { w: W, h: H } = px;
        stars(px, seconds, still);
        const beat = recoveryBeat(seconds, still, unlocks);
        const ly = Math.round(H * 0.5);
        const [bx0, bx1] = [Math.round(W * 0.7), Math.round(W * 0.9)];
        const top = ly - 2;
        const color = beat.open ? YELLOW : CREAM;
        // The lock: a body with a keyhole, and a shackle that lifts away when it opens.
        frame(px, bx0, top, bx1, top + 14, color);
        px.rect(bx0 + 1, top + 1, bx1 - bx0 - 2, 12, beat.open ? YELLOW : INK);
        const kx = Math.round((bx0 + bx1) / 2);
        px.rect(kx - 1, top + 5, 3, 3, beat.open ? INK : color);
        px.rect(kx, top + 8, 1, 3, beat.open ? INK : color);
        const lift = beat.open ? 3 : 0;
        px.rect(bx0 + 3, top - 7 - lift, 1, 7, CREAM);
        px.rect(bx0 + 3, top - 8 - lift, bx1 - bx0 - 6, 1, CREAM);
        if (!beat.open) px.rect(bx1 - 4, top - 7, 1, 7, CREAM);
        // The path and the key on it.
        const x0 = Math.round(W * 0.12);
        const x1 = bx0 - 3;
        dotted(px, x0, x1, ly + 5);
        px.sprite(KEY, Math.round(x0 + (x1 - x0 - 10) * (beat.key / 0.88)), ly + 3, { Y: YELLOW });
        // The inbox: a small envelope outline the key leaves from.
        frame(px, Math.round(W * 0.03), ly, Math.round(W * 0.1), ly + 10, CREAM);
      }}
    />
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
        stars(px, seconds, still);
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
        px.sprite(ENVELOPE, ex, ey - 3, { C: CREAM });
        px.rect(ex + 5, ey, 2, 2, YELLOW);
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
        stars(px, seconds, still);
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
        // The spark in the gap.
        if (beat.spark) {
          px.rect(mid - 1, cy - 1, 2, 2, YELLOW);
          px.set(mid - 3, cy - 4, YELLOW);
          px.set(mid + 3, cy + 4, YELLOW);
          px.set(mid + 3, cy - 4, YELLOW);
          px.set(mid - 3, cy + 4, YELLOW);
        }
      }}
    />
  );
}
