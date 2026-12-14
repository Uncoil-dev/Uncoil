"use client";

import { useEffect, useMemo, useRef } from "react";
import type { SpanTreeNode } from "@/lib/uncoil-ports/treeBuilding";
import type { FlowStep } from "@/lib/trace-flow";
import { flowBlocks, flowRounds, type BlockPart } from "@/lib/trace-rounds";
import { formatDuration } from "./format";
import { stepColor, TypeIcon, type ViewSpan } from "./trace-views";

type Props = {
  roots: SpanTreeNode[]; spans: Map<string, ViewSpan>; selectedId: string | null;
  isFailed: (span: ViewSpan) => boolean; onSelect: (id: string) => void;
};

/** Each click on a merged card or chip opens its next step, so every step stays reachable. */
const next = (ids: string[], selectedId: string | null) => ids[(ids.indexOf(selectedId ?? "") + 1) % ids.length]!;

function Chip({ part, selectedId, onSelect }: { part: BlockPart; selectedId: string | null; onSelect: (id: string) => void }) {
  const selected = selectedId !== null && part.spanIds.includes(selectedId);
  const runs = part.spanIds.length;
  return (
    <button type="button" onClick={() => onSelect(next(part.spanIds, selectedId))} aria-current={selected ? "true" : undefined}
      aria-label={`${part.name}, ${runs} ${runs === 1 ? "call" : "calls"}${part.failed ? `, ${part.failed} failed` : ""}`}
      className={`flex h-7 max-w-full items-center gap-1.5 border px-2 text-xs ${selected ? "border-[#F4D44D] text-white" : part.failed ? "border-[#7A3030] bg-[#2A1414] text-[#FF8A8A] hover:border-[#FF6B6B]" : "border-[#262C35] bg-[#161B22] text-[#C9CED6] hover:border-[#4A5260] hover:text-white"}`}>
      <TypeIcon type={part.type} failed={part.failed > 0} size={12} />
      <ToolName name={part.name} />
      {runs > 1 ? <span className="font-mono text-[10px] text-[#8B93A1]">×{runs}</span> : null}
      {part.failed ? <span className="font-mono text-[10px] font-semibold text-[#FF6B6B]">{part.failed} failed</span> : null}
    </button>
  );
}

/** MCP tools arrive as mcp__server__tool: show the tool, with its server quieter in front. */
function ToolName({ name }: { name: string }) {
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
  if (!tool) return <span className="truncate">{name}</span>;
  return <span className="truncate" title={name}><span className="text-[#8B93A1]">{server!.replace(/_/g, " ")} · </span>{tool}</span>;
}

/**
 * The Flow view: the run read top to bottom as agent-loop rounds (a model or agent step and the tools it called).
 * Back-to-back repeats fold into one block with a count, failures stand on their own in red.
 */
