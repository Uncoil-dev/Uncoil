import Link from "next/link";
import { Bot, Check, Search, Sparkle, Wrench, X } from "lucide-react";
import type { LiveRow, LiveState } from "@/components/onboarding/live-state";
import { runStepRows, type RunSpan, type StepRow } from "@/components/onboarding/run-steps";

const LINK = "underline underline-offset-4 outline-none !text-[#ECEAE3]/70 hover:!text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-[#f4d44d]";
const MONO_LINK = `inline-flex min-h-11 items-center font-mono text-[11px] font-medium uppercase tracking-[0.1em] ${LINK}`;
const OUTLINE_BUTTON = "inline-flex h-11 items-center border-2 border-[#ECEAE3] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] !text-[#ECEAE3] outline-none transition-colors hover:bg-[#ECEAE3] hover:!text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-60";

type Links = { keysHref: string; supportHref: string; runHref: string; openRunHref?: string };

/** What Uncoil hears from the agent, as it happens: the project, the connection, then the first run drawn step by step. */
export function LiveWindow({ name, state, steps, failedId, links, onSendTest }: {
  name: string;
  state: LiveState;
  /** The steps of the run on show: undefined while they are read, null when they could not be. */
  steps?: RunSpan[] | null;
  failedId?: string;
  links?: Links;
  onSendTest?: () => void;
}) {
  return (
    <aside aria-label="What Uncoil has received" className={`flex min-h-0 min-w-0 flex-col border-2 bg-[#0d0d0c] text-[#ECEAE3] ${state.lit ? "border-[#ECEAE3] shadow-[10px_10px_0_0_#f4d44d] @max-[939px]:shadow-[6px_6px_0_0_#f4d44d]" : "border-[#ECEAE3]/28"}`}>
      <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[#ECEAE3]/15 px-4 font-mono text-[13px] @min-[940px]:px-[22px]">
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span className="flex shrink-0 items-center gap-2 text-[12px] text-[#ECEAE3]/55">
          {state.header.listening ? <span aria-hidden="true" className="size-[9px] bg-[#f4d44d]" /> : null}
          {state.header.text}
        </span>
      </div>
      <ol className="shrink-0 px-4 py-2 @min-[940px]:px-[22px]">{state.rows.map((row, index) => <Row key={index} row={row} />)}</ol>
      <Body state={state} steps={steps} failedId={failedId} links={links} onSendTest={onSendTest} />
      <p role="status" className="sr-only">{state.say}</p>
    </aside>
  );
}

const ROW_COLOR: Record<LiveRow["state"], string> = { now: "text-[#ECEAE3]", done: "text-[#ECEAE3]/70", todo: "text-[#ECEAE3]/55", bad: "text-[#FF8A8A]" };

function Row({ row }: { row: LiveRow }) {
  return (
    <li className={`grid h-11 grid-cols-[26px_minmax(0,1fr)_auto] items-center border-b border-[#ECEAE3]/8 text-[15px] last:border-b-0 ${ROW_COLOR[row.state]}`}>
      <span aria-hidden="true">
        {row.state === "done" ? <Check className="size-4 text-[#f4d44d]" strokeWidth={3.4} />
          : row.state === "bad" ? <X className="size-4" strokeWidth={3.4} />
          : <span className={`block size-3 border-2 ${row.state === "now" ? "border-[#f4d44d] bg-[#f4d44d]" : "border-[#ECEAE3]/40"}`} />}
      </span>
      <span className="truncate">{row.text}</span>
      <span aria-hidden={row.timer || undefined} className={`pl-3 font-mono text-[12px] tabular-nums ${row.state === "now" ? "text-[#f4d44d]" : ""}`}>{row.right}</span>
    </li>
  );
}

function Body({ state, steps, failedId, links, onSendTest }: Pick<Parameters<typeof LiveWindow>[0], "state" | "steps" | "failedId" | "links" | "onSendTest">) {
  const { body } = state;
  const lower = "min-h-0 flex-1 flex-col border-t border-[#ECEAE3]/15 px-4 @min-[940px]:px-[22px]";
  if (body.kind === "steps") {
    const { rows, more } = steps ? runStepRows(steps, failedId) : { rows: [], more: 0 };
    return (
      <div className={`${lower} hidden overflow-hidden py-3.5 @min-[940px]:flex`}>
        {steps === null ? <p className="text-[13.5px] leading-5 text-[#ECEAE3]/55">{links ? <Link href={links.runHref} className={LINK}>Open the run</Link> : "Open the run"} to see its steps.</p> : null}
        <ol className="flex min-h-0 flex-1 flex-col">{rows.map((row, index) => <Step key={row.id} row={row} index={index} />)}</ol>
        {more || links?.openRunHref ? (
          <p className="flex shrink-0 items-center justify-between pt-1 font-mono text-[12px] text-[#ECEAE3]/55">
            <span>{more ? `+ ${more} more ${more === 1 ? "step" : "steps"}` : ""}</span>
            {links?.openRunHref ? <Link href={links.openRunHref} className={LINK}>Open it</Link> : null}
          </p>
        ) : null}
      </div>
    );
  }
  if (body.kind === "waiting") {
    return (
      <div className={`${lower} hidden overflow-hidden pb-4 pt-3.5 @min-[940px]:flex`}>
        <p className="mb-2 shrink-0 text-[13.5px] leading-5 text-[#ECEAE3]/55">
          Your first run is drawn here, step by step.
          {body.example ? <>{" "}<Link href="/demo" target="_blank" rel="noopener noreferrer" className={`ml-1.5 ${LINK}`}>See an example</Link></> : null}
        </p>
        <Ghost live={body.example} />
      </div>
    );
  }
  return (
    <div className={`${lower} flex gap-3 overflow-y-auto py-4`}>
      <h2 className="font-sans text-[15px] font-medium normal-case leading-5 tracking-normal text-[#ECEAE3]">{body.title}</h2>
      {body.kind === "help" && body.points.length ? (
        <ul className="grid gap-2 text-[14px] leading-5 text-[#ECEAE3]/70">
          {body.points.map((point) => <li key={point} className="grid grid-cols-[22px_minmax(0,1fr)]"><span aria-hidden="true" className="mt-[7px] size-[7px] bg-[#ECEAE3]/55" />{point}</li>)}
        </ul>
      ) : null}
      <p className="text-[14px] leading-[21px] text-[#ECEAE3]/70">{body.text}</p>
      {body.kind === "note" ? (
        body.link === "status" ? <a href="https://www.uncoil.dev/status" target="_blank" rel="noopener noreferrer" className={MONO_LINK}>See the status page</a>
          : body.link === "keys" && links ? <Link href={links.keysHref} className={`${OUTLINE_BUTTON} self-start`}>Open API keys</Link> : null
      ) : (
        <div className="mt-auto flex flex-wrap items-center gap-x-5">
          {body.button ? <button type="button" onClick={onSendTest} disabled={body.button === "sending"} className={OUTLINE_BUTTON}>{body.button === "sending" ? "Sending..." : "Send a test run"}</button> : null}
          <Link href="/docs/troubleshooting#the-run-never-appears" target="_blank" rel="noopener noreferrer" className={MONO_LINK}>Troubleshooting</Link>
          {links ? <a href={links.supportHref} className={MONO_LINK}>Email us</a> : null}
        </div>
      )}
    </div>
  );
}

const STEP_GRID = "grid max-h-[38px] min-h-0 flex-1 grid-cols-[152px_minmax(0,1fr)_56px] items-center gap-3 font-mono text-[12.5px] @min-[1080px]:grid-cols-[178px_minmax(0,1fr)_56px]";
const KIND_ICON: Record<string, typeof Bot> = { agent: Bot, llm: Sparkle, retrieval: Search, search: Search, retriever: Search, tool: Wrench };

function Step({ row, index }: { row: StepRow; index: number }) {
  const Icon = KIND_ICON[row.kind] ?? (row.nested ? Wrench : Bot);
  return (
    <li className={`${STEP_GRID} ${row.failed ? "text-[#FF8A8A]" : ""}`}>
      <span className={`flex min-w-0 items-center gap-2 ${row.nested ? "pl-4" : ""}`} title={row.name}>
        <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${row.kind === "llm" && !row.failed ? "text-[#f4d44d]" : ""}`} />
        <span className="truncate">{row.name}</span>
        {row.failed ? <span className="sr-only">, failed</span> : null}
      </span>
      <span aria-hidden="true" className="relative h-3.5">
        <span className={`absolute inset-y-0 origin-left motion-safe:animate-[setup-bar-grow_240ms_cubic-bezier(0.23,1,0.32,1)_backwards] ${row.failed ? "bg-[#FF8A8A]" : "bg-[#f4d44d]"}`} style={{ left: `${row.left}%`, width: `${row.width}%`, animationDelay: `${index * 240}ms` }} />
      </span>
      <span className={`whitespace-nowrap text-right text-[12px] ${row.failed ? "" : "text-[#ECEAE3]/55"}`}>{row.duration}</span>
    </li>
  );
}

/** Where the bars of an empty run sit: name width in px, then start and length in percent. */
const GHOSTS = [[110, 0, 100], [96, 0, 26], [70, 26, 7], [96, 33, 34], [64, 67, 12], [96, 79, 21]] as const;
/** Order in which the squares of a bar's left end fall away, like the bars of the logo. */
const DITHER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
const GHOST_WIDTH = 300;

function ghostPath(left: number, width: number) {
  const from = Math.round((left * GHOST_WIDTH) / 200) * 2;
  const columns = Math.max(2, Math.round((width * GHOST_WIDTH) / 200));
  let path = "";
  for (let y = 0; y < 7; y++) for (let x = 0; x < columns; x++) {
    if (DITHER[y % 4][x % 4] / 16 < ((x + 0.5) / columns) * 1.9 - 0.15) path += `M${from + x * 2} ${y * 2}h2v2h-2z`;
  }
  return path;
}
const GHOST_PATHS = GHOSTS.map(([, left, width]) => ghostPath(left, width));

/** The shape of a run that is not there yet. One bar is half yellow and pulses while we listen. */
function Ghost({ live }: { live: boolean }) {
  return (
    <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col">
      {GHOSTS.map(([name], index) => (
        <div key={index} className={STEP_GRID}>
          <span className={index ? "pl-4" : ""}><span className="block h-2 bg-[#ECEAE3]/8" style={{ width: name }} /></span>
          <svg viewBox={`0 0 ${GHOST_WIDTH} 14`} preserveAspectRatio="none" shapeRendering="crispEdges" className={`h-3.5 w-full ${live && index === 1 ? "motion-safe:animate-[pulse_2.4s_ease-in-out_infinite]" : ""}`}>
            <path d={GHOST_PATHS[index]} fill={live && index === 1 ? "rgba(244,212,77,0.5)" : "rgba(236,234,227,0.13)"} />
          </svg>
          <span />
        </div>
      ))}
    </div>
  );
}
