import { AuthSceneShell } from "@/components/auth/auth-scene-shell";
import { BetterAuthForm } from "@/components/auth/better-auth-form";

export default function SignInPage() {
  return (
    <AuthSceneShell mode="sign-in">
      <BetterAuthForm mode="sign-in" titled={false} />
    </AuthSceneShell>
  );
}
