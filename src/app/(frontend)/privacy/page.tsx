import { HOSTED_AI, HOSTED_AI_KEEPS } from "@/lib/hosted-ai";
import { LEGAL_UPDATED, formatLegalDate } from "@/lib/legal-dates";
import { pageMetadata } from "@/lib/seo";
import { traceStorageSentence } from "@/lib/data-locations";
import { LegalDocument } from "@/components/reading/legal-document";

export const metadata = pageMetadata({ title: "Privacy policy", description: "Uncoil privacy policy: what data we collect, how telemetry is protected, and how to manage analytics preferences.", path: "/privacy" });

const sections = [
  { id: "overview", title: "Overview", body: "This policy explains how Uncoil collects, uses, and safeguards information when you use the agent observability platform.", bullets: [] },
  { id: "collection", title: "Collection", body: "We collect information you provide directly and technical data generated through use of the platform.", bullets: ["Account information such as name, email, and organization.", "Telemetry sent through the SDK, including spans, tool calls, and model logs.", "Usage data such as browser type and platform interaction."] },
  { id: "use", title: "Use", body: "Collected data is used to provide, maintain, protect, and improve the service. Site analytics from Google, Microsoft and PostHog is off until you accept it in the consent banner, and you can change that choice at any time through the privacy preferences control. We also keep daily totals of how often our website, demo, sign-up and checkout pages are opened and which site people came from. The totals use no cookies and hold no IP address or id. They leave you out once you choose Only necessary. Uncoil shows no ads and runs no advertising tags. If you accept all or turn on Marketing, Google consent mode tells Google it may use your visit for ad measurement; that stays off otherwise.", bullets: ["Process and visualize agent telemetry.", "Provide cost and performance analytics.", "Send requested system alerts and notifications."] },
  { id: "protection", title: "Protection", body: "Telemetry is encrypted in transit. Account data and backups are encrypted at rest. Access is limited to authorized people and systems needed to provide the service.", bullets: [] },
  { id: "data-residency", title: "Data residency", body: `For the EU region, ${traceStorageSentence()} That server is in a Contabo data centre in France. Spans stay in the EU from the moment they reach Uncoil until they are stored.`, bullets: ["Backups are kept in an EU bucket at Cloudflare R2 and deleted after 14 days.", "Emails are sent through Resend, which stores them in the United States. Alert and failure emails can include the error text of a run. Budget emails can name one of your end users. When Resend is at its limit or down, emails go through Brevo, which keeps its servers in France, Germany and Belgium.", "Stripe processes billing and payment information as a separate payment provider; Uncoil does not store full card numbers.", "Daily visit totals are kept on our server in France for up to 13 months.", "PostHog, Google Analytics and Microsoft Clarity run only after you accept them. PostHog stores its data in Germany. Google Analytics uses the United States, and Microsoft Clarity can use servers outside the EU.", `AI checks and AI answers on our key are off for a project until its owner or an admin turns them on. Then only the text they need goes to ${HOSTED_AI.name}, which ${HOSTED_AI.place}. ${HOSTED_AI_KEEPS} With your own AI key it goes to the provider you picked, and never to ours.`, "Cloudflare Turnstile can check that a sign-up with an email address is made by a person. It then receives technical details of your browser and your IP address when you open the sign-up page.", "Better Auth, a company in the United States, helps protect sign-in. It receives technical details that can recognize your browser, our site's address and the name of the page, such as /sign-in, when you open a sign-in, sign-up or password page, sign in or out, change your account or team, or open a project in another team. The rest of the page's address stays out. It can also receive account and team activity, such as sign-ins and invitations, with names, email addresses and IP addresses."] },
  { id: "control", title: "Control", body: "You can accept, reject, or change optional analytics preferences at any time through the privacy preferences control or the cookie policy. Questions and privacy requests can be sent directly to privacy@uncoil.dev.", bullets: [] },
] as const;

/** Where a span goes, stop by stop. */
const stops = [
  { icon: "code", label: "Stop 1 of 3", title: "Your app", body: "The SDK sends spans: tool calls, model calls and logs. The SDK hides emails, card numbers and common phone and API-key formats in inputs and outputs before they leave." },
  { icon: "split", label: "Stop 2 of 3", title: "Event queue", body: "Checks and alerts for a span wait in a queue on our server in France, with its ids and a short error text." },
  { icon: "dataset", label: "Stop 3 of 3", title: "Uncoil EU", body: `${traceStorageSentence()} It reaches us over an encrypted connection.` },
] as const;

export default function PrivacyPage() {
  return (
    <LegalDocument
      current="/privacy"
      title="What enters. What stays. What leaves."
      description="How Uncoil handles the information that passes through it, in the order it happens."
      updated={formatLegalDate(LEGAL_UPDATED["/privacy"])}
      summary="We collect your account details and the traces your SDK sends, use them only to run and improve Uncoil, limit who can reach them, and let you control optional analytics at any time."
      highlights={[
        { icon: "dataset", label: "Collection", title: "Only what runs the service.", body: "Account details and the telemetry your SDK sends." },
        { icon: "lock", label: "Protection", title: "Encrypted. Access limited.", body: "Telemetry is encrypted in transit. Account data and backups are encrypted at rest." },
        { icon: "gate", label: "Control", title: "Analytics is your call.", body: "Reject or change optional analytics at any time." },
      ]}
      flow={{ title: "Where a span goes.", stops }}
      sections={sections}
      contact={{ label: "Privacy questions", title: "Ask us anything about your data.", href: "mailto:privacy@uncoil.dev", action: "privacy@uncoil.dev" }}
    />
  );
}
