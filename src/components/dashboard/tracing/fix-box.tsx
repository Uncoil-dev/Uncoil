"use client";

import { useState, type ReactNode } from "react";
import { suggestStepFix } from "@/lib/error-group-fix";
import type { FixAgentLink } from "@/lib/fix-prompt";
import { copyText } from "@/lib/clipboard";
import { sanitizePromptLabel } from "@/lib/prompt-sanitize";
import { FixFeedback, useFirstFix } from "./fix-feedback";

export type StepFixActions = { links: FixAgentLink[]; text: string };

/** Why a failed step failed and what to change, right under its error, with the buttons that hand the fix to a coding agent. */
export function FixBox({ step, recovered, laterSuccess = false, actions, askFeedback = false, likelyCause }: {
  step: { timedOut?: boolean; toolName?: string; spanType?: string; modelId?: string; errorType?: string; errorMessage?: string };
  recovered: boolean;
  /** A later identical call succeeded, but this attempt's own outcome is unknown, so it is not recovered. */
  laterSuccess?: boolean;
  actions?: StepFixActions;
  /** Signed-in projects only: after the first fix hand-off, ask "Did that help?". */
  askFeedback?: boolean;
  /** What the earlier steps say about this error, shown above the advice for the error itself. */
  likelyCause?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState(false);
  const firstFix = useFirstFix();
  const handedOff = () => { if (askFeedback && firstFix()) setRating(true); };
  if (recovered) {
    return (
      <p role="status" className="rounded-lg border border-[#262C35] bg-[#12151A] p-3 text-sm text-[#AEB5C0]">
        Recovered. A later call to {sanitizePromptLabel(step.toolName, 60) || "this step"} succeeded with the same recorded input.
      </p>
    );
  }
  // suggestStepFix applies the shared timeout test, the same call the copied prompt makes.
  const fix = suggestStepFix(step);
  const label = "font-mono text-[10px] uppercase tracking-wide text-[#F4D44D]";
  const button = "flex h-7 items-center max-sm:min-h-10 rounded-md border border-[#3A3420] px-2.5 text-xs text-[#E8E6DF] hover:bg-[#1E1B10]";
  const [main, ...rest] = actions?.links ?? [];
  return (
    <section aria-label="Fix" className="rounded-lg border border-[#F4D44D] bg-[#15140E] p-3 text-sm">
      {likelyCause}
      {laterSuccess ? (
        <p role="status" className="mb-2 text-[#C9CED6]">A later identical call succeeded. That does not show what happened to this attempt, so it stays unresolved until you check the original request.</p>
      ) : null}
      {fix ? (
        <>
          <p className={label}>Why it failed</p>
          <p className="mt-0.5 text-[#E8E6DF]">{fix.cause}</p>
          <p className={`${label} mt-2`}>Fix</p>
          <p className="mt-0.5 text-[#E8E6DF]">{fix.fix}</p>
          {fix.check ? <><p className={`${label} mt-2`}>How to verify</p><p className="mt-0.5 text-[#E8E6DF]">{fix.check}</p></> : null}
        </>
      ) : (
        <p className="text-[#C9CED6]">{likelyCause ? "No known fix for this error yet. " : "No known cause for this error yet. "}Send it to your coding agent below, or ask the Assistant.</p>
      )}
      {actions && (main || actions.text) ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {main ? <a href={main.href} onClick={handedOff} title="Opens the app with this fix typed in. Nothing runs until you press Enter." className="flex h-7 items-center max-sm:min-h-10 rounded-md bg-[#F4D44D] px-2.5 text-xs font-semibold text-[#090909] hover:bg-[#fff4b5]">{main.label}</a> : null}
          {rest.map((link) => <a key={link.id} href={link.href} onClick={handedOff} className={button}>{link.label}</a>)}
          {actions.text ? <button type="button" onClick={() => void copyText(actions.text).then((ok) => { if (ok) { handedOff(); setCopied(true); setTimeout(() => setCopied(false), 1200); } })} className={button}>{copied ? "Copied" : "Copy fix prompt"}</button> : null}
        </div>
      ) : null}
      {rating ? <FixFeedback /> : null}
    </section>
  );
}
