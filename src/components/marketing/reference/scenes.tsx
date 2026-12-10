import type { ReactNode } from "react";
import { getAvailableRegions } from "@/lib/regions";

// Labelled pixel scenes for the reference page headers (security, status, integrations, roadmap).
// They sit on the black header and fill the space given; every label is taken from the page itself.

function Label({ children, yellow, wrap, className = "" }: { children: ReactNode; yellow?: boolean; wrap?: boolean; className?: string }) {
  return <span className={`block ${wrap ? "" : "whitespace-nowrap"} font-mono text-[11px] uppercase leading-tight tracking-[0.12em] sm:text-xs ${yellow ? "text-[#f4d44d]" : "text-[#eceae3]/65"} ${className}`}>{children}</span>;
}

// Motion runs only when allowed; the still pose is a complete scene.
const MOTION = `@media (prefers-reduced-motion: no-preference){
.rf-pulse{animation:rf-pulse 2.4s steps(1,end) infinite}
.rf-plug{animation:rf-plug 4s ease-out infinite}
.rf-spin{animation:rf-spin 14s linear infinite;transform-origin:50px 50px}
.rf-bob{animation:rf-bob 2.4s steps(2,end) infinite}
}
@keyframes rf-pulse{0%,50%{opacity:1}51%,100%{opacity:.25}}
@keyframes rf-plug{0%{transform:translateX(-55%)}35%,100%{transform:translateX(0)}}
@keyframes rf-spin{to{transform:rotate(360deg)}}
@keyframes rf-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}`;

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="relative h-full min-h-[220px] w-full overflow-hidden">
      <style>{MOTION}</style>
      {children}
    </div>
  );
}

/** Security: a vault door (frame, hinges, round door, bolts, spoked wheel); each label points at one part and names a claim from the page. */
export function VaultScene() {
  const bolts = [30, 90, 150, 210, 270, 330].map((d) => [50 + 38 * Math.cos((d * Math.PI) / 180), 50 + 38 * Math.sin((d * Math.PI) / 180)]);
  const labels = [["Isolation", 100, 8], ["EU region", 76.5, 20], ["Encryption", 70, 50], ["Key hashing", 83, 69]] as const;
  return (
    <Stage label="A vault door with hinges, bolts and a spoked wheel. Labels: project isolation on the frame, EU region on the door, encryption on the wheel and hashed keys on the bolts">
      <div className="absolute left-[5%] top-1/2 aspect-square h-[74%] -translate-y-1/2 sm:h-[80%]">
        <svg aria-hidden="true" viewBox="0 0 100 100" shapeRendering="crispEdges" className="absolute inset-0 size-full overflow-visible">
          <rect x="2" y="2" width="96" height="96" fill="#eceae3" fillOpacity="0.08" stroke="#eceae3" strokeWidth="2.5" />
          <rect x="-1" y="14" width="5" height="14" fill="#eceae3" /><rect x="-1" y="72" width="5" height="14" fill="#eceae3" />
          <circle cx="50" cy="50" r="40" fill="#090909" stroke="#eceae3" strokeWidth="2.5" />
          {bolts.map(([x, y]) => <rect key={`${x}${y}`} x={x - 2.5} y={y - 2.5} width="5" height="5" fill="#eceae3" />)}
          <g className="rf-spin">
            <circle cx="50" cy="50" r="17" fill="none" stroke="#f4d44d" strokeWidth="3" />
            {[0, 45, 90, 135].map((d) => <line key={d} x1="50" y1="24" x2="50" y2="76" stroke="#f4d44d" strokeWidth="3" transform={`rotate(${d} 50 50)`} />)}
            <circle cx="50" cy="50" r="5" fill="#f4d44d" />
          </g>
        </svg>
        {labels.map(([name, x, y]) => (
          <div key={name}>
            <span className="absolute h-px bg-[#eceae3]/60" style={{ top: `${y}%`, left: `${x}%`, right: "-20px" }} aria-hidden="true" />
            <span className="absolute -translate-y-1/2" style={{ top: `${y}%`, left: "calc(100% + 26px)" }}><Label yellow={name === "Encryption"}>{name}</Label></span>
          </div>
        ))}
      </div>
    </Stage>
  );
}

