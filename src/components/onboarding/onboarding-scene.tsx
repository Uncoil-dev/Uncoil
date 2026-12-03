"use client";

import { useEffect, useRef, useState } from "react";
import { CREAM, INK, YELLOW, type Px } from "@/components/marketing/home/pixels";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas, type Frame } from "@/components/marketing/home/use-grid";
import { onOnboardingDraft, type OnboardingDraft } from "@/components/onboarding/onboarding-draft";
import type { OnboardingStepId } from "@/components/onboarding/onboarding-progress";

/** Seconds in one loop of the step's motion. */
const LOOP = 6;
const KEY = ["YYYY........", "Y..Y........", "Y..YYYYYYYYY", "Y..Y..Y..Y.Y", "YYYY..Y..Y..", "............"];
const BARS = [
  { label: "agent.run", from: 0, to: 1 },
  { label: "llm.plan", from: 0.04, to: 0.3 },
  { label: "tool.search", from: 0.32, to: 0.66 },
  { label: "llm.answer", from: 0.68, to: 0.98 },
];
const ROW_Y = [0.3, 0.43, 0.56, 0.69];
const ease = (p: number) => Math.min(1, Math.max(0, p)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, p)));

function frame(px: Px, x0: number, y0: number, x1: number, y1: number, color: number) {
  px.rect(x0, y0, x1 - x0, y1 - y0, INK);
  px.rect(x0, y0, x1 - x0, 1, color);
  px.rect(x0, y1 - 1, x1 - x0, 1, color);
  px.rect(x0, y0, 1, y1 - y0, color);
  px.rect(x1 - 1, y0, 1, y1 - y0, color);
}

function dots(px: Px, x0: number, x1: number, y: number, color: number) {
  for (let x = x0; x < x1; x += 3) px.set(x, y, color);
}

