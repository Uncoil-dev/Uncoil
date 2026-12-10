"use client";

import { useId, useState } from "react";
import { campaignFor, normalizeReferral, referralLink } from "@/lib/referral";
import { LABEL } from "@/components/marketing/home/ui";

const SAMPLE = "your-name";

/** The four hops a shared link takes, written for the code the visitor typed (or a sample until then). */
export function referralSteps(code: string | null) {
  const shown = code ?? SAMPLE;
  return [
    { who: "You", title: "Send the link", detail: `uncoil.dev/?ref=${shown}` },
    { who: "Your friend", title: "Opens it", detail: "The normal homepage, nothing extra on screen" },
    { who: "Their browser", title: "Remembers the code", detail: `ref = ${shown}, kept on their device` },
    { who: "Newsletter form", title: "Sends it along", detail: campaignFor("newsletter-footer", shown) },
  ] as const;
}

/**
 * The make-your-link form: a dark panel on a yellow hard shadow, the way the homepage hangs its demo
 * dashboard. The typed handle is owned by the page, so the trip below can show the same code.
 */
export function ReferralLinkBuilder({ handle, onHandle }: { handle: string; onHandle: (value: string) => void }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const code = normalizeReferral(handle);
  const link = code ? referralLink(code) : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* The link is shown on screen to copy by hand. */
    }
  }

  return (
    <div className="border-2 border-[#090909] bg-[#090909] p-5 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-8 md:shadow-[14px_14px_0_0_#f4d44d]">
      <label htmlFor={id} className={`${LABEL} text-[#eceae3]/70`}>Your name or handle</label>
      <input
        id={id}
        value={handle}
        onChange={(e) => { onHandle(e.target.value); setCopied(false); }}
        placeholder="anna"
        autoComplete="off"
        maxLength={40}
        className="mt-3 min-h-14 w-full border-2 border-[#eceae3] bg-transparent px-4 font-mono text-base text-[#eceae3] outline-none placeholder:text-[#eceae3]/35 focus-visible:border-[#f4d44d]"
      />
      <p className="mt-2 text-xs text-[#eceae3]/60">Letters, numbers, dash and underscore. Two characters at least.</p>
      <div className="mt-6 border-2 border-[#eceae3] bg-[#eceae3] p-5 text-[#090909]" aria-live="polite">
        <p className={`${LABEL} opacity-60`}>Your link</p>
        <p className={`mt-3 min-h-6 break-all font-mono text-sm md:text-base ${link ? "" : "opacity-45"}`}>{link || "Type a name above."}</p>
      </div>
      <button
        type="button"
        disabled={!link}
        onClick={copy}
        className="mt-6 inline-flex min-h-14 w-full items-center justify-center bg-[#f4d44d] px-7 font-mono text-xs font-medium uppercase tracking-[0.14em] text-black shadow-[5px_5px_0_0_#eceae3] transition-[transform,box-shadow] duration-200 enabled:cursor-pointer enabled:hover:-translate-x-0.5 enabled:hover:-translate-y-0.5 enabled:hover:shadow-[8px_8px_0_0_#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] disabled:opacity-40 disabled:shadow-none sm:w-auto"
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
