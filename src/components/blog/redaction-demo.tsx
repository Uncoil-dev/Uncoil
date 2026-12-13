"use client";

import { useState } from "react";

export type DemoField = { key: string; value: string; sensitive?: boolean };

const MODES = [
  { id: "raw", label: "Store as is", verdict: "Everything is debuggable, and the card number now sits in your trace store." },
  { id: "field", label: "Redact fields", verdict: "Only the sensitive values are masked. The span still explains what the tool did and why." },
  { id: "span", label: "Drop the span", verdict: "Nothing sensitive is stored, and nothing is left to explain the failure either." },
] as const;
type Mode = (typeof MODES)[number]["id"];

/** What a stored span looks like under each privacy choice, so the cost of each is visible side by side. */
export function storedValue(field: DemoField, mode: Mode): string | null {
  if (mode === "span") return null;
  if (mode === "field" && field.sensitive) return "[redacted]";
  return field.value;
}

/** Pick a privacy choice and see the span your trace store would keep. */
export function RedactionDemo({ title, fields }: { title: string; fields: DemoField[] }) {
  const [mode, setMode] = useState<Mode>("field");
  const active = MODES.find((m) => m.id === mode) ?? MODES[1];

  return (
    <figure className="blog-wide not-prose my-14 border-2 border-[#090909] bg-[#eceae3] text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <div className="flex flex-wrap items-center gap-3 border-b-2 border-[#090909] px-4 py-3 md:px-6">
        <p className="m-0 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] leading-none tracking-[-0.04em]">{title}</p>
        <div role="radiogroup" aria-label="Privacy choice" className="ml-auto flex flex-wrap border-2 border-[#090909]">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={m.id === mode}
              onClick={() => setMode(m.id)}
              className={`min-h-9 px-3 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${m.id === mode ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <pre className="m-0 min-h-[15rem] overflow-x-auto bg-[#090909] px-5 py-4 font-mono text-[12px] leading-[1.75] text-[#eceae3]" aria-live="polite">
          {mode === "span" ? (
            <span className="text-[#eceae3]/45">{"// span not stored\n// the tool call, its arguments and its result are gone"}</span>
          ) : (
            <>
              {"{\n"}
              {fields.map((f) => {
                const v = storedValue(f, mode);
                const masked = v === "[redacted]";
                return (
                  <span key={f.key} className="block">
                    {"  "}
                    <span className="text-[#eceae3]/55">&quot;{f.key}&quot;</span>: {masked ? <span className="bg-[#f4d44d] px-1 text-[#090909]">{v}</span> : <span className={f.sensitive ? "underline decoration-[#f4d44d] decoration-2 underline-offset-4" : ""}>{v}</span>},
                  </span>
                );
              })}
              {"}"}
            </>
          )}
        </pre>
        <div className="flex flex-col justify-center border-t-2 border-[#090909] p-5 md:border-t-0 md:border-l-2 md:p-6">
          <p className="m-0 font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/55">{active.label}</p>
          <p className="m-0 mt-3 text-[17px] leading-relaxed">{active.verdict}</p>
        </div>
      </div>
    </figure>
  );
}
