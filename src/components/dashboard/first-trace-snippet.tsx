"use client";

import { useState } from "react";
import { CLAUDE_AGENT_CODE } from "@/lib/claude-agent-setup";
import { agentLinks, buildAgentPrompt } from "@/lib/quickstart-agent-prompt";
import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";

export const FIRST_TRACE_SNIPPETS = {
  python: `import uncoil
uncoil.init()  # reads UNCOIL_API_KEY

${CLAUDE_AGENT_CODE.python}`,
  typescript: `import { init } from "@uncoil.dev/sdk";
await init().ready; // reads UNCOIL_API_KEY

${CLAUDE_AGENT_CODE.typescript}`,
} as const;

export type FirstTraceLang = keyof typeof FIRST_TRACE_SNIPPETS;

const LABELS: Record<FirstTraceLang, string> = { python: "Python", typescript: "TypeScript" };

/**
 * Init snippet for the first-trace empty state, with a Python/TypeScript toggle and a copy button.
 * With a project id it also offers the coding-agent setup prompt: buttons that open Claude Code or
 * Cursor with it typed in, and a copy button for any other agent.
 */
export function FirstTraceSnippet({ projectId }: { projectId?: string } = {}) {
  const [lang, setLang] = useState<FirstTraceLang>("python");
  const [copied, setCopied] = useState<"code" | "prompt" | null>(null);
  const code = FIRST_TRACE_SNIPPETS[lang];
  const prompt = projectId ? buildAgentPrompt({ lang, region: getUncoilRegion(getDeploymentRegion()).id, projectId }) : "";

  async function copy(text: string, what: "code" | "prompt") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopied(null);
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
        <button type="button" onClick={() => void copy(code, "code")} className="text-[#8B929C] hover:text-[#F4D44D]">
          {copied === "code" ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 text-[#F4D44D]">
        <code>{code}</code>
      </pre>
      {prompt ? (
        <div className="border-t border-[#262C35] px-3 py-2.5">
          <p className="font-mono text-[11px] text-[#8B93A1]">Or let your coding agent set it up:</p>
          <div className="mt-2 flex flex-wrap gap-2 font-mono text-xs">
            {agentLinks(prompt).map((link) => (
              <a key={link.id} href={link.href} className="border border-[#F4D44D] px-2 py-1 text-[#F4D44D] hover:bg-[#F4D44D] hover:text-[#090909]">{link.label}</a>
            ))}
            <button type="button" onClick={() => void copy(prompt, "prompt")} className="border border-[#262C35] px-2 py-1 text-[#C9CED6] hover:border-[#F4D44D]">
              {copied === "prompt" ? "Copied" : "Copy prompt"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
