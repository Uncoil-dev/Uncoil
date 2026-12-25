"use client";

import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { costNote, costText } from "@/components/dashboard/tracing/format";
import { MANY_PROJECTS, movedAFifth, projectSentence, RANGE_DAYS, RANGE_NAME, RANGE_BEFORE, type LastRun, type ProjectNote, type ProjectNumbers, type ProjectSort, type ProjectsOverview, type Sentence, type SortDirection } from "@/lib/projects-overview";
import { homeTracingHref } from "@/lib/tracing-href";
import { attentionHref } from "./attention-items";
import { ago, count, day, money, moment, monthMoney, runTime, startedAt } from "./overview-format";
import { RunBars } from "./run-bars";

type Project = { _id: string; name: string };
const FIRST_ROWS = 25;
const ROWS_MORE = 15;

const grid = "min-[1280px]:grid min-[1280px]:grid-cols-[minmax(250px,280px)_minmax(110px,194px)_70px_74px_92px_104px_92px_minmax(190px,1fr)] min-[1280px]:items-center";
const wide = "max-[1279px]:hidden";
const narrow = "min-[1280px]:hidden";
const dim = "text-[#9BA3AF]";
const nameLink = "block truncate underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none";
const HEADS: { sort: ProjectSort; text: string }[] = [
  { sort: "runs", text: "Runs" }, { sort: "failed", text: "Failed" }, { sort: "cost", text: "Cost" }, { sort: "time", text: "Time per run" }, { sort: "month", text: "This month" },
];
export const SORT_WORDS: Record<ProjectSort, string> = { failed: "Most failed", runs: "Most runs", cost: "Highest cost", time: "Slowest", month: "Most this month", last: "Last run", name: "Name" };

