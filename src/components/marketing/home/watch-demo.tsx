import Link from "next/link";

/** A 90 second captioned walk through one failed run in the sample project: the broken step, what it cost, and the fix check. */
export function WatchDemo() {
  return (
    <section className="relative bg-[#090909] px-5 pb-20 pt-16 text-[#eceae3] md:px-10 md:pb-24 md:pt-20" aria-labelledby="watch-demo-title">
      <div className="mx-auto w-full max-w-[1000px]">
        <h2 id="watch-demo-title" className="max-w-[26ch] font-pixel text-[clamp(2.4rem,4.6vw,4.2rem)] leading-[0.95] tracking-[-0.06em]">
          One broken run, start to fix.
        </h2>
        <p className="mt-5 max-w-[56ch] text-lg leading-7 text-[#eceae3]/75">
          90 seconds in the sample project: the step that failed, what it cost, and the check that the fix worked.
        </p>
        <div className="mt-8 border-2 border-[#eceae3] bg-[#090909] shadow-[10px_10px_0_#f4d44d]">
          <video
            className="block aspect-[16/10] w-full bg-[#090909]"
            controls
            playsInline
            preload="none"
            poster="/media/uncoil-demo-poster.jpg"
            aria-label="Captioned demo: an agent run fails, Uncoil shows the failing step and its cost, and the fix is checked"
          >
            <source src="/media/uncoil-demo.mp4" type="video/mp4" />
          </video>
        </div>
        <div className="mt-10">
          <Link
            href="/demo/project"
            className="inline-block border-2 border-[#eceae3] px-5 py-3 font-mono text-sm uppercase tracking-wide text-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
          >
            Open the same project yourself
          </Link>
        </div>
      </div>
    </section>
  );
}
