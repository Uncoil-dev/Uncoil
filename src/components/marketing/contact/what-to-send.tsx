"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { CopyButton } from "@/components/marketing/company/copy-button";
import { H2, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { BRING, FAILURE_MAIL_BODY, FAILURE_MAIL_SUBJECT } from "./contact-data";
import { BUG, COIN, FILE, PixelIcon, STACK } from "./contact-icons";

const ICONS = [BUG, COIN, STACK, FILE] as const;

/** Ruled lines on the sheet, one every 40px, with a double margin rule on the left. */
const RULED = {
  backgroundColor: "#eceae3",
  backgroundImage: "linear-gradient(rgba(9,9,9,0.09) 1px, transparent 1px)",
  backgroundSize: "100% 40px",
  backgroundPosition: "0 39px",
} as const;

function Note({ i, active, onPick }: { i: number; active: boolean; onPick: (i: number) => void }) {
  const [title, text] = BRING[i];
  return (
    <li>
      <button
        type="button"
        onMouseEnter={() => onPick(i)}
        onFocus={() => onPick(i)}
        onClick={() => onPick(i)}
        aria-pressed={active}
        className={`grid w-full grid-cols-[1.75rem_1fr] gap-x-3 border-l-2 py-2 pl-4 text-left transition-[border-color,opacity] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${
          active ? "border-[#090909] opacity-100" : "border-[#090909]/15 opacity-60 hover:opacity-100"
        }`}
      >
        <PixelIcon icon={ICONS[i]} className="mt-0.5 size-7" />
        <span>
          <span className="block text-lg font-medium leading-6">{title}</span>
          <span className="mt-1 block text-[15px] leading-6 text-[#090909]/70">{text}</span>
        </span>
      </button>
    </li>
  );
}

/**
 * What should I send? The email the failure button opens, written out on a ruled sheet, with the
 * four things it asks for as notes in the margins. Scrolled into view, a thin yellow frame walks
 * down the four lines once; pointing at or focusing a note moves it back to that line.
 */
export function WhatToSend() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const [active, setActive] = useState(calm ? 0 : -1);
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    if (!seen || picked || calm) return;
    const t = window.setTimeout(() => setActive((a) => (a < BRING.length - 1 ? a + 1 : a)), active < 0 ? 200 : 1100);
    return () => window.clearTimeout(t);
  }, [seen, active, picked, calm]);

  const pick = (i: number) => {
    setPicked(true);
    setActive(i);
  };
  const target = active >= 0 ? BRING[active][2] : null;
  const lines = FAILURE_MAIL_BODY.split("\n");

  return (
    <section className="px-5 py-16 md:px-10 md:py-20" aria-labelledby="contact-send">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="mx-auto max-w-3xl text-center">
          <h2 id="contact-send" className={H2}>Send four things.</h2>
          <p className="mx-auto mt-6 max-w-[44ch] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Short answers are fine. Skip anything you cannot share; sanitized staging data is always enough.
          </p>
        </div>

        <div ref={ref} className="mt-10 grid gap-10 md:mt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)_minmax(0,1fr)] lg:items-center lg:gap-10">
          <ul className="order-2 space-y-6 lg:order-1">
            {[0, 1].map((i) => <Note key={i} i={i} active={active === i} onPick={pick} />)}
          </ul>

          <figure className="order-1 min-w-0 border-2 border-[#090909] shadow-[8px_8px_0_0_#090909] lg:order-2">
            <figcaption className="flex items-center justify-between gap-4 border-b-2 border-[#090909] bg-[#090909] px-4 py-2 text-[#eceae3]">
              <span className={`${LABEL} text-[#eceae3]/70`}>The email your button opens</span>
              <CopyButton text={FAILURE_MAIL_BODY} label="Copy template" className="min-h-11 px-2 text-[#f4d44d] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-[#f4d44d]" />
            </figcaption>
            <div className="relative font-mono text-[12px] md:text-[13px]" style={RULED}>
              <span aria-hidden="true" className="absolute inset-y-0 left-[4.5rem] w-[5px] border-x border-[#090909]/20 md:left-20" />
              <dl className="leading-[40px]">
                <div className="flex"><dt className="w-[4.5rem] shrink-0 pl-4 text-[#090909]/50 md:w-20">To</dt><dd className="pl-4">hello@uncoil.dev</dd></div>
                <div className="flex"><dt className="w-[4.5rem] shrink-0 pl-4 text-[#090909]/50 md:w-20">Subject</dt><dd className="min-w-0 truncate pl-4">{FAILURE_MAIL_SUBJECT}</dd></div>
              </dl>
              <pre className="whitespace-pre-wrap break-words pb-[40px] pl-[5.5rem] pr-4 font-mono leading-[40px] text-[#090909]/85 md:pl-24">
                {lines.map((l, i) => (
                  <span
                    key={i}
                    className={`relative block min-h-[40px] ${l === target ? "text-[#090909]" : ""}`}
                  >
                    {l === target && <span aria-hidden="true" className="absolute -inset-x-2 inset-y-1.5 border-2 border-[#f4d44d] shadow-[2px_2px_0_0_#090909] transition-all duration-300" />}
                    <span className="relative">{l || " "}</span>
                  </span>
                ))}
              </pre>
            </div>
          </figure>

          <ul className="order-3 space-y-6">
            {[2, 3].map((i) => <Note key={i} i={i} active={active === i} onPick={pick} />)}
          </ul>
        </div>
      </div>
    </section>
  );
}
