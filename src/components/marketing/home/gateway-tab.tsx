"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "./copy-prompt";
import { GATEWAY_PROVIDERS, GATEWAY_PROVIDER_LABELS, gatewaySnippet, type GatewayLang, type GatewayProviderId } from "@/lib/gateway-setup";
import { UNCOIL_REGIONS } from "@/lib/regions";
import { LABEL } from "./ui";

const KEY_PLACEHOLDER = "uncoil_sk_live_...";
const LANGS: { id: GatewayLang; label: string }[] = [{ id: "ts", label: "TypeScript" }, { id: "py", label: "Python" }];

/** The homepage's one-line setup: point an OpenAI or Anthropic client at the gateway and every call is traced with its cost. */
export function GatewayTab({ hidden = false }: { hidden?: boolean }) {
  const [provider, setProvider] = useState<GatewayProviderId>("openai");
  const [lang, setLang] = useState<GatewayLang>("ts");
  const { done, manual, copy, closeManual } = useCopy();
  const code = gatewaySnippet(provider, lang, UNCOIL_REGIONS.eu.origin, KEY_PLACEHOLDER);
  const pill = (on: boolean) => `min-h-11 px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${on ? "bg-[#eceae3] text-black" : "text-[#eceae3]/55 hover:text-[#eceae3]"}`;
  return (
    <div className="relative flex min-w-0 flex-col">
      <div className={`flex flex-wrap items-center border-b border-[#eceae3]/15 ${LABEL}`}>
        {GATEWAY_PROVIDERS.map((p) => (
          <button key={p} type="button" aria-pressed={provider === p} onClick={() => setProvider(p)} className={pill(provider === p)}>{GATEWAY_PROVIDER_LABELS[p]}</button>
        ))}
        <span className="mx-1 h-5 w-px bg-[#eceae3]/20" aria-hidden="true" />
        {LANGS.map((l) => (
          <button key={l.id} type="button" aria-pressed={lang === l.id} onClick={() => setLang(l.id)} className={pill(lang === l.id)}>{l.label}</button>
        ))}
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-6 text-[#eceae3]/90 md:p-6"><code>{code}</code></pre>
      <p className="px-5 pb-5 font-mono text-[11px] leading-5 text-[#eceae3]/65 md:px-6">
        Your {GATEWAY_PROVIDER_LABELS[provider]} key stays yours and is never stored. Every call shows up as a trace with its model, tokens and cost. Works for Claude Code and Codex too.
      </p>
      <button
        type="button"
        tabIndex={hidden ? -1 : 0}
        onClick={() => copy("gateway", code)}
        className="group mt-auto flex w-full items-center justify-between gap-4 bg-[#f4d44d] px-5 py-5 text-left font-mono text-black transition-colors hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] md:px-6"
      >
        <span className="min-w-0">
          <span className="block text-[13px] uppercase tracking-[0.14em] md:text-[15px]">{done === "gateway" ? "Copied. Paste it in your app" : "Copy the snippet"}</span>
          <span className="mt-1 block text-[10px] uppercase tracking-[0.12em] text-black/60">Swap in your key from the API keys page. Free to start.</span>
        </span>
        <span className="grid size-12 shrink-0 place-items-center bg-black text-[#f4d44d]">
          {done === "gateway" ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
        </span>
      </button>
      {manual === "gateway" && <ManualCopy text={code} onClose={closeManual} className="bottom-full left-0 mb-2" />}
      <span className="sr-only" role="status">{done === "gateway" ? "Snippet copied" : ""}</span>
    </div>
  );
}
