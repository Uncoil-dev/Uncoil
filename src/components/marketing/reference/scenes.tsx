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
.rf-bob{animation:rf-bob 2.4s steps(2,end) infinite}
}
@keyframes rf-pulse{0%,50%{opacity:1}51%,100%{opacity:.25}}
@keyframes rf-plug{0%{transform:translateX(-55%)}35%,100%{transform:translateX(0)}}
@keyframes rf-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}`;

function Stage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="relative h-full min-h-[220px] w-full overflow-hidden">
      <style>{MOTION}</style>
      {children}
    </div>
  );
}

/** Security: a vault door of four nested rings, each labelled with a claim from the page; encryption is the focal centre. */
export function VaultScene() {
  const rings = ["Isolation", "EU region", "Key hashing", "Encryption"];
  return (
    <Stage label="A vault door with four rings: project isolation, EU region, hashed keys and encryption at the centre">
      <div className="absolute left-[5%] top-1/2 aspect-square h-[74%] -translate-y-1/2 sm:h-[80%]">
        {rings.map((name, i) => (
          <div key={name}>
            <span className={`absolute border-[3px] sm:border-4 ${i === 3 ? "border-[#f4d44d] bg-[#f4d44d]" : "border-[#eceae3] bg-[#eceae3]/[0.07]"}`} style={{ inset: `${i * 11}%` }} aria-hidden="true" />
            <span className="absolute h-px bg-[#eceae3]/50" style={{ top: `${i * 11 + 5}%`, left: `${100 - i * 11 - 5}%`, right: "-20px" }} aria-hidden="true" />
            <span className="absolute -translate-y-1/2" style={{ top: `${i * 11 + 5}%`, left: "calc(100% + 26px)" }}><Label yellow={i === 3}>{name}</Label></span>
          </div>
        ))}
        <span className="absolute inset-[36%] flex items-center justify-center" aria-hidden="true"><span className="block h-[14%] w-full bg-[#090909]" /><span className="absolute block h-full w-[14%] bg-[#090909]" /></span>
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

/** Integrations: a board of six sockets named from the adapters list; a yellow plug slides into OpenTelemetry. */
export function PlugBoardScene() {
  const sockets = ["OpenTelemetry (OTLP)", "LangChain", "OpenAI SDK", "Anthropic SDK", "Slack", "CrewAI"];
  return (
    <Stage label="A plug board with six sockets: OpenTelemetry, LangChain, OpenAI SDK, Anthropic SDK, Slack and CrewAI, with one plug in OpenTelemetry">
      <div className="absolute inset-x-[6%] top-1/2 grid -translate-y-1/2 grid-cols-3 gap-x-3 gap-y-5 border-[3px] border-[#eceae3]/40 bg-[#eceae3]/[0.06] p-3 sm:gap-y-8 sm:border-4 sm:p-5">
        {sockets.map((name, i) => (
          <div key={name} className="relative flex flex-col items-center gap-2">
            <span className="relative flex h-10 w-full max-w-[120px] items-center justify-center gap-3 bg-[#eceae3] sm:h-16" aria-hidden="true">
              <span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" /><span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" />
              {i === 0 && (
                <span className="rf-plug absolute inset-0 flex items-center justify-center gap-3 bg-[#f4d44d]">
                  <span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" /><span className="block h-4 w-1.5 bg-[#090909] sm:h-7 sm:w-2" />
                </span>
              )}
            </span>
            <Label yellow={i === 0} wrap className="text-center">{name}</Label>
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
