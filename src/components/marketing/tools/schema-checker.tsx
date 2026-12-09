"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { checkSchema, PROVIDERS, providerName, type Finding, type Provider, type Verdict } from "@/lib/tools/schema-checker";
import { CopyButton } from "./dark-ui";
import { DCaption, DTag, DTextArea, ToolPanel, dButton, dGhost } from "./dark-widgets";
import { sampleSchema } from "./samples";

const verdictText: Record<Verdict, string> = { pass: "Accepted", partial: "Accepted, parts ignored", fail: "Refused" };
const where: Record<Provider, string> = { openai: "strict mode", anthropic: "structured outputs", gemini: "response schema" };

function ProviderColumn({ provider, verdict, findings }: { provider: Provider; verdict: Verdict; findings: Finding[] }) {
  const fails = findings.filter((f) => f.level === "fail");
  const ignored = findings.filter((f) => f.level === "ignored");
  return (
    <div className="flex min-w-0 flex-col bg-[#090909] p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60">{providerName(provider)} · {where[provider]}</p>
      <p className={`mt-3 font-pixel text-[clamp(1.5rem,2.6vw,2.2rem)] leading-none tracking-[-0.06em] ${verdict === "fail" ? "line-through decoration-[#eceae3]/60 decoration-2" : ""}`}>{verdictText[verdict]}</p>
      <p className="mt-2 text-xs leading-5 text-[#eceae3]/60">{fails.length ? `${fails.length} ${fails.length === 1 ? "thing" : "things"} it refuses` : "Nothing it refuses"}{ignored.length ? `, ${ignored.length} it ignores` : ""}</p>
      <ul className="mt-4 space-y-3">
        {[...fails, ...ignored].slice(0, 40).map((f, i) => (
          <li key={i} className="border-t border-[#eceae3]/15 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <DTag tone={f.level === "fail" ? "strong" : "soft"}>{f.level === "fail" ? "Refused" : "Ignored"}</DTag>
              <span className="min-w-0 break-all font-mono text-[11px] text-[#eceae3]/60">{f.line ? `line ${f.line} · ` : ""}{f.path}</span>
            </div>
            <p className="mt-2 text-sm font-medium leading-6">{f.title}</p>
            <p className="text-sm leading-6 text-[#eceae3]/70">{f.fix}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SchemaChecker() {
  const [text, setText] = useState("");
  const deferred = useDeferredValue(text);
  const report = useMemo(() => (deferred.trim() ? checkSchema(deferred.slice(0, 500_000)) : null), [deferred]);
  const passing = report?.ok ? PROVIDERS.filter((p) => report.verdicts[p] !== "fail").length : 0;

  return (
    <ToolPanel label="Structured output schema checker">
      <div className="space-y-10">
        <div className="space-y-4">
          <DTextArea
            label="Paste your JSON schema or the whole request"
            value={text}
            onChange={setText}
            rows={14}
            placeholder={'A schema, or a request with response_format, output_config.format or responseJsonSchema, for example:\n{"type": "object", "properties": {"name": {"type": "string"}}}'}
            hint="Nothing is uploaded. Slightly broken JSON (single quotes, trailing commas) is repaired first."
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={dButton} onClick={() => setText(sampleSchema)}>Try a sample</button>
            <button type="button" className={dGhost} onClick={() => setText("")} disabled={!text}>Clear</button>
          </div>
        </div>

        {!report ? (
          <p className="border-2 border-dashed border-[#eceae3]/35 p-6 text-sm leading-6 text-[#eceae3]/70">Paste the schema you send for structured output. You will see whether OpenAI, Anthropic and Gemini accept it, the exact reason and line for each problem, and a fixed copy that works on all three.</p>
        ) : !report.ok ? (
          <div role="alert" className="border-2 border-[#eceae3]/35 p-6">
            <p className="font-medium">Could not read this.</p>
            <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">{report.error}</p>
          </div>
        ) : (
          <>
            <div role="region" aria-live="polite" aria-label="Result per provider">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <DCaption>Accepted by {passing} of 3</DCaption>
                <p className="font-mono text-[11px] text-[#eceae3]/55">{report.wrapper ? `Schema read from ${report.wrapper}` : "Read as a plain schema"}{report.repaired ? " · JSON repaired first" : ""}</p>
              </div>
              <div className="mt-4 grid gap-0.5 border-2 border-[#eceae3] bg-[#eceae3] lg:grid-cols-3">
                {PROVIDERS.map((p) => <ProviderColumn key={p} provider={p} verdict={report.verdicts[p]} findings={report.findings.filter((f) => f.provider === p)} />)}
              </div>
            </div>

            <div>
              <DCaption>Fixed copy for all three</DCaption>
              <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="min-w-0 border-2 border-[#f4d44d] bg-[#090909] shadow-[6px_6px_0_#f4d44d]">
                  <pre tabIndex={0} aria-label="Fixed schema" className="max-h-[420px] overflow-auto p-4 font-mono text-[12px] leading-5 text-[#eceae3]">{report.fixedText}</pre>
                </div>
                <div className="space-y-4">
                  <CopyButton text={report.fixedText} label="Copy fixed schema" />
                  {report.changes.length ? (
                    <ul className="space-y-2 text-sm leading-6 text-[#eceae3]/80">
                      {report.changes.map((c) => <li key={c} className="border-l-2 border-[#eceae3]/35 pl-3">{c}</li>)}
                    </ul>
                  ) : <p className="text-sm leading-6 text-[#eceae3]/70">Nothing needed changing.</p>}
                  {report.stillFails.length ? (
                    <div className="border-2 border-[#eceae3]/35 p-4">
                      <p className="text-sm font-medium">Still needs a hand edit</p>
                      <ul className="mt-2 space-y-1 text-sm leading-6 text-[#eceae3]/75">
                        {report.stillFails.slice(0, 10).map((f, i) => <li key={i}>{providerName(f.provider)}: {f.title}. {f.fix}</li>)}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </ToolPanel>
  );
}
