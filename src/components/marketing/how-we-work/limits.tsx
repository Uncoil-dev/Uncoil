"use client";

import { useState } from "react";
import { notDoing } from "@/lib/how-we-work";
import { PaperGround } from "@/components/marketing/home/paper";
import { BODY, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { Proof } from "./proof";

/**
 * What does Uncoil not do: the five limits as a list of short names on the left; the picked one's
 * full statement and source sit in one fixed panel on the right, so the section never changes
 * height. On a phone every statement shows under its name.
 */
export function Limits() {
  const [open, setOpen] = useState(0);
  return (
    <PaperGround marks="limits">
      <section aria-labelledby="hww-not" className="px-5 py-14 md:px-10 md:py-20">
        <div className={WRAP}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)] lg:items-end">
            <h2 id="hww-not" className={H2}>Five things it will not do.</h2>
            <p className={`max-w-md text-[#090909]/75 ${BODY}`}>The limits a buyer should know before signing up, each with the page that shows it.</p>
          </div>
          <ul className="mt-10 border-t-2 border-[#090909] md:mt-14 md:grid md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-x-10 md:border-t-0">
            {notDoing.map((item, i) => {
              const on = i === open;
              const panel = `hww-limit-${i}`;
              return (
                <li key={item.title} className="border-b-2 border-[#090909] py-5 md:contents">
                  <button
                    type="button"
                    aria-expanded={on}
                    aria-controls={panel}
                    onClick={() => setOpen(i)}
                    style={{ gridRow: i + 1 }}
                    className={`group flex w-full items-center gap-4 text-left md:col-start-1 md:min-h-16 md:border-b-2 md:border-[#090909] md:px-4 md:transition-colors md:duration-200 ${
                      i === 0 ? "md:border-t-2" : ""
                    } ${on ? "md:bg-[#090909] md:text-[#eceae3]" : "md:hover:bg-[#090909]/[0.06]"} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909]`}
                  >
                    <span aria-hidden="true" className={`size-2.5 shrink-0 ${on ? "bg-[#090909] md:bg-[#f4d44d]" : "bg-[#090909]"}`} />
                    <span className="font-pixel text-[clamp(1.3rem,1.9vw,1.75rem)] leading-[1.05] tracking-[-0.04em]">{item.title}</span>
                  </button>
                  <div
                    id={panel}
                    style={{ gridRow: "1 / span 5" }}
                    className={`mt-3 md:col-start-2 md:mt-0 md:flex md:flex-col md:justify-between md:border-2 md:border-[#090909] md:bg-[#090909] md:p-10 md:text-[#eceae3] md:shadow-[10px_10px_0_0_#f4d44d] md:transition-opacity md:duration-300 ${
                      on ? "" : "md:pointer-events-none md:invisible md:opacity-0"
                    }`}
                  >
                    <div>
                      <p className={`hidden text-[#eceae3]/55 md:block ${LABEL}`}>Uncoil will not</p>
                      <p className="mt-4 hidden font-pixel text-[clamp(2rem,3vw,2.75rem)] leading-[0.95] tracking-[-0.05em] md:block">{item.title}</p>
                      <p className="max-w-[48ch] text-base leading-7 text-[#090909]/80 md:mt-6 md:text-lg md:leading-8 md:text-[#eceae3]/85">{item.text}</p>
                    </div>
                    <p className="mt-3 md:mt-8">
                      <span className="md:hidden"><Proof proof={item.proof} on="cream" /></span>
                      <span className="hidden md:inline"><Proof proof={item.proof} /></span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </PaperGround>
  );
}
