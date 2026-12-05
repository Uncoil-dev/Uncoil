"use client";

import { useId, useState } from "react";
import { campaignFor, normalizeReferral, referralLink } from "@/lib/referral";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";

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

/** Make-your-link form with a live preview, then the trip that link takes. */
export function ReferralLinkBuilder() {
  const id = useId();
  const [handle, setHandle] = useState("");
  const [copied, setCopied] = useState(false);
  const code = normalizeReferral(handle);
  const link = code ? referralLink(code) : "";
  const steps = referralSteps(code);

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
    <>
      <section className="bg-[#090909] px-5 pb-16 pt-12 text-[#eceae3] md:px-10 md:pb-24 md:pt-20" aria-labelledby="refer-make">
        <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16`}>
          <div>
            <p className={`${LABEL} text-[#f4d44d]`}>01 · Make your link</p>
            <h2 id="refer-make" className={`mt-6 ${H2}`}>Type a name. Get a link.</h2>
            <p className={`mt-6 max-w-md text-[#eceae3]/75 ${BODY}`}>Your name or any handle you like. It becomes the code at the end of the link, so pick something we will recognise.</p>
          </div>
          <div className="border-2 border-[#eceae3] p-5 shadow-[8px_8px_0_0_#eceae3] md:p-8">
            <label htmlFor={id} className={LABEL}>Your name or handle</label>
            <input
              id={id}
              value={handle}
              onChange={(e) => { setHandle(e.target.value); setCopied(false); }}
              placeholder="anna"
              autoComplete="off"
              maxLength={40}
              className="mt-3 min-h-14 w-full border-2 border-[#eceae3] bg-transparent px-4 font-mono text-base text-[#eceae3] outline-none placeholder:text-[#eceae3]/35 focus-visible:border-[#f4d44d]"
            />
            <p className="mt-2 text-xs text-[#eceae3]/60">Letters, numbers, dash and underscore. Two characters at least.</p>
            <div className="mt-6 bg-[#eceae3] p-5 text-[#090909]" aria-live="polite">
              <p className={`${LABEL} opacity-60`}>Your link</p>
              <p className="mt-3 break-all font-mono text-sm md:text-base">{link || "Type a name above."}</p>
            </div>
            <button
              type="button"
              disabled={!link}
              onClick={copy}
              className="mt-5 inline-flex min-h-14 w-full items-center justify-center bg-[#f4d44d] px-7 font-mono text-xs font-medium uppercase tracking-[0.14em] text-black shadow-[5px_5px_0_0_#eceae3] transition-[background-color,box-shadow] hover:bg-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3] enabled:cursor-pointer disabled:opacity-40 disabled:shadow-none sm:w-auto"
            >
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      </section>

      <section className="bg-[#eceae3] px-5 py-16 text-[#090909] md:px-10 md:py-24" aria-labelledby="refer-trip">
        <div className={WRAP}>
          <p className={`${LABEL} text-[#f4d44d]`}>02 · What happens next</p>
          <h2 id="refer-trip" className={`mt-6 max-w-3xl ${H2}`}>Four hops, one code.</h2>
          <ol className="mt-10 grid gap-0 border-2 border-[#090909] md:mt-14 md:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.who} className="group relative flex flex-col border-b-2 border-[#090909] p-5 transition-colors last:border-b-0 hover:bg-[#090909] hover:text-[#eceae3] md:border-b-0 md:border-r-2 md:last:border-r-0 md:p-6">
                <span className={`flex items-center justify-between ${LABEL} opacity-70`}>
                  <span>{s.who}</span>
                  <span className="font-pixel text-2xl tracking-normal opacity-100" aria-hidden="true">{i + 1}</span>
                </span>
                <span className="mt-5 block font-pixel text-[1.75rem] leading-[0.95] tracking-[-0.05em]">{s.title}</span>
                <span className={`mt-5 block break-all border-t-2 border-current pt-4 font-mono text-[12px] leading-5 ${i === 3 ? "font-medium underline decoration-[#f4d44d] decoration-4 underline-offset-4 group-hover:text-[#f4d44d]" : "opacity-75"}`}>{s.detail}</span>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-2xl text-sm leading-6 text-[#090909]/65">The last line is what we store next to a newsletter sign-up. Without a code, it is the sign-up source alone.</p>
        </div>
      </section>
    </>
  );
}
