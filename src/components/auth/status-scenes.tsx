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

/** The key's position along the line (0 to 1), whether the lock is open, and how far the reset email has flown into the inbox (request page only). */
export function recoveryBeat(seconds: number, still: boolean, unlocks: boolean) {
  if (still) return { key: unlocks ? 0.88 : 0.5, open: unlocks, mail: 1 };
  const t = seconds % LOOP;
  const mail = unlocks ? 1 : ease(clamp(t / 1.8));
  const key = ease(clamp((t - (unlocks ? 0 : 2)) / 2.8)) * 0.88;
  return { key, open: unlocks && t >= 3.2 && t < 6.4, mail };
}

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

const KEY = [".YYY......", "Y...Y.....", "Y...YYYYYY", "Y...Y..Y.Y", ".YYY......"];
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
        px.clear(INK);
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
        // The inbox: a small tray. On the request page the reset email flies into it before the key sets off.
        const [ix, iy] = [Math.round(W * 0.03), ly];
        frame(px, ix, iy, ix + 9, iy + 10, CREAM);
        if (!unlocks) {
          // It lands on the path just right of the inbox and stays there while the key goes by.
          px.sprite(ENVELOPE, Math.round(ix + 13 + 40 * (1 - beat.mail)), Math.round(iy - 7 - 12 * (1 - beat.mail)), { C: CREAM });
        }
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
