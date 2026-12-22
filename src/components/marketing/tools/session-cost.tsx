"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { addFiles, analyzeSession, type Agent } from "@/lib/tools/session-cost";
import { formatTokens, money } from "@/lib/tools/models";
import { formatMs } from "@/lib/tools/log-checker";
import { DCaption, DStat, DStatGrid, DTableFrame, DTag, DTextArea, ToolPanel, dButton, dGhost, dTd, dTh } from "./dark-widgets";
import { sampleSession } from "./samples";

const agentLabel: Record<Agent, string> = { "claude-code": "Claude Code session", codex: "Codex session", unknown: "Not a session file" };
const MAX_BYTES = 40_000_000;

export function SessionCost() {
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState("");
  const deferred = useDeferredValue(text);
  const report = useMemo(() => analyzeSession(deferred), [deferred]);
  const t = report.totals;
  const hasInput = text.trim().length > 0;
  const topCost = Math.max(0.000001, ...report.turns.map((turn) => turn.cost));
  const input = t.freshInput + t.cacheRead + t.cacheWrite;

  async function onFiles(list: FileList | null) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    const size = files.reduce((sum, f) => sum + f.size, 0);
    if (size > MAX_BYTES) {
      setFileNote("Those files are over 40 MB together. Open one session at a time.");
      return;
    }
    try {
      const parts = await Promise.all(files.map((f) => f.text()));
      const joined = addFiles(text, parts);
      const name = files.length === 1 ? files[0].name : `${files.length} files`;
      setText(joined);
      setFileNote(!text || !joined.startsWith(text) ? `Loaded ${name}` : joined === text ? "Nothing new in that file" : `Added ${name} to the open session`);
    } catch {
      setFileNote("Could not read that file.");
    }
  }

  return (
    <ToolPanel label="Coding agent session cost">
      <div className="space-y-10">
        <div className="space-y-4">
          {text.length > 200_000 ? (
            <p className="border-2 border-[#eceae3]/35 p-6 text-sm leading-6 text-[#eceae3]/75">A large session is loaded ({formatTokens(text.length)} characters). It is too big to show here, but every line is counted below.</p>
          ) : (
          <DTextArea
            label="Open or paste a session file"
            value={text}
            onChange={setText}
            rows={10}
            placeholder={'Claude Code: .claude/projects/<project>/<session>.jsonl in your home folder\nCodex: .codex/sessions/<year>/<month>/<day>/rollout-….jsonl\n\n{"type":"assistant","message":{"model":"claude-sonnet-4-6","usage":{…}}}'}
            hint="Nothing is uploaded. The file is read in your browser and gone when you close the tab."
          />
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className={`${dButton} inline-flex cursor-pointer items-center`}>
              Open session files
              <input type="file" multiple accept=".jsonl,.json,.ndjson,.record,text/*,application/json" className="sr-only" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
            </label>
            <button type="button" className={dButton} onClick={() => { setText(sampleSession); setFileNote("Loaded an example session"); }}>Try an example</button>
            <button type="button" className={dGhost} onClick={() => { setText(""); setFileNote(""); }} disabled={!hasInput}>Clear</button>
            {fileNote ? <span className="text-xs text-[#eceae3]/65" role="status">{fileNote}</span> : null}
          </div>
        </div>

        {!hasInput ? (
          <p className="border-2 border-dashed border-[#eceae3]/35 p-6 text-sm leading-6 text-[#eceae3]/70">Open a session file, or try the example. You will see what each prompt cost, which models and tools it used, and where the money went.</p>
        ) : report.turns.length === 0 ? (
          <div role="status" className="border-2 border-[#eceae3]/35 p-6">
            <p className="font-medium">{report.agent === "unknown" ? "This does not look like a Claude Code or Codex session file." : "No model calls found in this session."}</p>
            <p className="mt-2 text-sm leading-6 text-[#eceae3]/70">Session files are JSON lines: one object per line, ending in .jsonl. Open the file itself rather than copying text from the terminal.</p>
          </div>
        ) : (
          <>
            <DStatGrid label="Session summary">
              <DStat focus label="API cost" value={money(t.cost)} note={`${agentLabel[report.agent]}, ${report.turns.length} prompts, ${t.calls} model calls${t.unpricedCalls ? `, ${t.unpricedCalls} calls on models we have no price for` : ""}`} />
              <DStat label="Time" value={t.startedAt !== undefined && t.endedAt !== undefined ? formatMs(t.endedAt - t.startedAt) : "Unknown"} note="First prompt to last step" />
              <DStat label="Tokens" value={formatTokens(input + t.output)} note={`${formatTokens(input)} in (${formatTokens(t.cacheRead)} from cache), ${formatTokens(t.output)} out`} />
              <DStat label="Tool calls" value={String(t.tools)} note={t.failedTools ? `${t.failedTools} failed` : "None failed"} />
            </DStatGrid>

            {report.findings.length ? (
              <div>
                <DCaption>Where the money went</DCaption>
                <ul className="mt-4 grid gap-3 md:grid-cols-2">
                  {report.findings.map((f) => (
                    <li key={f.id} className="border-2 border-[#eceae3]/35 p-4 md:p-5">
                      <p className="font-medium">{f.title}</p>
                      <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">{f.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div>
              <DCaption>Cost per prompt</DCaption>
              <div className="mt-4">
                <DTableFrame label="Cost of each prompt in the session">
                  <table className="w-full min-w-[720px] border-collapse">
                    <thead>
                      <tr>
                        <th className={dTh}>#</th>
                        <th className={dTh}>Prompt</th>
                        <th className={`${dTh} text-right`}>Model calls</th>
                        <th className={dTh}>Tools</th>
                        <th className={`${dTh} text-right`}>Tokens in / out</th>
                        <th className={dTh}>Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.turns.slice(0, 400).map((turn) => (
                        <tr key={turn.index} className={turn.cost === topCost && report.turns.length > 1 ? "bg-[#eceae3]/10" : ""}>
                          <td className={`${dTd} tabular-nums text-[#eceae3]/55`}>{turn.index + 1}</td>
                          <td className={`${dTd} max-w-[300px] break-words`}>{turn.prompt.slice(0, 140) || <span className="text-[#eceae3]/45">(no prompt text)</span>}{turn.prompt.length > 140 ? "…" : ""}</td>
                          <td className={`${dTd} text-right tabular-nums`}>{turn.calls.length}</td>
                          <td className={dTd}>{turn.tools.length}{turn.failedTools ? <> <DTag tone="strong">{turn.failedTools} failed</DTag></> : null}</td>
                          <td className={`${dTd} text-right tabular-nums`}>{formatTokens(turn.freshInput + turn.cacheRead + turn.cacheWrite)} / {formatTokens(turn.output)}</td>
                          <td className={`${dTd} min-w-[140px]`}>
                            <span className="tabular-nums">{money(turn.cost)}{turn.unpriced ? " +?" : ""}</span>
                            <span className="mt-1 block h-1.5 bg-[#eceae3]/15" aria-hidden="true"><span className="block h-full bg-[#eceae3]" style={{ width: `${Math.max(2, Math.round((turn.cost / topCost) * 100))}%` }} /></span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DTableFrame>
                {report.turns.length > 400 ? <p className="mt-2 text-xs text-[#eceae3]/65">Showing the first 400 of {report.turns.length} prompts. The totals cover all of them.</p> : null}
              </div>
            </div>

            <div className="grid gap-8 md:grid-cols-2">
              <div>
                <DCaption>Models</DCaption>
                <div className="mt-4">
                  <DTableFrame label="Cost by model">
                    <table className="w-full border-collapse">
                      <thead><tr><th className={dTh}>Model</th><th className={`${dTh} text-right`}>Calls</th><th className={`${dTh} text-right`}>Cost</th></tr></thead>
                      <tbody>
                        {report.models.map((m) => (
                          <tr key={m.model}>
                            <td className={`${dTd} break-all`}>{m.model}<span className="block text-[11px] text-[#eceae3]/55">{m.pricedAs ? `Priced as ${m.pricedAs}` : "No list price yet, not counted"}</span></td>
                            <td className={`${dTd} text-right tabular-nums`}>{m.calls}</td>
                            <td className={`${dTd} text-right tabular-nums`}>{m.pricedAs ? money(m.cost) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DTableFrame>
                </div>
              </div>
              <div>
                <DCaption>Tools used most</DCaption>
                <div className="mt-4">
                  <DTableFrame label="Tool calls by tool">
                    <table className="w-full border-collapse">
                      <thead><tr><th className={dTh}>Tool</th><th className={`${dTh} text-right`}>Calls</th></tr></thead>
                      <tbody>
                        {report.toolCounts.slice(0, 8).map((tool) => (
                          <tr key={tool.name}><td className={`${dTd} break-all`}>{tool.name}</td><td className={`${dTd} text-right tabular-nums`}>{tool.count}</td></tr>
                        ))}
                        {report.toolCounts.length === 0 ? <tr><td className={`${dTd} text-[#eceae3]/55`} colSpan={2}>No tool calls</td></tr> : null}
                      </tbody>
                    </table>
                  </DTableFrame>
                </div>
              </div>
            </div>
            {report.skippedLines ? <p className="text-xs text-[#eceae3]/65">{report.skippedLines} line{report.skippedLines === 1 ? " was" : "s were"} not JSON and were skipped.</p> : null}
          </>
        )}
      </div>
    </ToolPanel>
  );
}
