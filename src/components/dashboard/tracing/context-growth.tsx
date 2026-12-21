import { contextGrowth, growthBars } from "@/lib/trace-context-growth";
import { compactNumber, stepKind } from "./format";

/** Keeps the strip inside its column: past this many calls, neighbouring calls share a bar. */
const MAX_BARS = 120;

type Step = { spanId: string; spanType: string; createdAt: string; inputTokens?: number };

/** Input tokens per model call as a bar strip; calls past 2x the first call's input are marked. Hidden on phones, where the steps list needs the room. */
export function ContextGrowth({ spans }: { spans: Step[] }) {
  const points = contextGrowth(spans.filter((span) => stepKind(span.spanType) === "llm"));
  if (points.length === 0) return null;
  const max = Math.max(...points.map((point) => point.inputTokens));
  const grown = points.filter((point) => point.grown).length;
  const last = points[points.length - 1];
  const bars = growthBars(points, MAX_BARS);
  return (
    <div className="shrink-0 border-b border-[#1F242C] px-3 py-2 max-sm:hidden" data-testid="context-growth">
      <p className="text-[11px] text-[#8B93A1]">
        Context growth: {compactNumber(points[0].inputTokens)} to {compactNumber(last.inputTokens)} input tokens across {points.length} calls
        {grown > 0 ? <span className="text-[#F4D44D]"> ({grown} over 2x the first call)</span> : null}
      </p>
      <div role="img" aria-label={`Input tokens per model call, ${points.length} calls, last call ${last.ratio.toFixed(1)} times the first`} className="mt-1 flex h-8 items-end gap-px overflow-hidden">
        {bars.map((bar) => (
          <span key={bar.spanId} title={bar.calls === 1 ? `Call ${bar.firstIndex + 1}: ${bar.inputTokens} input tokens` : `Calls ${bar.firstIndex + 1} to ${bar.firstIndex + bar.calls}: up to ${bar.inputTokens} input tokens`}
            className="min-w-0 flex-1" style={{ height: `${Math.max(6, (bar.inputTokens / max) * 100)}%`, background: bar.grown ? "#F4D44D" : "#4A5260" }} />
        ))}
      </div>
    </div>
  );
}