/** Every project once: a sentence worth knowing, its runs over time, and its numbers. Quiet projects are thin rows at the end. */
export function ProjectList({ overview, active, quiet, total, alerts, notes, sort, direction, onSort, searching }: {
  overview: ProjectsOverview;
  active: Project[];
  quiet: Project[];
  /** Projects in the workspace, before the search. */
  total: number;
  alerts: Map<string, string>;
  notes: Map<string, ProjectNote>;
  sort: ProjectSort;
  direction: SortDirection;
  onSort: (sort: ProjectSort, direction?: SortDirection) => void;
  searching: boolean;
}) {
  const [rows, setRows] = useState(FIRST_ROWS);
  const [showQuiet, setShowQuiet] = useState(false);
  const many = total >= MANY_PROJECTS;
  const numbers = new Map(overview.projects.map((project) => [project.projectId, project]));
  const shown = many && !searching ? active.slice(0, rows) : active;
  const folded = many && !showQuiet && !searching && active.length > 0 && quiet.length > 1;
  const found = active.length + quiet.length;
  const quietCost = quiet.reduce((sum, project) => sum + (numbers.get(project._id)?.month.costUsd ?? 0), 0);
  const quietUnknown = quiet.reduce((sum, project) => sum + (numbers.get(project._id)?.month.unknownCostSteps ?? 0), 0);
  const Arrow = direction === "desc" ? ArrowDown : ArrowUp;
  const head = (item: ProjectSort, text: string, className: string) => (
    <div role="columnheader" aria-sort={sort === item ? (direction === "desc" ? "descending" : "ascending") : "none"} className={className}>
      <button type="button" onClick={() => onSort(item)} className={`inline-flex items-center gap-[3px] whitespace-nowrap hover:text-white focus-visible:outline focus-visible:outline-1 ${sort === item ? "text-white" : ""}`}>
        {text}{sort === item ? <Arrow className="size-[13px]" aria-hidden /> : null}
      </button>
    </div>
  );

  return (
    <section aria-label="Projects" className="border border-[#262C35] bg-[#0E1115]">
      <div className={`flex h-11 items-center justify-between bg-[#111418] px-4 text-[15px] ${narrow}`}>
        <h2 className="font-semibold text-white">{searching ? `${found} of ${total}` : count(total)} project{total === 1 ? "" : "s"}</h2>
        <div className="relative flex items-center">
          <select aria-label="Sort projects" value={sort} onChange={(event) => onSort(event.target.value as ProjectSort, event.target.value === "name" ? "asc" : "desc")} className="h-10 cursor-pointer appearance-none bg-[#111418] pr-[22px] text-right text-[14px] text-[#C9CED6] max-[700px]:text-[16px]">
            {(Object.keys(SORT_WORDS) as ProjectSort[]).map((item) => <option key={item} value={item}>{SORT_WORDS[item]}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-0 size-3.5 text-[#9BA3AF]" aria-hidden />
        </div>
      </div>
      <div role="table" aria-label="Projects">
        <div role="row" className={`h-9 border-b border-[#262C35] bg-[#111418] text-[13px] ${dim} max-[1279px]:!hidden ${grid}`}>
          {head("name", searching ? `${found} of ${total} projects` : `${count(total)} project${total === 1 ? "" : "s"}`, "pl-5 [&_button]:text-[14px] [&_button]:font-semibold [&_button]:text-white")}
          <div role="columnheader">{RANGE_NAME[overview.range]}</div>
          {HEADS.map(({ sort: item, text }) => <span key={item} className="contents">{head(item, text, "flex justify-end")}</span>)}
          {head("last", "Last run", "pl-6")}
        </div>
        {shown.map((project) => {
          const own = numbers.get(project._id)!;
          return <ProjectRow key={project._id} project={project} numbers={own} overview={overview} tight={many} sentence={projectSentence(own, overview.failures, alerts.get(project._id), notes.get(project._id))} />;
        })}
        {active.length > shown.length ? (
          <button type="button" onClick={() => setRows(rows + ROWS_MORE)} className="block h-11 w-full border-t border-[#1F242C] px-5 text-left text-[13.5px] text-[#E6E9EE] underline decoration-[#6B7380] underline-offset-[3px] hover:bg-[#13171C] max-sm:px-4">Show {Math.min(ROWS_MORE, active.length - shown.length)} more</button>
        ) : null}
        {folded ? (
          <div role="row" className={`border-t border-[#1F242C] text-[13.5px] ${dim} ${grid} min-h-[42px] max-[1279px]:flex max-[1279px]:items-center max-[1279px]:justify-between max-[1279px]:gap-3 max-[1279px]:px-4`}>
            <div role="cell" className="font-medium min-[1280px]:pl-5">{quiet.length} quiet projects</div>
            <div role="cell" className="whitespace-nowrap min-[1280px]:col-span-5 max-sm:hidden">No runs in the {RANGE_NAME[overview.range].toLowerCase()}</div>
            <div role="cell" className="text-right font-mono" title={costNote(quietUnknown)}>{costText(quietCost, quietUnknown, monthMoney)}</div>
            <div role="cell" className="min-[1280px]:pl-6"><button type="button" onClick={() => setShowQuiet(true)} className="whitespace-nowrap text-[#E6E9EE] underline decoration-[#6B7380] underline-offset-[3px] max-sm:h-10">Show all {quiet.length}</button></div>
          </div>
        ) : quiet.map((project) => <QuietRow key={project._id} project={project} numbers={numbers.get(project._id)} now={overview.now} />)}
      </div>
    </section>
  );
}

const STATE = { failed: { color: "bg-[#FF6B6B]", word: "Failed" }, running: { color: "bg-[#5BE3A0]", word: "Running" }, finished: { color: "bg-[#5B6472]", word: "Finished" } };

/** What was asked, in quotes when it is something a person wrote and not data or a file name. */
function asked(last: LastRun) {
  const text = last.preview.replace(/\s+/g, " ").trim();
  if (!text) return last.name || "Open the run";
  return /^[[{<]/.test(text) || !text.includes(" ") ? text : `“${text}”`;
}

function sentenceText(sentence: Sentence, overview: ProjectsOverview): ReactNode {
  if (!sentence) return "Nothing failed";
  const step = "step" in sentence ? <span className="font-mono text-[0.96em] tracking-[-0.02em]">{sentence.step}</span> : null;
  switch (sentence.kind) {
    case "fails": return <>Fails at {step}{sentence.since ? ` ${startedAt(sentence.since, sentence.runs, overview.now)}` : ""}</>;
    case "failed": return `${count(sentence.runs)} run${sentence.runs === 1 ? "" : "s"} failed`;
    case "alert": return sentence.text;
    case "fixed": return <>Your fix for {step} worked</>;
    case "prompt": return `${sentence.faster ? "Faster" : "Slower"} since a new prompt at ${moment(sentence.at, overview.now)}`.replace(/ at (\d+ \w+)$/, " on $1");
    case "volume": return `Far ${sentence.more ? "more" : "fewer"} runs than ${RANGE_BEFORE[overview.range]}`;
    case "model": return `Runs on ${sentence.model}`;
  }
}

function ProjectRow({ project, numbers: own, overview, sentence, tight }: { project: Project; numbers: ProjectNumbers; overview: ProjectsOverview; sentence: Sentence; tight: boolean }) {
  const { range, slots, now } = overview;
  const base = `/dashboard/${project._id}`;
  const was = own.before;
  const bad = own.failed > 0;
  const moved = (a: number | null, b: number | null | undefined) => movedAFifth(a, b ?? null, was?.runs ?? 0);
  const text = sentenceText(sentence, overview);
  const title = sentence?.kind === "alert" ? sentence.text : undefined;
  const cost = costText(own.costUsd, own.unknownCostSteps, money);
  const failedHref = homeTracingHref(project._id, RANGE_DAYS[range], { status: "error" });
  const last = own.last;
  const state = last && STATE[last.state];
  const words = last && state ? (last.state === "running" ? `Running, step ${last.steps}` : `${state.word} ${ago(last.at, now)}`) : "";

  return (
    <div role="row" data-testid="hub-project-row" className={`border-t border-[#1F242C] hover:bg-[#13171C] ${bad ? "shadow-[inset_3px_0_0_#FF6B6B]" : ""} ${tight ? "min-[1280px]:min-h-[47px]" : "min-[1280px]:min-h-[64px]"} max-[1279px]:px-4 max-[1279px]:pb-3.5 max-[1279px]:pt-[13px] ${grid}`}>
      <div role="cell" className="min-w-0 min-[1280px]:pl-5 min-[1280px]:pr-4">
        <div className="flex items-baseline justify-between gap-3">
          <Link href={base} title={project.name} className={`${nameLink} min-w-0 font-semibold text-white ${tight ? "text-[14px] leading-[18px]" : "text-[15px] leading-5"} max-[1279px]:text-[16px] max-[1279px]:leading-[22px]`}>{project.name}</Link>
          {bad ? <Link href={failedHref} className={`shrink-0 font-mono text-[15px] font-medium tracking-[-0.02em] text-[#FF8A8A] ${narrow}`}>{count(own.failed)} failed</Link> : null}
        </div>
        <p title={title} className={`truncate ${bad ? "text-[#FF8A8A]" : dim} ${tight ? "mt-px text-[12.5px] leading-4" : "mt-0.5 text-[13.5px] leading-[18px]"} max-[1279px]:text-[14px] max-[1279px]:leading-5`}>{text}</p>
        <p className={`mt-2 grid grid-cols-[34%_26%_minmax(0,1fr)] gap-3 font-mono text-[14px] leading-5 tracking-[-0.02em] text-[#E6E9EE] ${narrow}`}>
          <span className="truncate">{count(own.runs)} run{own.runs === 1 ? "" : "s"}</span><span className="truncate" title={costNote(own.unknownCostSteps)}>{cost.replace("unknown", "?")}</span>
          {last && state ? <Link href={attentionHref(project._id, last.runId)} className={`flex items-center justify-self-end gap-2 whitespace-nowrap ${dim}`}><i className={`size-[7px] ${state.color}`} aria-hidden /><span className="sr-only">{state.word}</span>{last.state === "running" ? "running" : ago(last.at, now)}</Link> : <span />}
        </p>
      </div>
      <div role="cell" className={`pr-3 ${wide}`}><RunBars range={range} slots={slots} runs={own.slots} failed={own.failedSlots} now={now} projectId={project._id} /></div>
      <Cell tight={tight} was={was && moved(own.runs, was.runs) ? count(was.runs) : null}>{count(own.runs)}</Cell>
      <Cell tight={tight} was={was && was.failed !== own.failed ? count(was.failed) : null}>{bad ? <Link href={failedHref} className="font-medium text-[#FF8A8A] hover:underline">{count(own.failed)}</Link> : <span className="text-[#7D8693]">0</span>}</Cell>
      <Cell tight={tight} title={costNote(own.unknownCostSteps)} was={was && moved(own.costUsd, was.costUsd) ? money(was.costUsd) : null}><Link href={`${base}/costs?range=${range}`} className={`hover:underline ${cost.length > 9 ? "text-[12px]" : ""}`}>{cost}</Link></Cell>
      <Cell tight={tight} was={was && moved(own.medianMs, was.medianMs) ? runTime(was.medianMs) : null}>{own.medianMs === null ? "-" : runTime(own.medianMs)}</Cell>
      <Cell tight={tight} title={costNote(own.month.unknownCostSteps)}><MonthCost numbers={own} /></Cell>
      <div role="cell" className={`min-w-0 pl-6 pr-4 ${wide}`}>
        {last && state ? (
          <>
            <Link href={attentionHref(project._id, last.runId)} title={last.preview || undefined} className={`${nameLink} text-[#E6E9EE] ${tight ? "text-[13.5px] leading-[18px]" : "text-[14px] leading-5"}`}>{asked(last)}</Link>
            <p className={`flex items-center gap-2 truncate ${dim} ${tight ? "mt-px text-[12.5px] leading-4" : "mt-0.5 text-[13.5px] leading-[18px]"}`} title={new Date(last.at).toLocaleString()}><i className={`size-[7px] shrink-0 ${state.color}`} aria-hidden />{words}</p>
          </>
        ) : null}
      </div>
    </div>
  );
}

function MonthCost({ numbers }: { numbers: ProjectNumbers }) {
  const text = costText(numbers.month.costUsd, numbers.month.unknownCostSteps, monthMoney);
  return <span className={text.length > 9 ? "text-[12px]" : ""}>{text}</span>;
}

function Cell({ children, was, title, tight }: { children: ReactNode; was?: string | null; title?: string; tight: boolean }) {
  return (
    <div role="cell" title={title} className={`self-center text-right font-mono tracking-[-0.02em] text-[#E6E9EE] ${tight ? "min-h-[35px] text-[14px] leading-[18px]" : "min-h-10 text-[15px] leading-5"} ${wide}`}>
      {children}
      {was ? <span className={`block font-sans tracking-normal ${dim} ${tight ? "text-[12.5px] leading-4" : "mt-0.5 text-[13px] leading-[18px]"}`}>was {was}</span> : null}
    </div>
  );
}

function QuietRow({ project, numbers, now }: { project: Project; numbers: ProjectNumbers | undefined; now: number }) {
  const last = numbers?.last;
  const setup = <Link href={`/dashboard/${project._id}/quickstart`} className="text-[#E6E9EE] underline decoration-[#6B7380] underline-offset-[3px]">Connect your agent</Link>;
  const words = last ? (now - Date.parse(last.at) < 86_400_000 ? `Last run ${ago(last.at, now)}` : `No runs since ${day(Date.parse(last.at))}`) : numbers?.onlyTests ? "Only test runs so far" : "No runs yet";
  return (
    <div role="row" data-testid="hub-project-row" className={`border-t border-[#1F242C] text-[13.5px] ${dim} ${grid} min-h-9 hover:bg-[#13171C] max-[1279px]:flex max-[1279px]:h-11 max-[1279px]:items-center max-[1279px]:justify-between max-[1279px]:gap-3 max-[1279px]:px-4`}>
      <div role="cell" className="min-w-0 min-[1280px]:pl-5"><Link href={`/dashboard/${project._id}`} title={project.name} className={`${nameLink} text-[15px] font-medium`}>{project.name}</Link></div>
      <div role="cell" className={`whitespace-nowrap min-[1280px]:col-span-5 ${last ? "" : "max-[1279px]:hidden"}`}>{words}</div>
      <div role="cell" className={`text-right font-mono text-[15px] tracking-[-0.02em] ${wide}`}>{numbers && (numbers.month.costUsd || numbers.month.unknownCostSteps) ? <MonthCost numbers={numbers} /> : null}</div>
      <div role="cell" className={`min-w-0 min-[1280px]:pl-6 min-[1280px]:pr-4 ${last ? wide : "shrink-0"}`}>{last ? <Link href={attentionHref(project._id, last.runId)} title={last.preview || undefined} className={nameLink}>{asked(last)}</Link> : setup}</div>
    </div>
  );
}
