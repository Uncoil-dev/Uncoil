import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/** A completed run that counted error spans got there through a retry. */
export function recoveredTries(run: { status?: string; errorCount?: number } | null | undefined): number {
  if (!run || run.status !== "completed") return 0;
  return Math.max(0, Math.floor(Number(run.errorCount) || 0));
}

export function recoveredLabel(tries: number): string {
  return `${tries} failed ${tries === 1 ? "try" : "tries"}, then succeeded`;
}

/** Neutral "Recovered" label for a run that failed, retried and then succeeded. */
export function RecoveredBadge({ tries, tone = "light" }: { tries: number; tone?: "light" | "dark" }) {
  if (tries <= 0) return null;
  const label = recoveredLabel(tries);
  return (
    <span
      title={label}
      aria-label={`Recovered: ${label}`}
      className={cn(
        "inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest",
        tone === "dark" ? "border-[#eceae3]/30 text-[#eceae3]" : "border-black/20 text-black/70",
      )}
    >
      <RotateCcw aria-hidden className="size-3" />
      Recovered
    </span>
  );
}
