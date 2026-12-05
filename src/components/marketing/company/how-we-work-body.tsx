import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { plans } from "@/lib/pricing-plans";
import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { notDoing, sections, type Statement } from "@/lib/how-we-work";
import { AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";

const section = (title: string) => sections.find((s) => s.title === title)?.items ?? [];

const focus = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]";

function Proof({ proof, light = false }: { proof: Statement["proof"]; light?: boolean }) {
  const className = `inline-flex items-center gap-1.5 ${LABEL} underline underline-offset-4 ${light ? "decoration-black/40 hover:bg-black hover:text-[#eceae3]" : "decoration-[#eceae3]/40 hover:bg-[#f4d44d] hover:text-black"} ${focus}`;
  const icon = <ArrowUpRight className="size-3" aria-hidden="true" />;
  return proof.href.startsWith("/")
    ? <Link href={proof.href} className={className}>{proof.label}{icon}</Link>
    : <a href={proof.href} rel="noopener" className={className}>{proof.label}{icon}</a>;
}

function Head({ id, question, children, light = false }: { id: string; question: string; children: string; light?: boolean }) {
  return (
    <div className="max-w-3xl">
      <p className={`flex items-center gap-3 ${LABEL}`}>
        <span className={`size-2 ${light ? "bg-[#090909]" : "bg-[#f4d44d]"}`} aria-hidden="true" />
        {question}
      </p>
      <h2 id={id} className={`mt-8 ${H2}`}>{children}</h2>
    </div>
  );
}

/** One ruled box that turns cream when pointed at; the stretched link keeps the whole box clickable. */
function Card({ title, children, proof }: { title: string; children: ReactNode; proof: Statement["proof"] }) {
  return (
    <li className="group relative flex flex-col border-2 border-[#eceae3] p-6 shadow-[6px_6px_0_0_#eceae3] transition-colors duration-200 hover:bg-[#eceae3] hover:text-[#090909] md:p-7">
      <h3 className="font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{title}</h3>
      <p className="mt-4 flex-1 text-[15px] leading-6 opacity-85">{children}</p>
      <span className={`mt-6 inline-flex items-center gap-1.5 ${LABEL} underline underline-offset-4`}>
        {proof.label}<ArrowUpRight className="size-3" aria-hidden="true" />
      </span>
      <Link href={proof.href} rel={proof.href.startsWith("/") ? undefined : "noopener"} aria-label={`${title}: ${proof.label}`} className={`absolute inset-0 ${focus}`} />
    </li>
  );
}

