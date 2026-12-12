import { BetterAuthForm } from "@/components/auth/better-auth-form";
import { ConfirmEmail } from "@/components/auth/confirm-email";
import { SignUpShell } from "@/components/auth/sign-up-shell";

export const revalidate = 300;

export default async function SignUpPage({ params }: { params: Promise<{ "sign-up"?: string[] }> }) {
  const founding = Boolean(process.env.STRIPE_FOUNDING_COUPON_ID);
  const [step] = (await params)["sign-up"] ?? [];
  if (step === "check-email") {
    return (
      <SignUpShell founding={founding} title="Check your inbox" line="One click on the link in the email and you are in.">
        <ConfirmEmail />
      </SignUpShell>
    );
  }
  return (
    <SignUpShell founding={founding}>
      <BetterAuthForm mode="sign-up" titled={false} />
    </SignUpShell>
  );
}
