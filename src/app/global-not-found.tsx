import "./(frontend)/globals.css";
import type { Metadata } from "next";

import { NotFoundPage } from "@/components/marketing/status/status-page";
import { SiteRoot } from "@/components/site-root";

export const metadata: Metadata = {
  title: "Page not found | Uncoil",
  robots: { index: false, follow: false },
};

// Rendered for URLs that match no route. Pages that call notFound() use the
// segment not-found files instead. Both sit inside the same site menu and footer.
export default function GlobalNotFound() {
  return (
    <SiteRoot>
      <NotFoundPage />
    </SiteRoot>
  );
}
