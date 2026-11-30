"use client";

import { useState } from "react";

export const FIRST_TRACE_SNIPPETS = {
  python: `import uncoil
uncoil.init()  # reads UNCOIL_API_KEY`,
  typescript: `import { init } from "@uncoil.dev/sdk";
init(); // reads UNCOIL_API_KEY`,
} as const;

export type FirstTraceLang = keyof typeof FIRST_TRACE_SNIPPETS;

const LABELS: Record<FirstTraceLang, string> = { python: "Python", typescript: "TypeScript" };

/** Init snippet for the first-trace empty state, with a Python/TypeScript toggle and a copy button. */
export function FirstTraceSnippet() {
  const [lang, setLang] = useState<FirstTraceLang>("python");
  const [copied, setCopied] = useState(false);
  const code = FIRST_TRACE_SNIPPETS[lang];

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="w-full max-w-sm border border-[#262C35] bg-[#090909] text-left">
      <div className="flex items-center justify-between border-b border-[#262C35] px-3 py-1.5 font-mono text-xs">
        <div role="group" aria-label="Snippet language" className="flex gap-3">
          {(Object.keys(FIRST_TRACE_SNIPPETS) as FirstTraceLang[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={lang === key}
              onClick={() => setLang(key)}
              className={lang === key ? "text-[#F4D44D]" : "text-[#8B929C] hover:text-[#F4D44D]"}
            >
              {LABELS[key]}
            </button>
          ))}
        </div>
        <button type="button" onClick={copy} className="text-[#8B929C] hover:text-[#F4D44D]">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 text-[#F4D44D]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
