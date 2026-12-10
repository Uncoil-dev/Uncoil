const SAMPLE = [
  { name: "refund policy question", count: 412, failing: 4 },
  { name: "reset account password", count: 268, failing: 9 },
  { name: "track order delivery", count: 190, failing: 21 },
  { name: "cancel subscription", count: 97, failing: 12 },
];

const BUTTON = "inline-flex h-9 items-center px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4D44D]";

/** The Topics page when the selected window holds no traces with an input. Both buttons act on real state. */
export function TopicsEmpty({ widened, onWiden, tracingHref }: { widened: boolean; onWiden: () => void; tracingHref: string }) {
  return (
    <section data-testid="topics-empty" aria-label="Topics: nothing here yet" className="mx-auto my-6 grid w-full max-w-5xl border border-[#262C35] bg-[#0E1115] md:my-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex flex-col justify-center gap-4 p-6 sm:p-8 lg:p-10">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F4D44D]">Topics</p>
        <h2 className="font-pixel text-3xl leading-none tracking-[-0.04em] text-[#E6E9EE] sm:text-4xl">No topics yet</h2>
        <p className="max-w-md text-sm leading-6 text-[#8B93A1]">
          Uncoil groups traces by what they were asked to do. It reads each trace&apos;s first input and joins similar ones, with no AI key needed. Nothing in this window has an input to group.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {widened ? null : <button type="button" onClick={onWiden} className={`${BUTTON} bg-[#F4D44D] text-[#090909] shadow-[3px_3px_0_#eceae3] hover:bg-[#f7de70]`}>Show last 30 days</button>}
          <a href={tracingHref} className={`${BUTTON} border border-[#262C35] text-[#E6E9EE] hover:border-[#4A5260]`}>Open Tracing</a>
        </div>
      </div>
      <div className="min-w-0 p-4 pt-0 sm:p-6 sm:pt-0 lg:p-6 lg:pl-0">
        <div className="h-full border border-[#262C35] bg-[#0B0D10]">
          <div className="flex items-center justify-between border-b border-[#1F242C] bg-[#11151A] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380]">
            <span>Topics by trace count</span>
            <span className="bg-[#F4D44D] px-1.5 py-0.5 text-[#090909]">Sample · not your data</span>
          </div>
          <ul aria-hidden="true" className="select-none divide-y divide-[#1F242C]">
            {SAMPLE.map((row) => (
              <li key={row.name} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 px-3 py-3 sm:px-4">
                <span className="text-[13px] text-[#E6E9EE]">{row.name}</span>
                <span className="font-mono text-xs text-[#E6E9EE]">{row.count} <span className="text-[#6B7380]">traces</span></span>
                <span className="col-span-2 flex items-center gap-3">
                  <span className="h-1.5 flex-1 bg-[#1F242C]"><span className="block h-full bg-[#FF6B6B]" style={{ width: `${row.failing}%` }} /></span>
                  <span className="w-20 text-right font-mono text-[11px] text-[#8B93A1]">{row.failing}% failing</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
