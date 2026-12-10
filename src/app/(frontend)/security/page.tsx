import { faqJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { VaultScene } from "@/components/marketing/reference/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { AFTER_HEADLINE, BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { SpanPath } from "@/components/marketing/company/span-path";
import { ControlExplorer } from "@/components/marketing/company/control-explorer";

import { RedactionDemo } from "@/components/marketing/company/redaction-demo";
import { DataLedger, DeletionPromise } from "@/components/marketing/company/data-ledger";
import { dataPlaceSummary } from "@/lib/data-locations";
export const metadata = pageMetadata({ title: "Security and EU data residency for AI agent traces", description: "How Uncoil protects AI agent traces and prompts: encryption in transit and at rest, project isolation, access controls, EU data residency and redaction.", path: "/security" });

const faqs = [
  { q: "Where is Uncoil data stored?", a: "Account data and cache are stored in Ireland, backups in an EU bucket, and traces in a database we run ourselves in Frankfurt, Germany. Queued span events pass through Inngest in the United States, so Uncoil does not claim end-to-end EU residency. The table on this page lists every place." },
  { q: "Does Uncoil have SOC 2, SSO or HIPAA?", a: "Not yet. There is no SOC 2 or ISO 27001 report, no SAML or OIDC single sign-on and no HIPAA agreement. The checklist at the top of this page lists what ships today." },
  { q: "Are prompts and personal data redacted?", a: "Email, phone, card, SSN and API-key patterns are redacted by default before queued events leave the EU region. A project can turn redaction off." },
  { q: "How are API keys protected?", a: "Project keys are shown once at creation and only a hash is stored on our side." },
  { q: "Can one project see another project's traces?", a: "No. Telemetry is scoped to the project derived from the authenticated key, and there is no cross-project query path." },
  { q: "Will Uncoil slow down or break my production agent?", a: "Runtime policies are observe-first and cost ceilings fail open, so monitoring does not silently change or block production traffic." },
] as const;

const controls = [
  { title: "Encryption", icon: "lock", summary: "Encrypted in transit and at rest.", items: ["API keys are hashed before storage.", "Plaintext project keys are shown once."] },
  { title: "Data isolation", icon: "layers", summary: "Telemetry is scoped to the project derived from the authenticated key.", items: ["No cross-project query path.", "Cost counters remain project-specific."] },
  { title: "Data residency", icon: "globe", summary: "Account data and cache are stored in Ireland; Inngest Cloud currently processes queued span events in the United States.", items: ["Convex and Redis for the EU region are hosted in Ireland. Backups sit in an EU bucket.", "Traces are stored in our own ClickHouse database on a server in Frankfurt, Germany.", "Inngest receives queued span events in US infrastructure, so Uncoil does not claim end-to-end EU residency.", "Email, phone, card, SSN, and API-key redaction is on by default and applied before queued events leave the EU."] },
  { title: "Access control", icon: "user", summary: "Better Auth sessions and Convex authorization protect workspace data.", items: ["Encrypted OAuth tokens and CSRF protection.", "Organization roles are enforced at the data layer."] },
  { title: "Runtime enforcement", icon: "server", summary: "Observe-first policies keep monitoring from silently changing production behavior.", items: ["Cost ceilings are evaluated server-side.", "Fail-open behavior protects production traffic."] },
  { title: "Infrastructure", icon: "shield", summary: "Convex, ClickHouse, Inngest, and Redis have explicit jobs in the data path.", items: ["Durable event processing and retry semantics.", "Ephemeral cache and rate-limit state stay separate."] },
  { title: "Incident response", icon: "siren", summary: "A documented response path governs investigation and customer notification.", items: ["Affected users are notified within 72 hours.", "Reports are acknowledged within 5 working days."] },
] as const;

const places = dataPlaceSummary();

/** The questions a security review asks first. Only "yes" for what ships today; everything else says "not yet". */
const answers = [
  { q: "Data kept in the EU", yes: true, a: "Account data sits in Ireland and traces in Frankfurt. The event queue is in the US, after redaction." },
  { q: "Audit log", yes: true, a: "Project settings has an Audit log tab with who changed what, and when." },
  { q: "Self-hosting", yes: true, a: "The code is MIT licensed and the docs show how to run it yourself." },
  { q: "Sign in with Google or GitHub", yes: true, a: "So your company's own two-step sign-in applies." },
  { q: "SSO with SAML or OIDC", yes: false, a: "Not built. Members sign in with email, Google or GitHub." },
  { q: "SOC 2 or ISO 27001 report", yes: false, a: "No audit has been done, so there is no report to send." },
  { q: "HIPAA and a BAA", yes: false, a: "Not offered. Do not send health records." },
  { q: "Two-step sign-in for email accounts", yes: false, a: "Not built. Use Google or GitHub sign-in to get it." },
  { q: "US or other regions", yes: false, a: "The EU region is the only one." },
] as const;


/** A section: eyebrow, headline and one line of side copy, on ink or cream. */
function Band({ on, id, label, title, side, children }: { on: "ink" | "cream"; id?: string; label: string; title: string; side?: string; children: React.ReactNode }) {
  const ink = on === "ink";
  return (
    <section id={id} aria-labelledby={`${id ?? label}-h`} className={`${SECTION} ${ink ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] text-[#090909]"}`}>
      <div className={WRAP}>
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className={`flex items-center gap-3 ${LABEL}`}><span className={`size-2 ${ink ? "bg-[#f4d44d]" : "bg-[#090909]"}`} aria-hidden="true" />{label}</p>
            <h2 id={`${id ?? label}-h`} className={`mt-6 max-w-3xl ${H2}`}>{title}</h2>
          </div>
          {side && <p className={`max-w-sm opacity-75 ${BODY}`}>{side}</p>}
        </div>
        <div className={AFTER_HEADLINE}>{children}</div>
      </div>
    </section>
  );
}

export default function SecurityPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <PageHeader
        eyebrow="Security dossier"
        title="Trust is a system of controls."
        lede="How agent telemetry is isolated, encrypted, governed and investigated, with the limits stated as plainly as the strengths."
        image="/images/company/security-boundaries.png"
        scene={<VaultScene />}
      >
        <HeaderAction href="mailto:security@uncoil.dev?subject=Uncoil%20Security%20inquiry">Email security</HeaderAction>
        <HeaderAction href="/status" kind="secondary">See live status</HeaderAction>
      </PageHeader>

      <Band on="cream" id="checklist" label="The short answers" title="What we have. What we don't, yet." side="The questions a security review asks first, answered for today. Nothing here is a plan dressed up as a feature.">
        <dl className="grid border-t-2 border-[#090909] md:grid-cols-2 md:gap-x-12">
          {[true, false].map((yes) => (
            <div key={String(yes)}>
              {answers.filter((x) => x.yes === yes).map(({ q, a }) => (
                <div key={q} className="grid grid-cols-[88px_1fr] gap-4 border-b-2 border-[#090909] py-4">
                  <span className={`h-fit px-2 py-1 text-center font-mono text-[10px] uppercase tracking-[0.14em] ${yes ? "bg-[#090909] text-[#eceae3]" : "border-2 border-[#090909]"}`}>{yes ? "Yes" : "Not yet"}</span>
                  <div>
                    <dt className="font-medium">{q}</dt>
                    <dd className="mt-1 text-[15px] leading-6 opacity-75">{a}</dd>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </dl>
      </Band>

      <Band on="ink" label="Where a span goes" title="Follow one span through the system." side="Four hops, each with a named job. The US queue hop is real, so it is on the diagram.">
        <SpanPath />
      </Band>

      <Band on="cream" label="Before it leaves the EU" title="Paste a secret. Watch it vanish." side="The same redaction rules Uncoil applies to inputs and outputs. Edit the first box. Nothing you type leaves this page.">
        <RedactionDemo />
      </Band>

      <Band on="ink" label={`Control families / ${controls.length}`} title="Seven boundaries. Pick one.">
        <ControlExplorer controls={controls} />
      </Band>

      <Band on="cream" id="data" label={`Where it sits / ${places.total} places`} title="Every place your data sits. Named." side={`Account data, cache and backups are in the EU. ${places.outsideEuWord} ${places.outsideEu === 1 ? "place is" : "places are"} outside it, and the table says which.`}>
        <DataLedger />
      </Band>

      <Band on="ink" id="deletion" label="Your delete button" title="Take it with you. Or have it gone." side="You can do both yourself, any time, on any plan. No support ticket for projects.">
        <DeletionPromise />
      </Band>

      <Band on="cream" label="Questions" title="Security questions, answered plainly.">
        <div className="max-w-3xl border-t-2 border-[#090909]">
          {faqs.map(({ q, a }) => (
            <details key={q} className="group border-b-2 border-[#090909]">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-pixel text-2xl tracking-[-0.05em] marker:hidden px-3 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] [&::-webkit-details-marker]:hidden">
                {q}
                <span className="font-mono text-lg group-open:hidden" aria-hidden="true">+</span>
                <span className="hidden font-mono text-lg group-open:inline" aria-hidden="true">-</span>
              </summary>
              <p className="pb-5 pr-10 text-[15px] leading-7 opacity-80">{a}</p>
            </details>
          ))}
        </div>
        <p className="mt-8 max-w-3xl text-[15px] leading-7">Found something? Email <a href="mailto:security@uncoil.dev?subject=Uncoil%20Security%20inquiry" className="border-b-2 border-[#090909] font-medium hover:bg-[#090909] hover:text-[#eceae3]">security@uncoil.dev</a> and it goes straight to the people who can fix it. Affected users are notified within 72 hours.</p>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqJsonLd(faqs.map(({ q, a }) => ({ q, a })))) }} />
      </Band>

    </div>
  );
}
