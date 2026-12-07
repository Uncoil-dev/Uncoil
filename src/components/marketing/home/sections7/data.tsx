import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { BODY, H2, LABEL } from "../ui";
import { Go, Ground, Pixel, boxClass, kitSprite } from "./base";

const STOPS = [
  { n: "01", sprite: "secrets", title: "Your code", line: "The SDK strips key, token, JWT and password patterns from inputs and outputs before anything is sent." },
  { n: "02", sprite: "steps", title: TRACE_STORE_LOCATION ?? "Our server", line: "Traces sit in a database we run ourselves. Email, phone, card, SSN and API-key patterns are removed before they leave the EU region." },
  { n: "03", sprite: "report", title: "Back to you", line: `Download one JSON file with everything, or delete the project. Encrypted backups roll off within ${BACKUP_DAYS} days.` },
] as const;

/** Where the data goes: three stops from your process to our database and back, each with the one rule that applies there. */
export function DataSection({ n = "05" }: { n?: string }) {
  return (
    <Ground id="data" on="cream" n={n} label="Your data">
      <h2 id="data-title" className={`max-w-[14ch] ${H2}`}>Where does my data go?</h2>
      <p className={`mt-6 max-w-[36rem] ${BODY}`}>Follow one span from your code to storage and back. Each stop shows the rule that applies there.</p>
      <ol className="relative mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
        <span className="absolute inset-x-0 top-[31px] hidden h-[3px] bg-[#090909] md:block" aria-hidden="true" />
        {STOPS.map((s) => (
          <li key={s.n} className="relative">
            <span className="flex size-[64px] items-center justify-center border-2 border-[#090909] bg-[#eceae3] shadow-[5px_5px_0_0_#090909]">
              <Pixel rows={kitSprite(s.sprite)} ink />
            </span>
            <p className={`mt-5 ${LABEL} text-[#090909]/65`}>Stop {s.n}</p>
            <p className="mt-1 text-xl font-semibold leading-6">{s.title}</p>
            <p className="mt-3 max-w-[22rem] text-[15px] leading-6">{s.line}</p>
          </li>
        ))}
      </ol>
      <p className={`mt-12 max-w-[44rem] bg-[#eceae3] p-4 text-[15px] leading-6 ${boxClass("cream")}`}>
        <span className="block font-semibold">What we do not claim</span>
        Queued span events pass through a service in the United States, so there is no end-to-end EU residency. The security page lists every place data touches.
      </p>
      <div className="mt-6 flex flex-wrap gap-x-8">
        <Go href="/security" on="cream">Every place data lives</Go>
        <Go href="/privacy" on="cream">Privacy policy</Go>
      </div>
    </Ground>
  );
}
