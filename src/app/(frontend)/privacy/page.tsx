import { LEGAL_UPDATED, formatLegalDate } from "@/lib/legal-dates";
import { pageMetadata } from "@/lib/seo";
import { traceStorageSentence } from "@/lib/data-locations";
import { LegalDocument } from "@/components/reading/legal-document";
import { Stops } from "@/components/reading/stops";
import { Eyebrow } from "@/components/marketing/feature/feature-page";
import { H2 } from "@/components/marketing/home/ui";

export const metadata = pageMetadata({ title: "Privacy policy", description: "Uncoil privacy policy: what data we collect, how telemetry is protected, and how to manage analytics preferences.", path: "/privacy" });

const sections = [
  { id: "overview", title: "Overview", body: "This policy explains how Uncoil collects, uses, and safeguards information when you use the agent observability platform.", bullets: [] },
  { id: "collection", title: "Collection", body: "We collect information you provide directly and technical data generated through use of the platform.", bullets: ["Account information such as name, email, and organization.", "Telemetry sent through the SDK, including spans, tool calls, and model logs.", "Usage data such as browser type and platform interaction."] },
  { id: "use", title: "Use", body: "Collected data is used to provide, maintain, protect, and improve the service. Site analytics is off until you accept it in the consent banner, and you can change that choice at any time through the privacy preferences control. Marketing cookies and marketing scripts are not currently used.", bullets: ["Process and visualize agent telemetry.", "Provide cost and performance analytics.", "Send requested system alerts and notifications."] },
  { id: "protection", title: "Protection", body: "Telemetry is encrypted in transit and at rest. Access is limited to authorized people and systems needed to provide the service.", bullets: [] },
  { id: "data-residency", title: "Data residency", body: `For the EU region, ${traceStorageSentence()} Inngest Cloud currently processes queued span events in the United States, so the EU region is not end-to-end EU-resident.`, bullets: ["Span input and output are redacted before being sent to the US event-processing provider.", "Stripe processes billing and payment information as a separate payment provider; Uncoil does not store full card numbers.", "Redis and the EU application data services are operated in the documented EU region."] },
  { id: "control", title: "Control", body: "You can accept, reject, or change optional analytics preferences at any time through the privacy preferences control or the cookie policy. Questions and privacy requests can be sent directly to privacy@uncoil.dev.", bullets: [] },
] as const;

const stops = [
  { icon: "code", label: "Stop 1 of 3", title: "Your app", body: "The SDK sends spans: tool calls, model calls and logs. Obvious secrets are removed before they leave." },
  { icon: "dataset", label: "Stop 2 of 3", title: "Uncoil EU", body: `${traceStorageSentence()} Both are encrypted in transit and at rest.` },
  { icon: "split", label: "Stop 3 of 3", title: "Event queue", body: "Inngest Cloud processes queued span events in the United States. Span input and output are redacted first." },
] as const;

/** Where a span goes, as a walk: the robot carries one from stop to stop. */
function DataFlow() {
  return (
    <section className="bg-[#090909] py-14 text-[#eceae3] md:py-20" aria-labelledby="data-flow">
      <div className="mx-auto w-full max-w-[1360px] px-5 md:px-10">
        <Eyebrow on="ink">Follow the data</Eyebrow>
        <h2 id="data-flow" className={`mb-8 mt-6 max-w-4xl ${H2}`}>Three stops, one policy.</h2>
        <Stops on="ink" carry items={stops} caption="The robot is carrying one span. Each stop lights up when the span gets there." />
      </div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <LegalDocument
      current="/privacy"
      title="What enters. What stays. What leaves."
      description="How Uncoil handles the information that passes through it, in the order it happens."
      updated={formatLegalDate(LEGAL_UPDATED["/privacy"])}
      summary="We collect your account details and the traces your SDK sends, use them only to run and improve Uncoil, encrypt them, and let you control optional analytics at any time."
      highlights={[
        { icon: "dataset", label: "Collection", title: "Only what runs the service.", body: "Account details and the telemetry your SDK sends." },
        { icon: "lock", label: "Protection", title: "Encrypted. Access limited.", body: "Telemetry is encrypted in transit and at rest." },
        { icon: "gate", label: "Control", title: "Analytics is your call.", body: "Reject or change optional analytics at any time." },
      ]}
      extra={<DataFlow />}
      sections={sections}
      contact={{ label: "Privacy questions", title: "Ask us anything about your data.", href: "mailto:privacy@uncoil.dev", action: "privacy@uncoil.dev" }}
    />
  );
}
