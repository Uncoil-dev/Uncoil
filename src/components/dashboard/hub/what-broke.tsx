"use client";

import { Copy, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { TypeIcon } from "@/components/dashboard/tracing/trace-views";
import { useCachedJson } from "@/hooks/use-cached-json";
import { copyText } from "@/lib/clipboard";
import { fixAgentLinks, fixPromptText } from "@/lib/fix-prompt";
import { RANGE_DAYS, RANGE_NAME, type OpenFailure, type ProjectsOverview, type StepBox } from "@/lib/projects-overview";
import type { FailedRunDetails } from "@/lib/projects-overview-data";
import { homeTracingHref } from "@/lib/tracing-href";
import { attentionHref } from "./attention-items";
import { count, day, runTime, startedAt } from "./overview-format";

export type HubAlert = { projectId: string; projectName: string; runId?: string; message: string };
const panel = "border border-[#262C35] bg-[#111418]";
const plainButton = "inline-flex h-[34px] items-center justify-center gap-2 whitespace-nowrap border border-[#38404C] px-3.5 text-[13px] font-medium text-[#E6E9EE] hover:border-[#9BA3AF] focus-visible:border-[#F4D44D] focus-visible:outline-none max-sm:h-11 max-sm:flex-1 max-sm:text-[14.5px]";
const yellowButton = "inline-flex h-[34px] items-center justify-center gap-2 whitespace-nowrap bg-[#F4D44D] px-3.5 text-[13px] font-semibold text-[#090909] shadow-[4px_4px_0_#ECEAE3] hover:bg-[#ffe066] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE] max-sm:h-11 max-sm:flex-[1.35] max-sm:text-[14.5px]";
const inText = "underline decoration-[#6B7380] underline-offset-[3px] hover:decoration-[#E6E9EE] focus-visible:outline focus-visible:outline-1";

const mono = "font-mono tracking-[-0.03em]";
const runs = (n: number) => `${count(n)} run${n === 1 ? "" : "s"}`;
const during = (overview: ProjectsOverview) => `in the ${RANGE_NAME[overview.range].toLowerCase()}`;
/** The start of a failure across its projects, or null when one of them already had it before the range. */
const sinceOf = (failure: OpenFailure) => (failure.projects.some((item) => !item.since) ? null : failure.projects.map((item) => item.since!).sort()[0]);

/** What needs a look first: the failure behind the most failed runs, else an open alert or a project that went silent, else one calm line. */
export function WhatBroke({ overview, names, alert, stopped, fixed }: {
  overview: ProjectsOverview; names: Map<string, string>; alert?: HubAlert;
  stopped?: { projectId: string; name: string; before: number };
  /** The newest fix that worked, for a day without failures. */
  fixed?: { step: string; project: string };
}) {
  const [worst, ...others] = overview.failures;
  if (worst) return <Broken key={worst.sample.runId} failure={worst} others={others} overview={overview} names={names} />;
  if (alert) return <OneLine title={`${alert.projectName}: ${alert.message}`} action={alert.runId ? { label: "Open the run", href: attentionHref(alert.projectId, alert.runId) } : { label: `Open ${alert.projectName}`, href: `/dashboard/${alert.projectId}` }} />;
  if (stopped) return <OneLine title={`${stopped.name} stopped sending runs.`} detail={`It sent ${count(stopped.before)} the day before and none in the last 24 hours.`} action={{ label: "Check its setup", href: `/dashboard/${stopped.projectId}/quickstart` }} />;
  const last = overview.projects.some((project) => project.last);
  return <OneLine title={last ? `Nothing failed ${during(overview)}.` : "No runs yet."} detail={fixed ? <>Your fix for <span className={mono}>{fixed.step}</span> in {fixed.project} worked.</> : undefined} />;
}

function OneLine({ title, detail, action }: { title: string; detail?: ReactNode; action?: { label: string; href: string } }) {
  return (
    <section aria-label="What needs a look" className={`${panel} flex min-h-[56px] flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5 max-sm:px-4`}>
      <p className="min-w-0 flex-1 basis-[240px] text-[15px] leading-[22px] text-[#C9CED6]"><strong className="font-semibold text-white">{title}</strong> {detail}</p>
      {action ? <Link href={action.href} className={plainButton}>{action.label}</Link> : null}
    </section>
  );
}

function Broken({ failure, others, overview, names }: { failure: OpenFailure; others: OpenFailure[]; overview: ProjectsOverview; names: Map<string, string> }) {
  const { projectId, runId, spanId } = failure.sample;
  const { data: details, loading } = useCachedJson<FailedRunDetails>(`/api/projects/${projectId}/failed-run?${new URLSearchParams({ run: runId, step: spanId })}`, { maxAgeMs: 600_000 });
  const runHref = attentionHref(projectId, runId);
  const fix = useMemo(() => {
    if (!details?.prompt || typeof window === "undefined") return null;
    const run = { runId, url: `${window.location.origin}${runHref}`, repo: details.repo || undefined };
    return { href: fixAgentLinks(details.prompt, run)[0].href, text: fixPromptText(details.prompt, run) };
  }, [details, runId, runHref]);
  const [copied, setCopied] = useState(false);
  const what = failure.timedOut ? "is timing out" : "is failing";
  const since = sinceOf(failure);
  const where = failure.projects.slice(0, failure.projects.length > 3 ? 2 : 3).map((item) => ({ ...item, name: names.get(item.projectId) ?? "" }));
  const more = failure.projects.length - where.length;
  const link = (item: { projectId: string }) => homeTracingHref(item.projectId, RANGE_DAYS[overview.range], { errorGroup: failure.id });
  const newest = Math.max(0, ...overview.projects.map((project) => (project.last ? Date.parse(project.last.at) : 0)));

  return (
    <section aria-labelledby="what-broke" className={`${panel} px-5 pb-[18px] pt-4 max-sm:px-4`}>
      <div className="flex flex-wrap justify-between gap-x-7 gap-y-3">
        <div className="min-w-0 flex-[1_1_340px]">
          <h2 id="what-broke" className="flex items-start gap-[11px] text-[21px] font-semibold leading-7 text-white max-sm:text-[20px]">
            <span className="mt-1"><TypeIcon type="error" failed size={21} /></span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{failure.step ? <span className={`${mono} text-[0.95em]`}>{failure.step}</span> : names.get(projectId)} {overview.quietDay ? "is still not fixed" : what}</span>
          </h2>
          <p className="mt-1 text-[14px] leading-5 text-[#C9CED6] max-sm:mt-2 max-sm:text-[15px] max-sm:leading-[23px]">
            {runs(failure.runs)} failed {failure.step ? "at this step " : ""}{since ? startedAt(since, failure.runs, overview.now) : during(overview)}
            {failure.projects.length === 1 ? <> in <Link href={link(where[0])} className={inText}>{where[0].name}</Link></> : (
              <>: {where.map((item, i) => (
                <span key={item.projectId}>{i === 0 ? "" : i === where.length - 1 && !more ? " and " : ", "}<Link href={link(item)} className={inText}>{count(item.runs)} in {item.name}</Link></span>
              ))}{more ? ` and ${more} more projects` : ""}</>
            )}.
            {failure.users ? ` ${count(failure.users)}${failure.users >= 1000 ? " or more" : ""} of your users ${failure.users === 1 ? "was" : "were"} hit.` : ""}
            {overview.quietDay && newest ? ` The last run came in on ${day(newest)}.` : ""}
          </p>
        </div>
        <Actions className="flex shrink-0 gap-3.5 pr-1 pt-0.5 max-sm:hidden" runHref={runHref}>
          {fix ? <a href={fix.href} title="Opens Claude Code with this fix typed in. Nothing runs until you press Enter." className={yellowButton}><Sparkles className="size-[15px]" aria-hidden />Fix with Claude Code</a> : null}
        </Actions>
      </div>
      {details?.boxes.length ? <Steps boxes={details.boxes} reason={details.reason} /> : loading ? <div className="mt-3.5 h-10 animate-pulse bg-[#1C222B] motion-reduce:animate-none" aria-hidden /> : null}
      {/* The Claude Code link opens only on a computer, so a phone copies the same words instead. */}
      <Actions className="mb-1 mr-1 mt-4 flex flex-wrap gap-3 sm:hidden" runHref={runHref}>
        {fix ? <button type="button" className={yellowButton} onClick={() => void copyText(fix.text).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); } })}><Copy className="size-[15px]" aria-hidden /><span aria-live="polite">{copied ? "Copied" : "Copy fix prompt"}</span></button> : null}
      </Actions>
      {others.length ? (
        <p className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-[13.5px] leading-[18px] text-[#C9CED6]">
          <strong className="font-semibold text-white">Also failing</strong>
          {others.slice(0, 2).map((other) => {
            const first = other.projects[0], start = sinceOf(other);
            return (
              <span key={other.id} className="flex min-w-0 items-baseline gap-2">
                <i className="size-[7px] shrink-0 bg-[#FF6B6B]" aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {other.step ? <><span className={`${mono} text-[#FF8A8A]`}>{other.step}</span> in </> : null}
                  <Link href={homeTracingHref(first.projectId, RANGE_DAYS[overview.range], { errorGroup: other.id })} className={inText}>{names.get(first.projectId)}</Link>
                  {other.projects.length > 1 ? ` and ${other.projects.length - 1} more` : ""}, {runs(other.runs)}{start ? ` ${startedAt(start, other.runs, overview.now)}` : ""}
                </span>
              </span>
            );
          })}
          {others.length > 2 ? <span className="text-[#9BA3AF]">and {others.length - 2} more</span> : null}
        </p>
      ) : null}
    </section>
  );
}

