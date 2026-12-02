"use client";

import { Check, ChevronDown, Copy, Download, Send } from "lucide-react";
import { useState } from "react";

type DocsActionsProps = { markdown: string; installUrl: string };

export function DocsActions({ markdown, installUrl }: DocsActionsProps) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);

  const copyMarkdown = async () => {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  const prompt = `Use this Uncoil documentation page as context:\n\n${markdown}`;
  const send = (destination: "chatgpt" | "claude") => {
    const url = destination === "chatgpt"
      ? `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`
      : `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setOpen(false);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copyMarkdown} className="inline-flex min-h-9 items-center gap-2 border-2 border-[#090909] px-3 font-mono text-[10px] uppercase tracking-[.14em] transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3]">
          {copied ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy Markdown"}</span>
        </button>
        <div className="relative">
          <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="inline-flex min-h-9 items-center gap-2 border-2 border-[#090909] px-3 font-mono text-[10px] uppercase tracking-[.14em] transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3]">
            <Send className="size-3" aria-hidden="true" />Send to<ChevronDown className="size-3" aria-hidden="true" />
          </button>
          {open ? (
            <div className="absolute right-0 z-20 mt-1 w-52 border-2 border-[#090909] bg-[#eceae3] p-1 shadow-[6px_6px_0_0_#090909]">
              <button type="button" onClick={copyMarkdown} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[#f4d44d]"><Copy className="size-3" aria-hidden="true" />Copy Markdown</button>
              <button type="button" onClick={() => send("chatgpt")} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[#f4d44d]">Send to ChatGPT</button>
              <button type="button" onClick={() => send("claude")} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[#f4d44d]">Send to Claude</button>
              <a href={installUrl} className="flex items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-[#f4d44d]"><Download className="size-3" aria-hidden="true" />Install Docs MCP</a>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
