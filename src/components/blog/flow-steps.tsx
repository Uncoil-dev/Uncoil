export type FlowStep = { label: string; title: string; body: string };

/** A short left-to-right path (top-to-bottom on phones): numbered boxes joined by arrows that name what passes between them. */
export function FlowSteps({ title, caption, steps, links }: { title?: string; caption?: string; steps: FlowStep[]; links?: string[] }) {
  return (
    <figure className="blog-wide not-prose my-14 text-[#090909]">
      {title ? <p className="m-0 mb-5 font-[family-name:var(--font-geist-pixel-square)] text-[1.35rem] leading-none tracking-[-0.04em]">{title}</p> : null}
      <ol className="m-0 flex list-none flex-col items-stretch gap-0 p-0 md:flex-row">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col md:flex-1 md:flex-row">
            {i > 0 ? (
              <span aria-hidden="true" className="flex shrink-0 items-center justify-center gap-2 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909]/60 md:w-24 md:flex-col md:gap-1 md:py-0">
                <span className="text-base leading-none text-[#090909] md:hidden">↓</span>
                <span className="hidden text-base leading-none text-[#090909] md:block">→</span>
                {links?.[i - 1] ? <span className="text-center">{links[i - 1]}</span> : null}
              </span>
            ) : null}
            <div className={`flex-1 border-2 border-[#090909] p-5 ${i === steps.length - 1 ? "bg-[#090909] text-[#eceae3] shadow-[6px_6px_0_0_#f4d44d]" : "bg-[#eceae3] shadow-[6px_6px_0_0_#090909]"}`}>
              <p className={`m-0 font-mono text-[10px] uppercase tracking-[0.16em] ${i === steps.length - 1 ? "text-[#eceae3]/60" : "text-[#090909]/55"}`}>
                {String(i + 1).padStart(2, "0")} · {s.label}
              </p>
              <p className="m-0 mt-3 font-[family-name:var(--font-geist-pixel-square)] text-[1.2rem] leading-[1.05] tracking-[-0.04em]">{s.title}</p>
              <p className={`m-0 mt-2 text-[14px] leading-relaxed ${i === steps.length - 1 ? "text-[#eceae3]/75" : "text-[#090909]/75"}`}>{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
      {caption ? <figcaption className="mt-5 text-[15px] leading-relaxed text-[#090909]/75">{caption}</figcaption> : null}
    </figure>
  );
}
