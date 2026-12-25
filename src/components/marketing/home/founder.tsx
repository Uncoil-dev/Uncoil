import Link from "next/link";
import { QuickNote } from "@/components/marketing/quick-note";
import { LABEL } from "./ui";

// The address the /contact page offers for general questions.
export const MAIL = "kb@uncoil.dev";

/** A short note from the person who builds Uncoil, with a two-field note to him under the signature. */
export function FounderNote() {
  return (
    <section id="note" className="px-5 pb-14 pt-12 text-[#090909] md:px-10 md:pb-20 md:pt-16" aria-labelledby="mix-note-title">
      <div className="mx-auto max-w-[50rem] border-2 border-[#090909] bg-[#eceae3] p-8 shadow-[10px_10px_0_0_#090909] md:p-12">
        <h2 id="mix-note-title" className={`text-black/60 ${LABEL}`}>A note from the builder</h2>
        <div className="mt-5 space-y-3 text-lg leading-8">
          <p>I built Uncoil by myself.</p>
          <p>I made it because agents fail quietly. A run ends, the log looks fine, and the step that actually went wrong is a few lines up with nothing pointing at it. I wanted every step in front of me, so I built something that shows them.</p>
          <p>It&apos;s still just me. If something&apos;s broken, confusing or missing, write to me below. I&apos;m the one who reads it, and the one who fixes it.</p>
        </div>
        <p className="mt-5 font-pixel text-4xl tracking-[-0.06em]">Kristoffer</p>
        <div className="mt-8 border-t-2 border-[#090909] pt-8">
          <QuickNote campaign="home-note" />
        </div>
        <p className={`mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 ${LABEL}`}>
          <a href={`mailto:${MAIL}`} className="inline-flex min-h-11 items-center border-b border-[#090909] hover:bg-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            {MAIL}
          </a>
          <Link href="/contact" className="inline-flex min-h-11 items-center text-black/60 underline underline-offset-4 hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            Other ways to reach us
          </Link>
        </p>
      </div>
    </section>
  );
}
