import { redirect } from "next/navigation";

// The key is part of "Connect your agent" now, so old links go there.
export default function OnboardingApiKeyPage() {
  redirect("/onboarding/install");
}
