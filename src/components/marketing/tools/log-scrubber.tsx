"use client";

import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { KINDS, scrub, type FindingKind, type MaskStyle } from "@/lib/tools/log-scrubber";
import { Bench, buttonClass, CopyButton, emptyClass, ghostClass, labelClass, TextArea } from "./dark-ui";
import { sampleLeakyLog } from "./samples";

const secretKinds = new Set(KINDS.filter((k) => k.group === "secret").map((k) => k.kind));
const markClass = { secret: "bg-[#f4d44d] text-[#090909]", personal: "bg-[#eceae3] text-[#090909]" } as const;

export function LogScrubber() {
  const [text, setText] = useState("");
  const [style, setStyle] = useState<MaskStyle>("labels");
  const [skip, setSkip] = useState<FindingKind[]>([]);
  const deferred = useDeferredValue(text);
  const result = useMemo(() => (deferred.trim() ? scrub(deferred.slice(0, 2_000_000), { style, skip }) : null), [deferred, style, skip]);
  const found = result ? KINDS.filter((k) => result.counts[k.kind]) : [];
  const total = result?.findings.length ?? 0;
  const hidden = result ? result.findings.filter((f) => !skip.includes(f.kind)).length : 0;

  function toggle(kind: FindingKind) {
    setSkip((s) => (s.includes(kind) ? s.filter((k) => k !== kind) : [...s, kind]));
  }

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result.text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "scrubbed.txt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Bench>
      <div className="space-y-8">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <TextArea label="Prompt, trace or log" value={text} onChange={setText} rows={16} mono placeholder="Paste anything you are about to share: a prompt, a trace, a log or an error." hint="Nothing is uploaded. Every check runs in your browser." />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={buttonClass} onClick={() => { setSkip([]); setText(sampleLeakyLog); }}>Try a sample</button>
              <button type="button" className={ghostClass} onClick={() => setText("")} disabled={!text}>Clear</button>
            </div>
          </div>
          <div className="min-w-0">
            <p className={labelClass}>What it found</p>
            <pre aria-label="Your text with findings marked" tabIndex={0} className="mt-2 h-[26rem] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] border-2 border-[#eceae3] bg-[#090909] p-3 font-mono text-[13px] leading-6 text-[#eceae3]/80">
              {result ? highlight(deferred, result.findings, skip) : <span className="text-[#eceae3]/35">Secrets are marked in yellow, personal data in cream.</span>}
            </pre>
            <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs leading-5 text-[#eceae3]/60">
              <span><span className="mr-1.5 inline-block size-2.5 bg-[#f4d44d] align-middle" />Keys and secrets</span>
              <span><span className="mr-1.5 inline-block size-2.5 bg-[#eceae3] align-middle" />Personal data</span>
            </p>
          </div>
        </div>

        <div aria-live="polite">
          {!result ? (
            <p className={emptyClass}>Paste text, or try the sample. Keys, tokens, passwords, emails, phone numbers, card numbers and IP addresses are marked, counted and hidden in a copy you can share.</p>
          ) : total === 0 ? (
            <div className="border-2 border-[#eceae3] p-6">
              <p className="font-medium">Nothing found.</p>
              <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">No keys, tokens or personal data this tool knows about. Names and street addresses are not checked, so read it once before you share.</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b-2 border-[#eceae3]/30 pb-5">
                <p>
                  <span className="font-pixel text-[clamp(2.2rem,4vw,3.2rem)] leading-none tracking-[-0.06em]">{hidden}</span>
                  <span className="ml-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">{hidden === 1 ? "thing hidden" : "things hidden"}{hidden < total ? ` of ${total} found` : ""}</span>
                </p>
                <div role="radiogroup" aria-label="How hidden text looks" className="flex border-2 border-[#eceae3]">
                  {(["labels", "stars"] as const).map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={style === s} onClick={() => setStyle(s)} className={`min-h-11 px-4 font-mono text-[12px] ${style === s ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/75 hover:text-[#eceae3]"}`}>
                      {s === "labels" ? "[EMAIL_1]" : "******"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className={labelClass}>Tap a kind to keep it in the copy</p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {found.map((k) => {
                    const on = !skip.includes(k.kind);
                    return (
                      <li key={k.kind}>
                        <button type="button" aria-pressed={on} onClick={() => toggle(k.kind)} className={`flex min-h-11 items-center gap-2 border-2 px-3 text-sm transition-colors ${on ? "border-[#eceae3] text-[#eceae3]" : "border-[#eceae3]/30 text-[#eceae3]/45 line-through"}`}>
                          <span aria-hidden className={`size-2.5 ${on ? (secretKinds.has(k.kind) ? "bg-[#f4d44d]" : "bg-[#eceae3]") : "border border-[#eceae3]/45"}`} />
                          {k.label}
                          <span className="font-mono text-xs text-[#eceae3]/60">×{result.counts[k.kind]}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="space-y-4">
                <TextArea label="Safe copy to share" value={result.text} onChange={() => {}} rows={10} mono />
                <div className="flex flex-wrap items-center gap-3">
                  <CopyButton text={result.text} label="Copy safe copy" />
                  <button type="button" className={buttonClass} onClick={download}>Download</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Bench>
  );
}

function highlight(text: string, findings: { kind: FindingKind; start: number; end: number }[], skip: FindingKind[]) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const f of findings.slice(0, 5000)) {
    parts.push(text.slice(at, f.start));
    const value = text.slice(f.start, f.end);
    parts.push(skip.includes(f.kind) ? value : <mark key={f.start} className={markClass[secretKinds.has(f.kind) ? "secret" : "personal"]}>{value}</mark>);
    at = f.end;
  }
  parts.push(text.slice(at));
  return parts;
}
