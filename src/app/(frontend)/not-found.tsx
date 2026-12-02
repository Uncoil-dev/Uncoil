import { NotFoundPage } from "@/components/marketing/status/status-page";
import { noIndex } from "@/lib/seo";

export const metadata = { title: "Page not found", ...noIndex };

export default function NotFound() {
  return <NotFoundPage />;
}
