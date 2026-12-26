"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { compareRules, diffPrompts, diffStats, type RuleChange } from "@/lib/tools/prompt-diff";
import { getModel, models, money, oneCallCost } from "@/lib/tools/models";
import { countFor } from "@/lib/tools/tokens";
import { Badge, Bench, buttonClass, Caption, emptyClass, ghostClass, Metric, MetricGrid, NumberField, SelectModel, TextArea } from "./dark-ui";
import { useTokenizer } from "./use-tokenizer";
import { samplePromptV1, samplePromptV2 } from "./samples";

const LIMIT = 200_000;
const fmt = (n: number) => n.toLocaleString("en-US");
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : "0");
const signedMoney = (n: number) => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : "$0");

const ruleLabel: Record<RuleChange["kind"], { badge: string; tone: "problem" | "tip" | "ok"; note: string }> = {
  removed: { badge: "Dropped", tone: "problem", note: "This instruction is gone from the new prompt. Check the agent still does it." },
  reworded: { badge: "Reworded", tone: "tip", note: "Same rule, new words. Small wording changes can still change behaviour." },
  added: { badge: "New", tone: "ok", note: "A new instruction. Test the cases it is meant to catch." },
};

export function PromptDiff() {
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [modelId, setModelId] = useState("claude-sonnet-5-6");
  const [reply, setReply] = useState(300);
  const [calls, setCalls] = useState(100_000);
  const { tokenizer, status } = useTokenizer();
  const a = useDeferredValue(before.slice(0, LIMIT));
  const b = useDeferredValue(after.slice(0, LIMIT));
  const model = getModel(modelId) ?? models[0];

  const parts = useMemo(() => diffPrompts(a, b), [a, b]);
  const rules = useMemo(() => compareRules(a, b), [a, b]);
  const stats = diffStats(parts);
  const tokensA = countFor(model.family, a, tokenizer ? tokenizer.count(a) : null).tokens;
  const tokensB = countFor(model.family, b, tokenizer ? tokenizer.count(b) : null).tokens;
  const callA = oneCallCost(model, tokensA, reply);
  const callB = oneCallCost(model, tokensB, reply);
  const monthly = (callB - callA) * calls;
  const empty = !a.trim() || !b.trim();
  const dropped = rules.filter((r) => r.kind === "removed").length;

  return (
    <Bench>
      <div className="space-y-10">
        <div className="space-y-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <TextArea label="Old prompt" value={before} onChange={setBefore} rows={14} placeholder="Paste the prompt you have now…" />
            <TextArea label="New prompt" value={after} onChange={setAfter} rows={14} placeholder="Paste the version you want to ship…" />
          </div>
          <p className="text-xs leading-5 text-[#eceae3]/60">
            {status === "failed" ? "The OpenAI tokenizer could not load, so token counts are rough estimates. " : "Token counts use the real OpenAI tokenizer; other model families are scaled estimates. "}
            Nothing you paste leaves this page.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonClass} onClick={() => { setBefore(samplePromptV1); setAfter(samplePromptV2); }}>Try a sample</button>
            <button type="button" className={ghostClass} onClick={() => { setBefore(after); setAfter(before); }} disabled={!before && !after}>Swap</button>
            <button type="button" className={ghostClass} onClick={() => { setBefore(""); setAfter(""); }} disabled={!before && !after}>Clear</button>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <SelectModel label="Price it on" value={modelId} onChange={setModelId} />
          <NumberField label="Expected reply (tokens)" value={reply} onChange={(v) => setReply(Math.max(0, v))} step={50} hint="Output is priced separately." />
          <NumberField label="Calls per month" value={calls} onChange={(v) => setCalls(Math.max(0, v))} step={10000} hint="To work out the monthly change." />
        </div>

        {empty ? (
          <p className={emptyClass}>Paste both versions of a prompt, or try the sample, to see every changed word, the instructions that were dropped and what the change costs.</p>
        ) : (
          <>
            <MetricGrid label="What the change does">
              <Metric strong label="Instructions dropped" value={fmt(dropped)} note={dropped ? "Rules in the old prompt with no match in the new one." : "Every rule in the old prompt is still there."} />
              <Metric label="Cost change per month" value={signedMoney(monthly)} note={`${fmt(calls)} calls on ${model.name}`} />
              <Metric label="Prompt tokens" value={signed(tokensB - tokensA)} note={`${fmt(tokensA)} → ${fmt(tokensB)} tokens per call`} />
              <Metric label="Words changed" value={`+${fmt(stats.added)} / −${fmt(stats.removed)}`} note={`Cost per call ${money(callA)} → ${money(callB)}`} />
            </MetricGrid>

            <div>
              <Caption>Instructions that changed</Caption>
              <ul className="mt-4 space-y-3">
                {rules.length === 0 ? (
                  <li className="border-2 border-[#eceae3] p-4 text-sm leading-6 md:p-5">No instruction lines (must, never, always, don&apos;t, only) were added, dropped or reworded.</li>
                ) : null}
                {rules.map((r, i) => (
                  <li key={i} className="border-2 border-[#eceae3] p-4 md:p-5">
                    <div className="flex flex-wrap items-center gap-3">
                      <Badge tone={ruleLabel[r.kind].tone}>{ruleLabel[r.kind].badge}</Badge>
                      <p className="min-w-0 font-medium">{r.kind === "added" ? r.after : r.before}</p>
                    </div>
                    {r.kind === "reworded" ? <p className="mt-2 text-sm leading-6"><span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#eceae3]/60">Now: </span>{r.after}</p> : null}
                    <p className="mt-2 text-sm leading-6 text-[#eceae3]/70">{ruleLabel[r.kind].note}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <Caption>Every word that changed</Caption>
                <span className="font-mono text-[11px] text-[#eceae3]/70"><span className="bg-[#eceae3] px-1 text-[#090909]">added</span> <span className="ml-3 border border-[#eceae3]/45 px-1 text-[#eceae3]/55">removed</span></span>
              </div>
              <div role="region" aria-label="Word by word changes" tabIndex={0} className="mt-4 max-h-[32rem] overflow-auto border-2 border-[#eceae3] p-4 md:p-5">
                <p className="whitespace-pre-wrap break-words font-mono text-[13px] leading-7">
                  {parts.map((p, i) =>
                    p.kind === "same" ? (
                      <span key={i}>{p.text}</span>
                    ) : p.kind === "added" ? (
                      <ins key={i} className="bg-[#eceae3] px-0.5 text-[#090909] [box-decoration-break:clone] [text-decoration:none]">{p.text}</ins>
                    ) : (
                      <del key={i} className="border border-[#eceae3]/45 px-0.5 text-[#eceae3]/55 [box-decoration-break:clone] [text-decoration:none]">{p.text}</del>
                    ),
                  )}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </Bench>
  );
}
