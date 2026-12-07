import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

// The core promise, said plainly: a heading, one line of text, and the real trace view.
// The picture is the failed order-status run from the demo project.

const NOTES = [
  { title: "The step", text: "lookup_order, step 4 of 5, is marked failed." },
  { title: "The error", text: "Order ORD-69446 was not found for this customer." },
  { title: "The input", text: "The order id the model passed belongs to someone else." },
];

export function BrokeSimple() {
  return (
    <section className="px-5 py-24 text-[#090909] md:px-10 md:py-32">
      <div className="mx-auto w-full max-w-[1200px]">
        <h2 className="max-w-[22ch] text-[clamp(2.25rem,4vw,3.25rem)] font-medium leading-[1.1] tracking-[-0.025em] text-balance">
          See <span className="bg-[#f4d44d] px-1 box-decoration-clone">which step broke</span>, and why.
        </h2>
        <p className="mt-5 max-w-[56ch] text-lg leading-8 text-black/75">
          When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.
        </p>
        <Link
          href="/demo/project"
          className="mt-8 inline-flex min-h-11 items-center gap-2 border border-[#090909] bg-[#eceae3] px-4 text-[15px] transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
        >
          Open the demo <ArrowRight aria-hidden="true" className="size-4" />
        </Link>

        <figure className="mt-14 border border-[#090909]/15 bg-[repeating-linear-gradient(135deg,rgba(9,9,9,0.05)_0_1px,transparent_1px_7px)] p-4 md:p-8">
          <Image
            src="/images/product-screens/trace-2.webp"
            alt="The trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and the input that caused it."
            width={2000}
            height={958}
            sizes="(min-width: 1200px) 1140px, 100vw"
            className="h-auto w-full border border-[#090909]"
          />
        </figure>

        <div className="mt-8 grid gap-6 md:grid-cols-3 md:gap-10">
          {NOTES.map((n) => (
            <div key={n.title} className="border-t border-[#090909] pt-4">
              <p className="font-medium">{n.title}</p>
              <p className="mt-1 text-black/70">{n.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
