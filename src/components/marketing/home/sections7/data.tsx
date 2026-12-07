import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { Fig, Frame, Mark, Pixel, Section, kitSprite } from "./base";

const STOPS = [
  { n: "01", sprite: "secrets", title: "Your code", line: "The SDK strips key, token, JWT and password patterns before anything is sent." },
  { n: "02", sprite: "steps", title: TRACE_STORE_LOCATION ?? "Our server", line: "Stored in a database we run. Email, phone, card, SSN and API-key patterns are removed before they leave the EU region." },
  { n: "03", sprite: "report", title: "Back to you", line: `Export one JSON file or delete the project. Backups roll off within ${BACKUP_DAYS} days.` },
] as const;

/** Where the data goes: three stops from your process to our database and back, each with the one rule that applies there. */
export function DataSection() {
  return (
    <Section
      id="data" on="cream" layout="stack" art={kitSprite("secrets")}
      title={<>Where does my <Mark>data</Mark> go?</>}
      text="Follow one span from your code to storage and back. Queued events pass through a US service, so we do not claim end-to-end EU residency."
      href="/security"
      link="Every place data lives"
    >
      <Frame title="One span, three stops" meta="Left to right">
        <ol className="grid gap-6 md:grid-cols-3">
          {STOPS.map((s) => (
            <li key={s.n} className="min-w-0">
              <Pixel rows={kitSprite(s.sprite)} />
              <p className="mt-4 font-sans text-lg font-semibold leading-6">{s.n} · {s.title}</p>
              <p className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/85">{s.line}</p>
            </li>
          ))}
        </ol>
      </Frame>
      <Fig note="From the security page">Where one span goes</Fig>
    </Section>
  );
}
