"use client";

import { useEffect, useState } from "react";
import { onOnboardingDraft } from "@/components/onboarding/onboarding-draft";

/** Reports whether a run has arrived, now and on every change. Returns the unsubscribe function. */
export function watchArrived(report: (arrived: boolean) => void) {
  return onOnboardingDraft((draft) => { if (draft.arrived !== undefined) report(draft.arrived); });
}

/** True while the setup page shows a run that has arrived. */
export function useRunArrived() {
  const [arrived, setArrived] = useState(false);
  useEffect(() => watchArrived(setArrived), []);
  return arrived;
}

/** Setup header text that changes once the first run has arrived. */
export function ArrivedText({ waiting, arrived }: { waiting: string; arrived: string }) {
  return useRunArrived() ? arrived : waiting;
}
