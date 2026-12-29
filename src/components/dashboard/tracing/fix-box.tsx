import type { ReactNode } from "react";
import { suggestStepFix } from "@/lib/error-group-fix";
import { sanitizePromptLabel } from "@/lib/prompt-sanitize";

/** Why a failed step failed and what to change, right under its error. Empty when we know nothing about the error. */
export function FixBox({ step, recovered, laterSuccess = false, inStrip = false, likelyCause }: {
  step: { timedOut?: boolean; toolName?: string; spanType?: string; modelId?: string; errorType?: string; errorMessage?: string };
  recovered: boolean;
  /** A later identical call succeeded, but this attempt's own outcome is unknown, so it is not recovered. */
  laterSuccess?: boolean;
  /** The strip at the top of the page is about this step and already says why it failed. */
  inStrip?: boolean;
  /** What the earlier steps say about this error, shown above the advice for the error itself. It can render nothing. */
  likelyCause?: ReactNode;
}) {
  if (recovered) {
    return (
      <p role="status" className="rounded-lg border border-[#262C35] bg-[#12151A] p-3 text-sm text-[#AEB5C0]">
        Recovered. A later call to {sanitizePromptLabel(step.toolName, 60) || "this step"} succeeded with the same recorded input.
      </p>
    );
  }
  // suggestStepFix applies the shared timeout test, the same call the copied prompt makes.
  const fix = inStrip ? null : suggestStepFix(step);
  const label = "font-mono text-[10px] uppercase tracking-wide text-[#8B93A1]";
  return (
    <section aria-label="Fix" className="rounded-lg border border-[#262C35] bg-[#12151A] p-3 text-sm empty:hidden">
      {likelyCause}
      {laterSuccess ? (
        <p role="status" className="text-[#C9CED6] [&:not(:last-child)]:mb-2">A later identical call succeeded. That does not show what happened to this attempt, so it stays unresolved until you check the original request.</p>
      ) : null}
      {fix ? (
        <>
          <p className={label}>Why it failed</p>
          <p className="mt-0.5 text-[#E8E6DF]">{fix.cause}</p>
          <p className={`${label} mt-2`}>Fix</p>
          <p className="mt-0.5 text-[#E8E6DF]">{fix.fix}</p>
          {fix.check ? <><p className={`${label} mt-2`}>How to verify</p><p className="mt-0.5 text-[#E8E6DF]">{fix.check}</p></> : null}
        </>
      ) : null}
    </section>
  );
}
