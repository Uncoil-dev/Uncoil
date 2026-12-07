import Link from "next/link";

export const metadata = { title: "Link turned off", robots: { index: false, follow: false } };

export default function SharedRunGone() {
  const marketing = process.env.NEXT_PUBLIC_MARKETING_ORIGIN || "https://www.uncoil.dev";
  const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#090909] px-5 text-[#eceae3]">
      <div className="w-full max-w-lg border-2 border-[#eceae3] p-8 shadow-[8px_8px_0_#eceae3]/25">
        <Link href={marketing} className={`font-pixel text-2xl tracking-[-0.06em] ${ring}`}>uncoil</Link>
        <h1 className="mt-8 font-pixel text-[clamp(2.2rem,8vw,3.25rem)] leading-[0.92] tracking-[-0.06em] text-balance">This link is turned off</h1>
        <p className="mt-4 text-base leading-7 text-[#eceae3]/70">The owner stopped sharing this run, or the link is wrong. Ask them for a new link.</p>
        <p className="mt-6 border-t-2 border-[#eceae3]/20 pt-5 text-sm leading-6 text-[#eceae3]/70">Uncoil records every step, cost and failure of an AI agent so a bad run is easy to explain and share.</p>
        <Link href={marketing} className={`mt-5 inline-flex h-11 items-center bg-[#f4d44d] px-5 font-mono text-[11px] uppercase text-[#090909] transition-colors hover:bg-[#fff4b5] ${ring}`}>What is Uncoil?</Link>
      </div>
    </main>
  );
}
