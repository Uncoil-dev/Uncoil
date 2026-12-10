import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL } from "@/components/marketing/home/ui";
import { FACTS } from "./about-data";
import { PixelIcon } from "./pixel-icon";

/**
 * How real a one-person company is, in four facts on a dark band: the licence, where traces are
 * stored, how often it ships and where every change can be read. Each fact links to its proof.
 */
export function AboutFacts() {
  return (
    <section className="relative bg-[#090909] text-[#eceae3]" aria-labelledby="about-facts">
      <DarkField />
      <h2 id="about-facts" className="sr-only">Uncoil in four facts</h2>
      <div className="relative mx-auto w-full max-w-[1360px] py-6 md:px-10 md:py-10">
        <Corners />
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((f, i) => {
            const outside = f.href.startsWith("http");
            return (
              <li key={f.name} className={`border-[#eceae3]/20 ${i ? "border-t sm:border-t-0 lg:border-l" : ""} ${i % 2 ? "sm:border-l" : ""} ${i > 1 ? "sm:border-t lg:border-t-0" : ""}`}>
                <a
                  href={f.href}
                  {...(outside ? { rel: "noopener" } : {})}
                  className="group block h-full px-7 py-7 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] md:px-9 md:py-11"
                >
                  <span className="flex items-center gap-3">
                    <PixelIcon icon={f.icon} />
                    <span className={`text-[#eceae3]/60 ${LABEL}`}>{f.name}</span>
                  </span>
                  <p className="mt-4 font-pixel md:mt-6 text-[clamp(2.6rem,4.2vw,4rem)] leading-[0.9] tracking-[-0.07em]">{f.big}</p>
                  <p className="mt-3 max-w-[26ch] text-base leading-6 text-[#eceae3]/75 underline-offset-4 group-hover:text-[#eceae3] group-hover:underline">{f.text}</p>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
