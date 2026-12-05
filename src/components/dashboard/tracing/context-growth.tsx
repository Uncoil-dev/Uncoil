import { contextGrowth } from "@/lib/trace-context-growth";
import { compactNumber, stepKind } from "./format";

type Step = { spanId: string; spanType: string; createdAt: string; inputTokens?: number };

/** Input tokens per model call as a bar strip; calls past 2x the first call's input are marked. */
export function ContextGrowth({ spans }: { spans: Step[] }) {
  const points = contextGrowth(spans.filter((span) => stepKind(span.spanType) === "llm"));
  if (points.length === 0) return null;
  const max = Math.max(...points.map((point) => point.inputTokens));
  const grown = points.filter((point) => point.grown).length;
  const last = points[points.length - 1];
  return (
    <div className="shrink-0 border-b border-[#1F242C] px-3 py-2" data-testid="context-growth">
      <p className="text-[11px] text-[#8B93A1]">
        Context growth: {compactNumber(points[0].inputTokens)} to {compactNumber(last.inputTokens)} input tokens across {points.length} calls
        {grown > 0 ? <span className="text-[#F4D44D]"> ({grown} over 2x the first call)</span> : null}
      </p>
      <div role="img" aria-label={`Input tokens per model call, ${points.length} calls, last call ${last.ratio.toFixed(1)} times the first`} className="mt-1 flex h-8 items-end gap-px">
        {points.map((point) => (
          <span key={point.spanId} title={`Call ${point.index + 1}: ${point.inputTokens} input tokens`} className="min-w-px flex-1" style={{ height: `${Math.max(6, (point.inputTokens / max) * 100)}%`, background: point.grown ? "#F4D44D" : "#4A5260" }} />
        ))}
      </div>
    </div>
  );
}
