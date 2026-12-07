"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

// The core promise, said plainly: a heading, one line of text, three short notes and the real
// trace view, large, on a dark panel that runs off the right edge of the page.
// The picture is the failed order-status run from the demo project (2000 x 958).

const NOTES = [
  { title: "The step", text: "lookup_order, step 4 of 5, is marked failed." },
  { title: "The error", text: "Order ORD-69446 was not found for this customer." },
  { title: "The input", text: "The order id the model passed belongs to someone else." },
];

/** Rows of short cream dashes, the panel's texture. */
const DASHES = { backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='14'><g fill='%23eceae3'><rect x='0' y='0' width='22' height='2' opacity='0.14'/><rect x='30' y='0' width='10' height='2' opacity='0.1'/><rect x='12' y='7' width='34' height='2' opacity='0.08'/></g></svg>")` } as const;

const EASE = [0.23, 1, 0.32, 1] as const;

export function BrokeSimple() {
  return (
    <section className="overflow-x-clip py-24 text-[#090909] md:py-32">
      <div className="mx-auto grid w-full max-w-[1280px] items-center gap-12 px-5 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="max-w-[16ch] text-[clamp(2.25rem,4vw,3.25rem)] font-medium leading-[1.08] tracking-[-0.025em] text-balance">
            See which step broke, and why.
          </h2>
          <p className="mt-5 max-w-[44ch] text-lg leading-8 text-black/75">
            When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.
          </p>
          <ol className="mt-10 grid gap-5">
            {NOTES.map((n, i) => (
              <motion.li
                key={n.title}
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, ease: EASE, delay: 0.35 + i * 0.12 }}
                className="grid grid-cols-[2rem_1fr] gap-x-3"
              >
                <span aria-hidden="true" className="grid size-7 place-items-center border border-[#090909] font-mono text-xs">{i + 1}</span>
                <div>
                  <p className="font-medium">{n.title}</p>
                  <p className="mt-0.5 text-black/70">{n.text}</p>
                </div>
              </motion.li>
            ))}
          </ol>
          <Link
            href="/demo/project"
            className="mt-10 inline-flex min-h-11 items-center gap-2 bg-[#090909] px-5 text-[15px] text-[#eceae3] transition-colors hover:bg-[#2a2a2a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
          >
            Open the demo <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <motion.figure
          initial={{ opacity: 0, x: 40 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.8, ease: EASE }}
          className="relative bg-[#090909] py-10 pl-10 lg:-mr-[max(2.5rem,calc((100vw-1280px)/2+2.5rem))] lg:py-14 lg:pl-14"
        >
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <div className="relative">
            <Image
              src="/images/product-screens/trace-2.webp"
              alt="The trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and the input that caused it."
              width={2000}
              height={958}
              sizes="(min-width: 1024px) 60vw, 100vw"
              className="h-auto w-full min-w-[720px] border border-[#eceae3]/20 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)]"
            />
            {/* A thin outline drawn around the failed row once the picture is in view. */}
            <motion.span
              aria-hidden="true"
              initial={{ opacity: 0, scale: 1.08 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.5, ease: EASE, delay: 0.9 }}
              className="absolute border-2 border-[#f4d44d]"
              style={{ left: "0%", top: "64.5%", width: "53%", height: "9%" }}
            />
          </div>
        </motion.figure>
      </div>
    </section>
  );
}
