import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/** A completed run that counted error spans got there through a retry. */
export function recoveredTries(run: { status?: string; errorCount?: number } | null | undefined): number {
  if (!run || run.status !== "completed") return 0;
  return Math.max(0, Math.floor(Number(run.errorCount) || 0));
}

/** Counts error spans, not attempts: one failed attempt can record several errors. */
export function recoveredLabel(errors: number): string {
  return `The run finished, but ${errors} ${errors === 1 ? "step" : "steps"} failed along the way`;
}

/** Short badge text for a finished run that had failed steps. */
export function failedStepsText(errors: number): string {
  return `${errors} failed ${errors === 1 ? "step" : "steps"}`;
}

/** Red "N failed steps" label for a run that finished even though some steps failed. */
export function RecoveredBadge({ tries, tone = "light" }: { tries: number; tone?: "light" | "dark" }) {
  if (tries <= 0) return null;
  const label = recoveredLabel(tries);
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest",
        tone === "dark" ? "border-[#FF8A8A]/60 text-[#FF8A8A]" : "border-destructive/50 text-destructive",
      )}
    >
      <RotateCcw aria-hidden className="size-3" />
      {failedStepsText(tries)}
    </span>
  );
}
