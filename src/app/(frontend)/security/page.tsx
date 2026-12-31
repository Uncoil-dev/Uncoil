import { faqJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { dataPlaceSummary } from "@/lib/data-locations";
import { HOSTED_AI, HOSTED_AI_KEEPS } from "@/lib/hosted-ai";
import { PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { PAPER as HERO_PAPER } from "@/components/marketing/home/hero";
import { GRID, INK_GRID } from "@/components/marketing/home/paper";
import { SecurityHero } from "@/components/marketing/security/hero";
import { DataPath } from "@/components/marketing/security/data-path";
import { Controls } from "@/components/marketing/security/controls";
import { Checklist } from "@/components/marketing/security/checklist";
import { YourData } from "@/components/marketing/security/your-data";
import { SecurityClosing } from "@/components/marketing/security/closing";

export const metadata = pageMetadata({ title: "Security and EU data residency for AI agent traces", description: "How Uncoil protects AI agent traces and prompts: encrypted connections, project isolation, access controls, EU data residency and redaction.", path: "/security" });

const faqs = [
  { q: "Where is Uncoil data stored?", a: `Account data is stored in Ireland. Traces, the event queue and the cache run on a server we operate in Lauterbourg, France, and backups sit in an EU bucket. A span stays in the EU from the moment it reaches Uncoil until it is stored. The list on this page shows each place. Two services outside the EU are easy to miss: Better Auth, which protects sign-in, and Resend, which stores the emails we send, including error text in alert and failure emails and the end user named in budget emails. AI checks and AI answers on our key go to ${HOSTED_AI.name}, which ${HOSTED_AI.place}, and are off for a project until its owner or an admin turns them on. ${HOSTED_AI_KEEPS}` },
  { q: "Does Uncoil have SOC 2, SSO or HIPAA?", a: "SAML single sign-on ships on the Team plan. There is no SOC 2 or ISO 27001 report and no HIPAA agreement yet. The have and not yet list on this page shows what ships today." },
  { q: "Are prompts and personal data redacted?", a: "Email, phone, card, SSN and API-key patterns in inputs, outputs, attachments and metadata are redacted by default before a span is queued or stored. In error texts, only API keys and passwords are. A project can turn redaction off." },
  { q: "How are API keys protected?", a: "Project keys are shown once at creation and only a hash is stored on our side. When you sign in from a terminal, the new key is also held for that terminal, encrypted so only it can open it, until it is collected. Requests that expire are deleted every hour." },
  { q: "Can one project see another project's traces?", a: "No. Telemetry is scoped to the project derived from the authenticated key. A key for one project cannot read another project's traces." },
  { q: "Is data encrypted?", a: "Everything you send to Uncoil travels over TLS. Account data (Convex) and backups (Cloudflare R2) are encrypted at rest by those providers. API keys are hashed before storage, and a plaintext project key is shown once." },
  { q: "Will Uncoil slow down or break my production agent?", a: "Tracing sends in the background, and your agent keeps running if Uncoil cannot be reached. Two optional features do depend on us: with the remote kill switch on, a run stops when the switch cannot be checked, and calls you send through the AI gateway need Uncoil to be up." },
] as const;

/** The questions a security review asks first. Only "yes" for what ships today; everything else says "not yet". */
const answers = [
  { q: "Data kept in the EU", yes: true, a: "Account data sits in Ireland. Traces, the event queue and the cache sit in Lauterbourg, France." },
  { q: "Audit log", yes: true, a: "Project settings has an Audit log tab. It lists people joining, leaving or changing role, changes to keys, settings, alert rules, cost limits, prices, score definitions, model connections and share links, bulk run actions, and end-user or session erasures, with who and when." },
  { q: "Self-hosting", yes: true, a: "The code is MIT licensed and the docs show how to run it yourself." },
  { q: "Admin actions checked on the server", yes: true, a: "Only owners and admins can replace a project's key or delete it. The server checks this, not only the page." },
  { q: "Sign in with Google or GitHub", yes: true, a: "So your company's own two-step sign-in applies." },
  { q: "SSO with SAML", yes: true, a: "On the Team plan: Okta, Microsoft Entra, Google Workspace or any SAML 2.0 provider, for your company email domain. OIDC is not built." },
  { q: "SOC 2 or ISO 27001 report", yes: false, a: "No audit has been done, so there is no report to send." },
  { q: "HIPAA and a BAA", yes: false, a: "Not offered. Do not send health records." },
  { q: "Two-step sign-in for email accounts", yes: false, a: "Not built. Use Google or GitHub sign-in to get it." },
  { q: "US or other regions", yes: false, a: "The EU region is the only one." },
] as const;

const places = dataPlaceSummary();
const INK = { backgroundColor: "#090909" };

/** What a report gets, in the words of SECURITY.md. */
const PROMISE = "Reports to security@uncoil.dev go straight to the people who can fix them, and we aim to answer within 5 working days. If a breach affects your data, we tell you without undue delay, and we aim to do it within 72 hours. Redaction is on by default, and nothing here claims an audit we have not had.";

/**
 * The security page, built from the homepage's parts: a light hero with the real redaction on an
 * editable span, the path of one span in a full-width dark diagram, the real settings behind tabs,
 * the have and not yet ledger, what you can take out or delete, and a dark closing with questions.
 */
export default function SecurityPage() {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <SecurityHero />
      <SeamBand from={HERO_PAPER} to={INK} kind="dissolve" seed={3} />
      <DataPath side={`Four hops, each with a named job. Accounts, traces, the queue, the cache and backups stay in the EU. ${places.outsideEuWord} of the ${places.total} places ${places.outsideEu === 1 ? "is" : "are"} outside it, and the list says which.`} />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={4} />
      <PaperGround marks="controls">
        <Controls />
      </PaperGround>
      <PaperGround marks="ledger" rich>
        <Checklist answers={answers} />
      </PaperGround>
      <PaperGround marks="yours">
        <YourData />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={6} />
      <SecurityClosing faqs={faqs} promise={PROMISE} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqJsonLd(faqs.map(({ q, a }) => ({ q, a })))) }} />
    </div>
  );
}
