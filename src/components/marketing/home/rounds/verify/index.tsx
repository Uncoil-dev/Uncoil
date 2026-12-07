"use client";

import { useSearchParams } from "next/navigation";
import { VerifyLedger } from "./take-ledger";
import { VerifyNumber } from "./take-number";
import { VerifyPrompt } from "./take-prompt";
import { VerifyRuler } from "./take-ruler";
import { VerifySteps } from "./take-steps";

const TAKES = [VerifySteps, VerifyNumber, VerifyRuler, VerifyPrompt, VerifyLedger];

/** `?fix=1..5` shows one take of the verify-the-fix section; `?fix=all` shows the five in a row. */
export function VerifyTakes() {
  const v = useSearchParams().get("fix");
  if (!v) return null;
  const picked = v === "all" ? TAKES : TAKES.filter((_, i) => String(i + 1) === v);
  return <>{picked.map((Take, i) => <Take key={i} />)}</>;
}