/** Status: one tower per available region, a light on each surface the page watches; the beacon pulses yellow. */
export function RegionTowerScene() {
  const floors = ["Dashboard + auth", "Ingestion", "Trace queries", "Alerts + policies"];
  const regions = getAvailableRegions();
  return (
    <Stage label="Region towers, one per region, each with a light for dashboard, ingestion, queries and alerts. The lights are not live.">
      <Label className="absolute left-[6%] top-[6%]">Region checks</Label>
      <div className="absolute inset-x-[6%] bottom-[8%] top-[16%] flex items-end justify-center gap-6">
        {regions.map((r) => (
          <div key={r.id} className="flex h-full w-full max-w-[300px] flex-col items-center justify-end">
            <span className="rf-pulse block size-4 bg-[#f4d44d] sm:size-5" aria-hidden="true" />
            <Label yellow className="mt-1">{r.shortName} · {r.location}</Label>
            <span className="block w-1.5 flex-1 bg-[#eceae3]/60" aria-hidden="true" />
            <div className="flex w-full flex-col gap-1 border-[3px] border-[#eceae3] bg-[#eceae3]/10 p-1.5 sm:border-4 sm:gap-1.5 sm:p-2">
              {floors.map((f) => (
                <div key={f} className="flex items-center gap-2 bg-[#090909] px-2 py-1 sm:py-2">
                  <span className="block size-2.5 bg-[#eceae3] sm:size-3" aria-hidden="true" />
                  <Label>{f}</Label>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-[6%] h-1.5 bg-[#eceae3]/60" aria-hidden="true" />
    </Stage>
  );
}

/** Rate limits: three pixel meters (minute, day, month) fill toward a gate; one yellow request waits at the gate with its Retry-After. */
export function GateScene() {
  const meters = [["Per minute", 9], ["Per day", 6], ["Per month", 4]] as const;
  return (
    <Stage label="Three pixel meters for the per-minute, per-day and per-month limits fill toward a gate. A yellow request waits at the gate, labelled 429 and Retry-After.">
      <div className="absolute inset-x-[6%] top-1/2 flex -translate-y-1/2 flex-col gap-5 sm:gap-7">
        {meters.map(([name, filled], row) => (
          <div key={name} className="flex items-center gap-3">
            <Label className="w-[84px] shrink-0 sm:w-[92px]">{name}</Label>
            <div className="flex flex-1 gap-1" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i} className={`block h-5 flex-1 sm:h-7 ${i < filled ? "bg-[#eceae3]" : "border border-[#eceae3]/35"} ${row === 0 && i === filled - 1 ? "rf-pulse" : ""}`} />
              ))}
            </div>
            <span className="block h-12 w-1.5 shrink-0 bg-[#eceae3] sm:h-14" aria-hidden="true" />
            {row === 0 ? (
              <span className="hidden shrink-0 items-center gap-2 sm:flex"><span className="rf-bob block size-5 bg-[#f4d44d] sm:size-7" aria-hidden="true" /><Label yellow>429 · Retry-After</Label></span>
            ) : (
              <span className="hidden w-[140px] shrink-0 sm:block" aria-hidden="true" />
            )}
          </div>
        ))}
        <span className="flex items-center gap-2 sm:hidden"><span className="rf-bob block size-5 bg-[#f4d44d]" aria-hidden="true" /><Label yellow>429 · Retry-After</Label></span>
      </div>
    </Stage>
  );
}

/** Integrations: a board of six sockets named from the adapters list; a yellow plug slides into OpenTelemetry. */
export function PlugBoardScene() {
  const sockets = ["OpenTelemetry (OTLP)", "LangChain", "OpenAI SDK", "Anthropic SDK", "Slack", "CrewAI"];
  return (
    <Stage label="A plug board with six sockets: OpenTelemetry, LangChain, OpenAI SDK, Anthropic SDK, Slack and CrewAI, with one plug in OpenTelemetry">
      <div className="absolute inset-x-[8%] top-1/2 grid -translate-y-1/2 grid-cols-3 gap-x-3 gap-y-5 sm:gap-y-8">
        {sockets.map((name, i) => (
          <div key={name} className="relative flex flex-col items-center gap-2 [&>span:first-child]:mx-auto">
            <span className="relative flex h-10 w-full max-w-[120px] items-center justify-center gap-3 bg-[#eceae3] sm:h-16" aria-hidden="true">
              <span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" /><span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" />
            </span>
            {i === 0 && (
              <span className="rf-plug absolute -top-1.5 left-0 flex h-[calc(2.5rem+12px)] w-[58%] max-w-[70px] items-center justify-end bg-[#f4d44d] pr-1 sm:h-[calc(4rem+12px)] sm:max-w-[84px]" aria-hidden="true">
                <span className="absolute right-full top-1/2 block h-1.5 w-[400px] -translate-y-1/2 bg-[#f4d44d]" />
                <span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" />
              </span>
            )}
            <Label yellow={i === 0} wrap className="w-full text-center">{name}</Label>
          </div>
        ))}
      </div>
    </Stage>
  );
}

/** Roadmap: three rising stepping stones, one per stage, each named with an item from the page; the middle one is yellow. */
export function SteppingStonesScene() {
  const steps = [["Shipped", "OpenTelemetry ingestion", 18], ["In progress", "Supported-limit reporting", 36], ["Planned", "CI regression checks", 54]] as const;
  return (
    <Stage label="Three rising stepping stones: shipped, in progress and planned, with an item on each">
      <div className="absolute inset-x-[5%] bottom-[16%] top-[8%]">
        {steps.map(([stage, item, h], i) => (
          <div key={stage} className="absolute bottom-0 flex flex-col items-center" style={{ left: `${i * 33.3}%`, width: "31%", height: `${h + 20}%` }}>
            <span className={`${i === 1 ? "rf-bob" : ""} mb-1 block text-center`}>
              <Label wrap yellow={i === 1} className="text-center">{stage}</Label>
              <Label yellow={i === 1} wrap className="mt-1 text-center normal-case tracking-normal">{item}</Label>
            </span>
            <span className={`block w-full flex-1 border-[3px] sm:border-4 ${i === 1 ? "border-[#f4d44d] bg-[#f4d44d]" : "border-[#eceae3] bg-[#eceae3]/[0.12]"}`} aria-hidden="true" />
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-[14%] h-1.5 bg-[#eceae3]/60" aria-hidden="true" />
      <Label className="absolute inset-x-0 bottom-[4%] text-center">Roadmap</Label>
    </Stage>
  );
}