export function FlowStory({ roots, spans, selectedId, isFailed, onSelect }: Props) {
  const { blocks, end, startedAt } = useMemo(() => {
    const steps: FlowStep[] = [];
    const stack = [...roots];
    while (stack.length) {
      const node = stack.pop()!, span = spans.get(node.id);
      steps.push({ id: node.id, parentSpanId: node.parentSpanId, name: node.name, type: span?.spanType ?? node.type,
        startedAt: node.startTime.getTime(), latencyMs: Number(span?.latencyMs ?? 0), costUsd: Number(span?.costUsd ?? 0), failed: span ? isFailed(span) : false });
      stack.push(...node.children);
    }
    const { rounds, end } = flowRounds(steps);
    return { blocks: flowBlocks(rounds), end, startedAt: Math.min(...steps.map((step) => step.startedAt)) };
  }, [roots, spans, isFailed]);
  const failedIds = useMemo(() => blocks.flatMap((block) => block.slots.flatMap((slot) => [slot.head, ...slot.tools]))
    .flatMap((part) => (part?.failed ? part.spanIds.filter((id) => { const span = spans.get(id); return span && isFailed(span); }) : [])), [blocks, spans, isFailed]);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const block = selectedId ? blocks.find((item) => item.spanIds.includes(selectedId)) : undefined;
    if (block) list.current?.querySelector(`[data-block="${block.key}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId, blocks]);
  const rounds = blocks.at(-1)?.last ?? 0;
  const steps = blocks.reduce((sum, block) => sum + block.steps, 0);
  const at = (time: number) => (time - startedAt > 0 ? `+${formatDuration(time - startedAt)}` : "0 s");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#1F242C] px-3 py-1.5 text-xs text-[#8B93A1]">
        <span><span className="text-white">{rounds}</span> {rounds === 1 ? "round" : "rounds"} · <span className="text-white">{steps}</span> steps · repeats folded</span>
        {failedIds.length ? (
          <button type="button" onClick={() => onSelect(next(failedIds, selectedId))}
            className="h-6 border border-[#7A3030] bg-[#2A1414] px-2 font-medium text-[#FF8A8A] hover:border-[#FF6B6B]">
            {failedIds.length === 1 ? "Go to the failure" : `Next failure (${failedIds.length})`}
          </button>
        ) : <span className="text-[#6B7380]">No failures</span>}
      </div>
      <ol ref={list} aria-label="Run flow" className="min-h-0 flex-1 overflow-auto py-2 pr-3">
        <Row time="0 s" dot="start"><span className="font-mono text-[11px] text-[#C9CED6]">Start</span></Row>
        {blocks.map((block, index) => {
          const failed = block.failed > 0;
          const lead = block.slots[0]!.tools[0] ?? block.slots[0]!.head!;
          const heads = block.slots.map((slot) => slot.head?.name ?? "");
          // A new caller (a different model or agent) opens a section; the same caller round after round is named once.
          const previous = blocks[index - 1]?.slots.at(-1)?.head?.name ?? "";
          const caller = block.slots[0]!.head;
          const opens = caller && (caller.name !== previous || index === 0);
          const selected = selectedId !== null && block.spanIds.includes(selectedId);
          return (
            <li key={block.key} data-block={block.key}>
              {opens ? (
                <Row time="" dot="none">
                  <button type="button" onClick={() => onSelect(next(caller.spanIds, selectedId))}
                    className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-[#E6E9EE] hover:underline">
                    <TypeIcon type={caller.type} size={14} /><span className="truncate">{caller.name}</span>
                    <span className="font-mono text-[10px] font-normal text-[#6B7380]">calls</span>
                  </button>
                </Row>
              ) : null}
              <Row time={at(block.startedAt)} dot={failed ? "failed" : lead.type} selected={selected} failed={failed}>
                <span className="w-12 shrink-0 pt-1.5 font-mono text-[10px] text-[#6B7380]">
                  {block.first === block.last ? `#${block.first}` : `#${block.first}–${block.last}`}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  {block.repeats > 1 ? <span className="font-mono text-[11px] font-semibold text-white" title={`This ran ${block.repeats} times in a row`}>↻ {block.repeats}×</span> : null}
                  {block.slots.map((slot, position) => (
                    <span key={position} className="contents">
                      {position > 0 ? <span className="font-mono text-[10px] text-[#6B7380]">then</span> : null}
                      {slot.head && heads.some((name) => name !== heads[0]) ? <Chip part={slot.head} selectedId={selectedId} onSelect={onSelect} /> : null}
                      {slot.tools.map((tool) => <Chip key={`${tool.type}:${tool.name}`} part={tool} selectedId={selectedId} onSelect={onSelect} />)}
                      {!slot.tools.length && slot.head ? (
                        <button type="button" onClick={() => onSelect(next(slot.head!.spanIds, selectedId))} className="font-mono text-[11px] text-[#8B93A1] hover:text-white">answered, no tools</button>
                      ) : null}
                    </span>
                  ))}
                </span>
                <span className="shrink-0 pt-1.5 font-mono text-[10px] text-[#6B7380]">{formatDuration(block.endedAt - block.startedAt)}</span>
              </Row>
            </li>
          );
        })}
        <Row time={end ? at(end.startedAt) : ""} dot="start">
          {end ? (
            <button type="button" onClick={() => onSelect(end.id)} className={`font-mono text-[11px] hover:text-white ${selectedId === end.id ? "text-[#F4D44D]" : "text-[#C9CED6]"}`}>End · {end.name}</button>
          ) : <span className="font-mono text-[11px] text-[#C9CED6]">End</span>}
        </Row>
      </ol>
    </div>
  );
}

/** One line of the flow: time since start, a mark on the rail, then the content. */
function Row({ time, dot, selected = false, failed = false, children }: { time: string; dot: string; selected?: boolean; failed?: boolean; children: React.ReactNode }) {
  return (
    <div className={`grid min-h-9 grid-cols-[52px_16px_minmax(0,1fr)] items-stretch gap-x-2 sm:grid-cols-[64px_16px_minmax(0,1fr)] ${failed ? "bg-[#1C1012]" : ""}`}>
      <span className="pt-3 text-right font-mono text-[10px] leading-3 text-[#6B7380]">{time}</span>
      <span className="relative flex justify-center" aria-hidden="true">
        <span className="absolute inset-y-0 w-px bg-[#262C35]" />
        {dot === "none" ? null : dot === "start"
          ? <span className="relative mt-3 size-2.5 border border-[#8B93A1] bg-[#0E1115]" />
          : <span className="relative mt-3 size-2.5" style={{ background: stepColor(dot === "failed" ? "error" : dot, dot === "failed") }} />}
      </span>
      <div className={`flex min-w-0 items-start gap-2 border-l-2 py-1.5 pl-2 ${selected ? "border-[#F4D44D]" : "border-transparent"}`}>{children}</div>
    </div>
  );
}
