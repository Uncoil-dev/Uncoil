import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { GRID } from "@/components/marketing/home/paper";

/**
 * Shared frame for the checkout pages: slim header (logo + one way back), no site navbar, no footer.
 * With an aside: a cream column beside a dark scene. Without one: one calm column on the landing page's drafting-paper ground.
 */
export function CheckoutShell({ aside, children, backHref = "/pricing", backLabel = "← Back to pricing" }: { aside?: React.ReactNode; children: React.ReactNode; backHref?: string; backLabel?: string }) {
  if (!aside) {
    return (
      <main className="flex min-h-svh flex-col text-black" style={GRID}>
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 bg-[#090909] px-5 text-[#eceae3] md:px-10">
          <BrandLogo className="text-lg" />
          <Link href={backHref} className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 underline underline-offset-4 hover:text-[#f4d44d]">{backLabel}</Link>
        </header>
        <section className="flex flex-1 items-center justify-center px-5 py-14 md:px-10">
          <div className="w-full max-w-xl">{children}</div>
        </section>
      </main>
    );
  }
  return (
    <main className="flex min-h-svh flex-col bg-[#090909] text-black">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 px-5 text-[#eceae3] md:px-10">
        <BrandLogo className="text-lg" />
        <Link href={backHref} className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/70 underline underline-offset-4 hover:text-[#f4d44d]">{backLabel}</Link>
      </header>
      <div className="grid flex-1 lg:grid-cols-[7fr_5fr]">
        <aside className="order-2 flex flex-col items-center justify-center px-5 pb-14 pt-10 text-[#eceae3] md:px-10 lg:order-2 lg:pt-14">
          {aside}
        </aside>
        <section className="order-1 bg-[#eceae3] px-5 pb-16 pt-10 md:px-10 lg:order-1 lg:px-16 lg:pt-16">
          <div className="mx-auto max-w-xl">{children}</div>
        </section>
      </div>
    </main>
  );
}

export function TrustRow() {
  return (
    <ul className="mt-6 grid gap-2 font-mono text-[10px] uppercase leading-4 tracking-[0.1em] text-black/65 sm:grid-cols-3">
      {["Cancel any time", "Paid on Stripe, not on Uncoil", "Live the moment you pay"].map((item) => (
        <li key={item} className="flex gap-2"><span className="mt-1 size-1.5 shrink-0 bg-[#f4d44d] outline outline-1 outline-black" />{item}</li>
      ))}
    </ul>
  );
}

export type ReceiptRow = { text: string; state?: "done" | "next" | "later" };

/** Receipt scene for the dark column: a paper receipt coming out of a printer slot, listing the order. */
export function ReceiptScene({ label, heading, rows, totalLabel, total, caption, stamp }: { label: string; heading: string; rows: ReceiptRow[]; totalLabel: string; total: string; caption: string; stamp?: string }) {
  return (
    <figure className="w-full max-w-sm" aria-label={caption}>
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/70">{label}</p>
      <div className="mt-3 h-3 bg-[#eceae3]/25" aria-hidden="true" />
      <div className="mx-3 -mt-1.5 text-black motion-safe:animate-[receipt-print_1.1s_steps(12)_both]">
        <div className="relative bg-[#eceae3] px-5 pb-8 pt-6 [clip-path:polygon(0_0,100%_0,100%_calc(100%-8px),94%_100%,88%_calc(100%-8px),82%_100%,76%_calc(100%-8px),70%_100%,64%_calc(100%-8px),58%_100%,52%_calc(100%-8px),46%_100%,40%_calc(100%-8px),34%_100%,28%_calc(100%-8px),22%_100%,16%_calc(100%-8px),10%_100%,4%_calc(100%-8px),0_100%)]">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-black/65">Uncoil · order receipt</p>
          <p className="mt-3 font-pixel text-5xl leading-[0.9] tracking-[-0.07em]">{heading}</p>
          <ul className="mt-6 grid gap-2.5 border-t-2 border-black pt-5 text-sm">
            {rows.map((row, i) => (
              <li key={row.text} style={{ animationDelay: `${0.5 + i * 0.18}s` }} className={`flex gap-2.5 motion-safe:animate-[receipt-line_0.3s_steps(4)_both] ${row.state === "later" ? "text-black/55" : ""}`}>
                <span className={`mt-1.5 size-2 shrink-0 ${row.state === "later" ? "border border-black/55" : "bg-black"}`} aria-hidden="true" />
                <span>{row.text}{row.state === "next" ? <span className="ml-2 bg-black px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-[#eceae3]">Next</span> : null}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex items-end justify-between gap-4 border-t-2 border-black pt-4">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em]">{totalLabel}</span>
            <span className="font-pixel text-3xl leading-none tracking-[-0.06em]">{total}</span>
          </div>
          {stamp ? (
            <span aria-hidden="true" style={{ animationDelay: `${0.9 + rows.length * 0.18}s` }} className="absolute right-5 top-14 inline-block origin-center -rotate-[9deg] border-2 border-black bg-[#f4d44d] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.2em] motion-safe:animate-[receipt-stamp_0.35s_cubic-bezier(.2,.7,.2,1)_both]">{stamp}</span>
          ) : null}
        </div>
      </div>
    </figure>
  );
}
