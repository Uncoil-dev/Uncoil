import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { NO_TOKENS, costText, formatDuration, sentNoTokens } from "@/components/dashboard/tracing/format";
import type { RunDetails } from "@/components/onboarding/first-failure";
import { runStepRows } from "@/components/onboarding/run-steps";
import { ActionLink, SETUP_BOX, SetupHeading } from "@/components/onboarding/setup-frame";
import { ownOrigin } from "@/lib/regions";

export type ArrivedRun = {
  runId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  spanCount: number;
  totalCostUsd: number;
  unknownCostSteps?: number;
  primaryModel?: string;
  startedAt: string;
  finishedAt?: string;
};

type Props = { projectId: string; run: ArrivedRun; details: RunDetails };

/** The left side once a run arrived: what it did, or what broke it, and one button that opens it. */
export function FirstRun(props: Props) {
  return props.run.status === "failed" ? <FailedRun {...props} /> : <GoodRun {...props} />;
}

function GoodRun({ projectId, run, details }: Props) {
  const took = run.status === "running" ? "running" : formatDuration(Date.parse(run.finishedAt ?? run.startedAt) - Date.parse(run.startedAt));
  const agent = details.steps ? runStepRows(details.steps).rows[0]?.name : "";
  const facts = [["Steps", run.spanCount.toLocaleString("en-US")], ["Time", took], ["Cost", costText(run.totalCostUsd, run.unknownCostSteps) + (!run.totalCostUsd && details.steps?.some(sentNoTokens) ? ` (${NO_TOKENS})` : "")]];
  return (
    <>
      <SetupHeading title="Your first run is in" line="Uncoil recorded every step your agent sent." />
      <div className={`${SETUP_BOX} mt-[22px] shrink-0`}>
        <dl className="grid grid-cols-3 border-b border-[#ECEAE3]/15">
          {facts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-2 border-r border-[#ECEAE3]/15 px-3.5 pb-4 pt-5 last:border-r-0 first:pl-4 @min-[940px]:px-5 @min-[940px]:first:pl-6">
              <dt className="font-mono text-[11px] font-medium uppercase leading-none tracking-[0.12em] text-[#ECEAE3]/55">{label}</dt>
              <dd className={`font-pixel normal-case tracking-[0.05em] text-[#ECEAE3] ${value.length > 8 ? "text-[17px] leading-7" : "whitespace-nowrap text-[18px] leading-7 @min-[940px]:text-[26px]"}`}>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="flex h-[46px] items-center justify-between gap-4 px-4 font-mono text-[13px] text-[#ECEAE3]/70 @min-[940px]:px-6">
          <span className="truncate">{agent}</span>
          <span className="truncate">{run.primaryModel}</span>
        </p>
        <ActionLink href={`/dashboard/${projectId}/runs/${encodeURIComponent(run.runId)}`} title="Open your run" note="See what each step got, answered and cost." icon={<ArrowRight />} />
      </div>
      <p className="mt-2">
        <Link href={`/dashboard/${projectId}/alerts`} className="inline-flex min-h-11 items-center font-mono text-[11px] font-medium uppercase tracking-[0.12em] !text-[#ECEAE3]/70 underline underline-offset-4 outline-none hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]">Get an alert when cost jumps{ownOrigin() ? "" : " (Pro)"}</Link>
      </p>
    </>
  );
}

/** A failed run: what broke, in which step, and one button to that step. No plan or alert offers here. */
function FailedRun({ projectId, run, details: { failure } }: Props) {
  const step = failure ? `&step=${encodeURIComponent(failure.stepId)}` : "";
  return (
    <>
      <SetupHeading long={Boolean(failure)} title={failure ? `Your agent broke in ${failure.step}` : "Your agent broke"} line="Uncoil caught it. Here is the error." />
      <div className={`${SETUP_BOX} mt-[22px] shrink-0`}>
        <div className="m-4 min-h-[84px] border border-[#5A2A2A] bg-[#1E1314] px-4 py-3.5 @min-[940px]:mx-6 @min-[940px]:my-5">
          {failure ? <p className="mb-1.5 truncate font-mono text-[12px] font-medium leading-4 text-[#FF8A8A]">{failure.errorType || "Error"}</p> : null}
          <p data-reading className="line-clamp-4 text-[16px] leading-6 text-[#ECEAE3] [overflow-wrap:anywhere]">
            {failure ? failure.message : failure === null ? "The error could not be loaded here. Open the run to see it." : "Finding the step that broke..."}
          </p>
        </div>
        <ActionLink href={`/dashboard/${projectId}/tracing?trace=${encodeURIComponent(run.runId)}${step}`} title={failure ? "Open the failed step" : "Open the run"} note="See what it was asked and why it broke." icon={<ArrowRight />} />
      </div>
    </>
  );
}
