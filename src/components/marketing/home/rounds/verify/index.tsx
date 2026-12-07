"use client";

import { useSearchParams } from "next/navigation";
import { VerifyHeap } from "./take-heap";
import { VerifyRoll } from "./take-roll";
import { VerifySpot } from "./take-spot";
import { VerifyWipe } from "./take-wipe";
import { VerifyZero } from "./take-zero";

const TAKES = [VerifyHeap, VerifyZero, VerifySpot, VerifyWipe, VerifyRoll];

/** `?fix=1..5` shows one take of the verify-the-fix section; `?fix=all` shows the five in a row. */
export function VerifyTakes() {
  const v = useSearchParams().get("fix");
  if (!v) return null;
  const picked = v === "all" ? TAKES : TAKES.filter((_, i) => String(i + 1) === v);
  return <>{picked.map((Take, i) => <Take key={i} />)}</>;
}
