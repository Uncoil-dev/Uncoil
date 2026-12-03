"use client";

import { useEffect, useRef, useState } from "react";
import { CREAM, INK, YELLOW, LEGS, ROBOT_TOP, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { onOnboardingDraft } from "@/components/onboarding/onboarding-draft";

export type SetupSceneKind = "project" | "key" | "run";

/** Seconds in one loop of the single movement each scene has. */
const LOOP = 7;
const ease = (p: number) => Math.min(1, Math.max(0, p)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, p)));
const KEY = ["CCC.......", "C.CCCCCCCC", "CCC...C.C.", "......C.C."];
const ROBOT = [...ROBOT_TOP, ...LEGS[0]];

function outline(px: Px, x: number, y: number, w: number, h: number, color: number) {
  px.rect(x, y, w, h, color);
  px.rect(x + 1, y + 1, w - 2, h - 2, INK);
}

/** The words under a scene: what each shape is, in one pair of labels. */
export function sceneLabels(kind: SetupSceneKind, arrived: boolean): { left: string; right: string; aria: string } {
  if (kind === "project") return { left: "Your project", right: "No runs yet", aria: "A project folder gets its name plate. It has no runs yet." };
  if (kind === "key") return { left: "Your key", right: "Your agent", aria: "A key slides into a lock labelled your agent." };
  return arrived
    ? { left: "Your agent", right: "First run received", aria: "The first run from your agent reached Uncoil." }
    : { left: "Your agent", right: "Uncoil, listening", aria: "Your agent sends a run along a line to Uncoil, which is listening for it." };
}

/**
 * One small labelled pixel scene beside a setup page's title: a project folder, a key and a lock, or
 * the robot sending a run to Uncoil. Presentation only; it reads the same draft events as the steps.
 */
export function SetupScene({ kind, arrived: arrivedProp = false }: { kind: SetupSceneKind; arrived?: boolean }) {
  const still = useCalm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<{ name?: string; arrived?: boolean }>({});
  useEffect(() => onOnboardingDraft((next) => setDraft((prev) => ({ ...prev, ...next }))), []);
  const arrived = arrivedProp || Boolean(draft.arrived);
  const name = draft.name?.trim() || "my-first-agent";
  const labels = sceneLabels(kind, arrived);

  useGridCanvas(
    canvasRef,
    ({ px, seconds }) => {
      const { w: W, h: H } = px;
      const t = seconds % LOOP;
      const mid = Math.round(H / 2);
      px.clear(0);
      if (kind === "project") {
        // A folder with a tab; its name plate fills in once, left to right.
        const [x, w, y, h] = [Math.round(W * 0.2), Math.round(W * 0.6), 3, H - 6];
        px.rect(x, y - 2, Math.round(w * 0.3), 2, CREAM);
        outline(px, x, y, w, h, CREAM);
        const plateW = Math.round((w - 4) * (still ? 1 : ease(t / 1.6)));
        px.rect(x + 2, y + Math.round(h / 2) - 2, plateW, 5, YELLOW);
      } else if (kind === "key") {
        // The key slides along a line into the lock, rests, then starts again.
        const [lx, lw] = [Math.round(W * 0.74), Math.round(W * 0.16)];
        outline(px, lx, mid - 2, lw, 9, CREAM);
        px.rect(lx + 1, mid - 7, 1, 5, CREAM);
        px.rect(lx + lw - 2, mid - 7, 1, 5, CREAM);
        px.rect(lx + 1, mid - 8, lw - 2, 1, CREAM);
        px.rect(lx + Math.round(lw / 2) - 1, mid + 1, 2, 3, CREAM);
        px.rect(Math.round(W * 0.06), mid + 3, lx - Math.round(W * 0.06) - 1, 1, CREAM);
        const p = still ? 0.8 : ease(t / 3.5) * 0.8;
        px.sprite(KEY, Math.round(W * 0.08 + (lx - W * 0.08 - 11) * (p / 0.8)), mid - 1, { C: YELLOW });
      } else {
        // The robot's run travels the wire to the Uncoil box, which lights once it has arrived.
        const [bx, bw] = [Math.round(W * 0.7), Math.round(W * 0.24)];
        const by = mid - 6;
        const rx = Math.round(W * 0.04);
        px.sprite(ROBOT, rx, mid - 6, { C: CREAM, K: INK, Y: CREAM });
        px.rect(rx + 12, mid + 3, bx - rx - 12, 1, CREAM);
        outline(px, bx, by, bw, 13, arrived ? YELLOW : CREAM);
        if (arrived) px.rect(bx + 1, by + 1, bw - 2, 11, YELLOW);
        const p = arrived ? 1 : still ? 0.5 : ease(t / 4.5);
        const sx = Math.round(rx + 14 + (bx - rx - 22) * p);
        if (!arrived) px.rect(sx, mid + 1, 4, 3, CREAM);
        else px.rect(bx + Math.round(bw / 2) - 2, by + 5, 4, 3, INK);
      }
    },
    { still, redraw: `${kind}${arrived}${name}` },
  );

  return (
    <figure className="m-0 w-[300px] [container-type:inline-size]" aria-label={labels.aria}>
      <div className="relative h-[104px] w-full">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
        </div>
        {kind === "project" ? (
          <p className="absolute truncate font-mono text-[11px] font-bold leading-none text-[#090909]" style={{ left: "26%", top: "46%", width: "46%" }} aria-hidden="true">{name}</p>
        ) : null}
      </div>
      <figcaption className="mt-2 flex justify-between gap-3 font-mono text-[11px] uppercase leading-none tracking-[0.1em] text-[#eceae3]/65">
        <span>{labels.left}</span>
        <span>{labels.right}</span>
      </figcaption>
    </figure>
  );
}
