import { agentPrefixedName, formatDuration, parseTime, stepKind } from "@/components/dashboard/tracing/format";
import { buildSpanSearchItems, buildSpanTree } from "@/lib/uncoil-ports/treeBuilding";

export type RunSpan = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string; latencyMs?: number; toolName?: string; modelId?: string; traceName?: string;
  input?: string; errorType?: string; errorMessage?: string; metadata?: string; timedOut?: boolean;
};

export type StepRow = { id: string; name: string; kind: string; nested: boolean; left: number; width: number; duration: string; failed: boolean };

/** The name the trace view gives a step. */
export const stepName = (span: RunSpan) => agentPrefixedName(span.toolName || span.modelId || span.traceName || span.spanType, span.spanType, span.metadata);

/** ClickHouse times carry no time zone, so they are read as UTC, like everywhere else in the dashboard. */
export function isoTime(value: string) {
  const at = parseTime(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : value;
}

const MAX_ROWS = 7;

/**
 * A run's steps as bars, in the trace view's order and position. A run longer than seven steps keeps its first step and
 * five more, ending with the failed one when there is one; `more` counts the rest.
 */
export function runStepRows(spans: readonly RunSpan[], failedId?: string): { rows: StepRow[]; more: number } {
  // Steps that start in the same millisecond keep the order they come in, so the one that ended first goes first.
  const byLength = [...spans].sort((a, b) => (Number(a.latencyMs) || 0) - (Number(b.latencyMs) || 0));
  const { roots } = buildSpanTree(byLength.map((span) => ({
    spanId: span.spanId, parentSpanId: span.parentSpanId ?? "", spanType: span.spanType, createdAt: isoTime(span.createdAt),
    latencyMs: Number(span.latencyMs) || 0, costUsd: 0, name: stepName(span),
  })));
  const nodes = buildSpanSearchItems(roots).map((item) => item.node);
  const totalMs = Math.max(1, ...nodes.map((node) => node.startTimeSinceRootMs + (node.endTime ? node.endTime.getTime() - node.startTime.getTime() : 0)));
  const all = nodes.map((node): StepRow => {
    const ms = node.endTime ? node.endTime.getTime() - node.startTime.getTime() : 0;
    const left = Math.min(99.6, (node.startTimeSinceRootMs / totalMs) * 100);
    return {
      id: node.id, name: node.name, kind: stepKind(node.type), nested: node.depth > 0,
      left, width: Math.max(0.4, Math.min(100 - left, (ms / totalMs) * 100)), duration: formatDuration(ms), failed: node.id === failedId,
    };
  });
  if (all.length <= MAX_ROWS) return { rows: all, more: 0 };
  const from = Math.max(1, all.findIndex((row) => row.failed) - 4);
  const rows = [all[0], ...all.slice(from, from + 5)];
  return { rows, more: all.length - rows.length };
}
