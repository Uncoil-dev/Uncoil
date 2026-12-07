import { PROBE_CHECKS, CHECK_DEADLINE_SECONDS, MANUAL_SURFACES, REPORT_FIELDS } from "./status-data";
import { getAvailableRegions } from "@/lib/regions";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
const MAIL = "mailto:hello@uncoil.dev?subject=Service%20incident";
/** A ruled box on ink that flips to cream when pointed at. */
const INK_BOX = "border-2 border-[#eceae3] bg-[#090909] shadow-[6px_6px_0_0_#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909]";
const CREAM_BOX = "border-2 border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909] transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3]";

/** What a single probe asks of a region, drawn as the request and the four things behind it. */
export function ProbeAnatomy() {
  const region = getAvailableRegions()[0];
  return (
    <section className="bg-[#eceae3] px-0 py-16 text-[#090909] md:py-24" aria-labelledby="probe-anatomy">
      <div className={WRAP}>
        <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#090909]" aria-hidden="true" />What the probe checks</p>
        <h2 id="probe-anatomy" className={`mt-6 max-w-3xl ${H2}`}>What does &ldquo;responding&rdquo; actually mean?</h2>
        <p className={`mt-6 max-w-xl opacity-75 ${BODY}`}>Your browser calls one health endpoint. That endpoint tests the services behind it and answers with the region it is in, so a reply from the wrong region never counts.</p>

        <div className="mt-12 md:mt-14">
          <div className={`mx-auto w-full max-w-md px-6 py-5 text-center ${CREAM_BOX}`}>
            <p className={LABEL}>Your browser asks</p>
            <p className="mt-2 break-all font-mono text-sm">GET {region.hostname}/api/health/region</p>
          </div>
          <div className="mx-auto h-8 w-0.5 bg-[#090909]" aria-hidden="true" />
          <ul className="grid gap-5 border-t-2 border-[#090909] pt-8 sm:grid-cols-2 lg:grid-cols-4">
            {PROBE_CHECKS.map((check, i) => (
              <li key={check.key} className={`flex flex-col p-6 ${CREAM_BOX}`}>
                <span className="font-pixel text-5xl leading-none tracking-[-0.06em]" aria-hidden="true">0{i + 1}</span>
                <h3 className="mt-8 font-pixel text-3xl leading-[0.95] tracking-[-0.055em]">{check.name}</h3>
                <p className="mt-3 flex-1 text-[15px] leading-6 opacity-80">{check.body}</p>
                <p className={`mt-6 inline-block self-start px-2.5 py-1.5 ${LABEL} ${check.kind === "Live check" ? "bg-[#f4d44d] text-[#090909]" : "border-2 border-current"}`}>{check.kind}</p>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-10 max-w-2xl font-mono text-[11px] uppercase leading-5 tracking-[0.12em] opacity-70">
          Each live check gets {CHECK_DEADLINE_SECONDS} seconds. All four passing is Responding; any failing is Degraded; no valid answer is Not responding.
        </p>
      </div>
    </section>
  );
}

/** The honest gap: what no monitor covers yet. */
export function CoverageGap() {
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="coverage-gap">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-16`}>
        <div>
          <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#f4d44d]" aria-hidden="true" />Not covered yet</p>
          <h2 id="coverage-gap" className={`mt-6 ${H2}`}>What no monitor watches yet.</h2>
          <p className={`mt-6 max-w-md text-white/75 ${BODY}`}>The probe above is real. The four surfaces below are reviewed by hand until their monitors are connected, so none of them shows a green light we have not earned.</p>
        </div>
        <ul className="grid gap-5 sm:grid-cols-2">
          {MANUAL_SURFACES.map((surface) => (
            <li key={surface.name} className={`flex min-h-[170px] flex-col justify-between p-6 ${INK_BOX}`}>
              <p className={`${LABEL} opacity-60`}>{surface.owner}</p>
              <div>
                <h3 className="font-pixel text-2xl leading-[0.95] tracking-[-0.05em] sm:text-[1.7rem]">{surface.name}</h3>
                <p className={`mt-4 ${LABEL} opacity-70`}>Monitor link pending</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What to send when something looks wrong, shown as the email itself. */
export function ReportIncident() {
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="report-incident">
      <div className={`${WRAP} grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16`}>
        <div>
          <p className={`flex items-center gap-3 ${LABEL}`}><span className="size-2 bg-[#090909]" aria-hidden="true" />Incident reports</p>
          <h2 id="report-incident" className={`mt-6 ${H2}`}>See a problem before the board does?</h2>
          <p className={`mt-6 max-w-md opacity-75 ${BODY}`}>Email us three lines. A person reads it and replies, not a form acknowledgement.</p>
          <a href={MAIL} className="mt-8 inline-flex min-h-14 items-center bg-[#f4d44d] px-7 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-black border-2 border-black shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] sm:text-xs">Open the email</a>
        </div>
        <div className={`${CREAM_BOX} p-0`}>
          <div className="flex items-center justify-between border-b-2 border-current px-5 py-3"><span className={LABEL}>New message</span><span className={`${LABEL} opacity-60`}>Draft</span></div>
          <dl className="px-5">
            <div className="flex gap-4 border-b-2 border-current/20 py-3"><dt className={`w-20 shrink-0 ${LABEL} opacity-60`}>To</dt><dd className="font-mono text-sm break-all">hello@uncoil.dev</dd></div>
            {REPORT_FIELDS.map((f) => (
              <div key={f.label} className="flex gap-4 border-b-2 border-current/20 py-3 last:border-b-0"><dt className={`w-20 shrink-0 ${LABEL} opacity-60`}>{f.label}</dt><dd className="text-[15px] leading-6">{f.value}</dd></div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
