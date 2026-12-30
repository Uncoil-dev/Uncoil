import { jsonLdString, pageBreadcrumbJsonLd, pageMetadata } from "@/lib/seo";
import { ContactPage } from "@/components/marketing/contact/contact-page";

export const metadata = pageMetadata({ title: "Contact Uncoil", description: "Email Uncoil about an agent that failed, or ask about agent observability, security, and deployment.", path: "/contact" });

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(pageBreadcrumbJsonLd("Contact", "/contact")) }} />
      <ContactPage />
    </>
  );
}