function Actions({ className, runHref, children }: { className: string; runHref: string; children: ReactNode }) {
  return <div className={className}><Link href={runHref} className={plainButton}>Open the run</Link>{children}</div>;
}

const BOX = {
  ran: "bg-[#1C222B] text-[#E6E9EE] [&_i]:text-[#9BA3AF]",
  failed: "min-w-0 bg-[#FF6B6B] text-[#090909] sm:max-w-full sm:flex-auto max-sm:min-h-[42px] max-sm:gap-1.5 max-sm:!px-2.5 max-sm:tracking-[-0.06em] [&_b]:font-semibold [&_i]:font-medium [&_svg]:stroke-[#090909]",
  never: "border border-dashed border-[#38404C] text-[#8B93A1] [&_svg]:stroke-[#8B93A1]",
};

/** The newest failed run as a row of steps: what ran, where it stopped, and what it never reached. */
function Steps({ boxes, reason }: { boxes: StepBox[]; reason: string }) {
  return (
    <ol aria-label="Steps of the newest failed run" className="mt-3.5 flex gap-[3px] font-mono text-[13px] tracking-[-0.03em] max-sm:flex-col sm:flex-wrap">
      {boxes.map((box, i) => (
        <li key={i} className={`flex min-h-10 items-center gap-2 whitespace-nowrap px-3 max-sm:min-h-9 max-sm:py-1.5 ${box.state === "failed" ? "max-sm:flex-wrap" : ""} ${BOX[box.state]}`}>
          <TypeIcon type={box.kind} failed={box.state === "failed"} />
          <b className={`max-w-[220px] truncate sm:shrink-0 font-medium ${box.state === "failed" ? "max-sm:max-w-full max-sm:grow" : ""}`} title={box.name}>{box.name}{box.times > 1 ? ` x${box.times}` : ""}</b>
          <i className={`ml-auto truncate not-italic sm:min-w-0 sm:pl-1 ${box.state === "failed" ? "max-sm:!ml-0" : ""}`} title={box.state === "failed" ? reason : undefined}>{box.state === "failed" ? reason : box.state === "never" ? "never ran" : runTime(box.ms)}</i>
        </li>
      ))}
    </ol>
  );
}
