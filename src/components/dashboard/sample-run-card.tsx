import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, Phone, Sparkle, X } from "lucide-react";
import { DEMO_BASE_PATH } from "@/lib/demo/demo-config";
import { DEMO_VOICE_AGENT, DEMO_VOICE_RUN_ID, demoVoiceSpans } from "@/lib/demo/voice-call";

type Row = { id: string; who: string; text: string; kind: "caller" | "agent" | "ok" | "failed" };

/** The part of the sample phone call that tells the story: the question, the two tools and what the agent answered. */
export function sampleRows(): Row[] {
  const spans = demoVoiceSpans(0);
  const failed = spans.findIndex((span) => span.toolName && span.errorType);
  const asked = spans.find((span) => span.traceName === "caller")!;
  const said = spans.slice(failed + 1).find((span) => span.output)!;
  return [
    { id: asked.spanId, who: "Caller", text: asked.input, kind: "caller" },
    ...spans.filter((span) => span.toolName).map((span): Row => span.errorType
      ? { id: span.spanId, who: span.toolName, text: JSON.parse(span.output).message, kind: "failed" }
      : { id: span.spanId, who: span.toolName, text: "Worked", kind: "ok" }),
    { id: said.spanId, who: "Agent", text: said.output, kind: "agent" },
  ];
}

const ICON = { caller: Phone, agent: Sparkle, ok: Check, failed: X };

/** One failed run of the sample project, told in four steps, beside the next step of an account or project without runs. `action` replaces the link to the sample project. */
export function SampleRunCard({ action }: { action?: ReactNode }) {
  return (
    <aside aria-label="A sample run" data-testid="sample-run-card" className="min-w-0 border-2 border-[#ECEAE3]/28 bg-[#0d0d0c] text-[#ECEAE3]">
      <div className="flex h-12 items-center justify-between gap-4 border-b border-[#ECEAE3]/15 px-5 font-mono text-[13px]">
        <span className="min-w-0 truncate font-medium">{DEMO_VOICE_AGENT}</span>
        <span className="shrink-0 text-[12px] text-[#ECEAE3]/55">Sample run</span>
      </div>
      <ol className="px-5 py-2">
        {sampleRows().map(({ id, who, text, kind }) => {
          const Icon = ICON[kind];
          return (
            <li key={id} className={`grid grid-cols-[28px_minmax(0,1fr)] py-3 ${kind === "failed" ? "-mx-5 bg-[#1E1314] px-5 text-[#FF8A8A]" : ""}`}>
              <Icon aria-hidden="true" className="mt-0.5 size-4" strokeWidth={kind === "failed" ? 3.4 : 2} />
              <span className="min-w-0">
                <span className={`block font-mono text-[12px] leading-5 ${kind === "failed" ? "" : "text-[#ECEAE3]/55"}`}>{who}{kind === "failed" ? " failed" : ""}</span>
                <span className="block text-[15px] leading-6">{text}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="border-t border-[#ECEAE3]/15 px-5 py-4">
        <p className="text-[14px] leading-5 text-[#ECEAE3]/70">The agent said it was booked. It never was.</p>
        {action ?? <Link href={`${DEMO_BASE_PATH}/tracing?trace=${DEMO_VOICE_RUN_ID}`} className="mt-1 inline-flex min-h-11 items-center gap-2 font-mono text-[12px] !text-[#ECEAE3] underline underline-offset-4 outline-none hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]">
          Look around the sample project <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>}
      </div>
    </aside>
  );
}
