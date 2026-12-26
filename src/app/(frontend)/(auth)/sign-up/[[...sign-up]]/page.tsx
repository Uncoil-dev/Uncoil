import { BetterAuthForm } from "@/components/auth/better-auth-form";
import { ConfirmEmail } from "@/components/auth/confirm-email";
import { SignUpShell } from "@/components/auth/sign-up-shell";
import { checkoutChoice } from "@/lib/billing-links";

export const revalidate = 300;

type Query = Record<string, string | string[] | undefined>;

export default async function SignUpPage({ params, searchParams }: { params: Promise<{ "sign-up"?: string[] }>; searchParams: Promise<Query> }) {
  const founding = Boolean(process.env.STRIPE_FOUNDING_COUPON_ID);
  const [step] = (await params)["sign-up"] ?? [];
  // The same query names, in the same order, as the form reads.
  const query = await searchParams;
  const returnPath = query.redirect || query.redirect_url;
  const choice = checkoutChoice(typeof returnPath === "string" ? returnPath : null);
  if (step === "check-email") {
    return (
      <SignUpShell founding={founding} choice={choice} title="Check your inbox" line="One click on the link in the email and you are in.">
        <ConfirmEmail />
      </SignUpShell>
    );
  }
  return (
    <SignUpShell founding={founding} choice={choice}>
      <BetterAuthForm mode="sign-up" titled={false} />
    </SignUpShell>
  );
}
