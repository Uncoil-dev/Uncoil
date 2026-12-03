import { AuthStage } from "@/components/auth/auth-stage";
import { PasswordRecoveryForm } from "@/components/auth/password-recovery-form";
import { RecoveryScene } from "@/components/auth/status-scenes";

export default function ForgotPasswordPage() {
  return (
    <AuthStage
      scene={<RecoveryScene stage="request" />}
      eyebrow="Account recovery"
      title="Locked out? Back in a minute."
      body="We send a time-limited recovery link without revealing whether an account exists."
      sceneLabel="A reset key travelling to your locked account"
    >
      <PasswordRecoveryForm mode="request" />
    </AuthStage>
  );
}
