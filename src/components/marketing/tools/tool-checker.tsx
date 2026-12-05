"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { checkTools, type Level } from "@/lib/tools/tool-checker";
import { heuristicTokens } from "@/lib/tools/tokens";
import { DCaption, DStat, DStatGrid, DTableFrame, DTag, DTextArea, ToolPanel, dButton, dGhost, dTd, dTh } from "./dark-widgets";
import { useTokenizer } from "./use-tokenizer";
import { sampleTools } from "./samples";

const tone: Record<Level, "strong" | "soft"> = { error: "strong", warning: "soft", tip: "soft" };
const levelLabel: Record<Level, string> = { error: "Fix", warning: "Should fix", tip: "Nice to fix" };
const formatName = { openai: "OpenAI", "openai-responses": "OpenAI Responses", anthropic: "Anthropic", mcp: "MCP", gemini: "Gemini", unknown: "Unknown" } as const;

export function ToolChecker() {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Level | "all">("all");
  const { tokenizer } = useTokenizer();
  const deferred = useDeferredValue(text);
  const report = useMemo(() => (deferred.trim() ? checkTools(deferred.slice(0, 1_000_000), tokenizer ? tokenizer.count : heuristicTokens) : null), [deferred, tokenizer]);

  const counts = report?.ok ? { error: report.issues.filter((i) => i.level === "error").length, warning: report.issues.filter((i) => i.level === "warning").length, tip: report.issues.filter((i) => i.level === "tip").length } : null;
  const issues = report?.ok ? report.issues.filter((i) => filter === "all" || i.level === filter) : [];

  return (
    <ToolPanel label="Tool definition checker">
    <div className="space-y-10">
      <div className="space-y-4">
        <DTextArea
          label="Paste your tool definitions (JSON)"
          value={text}
          onChange={setText}
          rows={14}
          placeholder={'An array of tools in OpenAI, Anthropic, MCP or Gemini format, for example:\n[{"name": "get_weather", "description": "…", "input_schema": {…}}]'}
          hint="Nothing is uploaded. Slightly broken JSON (single quotes, trailing commas) is repaired for you."
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={dButton} onClick={() => setText(sampleTools)}>Try an example with mistakes</button>
          <button type="button" className={dGhost} onClick={() => setText("")} disabled={!text}>Clear</button>
        </div>
      </div>

      {!report ? (
        <p className="border-2 border-dashed border-[#eceae3]/35 p-6 text-sm leading-6 text-[#eceae3]/70">Paste the tools array you send to the model. You will get a score, a list of problems in plain words, and how many tokens the definitions cost on every call.</p>
      ) : !report.ok ? (
        <div role="alert" className="border-2 border-[#eceae3]/35 p-6">
          <p className="font-medium">Could not read this.</p>
          <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">{report.error}</p>
        </div>
      ) : (
        <>
          <DStatGrid label="Tool definition summary">
            <DStat focus={report.score < 70} label="Score" value={`${report.score} / 100`} note={report.score >= 90 ? "Looks solid" : report.score >= 70 ? "Good, with things to tidy" : "Likely to cause wrong tool calls"} />
            <DStat label="Problems" value={`${counts?.error ?? 0} fix · ${counts?.warning ?? 0} should fix`} note={`${counts?.tip ?? 0} small suggestions`} />
            <DStat label="Tools read" value={String(report.tools.length)} note={`Format: ${report.formats.map((f) => formatName[f]).join(", ")}${report.repaired ? ". The JSON was repaired first." : ""}`} />
            <DStat label="Cost on every call" value={`${report.totalTokens.toLocaleString("en-US")} tokens`} note="Definitions are sent with each request" />
          </DStatGrid>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <DCaption>What to fix</DCaption>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter problems">
                {(["all", "error", "warning", "tip"] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`min-h-11 border-2 border-[#eceae3] px-3 font-mono text-[11px] uppercase tracking-[0.1em] ${filter === f ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"}`}>
                    {f === "all" ? `All (${report.issues.length})` : `${levelLabel[f]} (${counts?.[f] ?? 0})`}
                  </button>
                ))}
              </div>
            </div>
            <ul className="mt-4 space-y-3">
              {issues.length === 0 ? <li className="border-2 border-[#eceae3]/35 p-5 text-sm">{report.issues.length === 0 ? "No problems found. Nice work." : "Nothing in this group."}</li> : null}
              {issues.slice(0, 200).map((i, idx) => (
                <li key={idx} className="border-2 border-[#eceae3]/35 p-4 md:p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <DTag tone={tone[i.level]}>{levelLabel[i.level]}</DTag>
                    <p className="font-medium">{i.title}</p>
                    {i.tool ? <span className="ml-auto font-mono text-xs text-[#eceae3]/60">{i.tool}{i.path ? ` · ${i.path}` : ""}</span> : null}
                  </div>
                  <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">{i.detail}</p>
                  <p className="mt-2 text-sm leading-6"><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/55">Fix </span>{i.fix}</p>
                </li>
              ))}
            </ul>
            {issues.length > 200 ? <p className="mt-2 text-xs text-[#eceae3]/65">Showing the first 200 of {issues.length}.</p> : null}
          </div>

          <div>
            <DCaption>Your tools</DCaption>
            <div className="mt-4">
              <DTableFrame label="Tools found">
                <table className="w-full min-w-[520px] border-collapse">
                  <thead><tr><th className={dTh}>Tool</th><th className={dTh}>Format</th><th className={`${dTh} text-right`}>Parameters</th><th className={`${dTh} text-right`}>Required</th><th className={`${dTh} text-right`}>Tokens</th></tr></thead>
                  <tbody>
                    {report.tools.slice(0, 200).map((t, i) => (
                      <tr key={`${t.name}-${i}`}>
                        <td className={`${dTd} break-words`}>{t.name}</td>
                        <td className={dTd}>{formatName[t.format]}</td>
                        <td className={`${dTd} text-right tabular-nums`}>{t.parameters}</td>
                        <td className={`${dTd} text-right tabular-nums`}>{t.required}</td>
                        <td className={`${dTd} text-right tabular-nums`}>{t.tokens.toLocaleString("en-US")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DTableFrame>
            </div>
          </div>
        </>
      )}
    </div>
    </ToolPanel>
  );
}
