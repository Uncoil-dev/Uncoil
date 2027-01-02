"use client";

import { useState, type ReactNode } from "react";
import { DEFAULT_REDACTION_RULES } from "@/lib/redaction";
import { RedactionRuleTable } from "@/components/dashboard/project-privacy-controls";
import { AuditEmptyState } from "@/components/dashboard/uncoil-audit-logs";
import { Shot } from "@/components/marketing/home/rounds/shot";
import { H2 } from "@/components/marketing/home/ui";
import { Pixel, type IconName } from "./pixels";

/** The privacy switches from project settings, working, on local state only. */
function LiveSwitches() {
  const [rules, setRules] = useState<string[]>([...DEFAULT_REDACTION_RULES]);
  return (
    <div className="p-4 md:p-6">
      <p className="font-pixel text-3xl leading-none tracking-[-0.04em] text-[#E6E9EE]">Privacy</p>
      <p className="mt-2 mb-5 max-w-xl text-sm text-[#8B93A1]">The SDK hides common patterns before anything leaves your app. These switches hide them again on our side, before inputs and outputs are saved. Flip a switch to choose what gets hidden.</p>
      <RedactionRuleTable enabled rules={rules} onChange={setRules} />
    </div>
  );
}

const TABS: readonly { icon: IconName; name: string; line: string; where: string; body: ReactNode }[] = [
  {
    icon: "lock",
    name: "Hide secrets",
    line: "Five rules, all on by default. Try a switch.",
    where: "Project settings · Privacy",
    body: <LiveSwitches />,
  },
  {
    icon: "key",
    name: "Limit a key",
    line: "Send only, read only or full access. Expires when you say.",
    where: "Project · API keys",
    body: (
      <Shot
        src="/images/product-screens/api-key-scopes-2.webp"
        w={2199}
        h={1116}
        crop={{ x: 0, y: 0, w: 2199, h: 1116 }}
        mark={{ x: 0, y: 190, w: 2199, h: 380 }}
        alt="The API keys page: pick what a new key can do (full access, send data only, read only) and when it expires (never, 30 days, 90 days, 1 year)."
      />
    ),
  },
  {
    icon: "log",
    name: "See who changed what",
    line: "People, keys, alert rules, cost caps and settings, with who and when.",
    where: "Project settings · Audit log",
    body: (
      <div className="p-4 md:p-6">
        <AuditEmptyState />
      </div>
    ),
  },
];

/**
 * What you can switch off: the real settings screens behind three tabs. The privacy switches
 * work right on the page; the other two are the screens as they look in a project.
 */
export function Controls() {
  const [on, setOn] = useState(0);
  return (
    <section className="px-5 py-14 md:px-10 md:py-20" aria-labelledby="controls-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="controls-title" className={`max-w-[16ch] ${H2}`}>
          Switch off what you don&apos;t want kept.
        </h2>
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12">
          <div role="tablist" aria-label="Settings" aria-orientation="vertical" className="flex flex-col border-t-2 border-[#090909]">
            {TABS.map((t, i) => (
              <button
                key={t.name}
                type="button"
                role="tab"
                id={`controls-tab-${i}`}
                aria-selected={on === i}
                aria-controls={`controls-panel-${i}`}
                tabIndex={on === i ? 0 : -1}
                onClick={() => setOn(i)}
                onKeyDown={(e) => {
                  const next = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
                  if (next === undefined) return;
                  e.preventDefault();
                  const k = (next + TABS.length) % TABS.length;
                  setOn(k);
                  document.getElementById(`controls-tab-${k}`)?.focus();
                }}
                className={`group relative flex items-start gap-4 border-b-2 border-[#090909] px-3 py-5 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/[0.06]"}`}
              >
                <Pixel name={t.icon} ink={on === i ? "#eceae3" : "#090909"} className="mt-1 size-7" />
                <span>
                  <span className="block font-pixel text-[clamp(1.5rem,2.2vw,2rem)] leading-none tracking-[-0.05em]">{t.name}</span>
                  <span className={`mt-2 block text-[15px] leading-6 ${on === i ? "text-[#eceae3]/70" : "text-[#090909]/65"}`}>{t.line}</span>
                </span>
                {on === i && <span aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5 bg-[#f4d44d]" />}
              </button>
            ))}
          </div>

          {/* Every screen sits in the same cell, only the picked one visible, so the section keeps one height. */}
          <div className="grid">
            {TABS.map((t, i) => (
              <div
                key={t.name}
                role="tabpanel"
                id={`controls-panel-${i}`}
                aria-labelledby={`controls-tab-${i}`}
                aria-hidden={on !== i}
                inert={on !== i}
                className={`[grid-area:1/1] self-start ${on === i ? "" : "invisible"}`}
              >
                <div className="border-2 border-[#090909] bg-[#0B0D10] shadow-[10px_10px_0_0_#090909]">
                  <div className="flex min-h-10 items-center gap-3 border-b border-[#262C35] px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B93A1]">
                    <span aria-hidden="true" className="flex gap-1.5">
                      <span className="size-2 bg-[#eceae3]/25" />
                      <span className="size-2 bg-[#eceae3]/25" />
                      <span className="size-2 bg-[#f4d44d]" />
                    </span>
                    {t.where}
                  </div>
                  {t.body}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