/** The step's labelled pixel scene on the onboarding night panel; presentation only. */
export function OnboardingScene({ step }: { step: OnboardingStepId }) {
  const still = useCalm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arrivedAt = useRef<number | null>(null);
  const [draft, setDraft] = useState<OnboardingDraft>({});
  useEffect(() => onOnboardingDraft((next) => setDraft((prev) => ({ ...prev, ...next }))), []);
  const name = draft.name?.trim() || "my-first-agent";
  const kind = step === "api-key" ? "key" : step === "project" ? "project" : "run";
  const arrived = Boolean(draft.arrived);
  const copied = Boolean(draft.keyCopied);

  useGridCanvas(
    canvasRef,
    ({ px, seconds }: Frame) => {
      const { w: W, h: H } = px;
      const fx = (f: number) => Math.round(W * f);
      const fy = (f: number) => Math.round(H * f);
      const t = seconds % LOOP;
      px.clear(INK);
      for (let i = 0; i < (kind === "project" ? 24 : 0); i++) {
        const sx = (i * 47 + 5) % W;
        const sy = (i * 31 + 2) % Math.max(1, fy(0.2));
        const inLabels = sx > W * 0.12 && sx < W * 0.88;
        if (!inLabels && (still || Math.sin(seconds * 1.1 + i) > -0.3)) px.set(sx, sy, i % 6 === 0 ? YELLOW : CREAM);
      }

      if (kind === "project") {
        // An empty project box; its name plate fills in as the name is chosen.
        const [x0, x1, y0, y1] = [fx(0.18), fx(0.82), fy(0.2), fy(0.84)];
        frame(px, x0, y0, x1, y1, CREAM);
        px.rect(x0 + 1, y0 + 1, x1 - x0 - 2, fy(0.13), CREAM);
        px.rect(x0 + 1, y0 + 1, Math.round((x1 - x0 - 2) * (still ? 1 : ease(t / 2))), fy(0.13), YELLOW);
        ROW_Y.slice(1).forEach((r) => {
          for (let x = fx(0.6); x < x1 - 4; x += 4) px.set(x, fy(r) + 2, CREAM);
        });
      } else if (kind === "key") {
        // The key travels from the project to the .env file, and rests there once copied.
        const [ax0, ax1, bx0, bx1, y0, y1] = [fx(0.03), fx(0.3), fx(0.7), fx(0.97), fy(0.28), fy(0.74)];
        frame(px, ax0, y0, ax1, y1, YELLOW);
        frame(px, bx0, y0, bx1, y1, copied ? YELLOW : CREAM);
        const ly = fy(0.51);
        dots(px, ax1 + 3, bx0 - 3, ly, CREAM);
        const p = copied ? 1 : still ? 0.5 : ease((t - 1) / 3.2);
        px.sprite(KEY, Math.round(ax1 + 4 + (bx0 - ax1 - 20) * p), ly - 3, { Y: YELLOW });
      } else {
        // The agent sends a run; it lands in the project as a row of bars, lit once it has arrived.
        const [ax0, ax1, bx0, bx1] = [fx(0.03), fx(0.3), fx(0.54), fx(0.97)];
        const [y0, y1] = [fy(0.16), fy(0.82)];
        frame(px, ax0, y0, ax1, y1, CREAM);
        frame(px, bx0, y0, bx1, y1, arrived ? YELLOW : CREAM);
        const ly = fy(0.5);
        dots(px, ax1 + 3, bx0 - 3, ly, CREAM);
        if (!arrived && !still) {
          const x = Math.round(ax1 + 4 + (bx0 - ax1 - 14) * ease(t / 4));
          px.rect(x, ly - 1, 6, 3, t < 4 ? CREAM : INK);
        }
        if (arrived && arrivedAt.current === null) arrivedAt.current = seconds;
        const sinceArrived = arrived ? seconds - (arrivedAt.current ?? seconds) : 0;
        const bw = bx1 - bx0 - 6;
        const labelW = Math.round(bw * 0.42);
        BARS.forEach((bar, i) => {
          const y = fy(ROW_Y[i]);
          const lit = arrived ? (still ? 1 : ease((sinceArrived - i * 0.25) / 0.5)) : 0;
          const x = bx0 + 3 + labelW + Math.round((bw - labelW) * bar.from);
          const w = Math.max(2, Math.round((bw - labelW) * (bar.to - bar.from)));
          px.rect(x, y, w, 3, INK);
          for (let k = 0; k < w; k += 2) px.set(x + k, y + 3, CREAM);
          px.rect(x, y, Math.round(w * lit), 3, i === 0 ? CREAM : YELLOW);
        });
      }
    },
    { still, redraw: `${kind}${arrived}${copied}` },
  );

  const tag = "absolute font-mono uppercase tracking-[0.1em] leading-none";
  const small = { fontSize: "max(9px, 2.1cqw)" };
  const caption =
    kind === "project"
      ? `Your project: ${name}, no runs yet`
      : kind === "key"
        ? copied ? "The key is saved in your .env file" : "The key moves from your project to your .env file"
        : arrived ? "Your agent's first run landed in your project" : "Your agent's first run is on its way";
  return (
    <figure className="m-0 [container-type:inline-size]" aria-label={caption}>
      <div className="relative w-full" style={{ aspectRatio: "2 / 1" }}>
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
        </div>
        <div className="absolute inset-0 text-[#eceae3]" style={small} aria-hidden="true">
          {kind === "project" ? (
            <>
              <p className={`${tag} text-[#eceae3]/80`} style={{ left: "18%", top: "8%" }}>Your project</p>
              <p className="absolute truncate font-mono font-bold normal-case tracking-normal text-[#090909]" style={{ left: "20%", top: "23.5%", width: "58%", fontSize: "max(10px, 2.5cqw)" }}>{name}</p>
              <p className={`${tag} text-[#eceae3]/70`} style={{ left: "21%", top: "56%" }}>0 runs yet</p>
              <p className={`${tag} text-[#eceae3]/70`} style={{ left: "21%", top: "69%" }}>No cost yet</p>
            </>
          ) : null}
          {kind === "key" ? (
            <>
              <p className={`${tag} text-[#f4d44d]`} style={{ left: "3%", top: "20%" }}>Your project</p>
              <p className={`${tag} text-[#eceae3]/80`} style={{ left: "3%", top: "78%" }}>Makes the key</p>
              <p className={`${tag} ${copied ? "text-[#f4d44d]" : "text-[#eceae3]"}`} style={{ left: "70%", top: "20%" }}>.env file</p>
              <p className={`${tag} ${copied ? "text-[#f4d44d]" : "text-[#eceae3]/80"}`} style={{ left: "70%", top: "78%" }}>{copied ? "Key saved" : "Waiting for it"}</p>
              <p className={`${tag} text-[#eceae3]/80`} style={{ left: "34%", top: "34%" }}>API key · shown once</p>
            </>
          ) : null}
          {kind === "run" ? (
            <>
              <p className={`${tag} text-[#eceae3]`} style={{ left: "3%", top: "8%" }}>Your agent</p>
              <p className={`${tag} text-[#eceae3]/80`} style={{ left: "3%", top: "86%" }}>Sends a run</p>
              <p className={`${tag} ${arrived ? "text-[#f4d44d]" : "text-[#eceae3]"}`} style={{ left: "54%", top: "8%" }}>Your project</p>
              <p className={`${tag} ${arrived ? "text-[#f4d44d]" : "text-[#eceae3]/80"}`} style={{ left: "54%", top: "86%" }}>{arrived ? "First run in" : "Listening"}</p>
              {BARS.map((bar, i) => (
                <p key={bar.label} className={`${tag} text-[#eceae3]/85`} style={{ left: "57%", top: `${ROW_Y[i] * 100 - 1}%`, width: "17%", fontSize: "max(8px, 1.7cqw)" }}>{bar.label}</p>
              ))}
            </>
          ) : null}
        </div>
      </div>
      <figcaption className="mt-3 font-mono text-[#eceae3]/75" style={{ fontSize: "max(10px, 2.2cqw)" }}>{caption}</figcaption>
    </figure>
  );
}