/** What does it cost and how do I buy: the three plans as a ledger, Enterprise by email. */
function Price() {
  const [, self, enterprise] = section("Pricing");
  return (
    <section aria-labelledby="hww-price" className={`bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Head id="hww-price" question="What will I pay?">Prices are public. You buy them yourself.</Head>
        <div className={`${AFTER_HEADLINE} grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16`}>
          <div className="border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
            <div className={`grid grid-cols-[1fr_auto_auto] gap-x-6 border-b-2 border-[#eceae3] px-5 py-3 text-[#eceae3]/60 md:px-7 ${LABEL}`}>
              <span>Plan</span><span className="w-20 text-right">Per month</span><span className="w-20 text-right">Traces kept</span>
            </div>
            {plans.map((p) => (
              <Link key={p.id} href="/pricing" className={`grid grid-cols-[1fr_auto_auto] items-baseline gap-x-6 border-b-2 border-[#eceae3] px-5 py-5 transition-colors last:border-b-0 hover:bg-[#eceae3] hover:text-[#090909] md:px-7 ${focus}`}>
                <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{p.name}</span>
                <span className="w-20 text-right font-mono text-lg">{p.monthly === 0 ? "Free" : `$${p.monthly}`}</span>
                <span className="w-20 text-right font-mono text-sm">{p.retention}</span>
              </Link>
            ))}
            <div className="flex items-baseline justify-between gap-4 border-t-2 border-[#eceae3] px-5 py-5 md:px-7">
              <span className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">Enterprise</span>
              <span className="font-mono text-sm">By email</span>
            </div>
          </div>
          <ul className="space-y-7 self-center">
            {[self, enterprise].map((item) => (
              <li key={item.text} className={BODY}>
                <span className="text-[#eceae3]/85">{item.text}</span>
                <br />
                <span className="mt-2 inline-block"><Proof proof={item.proof} /></span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Node({ title, place, note, hot = false }: { title: string; place: string; note: string; hot?: boolean }) {
  return (
    <div className={`flex flex-col border-2 p-5 ${hot ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]" : "border-[#eceae3] shadow-[6px_6px_0_0_#eceae3]"}`}>
      <p className={LABEL}>{title}</p>
      <p className="mt-3 font-pixel text-[1.75rem] leading-[0.95] tracking-[-0.05em]">{place}</p>
      <p className="mt-3 text-sm leading-5 opacity-80">{note}</p>
    </div>
  );
}

function Arrow({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-1 lg:flex-col lg:py-0" aria-hidden="true">
      <span className={`${LABEL} text-[#eceae3]/60`}>{label}</span>
      <span className="font-mono text-xl leading-none text-[#eceae3] lg:rotate-0">→</span>
    </div>
  );
}

/** Where does my data live: the path one span takes, with the honest US hop highlighted. */
function Where() {
  const items = section("Where data is stored");
  return (
    <section aria-labelledby="hww-where" className={`border-t-2 border-[#eceae3]/20 bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Head id="hww-where" question="Where does my data live?">One hop leaves the EU. We say so.</Head>
        <figure className={AFTER_HEADLINE}>
          <div className="grid gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-stretch">
            <Node title="1 · Your agent" place="Your servers" note="The SDK sends each span with email, phone, card, SSN and API-key patterns redacted." />
            <Arrow label="Send" />
            <Node hot title="2 · Event queue" place="United States" note="Spans wait here on the way in. Inngest Cloud, Ohio." />
            <Arrow label="Store" />
            <div className="grid gap-3">
              <Node title="3 · Traces" place={TRACE_STORE_LOCATION ?? "A server we run"} note="A server we run." />
              <Node title="3 · Account data" place="Ireland" note="Projects, API-key hashes, alerts and settings." />
            </div>
          </div>
          <figcaption className={`mt-5 ${LABEL} text-[#eceae3]/60`}>How one span travels in the EU region. Yellow marks the hop outside the EU.</figcaption>
        </figure>
        <ul className="mt-12 grid gap-8 md:grid-cols-3">
          {items.map((item) => (
            <li key={item.text} className="border-t-2 border-[#eceae3] pt-5 text-[15px] leading-6">
              <span className="text-[#eceae3]/85">{item.text}</span>
              <br />
              <span className="mt-3 inline-block"><Proof proof={item.proof} /></span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Can I leave: export, delete, the backup window and the public code. */
function Leaving() {
  const [exp, del, backups] = section("Export and deletion");
  const [code] = section("Code and license");
  return (
    <section aria-labelledby="hww-leave" className={`border-t-2 border-[#eceae3]/20 bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={WRAP}>
        <Head id="hww-leave" question="Can I take it and leave?">Your data goes out as one file.</Head>
        <ul className={`${AFTER_HEADLINE} grid gap-6 sm:grid-cols-2 lg:grid-cols-4`}>
          <Card title="Export" proof={exp.proof}>{exp.text}</Card>
          <Card title="Delete" proof={del.proof}>{del.text}</Card>
          <Card title={`${BACKUP_DAYS} days`} proof={backups.proof}>{backups.text}</Card>
          <Card title="Read the code" proof={code.proof}>{code.text}</Card>
        </ul>
      </div>
    </section>
  );
}

/** Who answers: the three inboxes plus the public status and legal pages. */
function Support() {
  const [mail, status, privacy, terms] = section("Support");
  const inboxes = [["Questions", "hello@uncoil.dev"], ["Security reports", "security@uncoil.dev"], ["Account deletion", "privacy@uncoil.dev"]] as const;
  return (
    <section aria-labelledby="hww-support" className={`border-t-2 border-[#eceae3]/20 bg-[#090909] text-[#eceae3] ${SECTION}`}>
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16`}>
        <div>
          <Head id="hww-support" question="Who answers me?">Write to a person, check the status page.</Head>
          <p className={`mt-6 max-w-md text-[#eceae3]/75 ${BODY}`}>{mail.text}</p>
          <p className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
            {[status, privacy, terms].map((s) => <Proof key={s.proof.label} proof={s.proof} />)}
          </p>
        </div>
        <ul className="self-center border-t-2 border-[#eceae3]">
          {inboxes.map(([what, address]) => (
            <li key={address}>
              <a href={`mailto:${address}`} className={`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b-2 border-[#eceae3] px-1 py-6 transition-colors hover:bg-[#eceae3] hover:px-4 hover:text-[#090909] ${focus}`}>
                <span className={LABEL}>{what}</span>
                <span className="font-mono text-base md:text-xl">{address}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What does it not do: the limits a buyer should know before signing up. */
function NotDoing() {
  return (
    <section aria-labelledby="hww-not" className={`border-t-2 border-black bg-[#eceae3] text-[#090909] ${SECTION} md:pb-24`}>
      <div className={WRAP}>
        <Head id="hww-not" question="What does Uncoil not do?" light>Five things it will not do.</Head>
        <ol className={`${AFTER_HEADLINE} border-t-2 border-[#090909]`}>
          {notDoing.map((item, i) => (
            <li key={item.text} className="grid gap-x-8 gap-y-3 border-b-2 border-[#090909] py-6 md:grid-cols-[4.5rem_minmax(0,1fr)_auto] md:items-baseline">
              <span className="font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{String(i + 1).padStart(2, "0")}</span>
              <p className="max-w-3xl text-lg leading-8">{item.text}</p>
              <Proof proof={item.proof} light />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function HowWeWorkBody() {
  return (
    <>
      <Price />
      <Where />
      <Leaving />
      <Support />
      <NotDoing />
    </>
  );
}
