/** The four hops a span takes, each tagged with where it runs. The US queue is the one yellow thing. */
export const hops = [
  { name: "Your agent", where: "Your servers", body: "The SDK or OTLP exporter sends spans with a project key. Plaintext keys are shown once and stored hashed." },
  { name: "Redaction", where: "EU", body: "Email, phone, card, SSN and API-key patterns are removed before queued events leave the EU region." },
  { name: "Queue", where: "US", body: "Inngest Cloud processes queued span events in the United States, which is why we do not claim end-to-end EU residency." },
  { name: "Storage", where: "EU", body: "Accounts in Convex and cache in Redis sit in Ireland. Traces go to our own ClickHouse database on a server in Frankfurt, Germany, scoped to the project that owns the key." },
] as const;

/** One span travels the four hops; the marker stands still for reduced motion. */
export function SpanPath() {
  return (
    <div>
      <ol className="grid gap-5 md:grid-cols-4 md:gap-4">
        {hops.map((h, i) => {
          const us = h.where === "US";
          return (
            <li key={h.name} className={`flex gap-10 md:min-h-[260px] flex-col justify-between border-2 p-6 transition-colors duration-200 ${us ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]" : "border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]/0 hover:bg-[#eceae3] hover:text-[#090909]"}`}>
              <div className="flex items-start justify-between font-mono text-[10px] uppercase tracking-[0.16em]">
                <span>Hop {i + 1}</span>
                <span className={us ? "" : "opacity-70"}>{h.where}</span>
              </div>
              <div>
                <h3 className="font-pixel text-3xl leading-none tracking-[-0.05em]">{h.name}</h3>
                <p className="mt-3 text-sm leading-6 opacity-80">{h.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="relative mt-6 h-4 border-y-2 border-[#eceae3]/30" aria-hidden="true">
        <span className="span-run absolute top-1/2 block size-3 -translate-y-1/2 bg-[#f4d44d]" />
      </div>
      <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] opacity-60">One span, left to right</p>
      <style>{`.span-run{left:0;animation:span-run 6s cubic-bezier(.45,0,.2,1) infinite}@keyframes span-run{0%{left:0}85%,100%{left:calc(100% - .75rem)}}@media (prefers-reduced-motion:reduce){.span-run{animation:none;left:calc(100% - .75rem)}}`}</style>
    </div>
  );
}
