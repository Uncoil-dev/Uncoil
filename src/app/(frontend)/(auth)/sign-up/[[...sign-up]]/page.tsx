import { BetterAuthForm } from "@/components/auth/better-auth-form";
import { SignUpShell } from "@/components/auth/sign-up-shell";

export const revalidate = 300;

export default function SignUpPage() {
  return (
    <SignUpShell founding={Boolean(process.env.STRIPE_FOUNDING_COUPON_ID)}>
      <BetterAuthForm mode="sign-up" titled={false} />
    </SignUpShell>
  );
}
