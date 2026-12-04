import { jsonLdString, pageBreadcrumbJsonLd, pageMetadata } from "@/lib/seo";
import { ContactPage } from "@/components/marketing/contact/contact-page";

export const metadata = pageMetadata({ title: "Contact the Uncoil team", description: "Book an Agent Failure Fit Call or talk to Uncoil about agent observability, security, and deployment.", path: "/contact" });

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(pageBreadcrumbJsonLd("Contact", "/contact")) }} />
      <ContactPage />
    </>
  );
}
