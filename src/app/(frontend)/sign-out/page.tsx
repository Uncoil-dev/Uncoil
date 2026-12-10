import type { Metadata } from "next";
import { SignOutPanel } from "@/components/auth/sign-out-panel";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { ...noIndex, title: "Sign out | Uncoil" };

export default function SignOutPage() {
  return <SignOutPanel />;
}
