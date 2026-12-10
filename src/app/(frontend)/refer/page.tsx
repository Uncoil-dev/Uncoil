import { noIndex, pageMetadata } from "@/lib/seo";
import { ReferPage } from "@/components/marketing/refer/refer-page";

// A link-maker page with little content of its own, so it stays out of search results.
export const metadata = {
  ...pageMetadata({
    title: "Share Uncoil",
    description: "Make your own Uncoil link to share with a teammate or a friend who runs AI agents.",
    path: "/refer",
  }),
  ...noIndex,
};

export default function Page() {
  return <ReferPage />;
}
