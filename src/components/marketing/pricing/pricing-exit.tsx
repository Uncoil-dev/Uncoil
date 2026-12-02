"use client";

import { useState } from "react";
import { PathStrip } from "./path-strip";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
/** Every way out, each tied to something that exists in the product today. */
export const EXITS = [
  { title: "Take all your data", body: "One click in project settings downloads every run as JSON. Tables export to CSV.", href: "/docs/export", link: "How export works" },
  { title: "Run it yourself", body: "The whole product is open source under the MIT license. Host it on your own servers, free.", href: "/docs/self-hosting", link: "Self-hosting guide" },
  { title: "Keep your code", body: "Already sending OpenTelemetry spans? Point them at Uncoil, and point them somewhere else just as easily.", href: "/integrations", link: "Integrations" },
  { title: "Cancel anytime", body: "Billing in your dashboard opens the Stripe portal. Cancel there, no email and no call.", href: "/terms", link: "Terms" },
] as const;

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#090909]" aria-hidden="true" />
      {children}
    </p>
  );
}

function IfWeVanish() {
  const [at, setAt] = useState(EXITS.length - 1);
  return (
    <section className="bg-[#eceae3] pt-16 text-[#090909] md:pt-24" aria-labelledby="exit-vanish">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16`}>
        <div>
          <Eyebrow>No lock-in</Eyebrow>
          <h2 id="exit-vanish" className={`mt-6 ${H2}`}>If Uncoil vanished tomorrow, you&apos;d still be fine.</h2>
          <p className={`mt-6 max-w-md opacity-75 ${BODY}`}>A fair question to ask a small company. So here is the honest answer.</p>
        </div>
        <ul className="border-t-2 border-[#090909]">
          {EXITS.map((e, i) => (
            <li key={e.title} className="grid gap-x-6 gap-y-2 border-b-2 border-[#090909] py-6 sm:grid-cols-[2rem_minmax(0,1fr)]">
              <span className={`mt-1 flex size-7 items-center justify-center transition-colors duration-300 ${i <= at ? "bg-[#090909] text-[#f4d44d]" : "border-2 border-[#090909] text-transparent"}`} aria-hidden="true">✓</span>
              <div>
                <p className="font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{e.title}</p>
                <p className="mt-2 text-[15px] leading-6 opacity-80">{e.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <PathStrip morning carry stops={[0.2, 0.4, 0.6, 0.8]} wait={1.1} onStop={setAt} className="mt-8 h-[132px]" />
    </section>
  );
}

/** The pricing page's no-lock-in section. */
export function PricingExit() {
  return <IfWeVanish />;
}
