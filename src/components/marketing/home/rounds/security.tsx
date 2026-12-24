"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { redactString } from "@/lib/redaction";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";
import { HoldRoom } from "../hold-room";

const LOCK = ["............", "....####....", "...#....#...", "...#....#...", "..########..", "..#......#..", "..#..yy..#..", "..#..yy..#..", "..#...y..#..", "..#......#..", "..########..", "............"];
const KEY = ["............", "..####......", ".#....#.....", ".#.yy.#.....", ".#.yy.#.....", ".#....######", "..####...#.#", ".........#.#", "............", "............", "............", "............"];
const WALL = ["............", "####.##.####", "#..#.##.#..#", "#yy#.##.#..#", "#..#.##.#yy#", "####.##.####", "............", "####.##.####", "#..#.##.#..#", "#..#.##.#yy#", "####.##.####", "............"];
const ERASE = ["............", "############", "#..........#", "#.yyyyyyyy.#", "#..........#", "#.##.yyyy..#", "#..........#", "#.yyyy.###.#", "#..........#", "############", "............", "............"];
const ROLES = ["............", "...##...##..", "..#..#.#..#.", "..#..#.#..#.", "...##...##..", "..####.####.", ".#....#....#", ".#.yy.#.yy.#", ".#....#....#", "............", "............", "............"];
const OUT = ["............", ".....##.....", "....####....", "...#.##.#...", ".....##.....", ".....##.....", "..#..yy..#..", "..#......#..", "..#......#..", "..########..", "............", "............"];

/** Facts taken from the security page; nothing here claims an audit or certificate we do not have. */
const FACTS = [
  { icon: LOCK, title: "Encrypted", text: "Everything you send travels over TLS. Account data and backups are encrypted at rest." },
  { icon: KEY, title: "Keys hashed", text: "A project key is shown once. We only keep its hash." },
  { icon: WALL, title: "Projects kept apart", text: "Every query is scoped to the key's project. No path across." },
  { icon: ERASE, title: "Secrets redacted", text: "Email, phone, card, SSN and API-key patterns in inputs and outputs are masked before they are stored." },
  { icon: ROLES, title: "Admin actions checked", text: "Only owners and admins can replace a project's key or delete it. The server checks, not only the page." },
  { icon: OUT, title: "Yours to take", text: "Export or delete your data yourself, on any plan. Or self-host the MIT code." },
] as const;

/** One step input as an agent might send it. Redacted with Uncoil's real rules below. */
const SENT = [
  "Customer jane.doe@acme.com called from +1 415 555 0134.",
  "Card on file: 4242 4242 4242 4242.",
  "Agent used uncoil_sk_live_9fA2kLm3Qx7Zp to refund.",
];

/** The panel's own texture: a thin diamond mesh, like a fence. */
const MESH = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28'><g stroke='%23eceae3' stroke-width='1' opacity='0.07' fill='none'><path d='M0 14 L14 0 L28 14 L14 28 Z'/></g></svg>")`,
} as const;

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-7 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#eceae3"} />)))}
    </svg>
  );
}

/** A line of the stored span: redacted values sit in cream boxes so they read as removed. */
function Stored({ line }: { line: string }) {
  return (
    <>
      {line.split(/(\[REDACTED_[A-Z_]+\])/g).map((p, i) =>
        p.startsWith("[REDACTED_") ? (
          <span key={i} className="bg-[#eceae3] px-1 text-[#090909]">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/**
 * Security. A big dark panel with a fence-like mesh holds the heading, a line and two links, then
 * six plain facts in two columns. Under them a real span hangs out of the panel's bottom edge on
 * a yellow hard shadow: what the agent sent on the left, what Uncoil stores on the right. The
 * lines are redacted one after another with the same rules the product runs.
 */
export function Security() {
  const calm = useCalm();
  const stored = useMemo(() => SENT.map((l) => redactString(l)), []);
  const [done, setDone] = useState(calm ? SENT.length : 0);

  useEffect(() => {
    if (calm) return;
    const t = setInterval(() => setDone((d) => (d >= SENT.length + 4 ? 0 : d + 1)), 1100);
    return () => clearInterval(t);
  }, [calm]);

  return (
    <section className="px-5 pb-32 pt-10 md:px-10 md:pb-40 md:pt-12" aria-labelledby="security-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-8 text-[#eceae3] md:px-14 md:pt-10">
        <span aria-hidden="true" className="absolute inset-0" style={MESH} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="security-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.06em] text-balance">
            Secure by default.
            <span className="block text-[#eceae3]/40">Open to check.</span>
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">Prompts and outputs are sensitive. Here is how Uncoil keeps them safe, with the limits stated as plainly as the rest.</p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link
                href="/security"
                className="inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
              >
                How we keep data safe <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <a href="https://github.com/Uncoil-dev/Uncoil" className="text-[15px] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3]">
                Read the code
              </a>
            </div>
          </div>
        </div>

        <ul className="relative mt-8 grid gap-x-10 gap-y-6 border-t border-[#eceae3]/15 pt-6 md:grid-cols-2 lg:grid-cols-3">
          {FACTS.map((f) => (
            <li key={f.title} className="grid grid-cols-[1.75rem_1fr] gap-x-4">
              <Icon icon={f.icon} />
              <span>
                <span className="block text-lg font-medium">{f.title}</span>
                <span className="mt-1 block text-[15px] leading-6 text-[#eceae3]/65">{f.text}</span>
              </span>
            </li>
          ))}
        </ul>

        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE }}
          className="relative -mb-24 mt-8 grid bg-[#eceae3] text-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:-mb-28 md:mt-10 md:grid-cols-2"
        >
          <div className="p-5 md:p-6">
            <p className="text-[15px] font-medium">What your agent sent</p>
            <pre className="mt-4 whitespace-pre-wrap font-mono text-[13px] leading-7 text-black/75">{SENT.join("\n")}</pre>
          </div>
          <div className="bg-[#14161a] p-5 text-[#eceae3] md:p-6">
            <p className="flex items-center justify-between text-[15px] font-medium">
              What Uncoil stores
              <span className="text-[13px] font-normal text-[#eceae3]/55" aria-hidden="true">
                {Math.min(done, SENT.length)} of {SENT.length} lines checked
              </span>
            </p>
            <pre className="mt-4 whitespace-pre-wrap font-mono text-[13px] leading-7 text-[#eceae3]/85">
              {SENT.map((l, i) => (
                <HoldRoom key={i} as="span" on={i < done ? 1 : 0} items={[l, <Stored key="s" line={stored[i]} />]} />
              ))}
            </pre>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
