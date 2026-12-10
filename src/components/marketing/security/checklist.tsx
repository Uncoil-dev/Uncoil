import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { H2 } from "@/components/marketing/home/ui";
import { Pixel } from "./pixels";

export type Answer = { q: string; yes: boolean; a: string };

/**
 * The questions a security review asks first, as a two-sheet ledger: what ships today on a dark
 * sheet, what does not yet on a paper sheet drawn in dashed lines, like a part not built yet.
 */
export function Checklist({ answers }: { answers: readonly Answer[] }) {
  const have = answers.filter((x) => x.yes);
  const not = answers.filter((x) => !x.yes);
  return (
    <section id="checklist" className="scroll-mt-16 px-5 py-14 md:px-10 md:py-20" aria-labelledby="checklist-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="checklist-title" className={H2}>
            What we have. What we don&apos;t, yet.
          </h2>
          <p className="max-w-[40ch] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8 lg:pb-2">
            The questions a security review asks first, answered for today. Nothing here is a plan dressed up as a feature.
          </p>
        </div>
        <div className="mt-10 grid gap-6 md:grid-cols-2 md:gap-8">
          <div className="relative bg-[#090909] px-5 pb-4 pt-6 text-[#eceae3] md:px-8 md:pt-8">
            <Corners />
            <p className="flex items-center gap-3 font-pixel text-3xl leading-none tracking-[-0.05em]">
              <Pixel name="check" ink="#f4d44d" className="size-7" /> Have <span className="font-mono text-sm tracking-normal text-[#eceae3]/50">{have.length}</span>
            </p>
            <dl className="mt-5 border-t border-[#eceae3]/20">
              {have.map(({ q, a }) => (
                <div key={q} className="border-b border-[#eceae3]/15 py-3.5 last:border-b-0">
                  <dt className="text-[17px] font-medium">{q}</dt>
                  <dd className="mt-1 text-[15px] leading-6 text-[#eceae3]/65">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="border-2 border-dashed border-[#090909]/60 bg-[#eceae3]/70 px-5 pb-4 pt-6 md:px-8 md:pt-8">
            <p className="flex items-center gap-3 font-pixel text-3xl leading-none tracking-[-0.05em]">
              <Pixel name="open" className="size-7" /> Not yet <span className="font-mono text-sm tracking-normal text-[#090909]/50">{not.length}</span>
            </p>
            <dl className="mt-5 border-t border-[#090909]/25">
              {not.map(({ q, a }) => (
                <div key={q} className="border-b border-dashed border-[#090909]/25 py-3.5 last:border-b-0">
                  <dt className="text-[17px] font-medium">{q}</dt>
                  <dd className="mt-1 text-[15px] leading-6 text-[#090909]/65">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
