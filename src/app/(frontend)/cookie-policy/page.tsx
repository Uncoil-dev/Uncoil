import { LEGAL_UPDATED, formatLegalDate } from "@/lib/legal-dates";
import { pageMetadata } from "@/lib/seo";
import { LegalDocument } from "@/components/reading/legal-document";

export const metadata = pageMetadata({ title: "Cookie policy", description: "How Uncoil uses necessary storage and optional analytics, and how to change your cookie preferences at any time.", path: "/cookie-policy" });

const sections = [
  { id: "overview", title: "What we store", body: "Uncoil uses a small amount of necessary storage for authentication, security, and core application behavior. We use optional analytics to understand whether onboarding and product workflows are useful." },
  { id: "choices", title: "Your choices", body: "Google Analytics, Microsoft Clarity and PostHog stay off until you accept analytics in the consent banner, and you can turn them off again at any time using the privacy preferences control. One simple count runs without asking, see Daily visit totals below. Turning analytics off does not affect signup, trace ingestion, dashboards, or support." },
  { id: "analytics", title: "Analytics providers", body: "When analytics is enabled, Uncoil uses Google Analytics 4, provided by Google LLC and loaded through Google Tag Manager, to measure page views and understand site usage. The tag manager does not load on your dashboard or on shared run pages. On sign-in, setup, checkout and free tool pages it only counts the visit and steps such as signing up. The setup pages can show your first runs, and it does not send what is in them. Google consent mode starts with every storage type denied, so no analytics cookies are set until you accept. Withdrawing consent sends a denied analytics-storage signal straight away." },
  { id: "marketing", title: "Google ad signals", body: "Uncoil shows no ads and runs no advertising tags. Google consent mode still asks every site for three ad signals (ad storage, ad user data and ad personalization). They start denied. Accept all, or the Marketing switch in your choices, grants them, which lets Google use your visit for ad measurement under its own policies. Turning Marketing off sends denied signals straight away." },
  { id: "clarity", title: "Microsoft Clarity", body: "After you accept analytics, Uncoil also loads Microsoft Clarity, provided by Microsoft Corporation, also through Google Tag Manager. Clarity records how pages are used (clicks, scrolling and mouse movement) so we can find confusing parts of the site. It masks sensitive input such as passwords and email addresses, and it sets first-party cookies such as _clck and _clsk. It does not run on sign-in, setup, checkout or free tool pages, on your dashboard, or on shared run pages. It never loads before you accept, and turning analytics off tells Clarity to clear its cookies and stop." },
  { id: "posthog", title: "PostHog", body: "After you accept analytics, Uncoil loads PostHog to count product events such as sign-ups and the first trace. Inside the app it gets named events and shortened page addresses, not page text. For signed-in people the events are linked to their account id, name and email. It does not load before you accept, and turning analytics off stops capture." },
  { id: "visit-totals", title: "Daily visit totals", body: "We count how often our website, demo, sign-up and checkout pages are opened each day, and which site people came from, such as reddit.com. This count sets no cookie and stores nothing on your device. Your browser sends our server the kind of page and the name of that site. The server checks the browser name to leave out bots, adds one to the day's total and keeps only the totals, for up to 13 months. It does not save your IP address, an id or the page's address with them. The count runs before you choose in the consent banner. If you choose Only necessary, it stops for your browser." },
  { id: "necessary", title: "Necessary storage", body: "Authentication sessions, security controls, and saved application state may be required for Uncoil to work. These cannot be disabled through the optional consent controls. Your consent choice itself is kept in a cookie called uncoil_consent on uncoil.dev and its subdomains, so the website and the cloud app ask only once." },
] as const;

export default function CookiePolicyPage() {
  return (
    <LegalDocument
      current="/cookie-policy"
      title="Small storage. Your call."
      description="What Uncoil keeps in your browser, and what you can switch off."
      updated={formatLegalDate(LEGAL_UPDATED["/cookie-policy"])}
      summary="We keep only what login and security need. Analytics is optional and you can turn it off whenever you like without losing anything."
      highlights={[
        { icon: "lock", label: "Necessary", title: "Login and security.", body: "A small amount of storage keeps you signed in and the app working." },
        { icon: "bars", label: "Optional", title: "Analytics you can turn off.", body: "Google Analytics 4, Microsoft Clarity and PostHog run only while analytics is enabled." },
        { icon: "eye", label: "Optional", title: "No ads on this site.", body: "Google ad signals stay denied unless you accept all or turn on Marketing." },
      ]}
      sections={sections}
      contact={{ label: "More detail", title: "Read how we handle data overall.", href: "/privacy", action: "Privacy policy" }}
    />
  );
}
